use soroban_sdk::{contractevent, Address, BytesN, String};

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Asked {
    #[topic]
    pub question: u32,
    pub signer: Address,
    pub label: String,
    pub opens_at: u64,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Sealed {
    #[topic]
    pub question: u32,
    #[topic]
    pub signer: Address,
    pub hash: BytesN<32>,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Paid {
    #[topic]
    pub question: u32,
    pub payee: String,
    pub asset: String,
    pub amount: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Waiting {
    #[topic]
    pub question: u32,
    pub until: u64,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct NoMatch {
    #[topic]
    pub question: u32,
}
