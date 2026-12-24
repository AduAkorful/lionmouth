//! The only file that reads or writes the ledger, and the only one that decides how long an entry
//! lives.
//!
//! Only sealed answers need a set life, because they are deleted when it ends. Everything else is
//! archived if nobody uses it for a long time, and Stellar brings it back when it is next needed. So
//! the vault never prepays for storage, which would make each call many times dearer.

use soroban_sdk::{contracttype, Address, Env, String, Vec};

use crate::types::{Payee, Question, Seal, Settings};

/// Ledgers close about every five seconds. Assuming two keeps entries alive long enough even if
/// the network gets faster.
const SECONDS_PER_LEDGER: u64 = 2;

#[contracttype]
enum Key {
    Settings,
    /// The number of the newest question.
    Latest,
    PayeeNames,
    Payee(String),
    /// The address a removed payee or contract had.
    Former(String),
    Question(u32),
    /// Questions up to this number that weren't settled are called off.
    CalledOff,
    Seal(u32, Address),
    Objection(Address),
}

/// A signer stopped a change that would have taken a signer's place away.
#[contracttype]
pub struct Objection {
    pub at: u64,
    /// The newest question at that moment. Those after it were asked by people who could know.
    pub latest: u32,
}

pub fn save_settings(env: &Env, settings: &Settings) {
    env.storage().instance().set(&Key::Settings, settings);
}

pub fn settings(env: &Env) -> Settings {
    // The constructor always stores them, so a vault without settings can't exist.
    env.storage().instance().get(&Key::Settings).unwrap()
}

pub fn latest_question(env: &Env) -> u32 {
    env.storage().instance().get(&Key::Latest).unwrap_or(0)
}

pub fn save_latest_question(env: &Env, id: u32) {
    env.storage().instance().set(&Key::Latest, &id);
}

pub fn question(env: &Env, id: u32) -> Option<Question> {
    env.storage().persistent().get(&Key::Question(id))
}

pub fn save_question(env: &Env, question: &Question) {
    let key = Key::Question(question.id);
    env.storage().persistent().set(&key, question);
}

/// The newest question that is over if it wasn't settled in time.
pub fn called_off(env: &Env) -> u32 {
    env.storage().instance().get(&Key::CalledOff).unwrap_or(0)
}

pub fn call_off_open_questions(env: &Env) {
    let latest = latest_question(env);
    env.storage().instance().set(&Key::CalledOff, &latest);
}

pub fn objection(env: &Env, signer: &Address) -> Option<Objection> {
    env.storage()
        .persistent()
        .get(&Key::Objection(signer.clone()))
}

pub fn save_objection(env: &Env, signer: &Address, objection: &Objection) {
    let key = Key::Objection(signer.clone());
    env.storage().persistent().set(&key, objection);
}

/// Looks a payee up by a lower-case name, so "Acme" and "ACME" can't both exist.
pub fn payee(env: &Env, lower_name: &String) -> Option<Payee> {
    env.storage()
        .persistent()
        .get(&Key::Payee(lower_name.clone()))
}

pub fn save_payee(env: &Env, lower_name: &String, payee: &Payee) {
    let mut names = payee_names(env);
    names.push_back(lower_name.clone());
    let records = env.storage().persistent();
    records.set(&Key::PayeeNames, &names);
    records.set(&Key::Payee(lower_name.clone()), payee);
}

pub fn remove_payee(env: &Env, lower_name: &String) {
    let mut names = Vec::new(env);
    for name in payee_names(env).iter() {
        if name != *lower_name {
            names.push_back(name);
        }
    }
    let records = env.storage().persistent();
    records.set(&Key::PayeeNames, &names);
    records.remove(&Key::Payee(lower_name.clone()));
}

/// The address a name stood for before its payee or contract was removed.
pub fn former(env: &Env, lower_name: &String) -> Option<Address> {
    env.storage()
        .persistent()
        .get(&Key::Former(lower_name.clone()))
}

pub fn save_former(env: &Env, lower_name: &String, address: &Address) {
    let key = Key::Former(lower_name.clone());
    env.storage().persistent().set(&key, address);
}

pub fn payee_names(env: &Env) -> Vec<String> {
    env.storage()
        .persistent()
        .get(&Key::PayeeNames)
        .unwrap_or(Vec::new(env))
}

pub fn seal(env: &Env, question: u32, signer: &Address) -> Option<Seal> {
    env.storage()
        .temporary()
        .get(&Key::Seal(question, signer.clone()))
}

pub fn has_seal(env: &Env, question: u32, signer: &Address) -> bool {
    env.storage()
        .temporary()
        .has(&Key::Seal(question, signer.clone()))
}

/// Keeps a sealed answer for at least `seconds`, after which the network deletes it.
pub fn save_seal(env: &Env, question: u32, signer: &Address, seal: &Seal, seconds: u64) {
    let key = Key::Seal(question, signer.clone());
    // The longest notice, wait and grace add up to 29 days, well inside what the network allows. If
    // that ever changed, this would fail rather than let an answer expire early.
    let life = u32::try_from(seconds.div_ceil(SECONDS_PER_LEDGER)).unwrap_or(u32::MAX);
    env.storage().temporary().set(&key, seal);
    env.storage().temporary().extend_ttl(&key, life, life);
}
