//! Who controls the vault, who it can pay and what it can call.

use soroban_sdk::{Address, Env, Executable, String, Vec};

use crate::errors::Error;
use crate::sentence;
use crate::storage;
use crate::types::{Contract, Payee, Rules, Settings, Signer};

const MIN_SIGNERS: u32 = 3;
const MAX_SIGNERS: u32 = 15;
const MIN_NEEDED: u32 = 2;
const MIN_WAIT: u64 = 60;
const MAX_WAIT: u64 = 14 * 86_400;

/// INVARIANT: `needed` is more than half of the signers, so two different answers can't both win,
/// and fewer than all of them, so one lost key never locks the money.
pub fn check_rules(rules: &Rules, signers: &Vec<Signer>) -> Result<(), Error> {
    let count = signers.len();
    if !(MIN_SIGNERS..=MAX_SIGNERS).contains(&count) {
        return Err(Error::WrongNumberOfSigners);
    }
    if rules.needed < MIN_NEEDED || rules.needed >= count || rules.needed <= count / 2 {
        return Err(Error::WrongNumberNeeded);
    }
    if !(MIN_WAIT..=MAX_WAIT).contains(&rules.wait) {
        return Err(Error::WrongWait);
    }
    Ok(())
}

/// INVARIANT: no two signers share a name, wallet or key, so nobody counts twice.
pub fn check_signers(env: &Env, signers: &Vec<Signer>) -> Result<(), Error> {
    for (i, signer) in signers.iter().enumerate() {
        if !sentence::is_name(&signer.name) {
            return Err(Error::TextNotAllowed);
        }
        let name = sentence::lower(env, &signer.name);
        for other in signers.iter().skip(i + 1) {
            if other.wallet == signer.wallet
                || other.key == signer.key
                || sentence::lower(env, &other.name) == name
            {
                return Err(Error::Duplicate);
            }
        }
    }
    Ok(())
}

pub fn signer(signers: &Vec<Signer>, wallet: &Address) -> Result<Signer, Error> {
    signers
        .iter()
        .find(|signer| signer.wallet == *wallet)
        .ok_or(Error::NotASigner)
}

pub fn add_payee(env: &Env, payee: &Payee) -> Result<(), Error> {
    if !sentence::is_name(&payee.name) {
        return Err(Error::TextNotAllowed);
    }
    if payee.wallet == env.current_contract_address() {
        return Err(Error::PayeeNotAllowed);
    }
    let name = sentence::lower(env, &payee.name);
    if storage::payee(env, &name).is_some() {
        return Err(Error::Duplicate);
    }
    storage::save_payee(env, &name, payee);
    Ok(())
}

/// Finds a payee by their name exactly as it is written in the book.
pub fn payee(env: &Env, name: &String) -> Result<Payee, Error> {
    if !sentence::is_name(name) {
        return Err(Error::UnknownPayee);
    }
    storage::payee(env, &sentence::lower(env, name))
        .filter(|payee| payee.name == *name)
        .ok_or(Error::UnknownPayee)
}

/// INVARIANT: a name stands for one address only, whether it is a payee or a contract. The payees must
/// be in the book already.
pub fn check_contracts(env: &Env, contracts: &Vec<Contract>) -> Result<(), Error> {
    for (i, contract) in contracts.iter().enumerate() {
        if !sentence::is_name(&contract.name) {
            return Err(Error::TextNotAllowed);
        }
        let missing = matches!(
            contract.address.executable(),
            None | Some(Executable::Account)
        );
        if missing || contract.address == env.current_contract_address() {
            return Err(Error::ContractNotAllowed);
        }
        let name = sentence::lower(env, &contract.name);
        let taken = contracts.iter().skip(i + 1).any(|other| {
            other.address == contract.address || sentence::lower(env, &other.name) == name
        });
        if taken || storage::payee(env, &name).is_some() {
            return Err(Error::Duplicate);
        }
    }
    Ok(())
}

/// Finds a contract by its name exactly as it is written in the list.
pub fn contract(contracts: &Vec<Contract>, name: &String) -> Result<Contract, Error> {
    contracts
        .iter()
        .find(|contract| contract.name == *name)
        .ok_or(Error::UnknownContract)
}

/// Finds where money goes during a call: to a contract on the list, or to a payee.
pub fn recipient(env: &Env, settings: &Settings, name: &String) -> Result<Address, Error> {
    match contract(&settings.contracts, name) {
        Ok(contract) => Ok(contract.address),
        Err(_) => Ok(payee(env, name)?.wallet),
    }
}

pub fn payees(env: &Env) -> Vec<Payee> {
    let mut payees = Vec::new(env);
    for name in storage::payee_names(env).iter() {
        if let Some(payee) = storage::payee(env, &name) {
            payees.push_back(payee);
        }
    }
    payees
}
