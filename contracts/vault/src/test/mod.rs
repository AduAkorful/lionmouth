//! Shared setup: a vault with three signers, a payee, a contract to call, and money in it.
use ed25519_dalek::{Signer as _, SigningKey};
use ml_dsa::{MlDsa65, Seed};
use soroban_sdk::testutils::{Address as _, EnvTestConfig, Ledger};
use soroban_sdk::token::{StellarAssetClient, TokenClient};
use soroban_sdk::{vec, Address, Bytes, BytesN, Env, String, Vec};

use self::pool::{Pool, PoolClient};
use crate::sentence::{self, Context};
use crate::{
    Action, Answer, Contract, Key, NewAsset, Payee, Payment, Rules, Settings, Signature, Signer,
    Vault, VaultClient,
};

mod asking;
mod calls;
mod changes;
mod hostile;
mod opening;
mod pool;
mod quantum;
mod random;
mod sealing;
mod sentences;
mod setup;
mod tally;
mod waiting;

const START: u64 = 1_800_000_000;
const DAY: u64 = 86_400;
/// Not the same as any other length of time in the vault, so a test can tell them apart.
const WAIT: u64 = 3 * DAY;
const USDC: i128 = 10_000_000;
const FUNDS: i128 = 100_000 * USDC;

struct Person {
    name: &'static str,
    wallet: Address,
    key: PrivateKey,
}

enum PrivateKey {
    Ed25519(std::boxed::Box<SigningKey>),
    Hybrid(
        std::boxed::Box<SigningKey>,
        std::boxed::Box<ml_dsa::SigningKey<MlDsa65>>,
    ),
}

impl PrivateKey {
    /// The key as the vault keeps it.
    fn public(&self, env: &Env) -> Key {
        match self {
            PrivateKey::Ed25519(key) => Key::Ed25519(quantum::ordinary(env, key)),
            PrivateKey::Hybrid(key, quantum_safe) => Key::Hybrid(
                quantum::ordinary(env, key),
                env.crypto()
                    .sha256(&quantum::shown(env, quantum_safe).into())
                    .into(),
            ),
        }
    }

    fn sign(&self, env: &Env, hash: &BytesN<32>) -> Signature {
        let hash = hash.to_array();
        let (PrivateKey::Ed25519(key) | PrivateKey::Hybrid(key, _)) = self;
        let ordinary = BytesN::from_array(env, &key.sign(&hash).to_bytes());
        match self {
            PrivateKey::Ed25519(_) => Signature::Ed25519(ordinary),
            PrivateKey::Hybrid(_, key) => {
                let signature = ml_dsa::Signer::sign(&**key, &hash).encode();
                let signature = BytesN::from_array(env, signature.as_slice().try_into().unwrap());
                Signature::Hybrid(ordinary, quantum::shown(env, key), signature)
            }
        }
    }
}

struct World {
    env: Env,
    vault: VaultClient<'static>,
    people: std::vec::Vec<Person>,
    token: TokenClient<'static>,
    acme: Address,
    pool: PoolClient<'static>,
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
        key: PrivateKey::Ed25519(std::boxed::Box::new(SigningKey::from_bytes(&[seed; 32]))),
    }
}

/// Someone who signs their sentences with a quantum-safe key as well.
fn quantum_person(env: &Env, name: &'static str, seed: u8) -> Person {
    let key = ml_dsa::SigningKey::from_seed(&Seed::from([seed; 32]));
    Person {
        name,
        wallet: Address::generate(env),
        key: PrivateKey::Hybrid(
            std::boxed::Box::new(SigningKey::from_bytes(&[seed; 32])),
            std::boxed::Box::new(key),
        ),
    }
}

fn signers(env: &Env, people: &[Person]) -> Vec<Signer> {
    let mut signers = Vec::new(env);
    for person in people {
        signers.push_back(Signer {
            name: String::from_str(env, person.name),
            wallet: person.wallet.clone(),
            key: person.key.public(env),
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
        let people = (1..)
            .zip(names)
            .map(|(seed, name)| person(&env, name, seed))
            .collect();
        Self::of(env, people, needed)
    }

    fn of(env: Env, people: std::vec::Vec<Person>, needed: u32) -> Self {
        let issuer = Address::generate(&env);
        let token = env.register_stellar_asset_contract_v2(issuer).address();
        let pool = PoolClient::new(&env, &env.register(Pool, (&token,)));
        let acme = Address::generate(&env);
        let vault = env.register(
            Vault,
            (
                String::from_str(&env, "Studio money"),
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
                vec![
                    &env,
                    Contract {
                        name: String::from_str(&env, "Pool"),
                        address: pool.address.clone(),
                    },
                    // The vault runs this token as well as holding it, as a team that issues one does.
                    Contract {
                        name: String::from_str(&env, "USDC Token"),
                        address: token.clone(),
                    },
                ],
            ),
        );
        StellarAssetClient::new(&env, &token).mint(&vault, &FUNDS);
        pool.appoint(&vault);
        World {
            vault: VaultClient::new(&env, &vault),
            token: TokenClient::new(&env, &token),
            people,
            acme,
            pool,
            env,
        }
    }

    /// The same signers and money, but nobody to pay and nothing to call.
    fn without_lists() -> Self {
        let world = Self::new();
        let env = &world.env;
        let Settings {
            name,
            signers,
            rules,
            ..
        } = world.vault.settings();
        let assets = vec![
            env,
            NewAsset {
                code: world.text("USDC"),
                token: world.token.address.clone(),
            },
        ];
        let (payees, contracts) = (Vec::<Payee>::new(env), Vec::<Contract>::new(env));
        let vault = env.register(Vault, (name, signers, rules, assets, payees, contracts));
        StellarAssetClient::new(env, &world.token.address).mint(&vault, &FUNDS);
        world.pool.appoint(&vault);
        World {
            vault: VaultClient::new(env, &vault),
            ..world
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

    /// The first moment a question may be settled with a sealed answer left out, or given up on.
    fn time_for_some(&self, question: u32) {
        let opens_at = self.vault.question(&question).opens_at;
        self.env.ledger().set_timestamp(opens_at + 600);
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
            assets: &self.vault.settings().assets,
        };
        sentence::hash(&self.env, &context, &answer.action, &answer.secret).unwrap()
    }

    fn sign(&self, who: usize, hash: &BytesN<32>) -> Signature {
        self.people[who].key.sign(&self.env, hash)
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
