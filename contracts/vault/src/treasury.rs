//! The assets a vault holds, and paying them out.

use soroban_sdk::token::TokenClient;
use soroban_sdk::{Address, Env, String, Vec};

use crate::book;
use crate::errors::Error;
use crate::sentence;
use crate::types::{Asset, NewAsset, Payment, Settings};

const MAX_DECIMALS: u32 = 18;

/// Reads each asset's decimals from the token itself, so nobody can get them wrong.
pub fn read_assets(env: &Env, new: &Vec<NewAsset>) -> Result<Vec<Asset>, Error> {
    let mut assets: Vec<Asset> = Vec::new(env);
    for NewAsset { code, token } in new.iter() {
        if !sentence::is_code(&code) {
            return Err(Error::TextNotAllowed);
        }
        if assets.iter().any(|a| a.code == code || a.token == token) {
            return Err(Error::Duplicate);
        }
        let decimals = TokenClient::new(env, &token).decimals();
        if decimals > MAX_DECIMALS {
            return Err(Error::AssetNotSupported);
        }
        assets.push_back(Asset {
            code,
            token,
            decimals,
        });
    }
    if assets.is_empty() {
        return Err(Error::AssetNotSupported);
    }
    Ok(assets)
}

pub fn asset(assets: &Vec<Asset>, code: &String) -> Result<Asset, Error> {
    assets
        .iter()
        .find(|asset| asset.code == *code)
        .ok_or(Error::UnknownAsset)
}

/// Whether a token is one of the vault's assets.
pub fn holds(assets: &Vec<Asset>, token: &Address) -> bool {
    assets.iter().any(|asset| asset.token == *token)
}

/// Makes sure a payment is of something the vault holds. Who gets it is checked by the caller.
pub fn check(settings: &Settings, payment: &Payment) -> Result<(), Error> {
    if payment.amount <= 0 {
        return Err(Error::WrongAmount);
    }
    asset(&settings.assets, &payment.asset)?;
    Ok(())
}

/// Sends money out. If the token refuses, the whole call fails and nothing is recorded, so it can
/// be tried again.
///
/// The token's own error is replaced, because its numbers could be mistaken for the vault's.
pub fn pay(env: &Env, settings: &Settings, payment: &Payment) -> Result<(), Error> {
    let asset = asset(&settings.assets, &payment.asset)?;
    let payee = book::payee(env, &payment.payee)?;
    let token = TokenClient::new(env, &asset.token);
    let vault = env.current_contract_address();
    match token.try_transfer(&vault, &payee.wallet, &payment.amount) {
        Ok(Ok(())) => Ok(()),
        _ => Err(Error::PaymentFailed),
    }
}
