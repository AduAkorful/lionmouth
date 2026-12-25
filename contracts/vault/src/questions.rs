//! A question's life: it is asked, answers are sealed, and then they are opened and counted. If what
//! they decided has to wait, it is run once the wait is over, unless a signer stops it.

use soroban_sdk::{Address, Bytes, Env, String, Vec};

use crate::book;
use crate::calls;
use crate::changes;
use crate::errors::Error;
use crate::sentence::{self, Context};
use crate::storage::{self, Objection};
use crate::tally::{self, Verdict};
use crate::treasury;
use crate::types::{Action, Answer, Key, Question, Seal, Settings, Signature, Status};

const MIN_NOTICE: u64 = 60;
const MAX_NOTICE: u64 = 14 * 86_400;
/// Sealing stops this long before the answers can be read, so nobody can answer after reading
/// someone else's, even if the ledger's clock runs a little behind.
const SEALING_GAP: u64 = 30;
/// For this long, a question can't be settled while a sealed answer is left out, and no signer can
/// give up on it. Otherwise one signer could call off something that everyone agreed on.
const HEAD_START: u64 = 600;
/// How long the answers can be opened, and how long a decision can be run once its wait is over.
const GRACE: u64 = 86_400;
/// How long a signer who stopped a change that takes away a signer's place can't stop another one.
/// Asking as far ahead as the vault allows still leaves the others two weeks to do it.
const OBJECTION: u64 = 30 * 86_400;
/// A locked payment is about 700 bytes. The longest call the vault can put into words fits as well.
const MAX_LOCKED: u32 = 8_192;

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

/// Finds a question. If the signers changed before it was settled, it is over.
pub fn find(env: &Env, id: u32) -> Result<Question, Error> {
    let mut question = storage::question(env, id).ok_or(Error::NoSuchQuestion)?;
    let is_open = matches!(question.status, Status::Asked | Status::Waiting(..));
    if is_open && id <= storage::called_off(env) {
        question.status = Status::CalledOff;
    }
    Ok(question)
}

/// Stores a signed answer without learning what it says.
pub fn seal(
    env: &Env,
    id: u32,
    signer: &Address,
    seal: &Seal,
    signature: &Signature,
) -> Result<(), Error> {
    let settings = storage::settings(env);
    let question = find(env, id)?;
    let now = env.ledger().timestamp();
    if question.status != Status::Asked || now + SEALING_GAP >= question.opens_at {
        return Err(Error::SealingClosed);
    }
    let key = book::signer(&settings.signers, signer)?.key;
    if storage::has_seal(env, id, signer) {
        return Err(Error::AlreadySealed);
    }
    if seal.locked.is_empty() || seal.locked.len() > MAX_LOCKED {
        return Err(Error::WrongLockedSize);
    }
    check_signature(env, &key, seal, signature)?;

    let life = question.opens_at - now + settings.rules.wait + GRACE;
    storage::save_seal(env, id, signer, seal, life);
    Ok(())
}

/// Fails unless this key signed exactly this answer. A hybrid key is two keys, and both must have.
fn check_signature(env: &Env, key: &Key, seal: &Seal, signature: &Signature) -> Result<(), Error> {
    let message: Bytes = seal.hash.clone().into();
    match (key, signature) {
        (Key::Ed25519(key), Signature::Ed25519(signature)) => {
            env.crypto().ed25519_verify(key, &message, signature);
        }
        (Key::Hybrid(ordinary, fingerprint), Signature::Hybrid(signature, key, quantum_safe)) => {
            if env.crypto().sha256(&key.clone().into()).to_bytes() != *fingerprint {
                return Err(Error::WrongKey);
            }
            env.crypto().ed25519_verify(ordinary, &message, signature);
            env.crypto()
                .ml_dsa_65_verify(key, &message, quantum_safe, &Bytes::new(env));
        }
        _ => return Err(Error::WrongKey),
    }
    Ok(())
}

/// Checks the answers against what was sealed, counts them, and acts on the result.
///
/// Anyone may open a question. Leaving an answer out can't cause or cancel anything. At most it makes
/// the decision wait, and the answer can still be added until that wait is over.
pub fn open(env: &Env, id: u32, answers: &Vec<Answer>) -> Result<Question, Error> {
    let settings = storage::settings(env);
    let mut question = find(env, id)?;
    let already_waiting = match question.status {
        Status::Asked => false,
        Status::Waiting(..) => true,
        _ => return Err(Error::AlreadyDecided),
    };
    let now = env.ledger().timestamp();
    if now < question.opens_at {
        return Err(Error::TooEarly);
    }
    // INVARIANT: while a question can be opened, every answer sealed to it still exists. Otherwise
    // an answer that disagreed could expire first, and the rest would look unanimous.
    let extra = if already_waiting {
        settings.rules.wait
    } else {
        0
    };
    if now >= question.opens_at + GRACE + extra {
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

    let sealed = count_sealed(env, &settings, id);
    let hidden = answers.len() < sealed;
    let signers = settings.signers.len();
    question.status = match tally::decide(settings.rules.needed, signers, sealed, &actions) {
        Verdict::Agreed(action @ (Action::Pay(_) | Action::Call(_))) => Status::Done(action),
        // It is still the same decision, because two different answers can't both win. Its wait
        // isn't extended, so adding answers one by one can't put it off.
        Verdict::Agreed(_) | Verdict::Unusual(_)
            if already_waiting && adds_to(&question.answers, answers) =>
        {
            question.status
        }
        _ if already_waiting => return Err(Error::AlreadyDecided),
        Verdict::Undecided => return Err(Error::AnswersMissing),
        // A change waits however many agree, so there is nothing to gain by hiding an answer. If all
        // of them were needed first, a signer could hide theirs and give up on the question, over and
        // over, and never lose their place.
        Verdict::Agreed(Action::Change(change)) | Verdict::Unusual(Action::Change(change)) => {
            changes::check(env, &settings, &change)?;
            Status::Waiting(Action::Change(change), now + settings.rules.wait)
        }
        _ if hidden && now < question.opens_at + HEAD_START => return Err(Error::AnswersMissing),
        // The wait starts now, not at the opening time, so signers always get all of it to object.
        Verdict::Unusual(action) => Status::Waiting(action, now + settings.rules.wait),
        Verdict::NoMatch => Status::NoMatch,
    };
    question.answers = answers.clone();
    settle(env, &settings, &question)?;
    Ok(question)
}

/// Does what was waiting, once its wait is over.
///
/// Anyone may run it, because there is nothing left to decide. If the token or the contract refuses, it
/// can be tried again until the time for it runs out. After that the signers have to ask again, so an
/// old decision they gave up on can't come back and happen a second time.
pub fn run(env: &Env, id: u32) -> Result<Question, Error> {
    let mut question = find(env, id)?;
    let Status::Waiting(action, until) = question.status else {
        return Err(Error::NotWaiting);
    };
    let now = env.ledger().timestamp();
    if now < until {
        return Err(Error::StillWaiting);
    }
    if now >= until + GRACE {
        return Err(Error::TooLate);
    }
    question.status = Status::Done(action);
    settle(env, &storage::settings(env), &question)?;
    Ok(question)
}

/// Ends a question for good, so nothing can come of it.
///
/// It works on a waiting decision until somebody runs it. After the head start it also works on a
/// question that isn't settled, because a signer is holding an answer back or the vault is short of
/// money. Without that, the signers couldn't safely ask again: the old payment could go out as well.
pub fn stop(env: &Env, signer: &Address, id: u32) -> Result<Question, Error> {
    book::signer(&storage::settings(env).signers, signer)?;
    let mut question = find(env, id)?;
    question.status = match question.status {
        Status::Waiting(action, _) => {
            if changes::removes_a_signer(&action) {
                object(env, signer, id, question.opens_at)?;
            }
            Status::Stopped(action, signer.clone())
        }
        Status::Asked if env.ledger().timestamp() < question.opens_at + HEAD_START => {
            return Err(Error::TooEarly)
        }
        Status::Asked => Status::Abandoned(signer.clone()),
        _ => return Err(Error::NotWaiting),
    };
    storage::save_question(env, &question);
    Ok(question)
}

/// Lets a signer stop a change that takes away a signer's place, but not again if the others then ask
/// once more.
///
/// The first time protects someone whose colleagues were told a lie, such as "I lost my phone, this is
/// my new wallet". The second is for the others, or thieves with stolen keys could cover for each other
/// and keep them for good. The vault can't tell the two apart, so the others have to find out in between.
fn object(env: &Env, signer: &Address, id: u32, opens_at: u64) -> Result<(), Error> {
    if let Some(before) = storage::objection(env, signer) {
        if opens_at < before.at + OBJECTION {
            // One that was asked before they did is still the first time.
            return if id > before.latest {
                Err(Error::CantStopAgain)
            } else {
                Ok(())
            };
        }
    }
    let objection = Objection {
        at: env.ledger().timestamp(),
        latest: storage::latest_question(env),
    };
    storage::save_objection(env, signer, &objection);
    Ok(())
}

/// Records a decision, and acts on it if there is anything to do.
///
/// INVARIANT: it is recorded before any money moves and before any other code runs, so nothing can
/// happen twice.
fn settle(env: &Env, settings: &Settings, question: &Question) -> Result<(), Error> {
    storage::save_question(env, question);
    match &question.status {
        Status::Done(Action::Pay(payment)) => treasury::pay(env, settings, payment),
        Status::Done(Action::Call(call)) => calls::make(env, settings, call),
        Status::Done(Action::Change(change)) => changes::make(env, settings, change),
        _ => Ok(()),
    }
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
    match &answer.action {
        Action::Pay(payment) => {
            treasury::check(settings, payment)?;
            book::payee(env, &payment.payee)?;
        }
        Action::Call(call) => calls::check(env, settings, call)?,
        Action::Change(change) => changes::check_words(change)?,
    }

    let context = Context {
        label: &question.label,
        signer: &signer.name,
        question: question.id,
        vault: &env.current_contract_address(),
        assets: &settings.assets,
    };
    let hash = sentence::hash(env, &context, &answer.action, &answer.secret);
    if hash.ok_or(Error::CantBeSaid)? != seal.hash {
        return Err(Error::NotWhatWasSealed);
    }
    Ok(())
}

/// Whether these are the answers already shown, and at least one more.
fn adds_to(shown: &Vec<Answer>, answers: &Vec<Answer>) -> bool {
    answers.len() > shown.len() && shown.iter().all(|answer| answers.contains(answer))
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
