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
//! - One signer can stop a decision that hasn't been carried out, but can never cause one. The only
//!   one they can't keep stopping is a change that takes away a signer's place, so nobody can hold on
//!   to a stolen key.
//! - What the vault can pay and call, and who its signers are, only changes if enough signers sign that
//!   change, and only after a wait. A name never stands for two addresses.
//! - A question ends once. What was done can't happen again, and what was stopped can never happen.
//! - Nobody can change this code or act for the vault: it has no owner and no upgrade function.
#![no_std]

#[cfg(test)]
extern crate std;

use soroban_sdk::{contract, contractimpl, Address, Bytes, BytesN, Env, String, Vec};

mod book;
mod calls;
mod changes;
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
    Action, Answer, Asset, Call, Change, Contract, Key, NewAsset, Payee, Payment, Question, Rules,
    Seal, Settings, Signature, Signer, Status,
};

#[contract]
pub struct Vault;

#[contractimpl]
impl Vault {
    /// Creates a vault. Whoever creates it gets no special rights over it. From then on only its
    /// signers can change who they are and what it can pay and call, and nobody can change its name,
    /// its wait or its assets.
    ///
    /// It can start with nobody to pay and nothing to call. Then no money can leave until the signers
    /// have agreed on where it may go.
    ///
    /// The signers should check every address given here before any money goes in.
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
        for payee in payees.iter() {
            book::check_payee(&env, &Vec::new(&env), &payee)?;
            book::add_payee(&env, &payee);
        }
        let mut listed = Vec::new(&env);
        for contract in contracts.iter() {
            book::check_contract(&env, &listed, &contract)?;
            listed.push_back(contract);
        }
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
    /// decision waits, or once it has gone ten minutes without being settled. A change
    /// that takes away a signer's place is different: whoever stops one can't stop another that is
    /// asked for in the 30 days after.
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

    /// The address a name stood for before its payee or contract was removed. No other address can have
    /// that name.
    pub fn former(env: Env, name: String) -> Option<Address> {
        book::former(&env, &name)
    }

    /// The number of the newest question. Questions are numbered from 1.
    pub fn latest(env: Env) -> u32 {
        storage::latest_question(&env)
    }

    pub fn question(env: Env, question: u32) -> Result<Question, Error> {
        questions::find(&env, question)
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
