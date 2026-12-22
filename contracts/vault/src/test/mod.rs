//! Shared setup: a vault with three signers, a payee, and money in it.
use ed25519_dalek::{Signer as _, SigningKey};
use soroban_sdk::testutils::{Address as _, EnvTestConfig, Ledger};
use soroban_sdk::token::{StellarAssetClient, TokenClient};
use soroban_sdk::{vec, Address, Bytes, BytesN, Env, String, Vec};

use crate::sentence::{self, Context};
use crate::{Action, Answer, NewAsset, Payee, Payment, Rules, Signer, Vault, VaultClient};

mod asking;
mod opening;
mod random;
mod sealing;
mod sentences;
mod setup;
mod tally;

const START: u64 = 1_800_000_000;
const WAIT: u64 = 86_400;
const USDC: i128 = 10_000_000;
const FUNDS: i128 = 100_000 * USDC;

struct Person {
    name: &'static str,
    wallet: Address,
    key: SigningKey,
}

struct World {
    env: Env,
    vault: VaultClient<'static>,
    people: std::vec::Vec<Person>,
    token: TokenClient<'static>,
    acme: Address,
}

fn quiet_env() -> Env {
    let env = Env::new_with_config(EnvTestConfig {
        capture_snapshot_at_drop: false,
    });
    env.mock_all_auths();
    env.ledger().set_timestamp(START);
    env.cost_estimate().budget().reset_unlimited();
    env
}

fn person(env: &Env, name: &'static str, seed: u8) -> Person {
    Person {
        name,
        wallet: Address::generate(env),
        key: SigningKey::from_bytes(&[seed; 32]),
    }
}

fn signers(env: &Env, people: &[Person]) -> Vec<Signer> {
    let mut signers = Vec::new(env);
    for person in people {
        signers.push_back(Signer {
            name: String::from_str(env, person.name),
            wallet: person.wallet.clone(),
            key: BytesN::from_array(env, &person.key.verifying_key().to_bytes()),
        });
    }
    signers
}

impl World {
    /// Two of three signers are needed.
    fn new() -> Self {
        Self::with(&["Ama", "Kofi", "Esi"], 2)
    }

    fn with(names: &[&'static str], needed: u32) -> Self {
        let env = quiet_env();
        let issuer = Address::generate(&env);
        let token = env.register_stellar_asset_contract_v2(issuer).address();
        let people: std::vec::Vec<Person> = (1..)
            .zip(names)
            .map(|(seed, name)| person(&env, name, seed))
            .collect();
        let acme = Address::generate(&env);
        let vault = env.register(
            Vault,
            (
                signers(&env, &people),
                Rules { needed, wait: WAIT },
                vec![
                    &env,
                    NewAsset {
                        code: String::from_str(&env, "USDC"),
                        token: token.clone(),
                    },
                ],
                vec![
                    &env,
                    Payee {
                        name: String::from_str(&env, "Acme"),
                        wallet: acme.clone(),
                    },
                    Payee {
                        name: String::from_str(&env, "Osu Landlord"),
                        wallet: Address::generate(&env),
                    },
                ],
            ),
        );
        StellarAssetClient::new(&env, &token).mint(&vault, &FUNDS);
        World {
            vault: VaultClient::new(&env, &vault),
            token: TokenClient::new(&env, &token),
            people,
            acme,
            env,
        }
    }

    fn text(&self, text: &str) -> String {
        String::from_str(&self.env, text)
    }

    fn now(&self) -> u64 {
        self.env.ledger().timestamp()
    }

    /// Asks about "Invoice 1042", opening in ten minutes.
    fn ask(&self) -> u32 {
        self.vault.ask(
            &self.people[0].wallet,
            &self.text("Invoice 1042"),
            &(self.now() + 600),
        )
    }

    fn open_time(&self, question: u32) {
        let opens_at = self.vault.question(&question).opens_at;
        self.env.ledger().set_timestamp(opens_at);
    }

    fn pay(&self, payee: &str, amount: i128) -> Action {
        Action::Pay(Payment {
            payee: self.text(payee),
            asset: self.text("USDC"),
            amount,
        })
    }

    /// The answer a person signs, before sealing it.
    fn answer(&self, who: usize, action: &Action) -> Answer {
        Answer {
            signer: self.people[who].wallet.clone(),
            action: action.clone(),
            secret: BytesN::from_array(&self.env, &[u8::try_from(who).unwrap() + 100; 16]),
        }
    }

    fn hash(&self, question: u32, who: usize, answer: &Answer) -> BytesN<32> {
        let context = Context {
            label: &self.vault.question(&question).label,
            signer: &self.text(self.people[who].name),
            question,
            vault: &self.vault.address,
        };
        sentence::hash(&self.env, &context, &answer.action, 7, &answer.secret)
    }

    fn sign(&self, who: usize, hash: &BytesN<32>) -> BytesN<64> {
        let signature = self.people[who].key.sign(&hash.to_array());
        BytesN::from_array(&self.env, &signature.to_bytes())
    }

    fn locked(&self) -> Bytes {
        Bytes::from_slice(&self.env, b"unreadable until the question opens")
    }

    /// Signs and seals an answer, and returns it for opening later.
    fn seal(&self, question: u32, who: usize, action: &Action) -> Answer {
        let answer = self.answer(who, action);
        let hash = self.hash(question, who, &answer);
        self.vault.seal(
            &question,
            &answer.signer,
            &hash,
            &self.sign(who, &hash),
            &self.locked(),
        );
        answer
    }

    fn all(&self, answers: &[&Answer]) -> Vec<Answer> {
        let mut all = Vec::new(&self.env);
        for answer in answers {
            all.push_back((*answer).clone());
        }
        all
    }

    fn assert_nothing_moved(&self) {
        assert_eq!(self.token.balance(&self.vault.address), FUNDS);
    }
}
