//! The Lionmouth vault: a shared wallet that pays when its signers' sealed answers match.
//!
//! Nobody approves someone else's entry. Each signer says who to pay and how much, from their own
//! copy of the invoice, without seeing what the others said. See `docs/architecture.md`.
//!
//! INVARIANTS
//! - Money leaves only when at least `needed` different signers signed the same answer.
//! - Money only goes to a payee in the vault's book.
//! - A question is decided once, and a paid question can never pay again.
//! - Nobody can change this code or act for the vault: it has no owner and no upgrade function.
#![no_std]

#[cfg(test)]
extern crate std;

use soroban_sdk::{contract, contractimpl, Address, Bytes, BytesN, Env, String, Vec};

mod book;
mod errors;
mod events;
mod questions;
mod sentence;
mod storage;
mod tally;
mod treasury;
mod types;

pub use errors::Error;
pub use types::{
    Action, Answer, Asset, NewAsset, Payee, Payment, Question, Rules, Seal, Settings, Signer,
    Status,
};

#[contract]
pub struct Vault;

#[contractimpl]
impl Vault {
    /// Creates a vault. Whoever creates it gets no special rights over it.
    ///
    /// The starting payees are the only wallets ever typed in, so the signers should check them
    /// before any money goes in.
    pub fn __constructor(
        env: Env,
        signers: Vec<Signer>,
        rules: Rules,
        assets: Vec<NewAsset>,
        payees: Vec<Payee>,
    ) -> Result<(), Error> {
        book::check_rules(&rules, &signers)?;
        book::check_signers(&env, &signers)?;
        for payee in payees.iter() {
            book::add_payee(&env, &payee)?;
        }
        let assets = treasury::read_assets(&env, &assets)?;
        storage::save_settings(
            &env,
            &Settings {
                signers,
                rules,
                assets,
            },
        );
        Ok(())
    }

    /// Opens a question, such as "Invoice 1042", and returns its number. The label never says who
    /// to pay or how much, so there is nothing for the other signers to wave through.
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
    pub fn seal(
        env: Env,
        question: u32,
        signer: Address,
        hash: BytesN<32>,
        signature: BytesN<64>,
        locked: Bytes,
    ) -> Result<(), Error> {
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

    /// Opens the answers once their time has come, and pays if they match.
    pub fn open(env: Env, question: u32, answers: Vec<Answer>) -> Result<Status, Error> {
        let status = questions::open(&env, question, &answers)?.status;
        match &status {
            Status::Paid(payment) => events::Paid {
                question,
                payee: payment.payee.clone(),
                asset: payment.asset.clone(),
                amount: payment.amount,
            }
            .publish(&env),
            Status::Waiting(_, until) => events::Waiting {
                question,
                until: *until,
            }
            .publish(&env),
            Status::NoMatch | Status::Asked => events::NoMatch { question }.publish(&env),
        }
        Ok(status)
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
