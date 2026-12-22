//! The assets a vault holds, and paying them out.

use soroban_sdk::token::TokenClient;
use soroban_sdk::{Address, Env, String, Vec};

use crate::errors::Error;
use crate::sentence;
use crate::types::{Asset, NewAsset};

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

/// Sends money out. If the token refuses, the whole call fails and nothing is recorded, so it can
/// be tried again.
///
/// The token's own error is replaced, because its numbers could be mistaken for the vault's.
pub fn pay(env: &Env, asset: &Asset, wallet: &Address, amount: i128) -> Result<(), Error> {
    let token = TokenClient::new(env, &asset.token);
    match token.try_transfer(&env.current_contract_address(), wallet, &amount) {
        Ok(Ok(())) => Ok(()),
        _ => Err(Error::PaymentFailed),
    }
}
