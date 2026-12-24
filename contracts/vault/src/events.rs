use soroban_sdk::{contractevent, Address, BytesN, Env, String, Symbol};

use crate::types::{Action, Change, Status};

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
pub struct Called {
    #[topic]
    pub question: u32,
    pub contract: String,
    pub function: Symbol,
}

/// The vault's payees, contracts or signers are different from now on.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Changed {
    #[topic]
    pub question: u32,
    pub change: Change,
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

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Stopped {
    #[topic]
    pub question: u32,
    #[topic]
    pub signer: Address,
}

/// Announces how a question now stands. Each change of status has its own event.
pub fn announce(env: &Env, question: u32, status: &Status) {
    match status {
        // Asking announces itself, with the label and the opening time. A change of signers
        // speaks for everything it called off.
        Status::Asked | Status::CalledOff => {}
        Status::Done(Action::Pay(payment)) => Paid {
            question,
            payee: payment.payee.clone(),
            asset: payment.asset.clone(),
            amount: payment.amount,
        }
        .publish(env),
        Status::Done(Action::Call(call)) => Called {
            question,
            contract: call.contract.clone(),
            function: call.function.clone(),
        }
        .publish(env),
        Status::Done(Action::Change(change)) => Changed {
            question,
            change: change.clone(),
        }
        .publish(env),
        Status::Waiting(_, until) => Waiting {
            question,
            until: *until,
        }
        .publish(env),
        Status::NoMatch => NoMatch { question }.publish(env),
        Status::Stopped(_, signer) | Status::Abandoned(signer) => Stopped {
            question,
            signer: signer.clone(),
        }
        .publish(env),
    }
}
