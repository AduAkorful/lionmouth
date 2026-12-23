//! A pool to try out calls with. It isn't part of the vault, and nobody should use it for anything
//! else.
//!
//! Everyone who calls it has a pool of their own, with a fee and a deposit. So one copy of this
//! contract is enough for every vault on the test network, and none can touch what belongs to another.
//!
//! INVARIANT: the deposits of a token never add up to more than this contract holds of it.
#![no_std]

#[cfg(test)]
mod test;

use soroban_sdk::token::TokenClient;
use soroban_sdk::{contract, contracterror, contractimpl, contracttype, Address, Env};

/// A tenth, in hundredths of a percent.
const MAX_FEE_BPS: u32 = 1_000;

#[contracterror]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Error {
    /// A fee can be up to 1,000 hundredths of a percent, which is 10%.
    FeeTooHigh = 1,
    /// An amount must be more than zero.
    WrongAmount = 2,
    /// The pool holds less than that.
    NotEnough = 3,
    /// Nobody can put money in while the pool is paused.
    Paused = 4,
}

#[contracttype]
enum Key {
    Fee(Address),
    Paused(Address),
    /// How much an owner has in their pool, by token.
    Deposit(Address, Address),
}

#[contract]
pub struct Pool;

#[contractimpl]
impl Pool {
    /// Sets the owner's fee, in hundredths of a percent.
    pub fn set_fee(env: Env, owner: Address, bps: u32) -> Result<(), Error> {
        owner.require_auth();
        if bps > MAX_FEE_BPS {
            return Err(Error::FeeTooHigh);
        }
        env.storage().persistent().set(&Key::Fee(owner), &bps);
        Ok(())
    }

    /// Stops deposits into the owner's pool, or allows them again.
    pub fn set_paused(env: Env, owner: Address, paused: bool) {
        owner.require_auth();
        env.storage().persistent().set(&Key::Paused(owner), &paused);
    }

    /// Moves money from the owner into their pool.
    pub fn deposit(env: Env, owner: Address, token: Address, amount: i128) -> Result<(), Error> {
        owner.require_auth();
        if amount <= 0 {
            return Err(Error::WrongAmount);
        }
        if Self::paused(env.clone(), owner.clone()) {
            return Err(Error::Paused);
        }
        let held = Self::deposited(env.clone(), owner.clone(), token.clone());
        let key = Key::Deposit(owner.clone(), token.clone());
        env.storage().persistent().set(&key, &(held + amount));
        TokenClient::new(&env, &token).transfer(&owner, env.current_contract_address(), &amount);
        Ok(())
    }

    /// Moves money from the owner's pool to anyone they like.
    pub fn withdraw(
        env: Env,
        owner: Address,
        token: Address,
        amount: i128,
        to: Address,
    ) -> Result<(), Error> {
        owner.require_auth();
        if amount <= 0 {
            return Err(Error::WrongAmount);
        }
        let held = Self::deposited(env.clone(), owner.clone(), token.clone());
        if amount > held {
            return Err(Error::NotEnough);
        }
        let key = Key::Deposit(owner, token.clone());
        env.storage().persistent().set(&key, &(held - amount));
        TokenClient::new(&env, &token).transfer(&env.current_contract_address(), &to, &amount);
        Ok(())
    }

    pub fn fee(env: Env, owner: Address) -> u32 {
        env.storage()
            .persistent()
            .get(&Key::Fee(owner))
            .unwrap_or(0)
    }

    pub fn paused(env: Env, owner: Address) -> bool {
        env.storage()
            .persistent()
            .get(&Key::Paused(owner))
            .unwrap_or(false)
    }

    pub fn deposited(env: Env, owner: Address, token: Address) -> i128 {
        env.storage()
            .persistent()
            .get(&Key::Deposit(owner, token))
            .unwrap_or(0)
    }
}
