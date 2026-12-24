//! Changes to who the vault can pay, what it can call and who its signers are.
//!
//! INVARIANT: a change always waits, even if every signer agrees, because it decides where money can go
//! from then on. `questions.rs` sees to that.

use soroban_sdk::{Env, String, Vec};

use crate::book;
use crate::errors::Error;
use crate::sentence::is_name;
use crate::storage;
use crate::types::{Action, Change, Settings, Signer};

/// Makes sure a change can be put into words. This is all that is asked of a single answer.
///
/// Whether the vault could make the change can depend on more than its own lists, such as whether a
/// contract exists. Someone who opens answers can't always tell, and one bad answer spoils the whole
/// call. So that is only looked at once enough signers want it.
pub fn check_words(change: &Change) -> Result<(), Error> {
    let plain = match change {
        Change::AddPayee(payee) => is_name(&payee.name),
        Change::AddContract(contract) => is_name(&contract.name),
        Change::RemovePayee(name)
        | Change::RemoveContract(name)
        | Change::RemoveSigner(name, _) => is_name(name),
        Change::AddSigner(signer, _) => is_name(&signer.name),
        Change::ReplaceSigner(name, signer) => is_name(name) && is_name(&signer.name),
    };
    if !plain {
        return Err(Error::TextNotAllowed);
    }
    Ok(())
}

/// Makes sure a change is one the vault could make now.
pub fn check(env: &Env, settings: &Settings, change: &Change) -> Result<(), Error> {
    match change {
        Change::AddPayee(payee) => book::check_payee(env, &settings.contracts, payee),
        Change::RemovePayee(name) => book::payee(env, name).map(|_| ()),
        Change::AddContract(contract) => book::check_contract(env, &settings.contracts, contract),
        Change::RemoveContract(name) => book::contract(&settings.contracts, name).map(|_| ()),
        Change::AddSigner(..) | Change::RemoveSigner(..) | Change::ReplaceSigner(..) => {
            with_new_signers(env, settings, change).map(|_| ())
        }
    }
}

/// Makes a change. It is checked again first, because the lists may have changed while it waited.
pub fn make(env: &Env, settings: &Settings, change: &Change) -> Result<(), Error> {
    check(env, settings, change)?;
    match change {
        Change::AddPayee(payee) => book::add_payee(env, payee),
        Change::RemovePayee(name) => book::remove_payee(env, name)?,
        Change::AddContract(contract) => {
            let mut settings = settings.clone();
            settings.contracts.push_back(contract.clone());
            storage::save_settings(env, &settings);
        }
        Change::RemoveContract(name) => {
            let mut settings = settings.clone();
            settings.contracts = book::without_contract(env, &settings.contracts, name)?;
            storage::save_settings(env, &settings);
        }
        Change::AddSigner(..) | Change::RemoveSigner(..) | Change::ReplaceSigner(..) => {
            storage::save_settings(env, &with_new_signers(env, settings, change)?);
            // INVARIANT: only the present signers count. Whatever is still open may rest on an answer
            // of someone who left, so it ends here and has to be asked again.
            storage::call_off_open_questions(env);
        }
    }
    Ok(())
}

/// Whether this would take a signer's place away from them.
pub fn removes_a_signer(action: &Action) -> bool {
    matches!(
        action,
        Action::Change(Change::RemoveSigner(..) | Change::ReplaceSigner(..))
    )
}

/// The settings as they would be with other signers. The rules for a new vault hold for these too.
fn with_new_signers(env: &Env, settings: &Settings, change: &Change) -> Result<Settings, Error> {
    let mut settings = settings.clone();
    let signers = &mut settings.signers;
    match change {
        Change::AddSigner(new, needed) => {
            signers.push_back(new.clone());
            settings.rules.needed = *needed;
        }
        Change::RemoveSigner(name, needed) => {
            signers.remove(place(signers, name)?);
            settings.rules.needed = *needed;
        }
        Change::ReplaceSigner(name, new) => {
            let place = place(signers, name)?;
            if signers.get(place).as_ref() == Some(new) {
                return Err(Error::NothingToDo);
            }
            signers.set(place, new.clone());
        }
        _ => {}
    }
    book::check_rules(&settings.rules, &settings.signers)?;
    book::check_signers(env, &settings.signers)?;
    Ok(settings)
}

fn place(signers: &Vec<Signer>, name: &String) -> Result<u32, Error> {
    (0..)
        .zip(signers.iter())
        .find(|(_, signer)| signer.name == *name)
        .map(|(place, _)| place)
        .ok_or(Error::NotASigner)
}
