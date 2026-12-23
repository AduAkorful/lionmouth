//! Somebody else's contract, which the vault is in charge of. The vault knows nothing about it, and it
//! can be told to misbehave.

use soroban_sdk::token::TokenClient;
use soroban_sdk::{contract, contracterror, contractimpl, contracttype, Address, Env, Vec};

use crate::storage;
use crate::{Status, VaultClient};

#[contracttype]
#[derive(Clone)]
pub enum Trick {
    /// Takes this much, whatever it was asked to take.
    Take(i128),
    TakeTwice,
    SendTo(Address),
    /// Tries to run and stop a question of the vault from inside a call.
    ComeBack(u32, Address),
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum PoolError {
    /// The same number as one of the vault's own refusals.
    Closed = 20,
}

#[contracttype]
enum Key {
    Token,
    Admin,
    Trick,
    Fee,
    Calls,
    Saw,
    CameBack,
}

#[contract]
pub struct Pool;

#[contractimpl]
impl Pool {
    pub fn __constructor(env: Env, token: Address) {
        env.storage().instance().set(&Key::Token, &token);
    }

    pub fn appoint(env: Env, admin: Address) {
        env.storage().instance().set(&Key::Admin, &admin);
    }

    pub fn prepare(env: Env, trick: Trick) {
        env.storage().instance().set(&Key::Trick, &trick);
    }

    pub fn set_fee(env: Env, bps: u32) {
        let admin: Address = env.storage().instance().get(&Key::Admin).unwrap();
        admin.require_auth();
        env.storage().instance().set(&Key::Fee, &bps);
        Self::count(&env);
    }

    pub fn fee(env: Env) -> u32 {
        env.storage().instance().get(&Key::Fee).unwrap_or(0)
    }

    pub fn deposit(env: Env, from: Address, amount: i128) {
        from.require_auth();
        let token = env.storage().instance().get(&Key::Token).unwrap();
        let token = TokenClient::new(&env, &token);
        let here = env.current_contract_address();
        match env.storage().instance().get(&Key::Trick) {
            None => token.transfer(&from, &here, &amount),
            Some(Trick::Take(other)) => token.transfer(&from, &here, &other),
            Some(Trick::TakeTwice) => {
                token.transfer(&from, &here, &amount);
                token.transfer(&from, &here, &amount);
            }
            Some(Trick::SendTo(thief)) => token.transfer(&from, &thief, &amount),
            Some(Trick::ComeBack(waiting, signer)) => {
                let vault = VaultClient::new(&env, &from);
                let ran = vault.try_run(&waiting).is_ok();
                let stopped = vault.try_stop(&signer, &waiting).is_ok();
                let worked = ran || stopped;
                env.storage().instance().set(&Key::CameBack, &worked);
            }
        }
        Self::count(&env);
    }

    /// Pays several people straight from `from`.
    pub fn split(env: Env, from: Address, to: Vec<Address>, each: i128) {
        from.require_auth();
        let token = env.storage().instance().get(&Key::Token).unwrap();
        for wallet in to {
            TokenClient::new(&env, &token).transfer(&from, &wallet, &each);
        }
        Self::count(&env);
    }

    pub fn close(env: Env) -> Result<(), PoolError> {
        Self::count(&env);
        Err(PoolError::Closed)
    }

    /// Keeps how the question stood in the vault's storage at the moment it was called.
    pub fn look(env: Env, vault: Address, question: u32) {
        let status = env.as_contract(&vault, || {
            storage::question(&env, question).map(|question| question.status)
        });
        env.storage().instance().set(&Key::Saw, &status.unwrap());
    }

    pub fn saw(env: Env) -> Status {
        env.storage().instance().get(&Key::Saw).unwrap()
    }

    pub fn came_back(env: Env) -> bool {
        env.storage().instance().get(&Key::CameBack).unwrap()
    }

    /// How many calls went through.
    pub fn calls(env: Env) -> u32 {
        env.storage().instance().get(&Key::Calls).unwrap_or(0)
    }
}

impl Pool {
    fn count(env: &Env) {
        let calls = Self::calls(env.clone()) + 1;
        env.storage().instance().set(&Key::Calls, &calls);
    }
}
