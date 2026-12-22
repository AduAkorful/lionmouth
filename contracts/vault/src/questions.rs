//! A question's life: it is asked, answers are sealed, and then they are opened and counted.

use soroban_sdk::{Address, Bytes, BytesN, Env, String, Vec};

use crate::book;
use crate::errors::Error;
use crate::sentence::{self, Context};
use crate::storage;
use crate::tally::{self, Verdict};
use crate::treasury;
use crate::types::{Action, Answer, Question, Seal, Settings, Status};

const MIN_NOTICE: u64 = 60;
const MAX_NOTICE: u64 = 14 * 86_400;
/// Sealing stops this long before the answers can be read, so nobody can answer after reading
/// someone else's, even if the ledger's clock runs a little behind.
const SEALING_GAP: u64 = 30;
/// Extra time to open the answers by hand, if everything else is down.
const GRACE: u64 = 86_400;
/// A locked answer is about 700 bytes.
const MAX_LOCKED: u32 = 2_048;

pub fn ask(env: &Env, signer: &Address, label: &String, opens_at: u64) -> Result<Question, Error> {
    book::signer(&storage::settings(env).signers, signer)?;
    if !sentence::is_name(label) {
        return Err(Error::TextNotAllowed);
    }
    let now = env.ledger().timestamp();
    if !(now + MIN_NOTICE..=now + MAX_NOTICE).contains(&opens_at) {
        return Err(Error::WrongOpeningTime);
    }
    let question = Question {
        id: storage::latest_question(env) + 1,
        label: label.clone(),
        asked_by: signer.clone(),
        opens_at,
        status: Status::Asked,
        answers: Vec::new(env),
    };
    storage::save_latest_question(env, question.id);
    storage::save_question(env, &question);
    Ok(question)
}

/// Stores a signed answer without learning what it says.
///
/// Anyone may hand it in, because the signature shows whose it is. The locked copy isn't covered by
/// the signature. If someone swaps it, the signer can still open their answer by hand.
pub fn seal(
    env: &Env,
    id: u32,
    signer: &Address,
    seal: &Seal,
    signature: &BytesN<64>,
) -> Result<(), Error> {
    let settings = storage::settings(env);
    let question = storage::question(env, id).ok_or(Error::NoSuchQuestion)?;
    let now = env.ledger().timestamp();
    if now + SEALING_GAP >= question.opens_at {
        return Err(Error::SealingClosed);
    }
    let key = book::signer(&settings.signers, signer)?.key;
    if storage::has_seal(env, id, signer) {
        return Err(Error::AlreadySealed);
    }
    if seal.locked.is_empty() || seal.locked.len() > MAX_LOCKED {
        return Err(Error::WrongLockedSize);
    }
    let message = Bytes::from_array(env, &seal.hash.to_array());
    env.crypto().ed25519_verify(&key, &message, signature);

    let life = question.opens_at - now + settings.rules.wait + GRACE;
    storage::save_seal(env, id, signer, seal, life);
    Ok(())
}

/// Checks the answers against what was sealed, counts them, and acts on the result.
///
/// Anyone may open a question. Leaving an answer out can't cause or cancel a payment. At most it
/// makes the payment wait, until someone passes the missing answer in.
pub fn open(env: &Env, id: u32, answers: &Vec<Answer>) -> Result<Question, Error> {
    let settings = storage::settings(env);
    let mut question = storage::question(env, id).ok_or(Error::NoSuchQuestion)?;
    let already_waiting = match question.status {
        Status::Asked => false,
        Status::Waiting(..) => true,
        Status::Paid(_) | Status::NoMatch => return Err(Error::AlreadyDecided),
    };
    let now = env.ledger().timestamp();
    if now < question.opens_at {
        return Err(Error::TooEarly);
    }
    // INVARIANT: while a question can be opened, every answer sealed to it still exists. Otherwise
    // an answer that disagreed could expire first, and the rest would look unanimous.
    let last_call = question.opens_at + settings.rules.wait;
    if now >= last_call + GRACE {
        return Err(Error::TooLate);
    }

    let mut actions = Vec::new(env);
    for (i, answer) in answers.iter().enumerate() {
        if answers
            .iter()
            .skip(i + 1)
            .any(|a| a.signer == answer.signer)
        {
            return Err(Error::AnswerRepeated);
        }
        check(env, &settings, &question, &answer)?;
        actions.push_back(answer.action);
    }

    let verdict = tally::decide(
        settings.rules.needed,
        count_sealed(env, &settings, id),
        &actions,
        now >= last_call,
    );
    question.status = match verdict {
        Verdict::Agreed(Action::Pay(payment)) => Status::Paid(payment),
        // A waiting decision can only be hurried along by a full set of matching answers.
        _ if already_waiting => return Err(Error::AlreadyDecided),
        // The wait starts now, not at the opening time, so signers always get all of it to object.
        Verdict::Unusual(action) => Status::Waiting(action, now + settings.rules.wait),
        Verdict::NoMatch => Status::NoMatch,
        Verdict::Undecided => return Err(Error::AnswersMissing),
    };
    question.answers = answers.clone();

    // Recorded before any money moves, so a paid question can never pay again.
    storage::save_question(env, &question);
    if let Status::Paid(payment) = &question.status {
        let asset = treasury::asset(&settings.assets, &payment.asset)?;
        let payee = book::payee(env, &payment.payee)?;
        treasury::pay(env, &asset, &payee.wallet, payment.amount)?;
    }
    Ok(question)
}

/// Makes sure an answer is one the vault could act on, and word for word what its signer signed.
fn check(
    env: &Env,
    settings: &Settings,
    question: &Question,
    answer: &Answer,
) -> Result<(), Error> {
    let signer = book::signer(&settings.signers, &answer.signer)?;
    let seal = storage::seal(env, question.id, &answer.signer).ok_or(Error::NothingSealed)?;
    let Action::Pay(payment) = &answer.action;
    if payment.amount <= 0 {
        return Err(Error::WrongAmount);
    }
    let asset = treasury::asset(&settings.assets, &payment.asset)?;
    book::payee(env, &payment.payee)?;

    let context = Context {
        label: &question.label,
        signer: &signer.name,
        question: question.id,
        vault: &env.current_contract_address(),
    };
    let hash = sentence::hash(
        env,
        &context,
        &answer.action,
        asset.decimals,
        &answer.secret,
    );
    if hash != seal.hash {
        return Err(Error::NotWhatWasSealed);
    }
    Ok(())
}

fn count_sealed(env: &Env, settings: &Settings, id: u32) -> u32 {
    let mut sealed = 0;
    for signer in settings.signers.iter() {
        if storage::has_seal(env, id, &signer.wallet) {
            sealed += 1;
        }
    }
    sealed
}
