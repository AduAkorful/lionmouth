//! Who controls the vault, who it can pay and what it can call.

use soroban_sdk::{Address, Env, Executable, String, Vec};

use crate::errors::Error;
use crate::sentence;
use crate::storage;
use crate::types::{Contract, Key, Payee, Rules, Settings, Signer};

const MIN_SIGNERS: u32 = 3;
const MAX_SIGNERS: u32 = 15;
const MIN_NEEDED: u32 = 2;
const MIN_WAIT: u64 = 60;
const MAX_WAIT: u64 = 14 * 86_400;
/// How many payees a vault can have, and how many contracts. Every call to the vault reads the list of
/// contracts, and Stellar limits how much a call can read.
const MAX_LISTED: u32 = 50;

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

/// INVARIANT: no two signers share a name, a wallet or a key, so nobody counts twice.
pub fn check_signers(env: &Env, signers: &Vec<Signer>) -> Result<(), Error> {
    for (i, signer) in signers.iter().enumerate() {
        if !sentence::is_name(&signer.name) {
            return Err(Error::TextNotAllowed);
        }
        let name = sentence::lower(env, &signer.name);
        for other in signers.iter().skip(i + 1) {
            if other.wallet == signer.wallet
                || share_a_key(&other.key, &signer.key)
                || sentence::lower(env, &other.name) == name
            {
                return Err(Error::Duplicate);
            }
        }
    }
    Ok(())
}

/// Whether two signers have a key in common. One half of a hybrid key is enough, as the same person
/// could then sign as both.
fn share_a_key(one: &Key, other: &Key) -> bool {
    let (Key::Ed25519(ordinary) | Key::Hybrid(ordinary, _)) = one;
    let (Key::Ed25519(others) | Key::Hybrid(others, _)) = other;
    ordinary == others
        || matches!(
            (one, other),
            (Key::Hybrid(_, quantum_safe), Key::Hybrid(_, others)) if quantum_safe == others
        )
}

pub fn signer(signers: &Vec<Signer>, wallet: &Address) -> Result<Signer, Error> {
    signers
        .iter()
        .find(|signer| signer.wallet == *wallet)
        .ok_or(Error::NotASigner)
}

/// Makes sure a payee can go into the book.
pub fn check_payee(env: &Env, contracts: &Vec<Contract>, payee: &Payee) -> Result<(), Error> {
    if payee.wallet == env.current_contract_address() {
        return Err(Error::PayeeNotAllowed);
    }
    if storage::payee_names(env).len() >= MAX_LISTED {
        return Err(Error::ListFull);
    }
    check_new_name(env, contracts, &payee.name, &payee.wallet)
}

/// Puts a payee into the book, once `check_payee` has accepted them.
pub fn add_payee(env: &Env, payee: &Payee) {
    storage::save_payee(env, &sentence::lower(env, &payee.name), payee);
}

/// Takes a payee out of the book, and remembers which address the name stood for.
pub fn remove_payee(env: &Env, name: &String) -> Result<(), Error> {
    let wallet = payee(env, name)?.wallet;
    let name = sentence::lower(env, name);
    storage::remove_payee(env, &name);
    storage::save_former(env, &name, &wallet);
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

/// Makes sure a contract can join those the vault already calls.
pub fn check_contract(
    env: &Env,
    contracts: &Vec<Contract>,
    contract: &Contract,
) -> Result<(), Error> {
    if contracts.len() >= MAX_LISTED {
        return Err(Error::ListFull);
    }
    check_new_name(env, contracts, &contract.name, &contract.address)?;
    let missing = matches!(
        contract.address.executable(),
        None | Some(Executable::Account)
    );
    if missing || contract.address == env.current_contract_address() {
        return Err(Error::ContractNotAllowed);
    }
    if contracts
        .iter()
        .any(|other| other.address == contract.address)
    {
        return Err(Error::Duplicate);
    }
    Ok(())
}

/// The address a removed payee or contract had.
pub fn former(env: &Env, name: &String) -> Option<Address> {
    if !sentence::is_name(name) {
        return None;
    }
    storage::former(env, &sentence::lower(env, name))
}

/// The list without one of its contracts. It remembers which address the name stood for.
pub fn without_contract(
    env: &Env,
    contracts: &Vec<Contract>,
    name: &String,
) -> Result<Vec<Contract>, Error> {
    let removed = contract(contracts, name)?;
    storage::save_former(env, &sentence::lower(env, name), &removed.address);
    let mut left = Vec::new(env);
    for contract in contracts.iter().filter(|contract| *contract != removed) {
        left.push_back(contract);
    }
    Ok(left)
}

/// INVARIANT: a name stands for one address only, whether it is a payee or a contract, and goes on
/// doing so after it is removed. So nobody can have money sent to a new address under a name that the
/// signers have trusted for years.
fn check_new_name(
    env: &Env,
    contracts: &Vec<Contract>,
    name: &String,
    address: &Address,
) -> Result<(), Error> {
    if !sentence::is_name(name) {
        return Err(Error::TextNotAllowed);
    }
    let name = sentence::lower(env, name);
    let is_contract = contracts
        .iter()
        .any(|contract| sentence::lower(env, &contract.name) == name);
    if is_contract || storage::payee(env, &name).is_some() {
        return Err(Error::Duplicate);
    }
    match storage::former(env, &name) {
        Some(before) if before != *address => Err(Error::NameTaken),
        _ => Ok(()),
    }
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
