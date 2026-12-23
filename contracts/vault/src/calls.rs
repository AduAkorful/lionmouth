//! Calls to the contracts on the vault's list.

use soroban_sdk::auth::{ContractContext, InvokerContractAuthEntry, SubContractInvocation};
use soroban_sdk::token::TokenClient;
use soroban_sdk::xdr::FromXdr;
use soroban_sdk::{symbol_short, Address, Env, IntoVal, Symbol, Val, Vec};

use crate::book;
use crate::errors::Error;
use crate::treasury;
use crate::types::{Call, Settings};

/// What every token has for taking a holder's money, or for letting someone take it later.
const SPENDING: [&str; 5] = ["approve", "burn", "burn_from", "transfer", "transfer_from"];

/// Makes sure a call is one the vault could make. Whether the contract accepts it only shows when it
/// is made.
pub fn check(env: &Env, settings: &Settings, call: &Call) -> Result<(), Error> {
    let target = book::contract(&settings.contracts, &call.contract)?.address;
    let spends = |name: &&str| call.function == Symbol::new(env, name);
    if treasury::holds(&settings.assets, &target) && SPENDING.iter().any(spends) {
        return Err(Error::UsePayment);
    }
    for payment in call.money.iter() {
        treasury::check(settings, &payment)?;
        book::recipient(env, settings, &payment.payee)?;
    }
    Ok(())
}

/// Makes a call. If the contract refuses, the whole transaction fails and nothing is recorded, so it
/// can be tried again.
///
/// INVARIANT: only the money named in the call can leave. Stellar refuses any transfer from the vault
/// that isn't in `allowed`, however deep inside the call it is asked for. The one exception is a
/// token that the vault calls itself, so there the balance is compared as well.
pub fn make(env: &Env, settings: &Settings, call: &Call) -> Result<(), Error> {
    let target = book::contract(&settings.contracts, &call.contract)?.address;
    let vault = env.current_contract_address();
    let mut allowed = Vec::new(env);
    let mut least = balance(env, settings, &target);
    for payment in call.money.iter() {
        let token = treasury::asset(&settings.assets, &payment.asset)?.token;
        let to = book::recipient(env, settings, &payment.payee)?;
        if token == target {
            least = least.saturating_sub(payment.amount);
        }
        allowed.push_back(InvokerContractAuthEntry::Contract(SubContractInvocation {
            context: ContractContext {
                contract: token,
                fn_name: symbol_short!("transfer"),
                args: (vault.clone(), to, payment.amount).into_val(env),
            },
            sub_invocations: Vec::new(env),
        }));
    }
    let args = Vec::<Val>::from_xdr(env, &call.args).map_err(|_| Error::CallFailed)?;
    env.authorize_as_current_contract(allowed);
    // The contract's own error is replaced, because its numbers could be mistaken for the vault's.
    let made = env.try_invoke_contract::<Val, soroban_sdk::Error>(&target, &call.function, args);
    if !matches!(made, Ok(Ok(_))) || balance(env, settings, &target) < least {
        return Err(Error::CallFailed);
    }
    Ok(())
}

/// How much the vault holds of a token, or nothing if it isn't one of the vault's assets.
fn balance(env: &Env, settings: &Settings, token: &Address) -> i128 {
    if treasury::holds(&settings.assets, token) {
        TokenClient::new(env, token).balance(&env.current_contract_address())
    } else {
        0
    }
}
