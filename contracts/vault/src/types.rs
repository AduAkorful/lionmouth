use soroban_sdk::{contracttype, Address, Bytes, BytesN, String, Vec};

/// One of the people who control the vault.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Signer {
    pub name: String,
    /// Asks questions with this wallet's authorisation.
    pub wallet: Address,
    /// Checks the sentences they sign. Given separately because an account's own key can be
    /// switched off, so it can't be assumed from the address.
    pub key: BytesN<32>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Rules {
    /// How many answers must match before money moves.
    pub needed: u32,
    /// How long, in seconds, a decision waits when something about it is unusual.
    pub wait: u64,
}

/// An asset as it is given when the vault is created.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct NewAsset {
    pub code: String,
    pub token: Address,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Asset {
    pub code: String,
    pub token: Address,
    /// Read from the token itself, never typed in.
    pub decimals: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Settings {
    pub signers: Vec<Signer>,
    pub rules: Rules,
    pub assets: Vec<Asset>,
}

/// Someone the vault can pay.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Payee {
    pub name: String,
    pub wallet: Address,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Payment {
    pub payee: String,
    pub asset: String,
    /// In the token's smallest unit.
    pub amount: i128,
}

/// What a signer wants the vault to do.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Action {
    Pay(Payment),
}

/// A signer's answer once it is opened.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Answer {
    pub signer: Address,
    pub action: Action,
    /// Random, so nobody can work out a sealed answer by guessing.
    pub secret: BytesN<16>,
}

/// A signer's answer before it is opened.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Seal {
    /// SHA-256 of the sentence the signer signed, prefixed as SEP-53 requires.
    pub hash: BytesN<32>,
    /// The answer, encrypted until the question opens. The vault stores it and never reads it.
    pub locked: Bytes,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Status {
    /// Taking answers, or waiting for them to be opened.
    Asked,
    /// Enough answers matched, but something was unusual. Holds the time the wait ends.
    Waiting(Action, u64),
    Paid(Payment),
    /// Too few answers matched. Nothing moved.
    NoMatch,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Question {
    pub id: u32,
    /// What the question is about, such as "Invoice 1042". Never a payee or an amount.
    pub label: String,
    pub asked_by: Address,
    /// When the answers open, in seconds since 1970.
    pub opens_at: u64,
    pub status: Status,
    /// The answers opened so far, kept as the record of who said what.
    pub answers: Vec<Answer>,
}
