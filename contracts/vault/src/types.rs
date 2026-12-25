use soroban_sdk::{contracttype, Address, Bytes, BytesN, String, Symbol, Vec};

/// What a signer's sentences are checked with. It is given separately from their wallet, because an
/// account's own key can be switched off, so it can't be assumed from the address.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Key {
    /// The kind of key Stellar's accounts have.
    Ed25519(BytesN<32>),
    /// The same, and a quantum-safe key, which is ML-DSA-65. Both have to sign, so an answer stays
    /// safe if either kind is ever broken. The second is long, so the vault keeps its SHA-256, and
    /// the signer shows the key itself each time they sign.
    Hybrid(BytesN<32>, BytesN<32>),
}

/// A signature of the same kind as the signer's key.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Signature {
    Ed25519(BytesN<64>),
    /// The ordinary signature, the quantum-safe key itself, and its signature.
    Hybrid(BytesN<64>, BytesN<1952>, BytesN<3309>),
}

/// One of the people who control the vault.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Signer {
    pub name: String,
    /// Asks questions and stops decisions with this wallet's authorisation.
    pub wallet: Address,
    pub key: Key,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Rules {
    /// How many answers must match before the vault does anything.
    pub needed: u32,
    /// How long, in seconds, a decision waits when something about it is unusual. A change to the
    /// vault itself always waits.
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
    /// What the signers call this vault, such as "Studio money".
    pub name: String,
    pub signers: Vec<Signer>,
    pub rules: Rules,
    pub assets: Vec<Asset>,
    /// The only contracts the vault can call.
    pub contracts: Vec<Contract>,
}

/// A contract the vault can call.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Contract {
    pub name: String,
    pub address: Address,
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

/// A call to a contract on the vault's list.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Call {
    /// The contract's name in the vault's list.
    pub contract: String,
    pub function: Symbol,
    /// What the contract calls its arguments, for the sentence. The vault can't check them.
    pub names: Vec<Symbol>,
    /// The list of arguments in Stellar's own format, so what is signed is exactly what is sent.
    pub args: Bytes,
    /// The only money that may leave the vault during the call. Each goes to a contract on the list
    /// or to a payee in the book.
    pub money: Vec<Payment>,
}

/// A change to the vault itself. The name of a payee, a contract or a signer is as the vault has it.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Change {
    AddPayee(Payee),
    RemovePayee(String),
    AddContract(Contract),
    RemoveContract(String),
    /// Someone new, and how many answers must match from then on.
    AddSigner(Signer, u32),
    /// The signer who leaves, and how many answers must match from then on.
    RemoveSigner(String, u32),
    /// Puts someone else, or the same person with another wallet or key, in this signer's place.
    ReplaceSigner(String, Signer),
}

/// What a signer wants the vault to do.
// A type that crosses into Stellar can't put its larger parts elsewhere.
#[allow(clippy::large_enum_variant)]
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Action {
    Pay(Payment),
    Call(Call),
    Change(Change),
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
    /// Enough answers matched, but something was unusual. Holds the time the wait ends. From then
    /// on anyone can run it, and until someone does, any signer can still stop it.
    Waiting(Action, u64),
    /// It was paid, or the call or the change was made.
    Done(Action),
    /// Too few answers matched. Nothing moved.
    NoMatch,
    /// A signer stopped it while it waited. Holds what was stopped, and who did. Nothing moved.
    Stopped(Action, Address),
    /// A signer gave up on it before anything was decided. Holds who did. Nothing moved.
    Abandoned(Address),
    /// The signers changed before it was settled, so it is over. Nothing moved.
    CalledOff,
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
