//! The Lionmouth vault: a shared wallet that acts when its signers' sealed answers match.
//!
//! Nobody approves someone else's entry. Each signer says who to pay and how much, or which contract
//! to call and with what, from what they know themselves and without seeing what the others said. See
//! `docs/architecture.md`.
//!
//! INVARIANTS
//! - The vault pays or calls only what at least `needed` different signers signed, word for word.
//! - It only pays payees in its book, and only calls contracts on its list.
//! - During a call, only the money the signers named can leave, and only to where they said.
//! - One signer can stop a decision that hasn't been carried out, but can never cause one.
//! - A question ends once. What was done can't happen again, and what was stopped can never happen.
//! - Nobody can change this code or act for the vault: it has no owner and no upgrade function.
#![no_std]

#[cfg(test)]
extern crate std;

use soroban_sdk::{contract, contractimpl, Address, Bytes, BytesN, Env, String, Vec};

mod book;
mod calls;
mod errors;
mod events;
mod questions;
mod sentence;
mod storage;
mod tally;
mod treasury;
mod types;
mod words;

pub use errors::Error;
pub use types::{
    Action, Answer, Asset, Call, Contract, Key, NewAsset, Payee, Payment, Question, Rules, Seal,
    Settings, Signature, Signer, Status,
};

#[contract]
pub struct Vault;

#[contractimpl]
impl Vault {
    /// Creates a vault. Whoever creates it gets no special rights over it, and nothing given here
    /// can be changed later.
    ///
    /// The payees and contracts are the only addresses ever typed in, so the signers should check them
    /// before any money goes in.
    pub fn __constructor(
        env: Env,
        name: String,
        signers: Vec<Signer>,
        rules: Rules,
        assets: Vec<NewAsset>,
        payees: Vec<Payee>,
        contracts: Vec<Contract>,
    ) -> Result<(), Error> {
        if !sentence::is_name(&name) {
            return Err(Error::TextNotAllowed);
        }
        book::check_rules(&rules, &signers)?;
        book::check_signers(&env, &signers)?;
        if payees.is_empty() && contracts.is_empty() {
            return Err(Error::NothingToDo);
        }
        for payee in payees.iter() {
            book::add_payee(&env, &payee)?;
        }
        book::check_contracts(&env, &contracts)?;
        let assets = treasury::read_assets(&env, &assets)?;
        storage::save_settings(
            &env,
            &Settings {
                name,
                signers,
                rules,
                assets,
                contracts,
            },
        );
        Ok(())
    }

    /// Opens a question, such as "Invoice 1042", and returns its number. The label never says what
    /// to do, so there is nothing for the other signers to wave through.
    pub fn ask(env: Env, signer: Address, label: String, opens_at: u64) -> Result<u32, Error> {
        signer.require_auth();
        let question = questions::ask(&env, &signer, &label, opens_at)?;
        events::Asked {
            question: question.id,
            signer,
            label,
            opens_at,
        }
        .publish(&env);
        Ok(question.id)
    }

    /// Stores a signer's sealed answer. Each signer has one, and it can't be changed.
    ///
    /// The signature shows what the signer read, and the authorisation shows that they meant it for
    /// this question. The vault can't read a sealed hash, so without the second, anyone could hand
    /// in something else the signer once signed and use up their only answer.
    pub fn seal(
        env: Env,
        question: u32,
        signer: Address,
        hash: BytesN<32>,
        signature: Signature,
        locked: Bytes,
    ) -> Result<(), Error> {
        signer.require_auth();
        let seal = Seal { hash, locked };
        questions::seal(&env, question, &signer, &seal, &signature)?;
        events::Sealed {
            question,
            signer,
            hash: seal.hash,
        }
        .publish(&env);
        Ok(())
    }

    /// Opens the answers once their time has come, and does what they say if they match.
    pub fn open(env: Env, question: u32, answers: Vec<Answer>) -> Result<Status, Error> {
        let status = questions::open(&env, question, &answers)?.status;
        events::announce(&env, question, &status);
        Ok(status)
    }

    /// Does what was waiting, if its wait is over and nobody has stopped it.
    pub fn run(env: Env, question: u32) -> Result<Status, Error> {
        let status = questions::run(&env, question)?.status;
        events::announce(&env, question, &status);
        Ok(status)
    }

    /// Ends a question for good, so nothing can come of it. Any one signer can do this while its
    /// decision waits, or once it has gone ten minutes without being settled.
    pub fn stop(env: Env, signer: Address, question: u32) -> Result<(), Error> {
        signer.require_auth();
        let status = questions::stop(&env, &signer, question)?.status;
        events::announce(&env, question, &status);
        Ok(())
    }

    pub fn settings(env: Env) -> Settings {
        storage::settings(&env)
    }

    pub fn payees(env: Env) -> Vec<Payee> {
        book::payees(&env)
    }

    /// The number of the newest question. Questions are numbered from 1.
    pub fn latest(env: Env) -> u32 {
        storage::latest_question(&env)
    }

    pub fn question(env: Env, question: u32) -> Result<Question, Error> {
        storage::question(&env, question).ok_or(Error::NoSuchQuestion)
    }

    /// A signer's sealed answer, if they have given one and it hasn't expired.
    pub fn sealed(env: Env, question: u32, signer: Address) -> Option<Seal> {
        storage::seal(&env, question, &signer)
    }

    /// The release this vault runs, so anyone can compare it with the published source.
    pub fn version(env: Env) -> String {
        String::from_str(&env, env!("CARGO_PKG_VERSION"))
    }
}

#[cfg(test)]
mod test;
