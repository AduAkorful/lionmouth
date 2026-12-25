use ed25519_dalek::{Signature, Verifier, VerifyingKey};
use proptest::prelude::*;
use serde::Deserialize;
use soroban_sdk::testutils::Address as _;
use soroban_sdk::{Address, Bytes, BytesN, Env, String, Symbol, Vec};

use super::quiet_env;
use crate::sentence::{hash, is_code, is_name, lower, write, Context};
use crate::{Action, Asset, Call, Change, Contract, Key, Payee, Payment, Signer};

/// Example sentences that the TypeScript library is tested against too.
#[derive(Deserialize)]
struct Examples {
    vault: std::string::String,
    cases: std::vec::Vec<Example>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Example {
    sentence: std::string::String,
    label: std::string::String,
    signer: std::string::String,
    question: u32,
    payee: std::string::String,
    asset: std::string::String,
    amount: std::string::String,
    decimals: u32,
    secret: std::string::String,
    hash: std::string::String,
    public_key: std::string::String,
    signature: std::string::String,
}

/// Only the decimals matter for a sentence.
fn assets(env: &Env, assets: &[(&str, u32)]) -> Vec<Asset> {
    let mut all = Vec::new(env);
    for (code, decimals) in assets {
        all.push_back(Asset {
            code: String::from_str(env, code),
            token: Address::generate(env),
            decimals: *decimals,
        });
    }
    all
}

/// Example calls that the TypeScript library is tested against too.
#[derive(Deserialize)]
struct Calls {
    vault: std::string::String,
    assets: std::vec::Vec<ExampleAsset>,
    cases: std::vec::Vec<ExampleCall>,
    refused: std::vec::Vec<Refused>,
    quantum: Quantum,
}

#[derive(Deserialize)]
struct ExampleAsset {
    code: std::string::String,
    decimals: u32,
}

#[derive(Deserialize)]
struct ExampleCall {
    sentence: std::string::String,
    label: std::string::String,
    signer: std::string::String,
    question: u32,
    contract: std::string::String,
    function: std::string::String,
    names: std::vec::Vec<std::string::String>,
    args: std::string::String,
    money: std::vec::Vec<ExampleMoney>,
    secret: std::string::String,
    hash: std::string::String,
}

#[derive(Deserialize)]
struct ExampleMoney {
    payee: std::string::String,
    asset: std::string::String,
    amount: std::string::String,
}

#[derive(Deserialize)]
struct Refused {
    why: std::string::String,
    names: std::vec::Vec<std::string::String>,
    args: std::string::String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Quantum {
    public_key: std::string::String,
    fingerprint: std::string::String,
    signature: std::string::String,
}

fn calls() -> Calls {
    serde_json::from_str(include_str!("../../../../tests/vectors/calls.json")).unwrap()
}

fn symbols(env: &Env, names: &[std::string::String]) -> Vec<Symbol> {
    let mut all = Vec::new(env);
    for name in names {
        all.push_back(Symbol::new(env, name));
    }
    all
}

fn bytes(env: &Env, text: &str) -> Bytes {
    let mut bytes = Bytes::new(env);
    for at in (0..text.len()).step_by(2) {
        bytes.push_back(u8::from_str_radix(&text[at..at + 2], 16).unwrap());
    }
    bytes
}

#[test]
fn writes_calls_as_the_app_does() {
    let env = quiet_env();
    let calls = calls();
    let known: std::vec::Vec<_> = calls
        .assets
        .iter()
        .map(|asset| (asset.code.as_str(), asset.decimals))
        .collect();
    let known = assets(&env, &known);
    assert!(calls.cases.len() > 50);
    let text = |text: &str| String::from_str(&env, text);
    for example in &calls.cases {
        let context = Context {
            label: &text(&example.label),
            signer: &text(&example.signer),
            question: example.question,
            vault: &Address::from_str(&env, &calls.vault),
            assets: &known,
        };
        let mut money = Vec::new(&env);
        for payment in &example.money {
            money.push_back(Payment {
                payee: text(&payment.payee),
                asset: text(&payment.asset),
                amount: payment.amount.parse().unwrap(),
            });
        }
        let action = Action::Call(Call {
            contract: text(&example.contract),
            function: Symbol::new(&env, &example.function),
            names: symbols(&env, &example.names),
            args: bytes(&env, &example.args),
            money,
        });
        let secret = BytesN::from_array(&env, &hex(&example.secret));
        let written = write(&env, &context, &action, &secret).expect(&example.sentence);
        let written: std::vec::Vec<u8> = written.iter().collect();
        assert_eq!(std::str::from_utf8(&written).unwrap(), example.sentence);
        let hash = hash(&env, &context, &action, &secret).unwrap();
        assert_eq!(hash.to_array(), hex(&example.hash));
    }
}

#[test]
fn refuses_calls_it_cannot_say_in_full() {
    let env = quiet_env();
    for refused in calls().refused {
        let context = Context {
            label: &String::from_str(&env, "Test"),
            signer: &String::from_str(&env, "Ama"),
            question: 1,
            vault: &Address::from_str(&env, VAULT),
            assets: &Vec::new(&env),
        };
        let action = Action::Call(Call {
            contract: String::from_str(&env, "Test"),
            function: Symbol::new(&env, "test"),
            names: symbols(&env, &refused.names),
            args: bytes(&env, &refused.args),
            money: Vec::new(&env),
        });
        let secret = BytesN::from_array(&env, &[7; 16]);
        let written = write(&env, &context, &action, &secret);
        assert!(written.is_none(), "{}", refused.why);
    }
}

/// Example changes that the TypeScript library is tested against too.
#[derive(Deserialize)]
struct Changes {
    vault: std::string::String,
    cases: std::vec::Vec<ExampleChange>,
}

#[derive(Deserialize)]
struct ExampleChange {
    sentence: std::string::String,
    label: std::string::String,
    signer: std::string::String,
    question: u32,
    change: Changed,
    secret: std::string::String,
    hash: std::string::String,
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
enum Changed {
    AddPayee {
        name: std::string::String,
        address: std::string::String,
    },
    RemovePayee {
        name: std::string::String,
    },
    AddContract {
        name: std::string::String,
        address: std::string::String,
    },
    RemoveContract {
        name: std::string::String,
    },
    AddSigner {
        signer: ExampleSigner,
        needed: u32,
    },
    RemoveSigner {
        name: std::string::String,
        needed: u32,
    },
    ReplaceSigner {
        name: std::string::String,
        signer: ExampleSigner,
    },
}

#[derive(Deserialize)]
struct ExampleSigner {
    name: std::string::String,
    wallet: std::string::String,
    key: ExampleKey,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ExampleKey {
    ordinary: std::string::String,
    quantum_safe: Option<std::string::String>,
}

impl Changed {
    fn read(&self, env: &Env) -> Change {
        let text = |text: &str| String::from_str(env, text);
        let address = |address: &str| Address::from_str(env, address);
        let signer = |signer: &ExampleSigner| {
            let key = |key: &str| BytesN::from_array(env, &hex(key));
            let ordinary = key(&signer.key.ordinary);
            Signer {
                name: text(&signer.name),
                wallet: address(&signer.wallet),
                key: match &signer.key.quantum_safe {
                    Some(quantum_safe) => Key::Hybrid(ordinary, key(quantum_safe)),
                    None => Key::Ed25519(ordinary),
                },
            }
        };
        match self {
            Changed::AddPayee { name, address: at } => Change::AddPayee(Payee {
                name: text(name),
                wallet: address(at),
            }),
            Changed::RemovePayee { name } => Change::RemovePayee(text(name)),
            Changed::AddContract { name, address: at } => Change::AddContract(Contract {
                name: text(name),
                address: address(at),
            }),
            Changed::RemoveContract { name } => Change::RemoveContract(text(name)),
            Changed::AddSigner {
                signer: new,
                needed,
            } => Change::AddSigner(signer(new), *needed),
            Changed::RemoveSigner { name, needed } => Change::RemoveSigner(text(name), *needed),
            Changed::ReplaceSigner { name, signer: new } => {
                Change::ReplaceSigner(text(name), signer(new))
            }
        }
    }
}

#[test]
fn writes_changes_as_the_app_does() {
    let env = quiet_env();
    let changes: Changes =
        serde_json::from_str(include_str!("../../../../tests/vectors/changes.json")).unwrap();
    assert!(changes.cases.len() > 10);
    for example in &changes.cases {
        let context = Context {
            label: &String::from_str(&env, &example.label),
            signer: &String::from_str(&env, &example.signer),
            question: example.question,
            vault: &Address::from_str(&env, &changes.vault),
            assets: &Vec::new(&env),
        };
        let action = Action::Change(example.change.read(&env));
        let secret = BytesN::from_array(&env, &hex(&example.secret));
        let written = write(&env, &context, &action, &secret).unwrap();
        let written: std::vec::Vec<u8> = written.iter().collect();
        assert_eq!(std::str::from_utf8(&written).unwrap(), example.sentence);
        let hash = hash(&env, &context, &action, &secret).unwrap();
        assert_eq!(hash.to_array(), hex(&example.hash));
    }
}

/// The app signs with another library than these tests do.
#[test]
fn a_quantum_safe_signature_from_the_app_is_genuine() {
    let env = quiet_env();
    let calls = calls();
    let Quantum {
        public_key,
        fingerprint,
        signature,
    } = calls.quantum;
    let key = BytesN::<1952>::from_array(&env, &hex(&public_key));
    let kept = env.crypto().sha256(&key.clone().into()).to_array();
    assert_eq!(kept, hex(&fingerprint));
    let message = Bytes::from_array(&env, &hex::<32>(&calls.cases[0].hash));
    let signature = BytesN::<3309>::from_array(&env, &hex(&signature));
    // It panics if the signature isn't genuine.
    env.crypto()
        .ml_dsa_65_verify(&key, &message, &signature, &Bytes::new(&env));
}

fn hex<const N: usize>(text: &str) -> [u8; N] {
    core::array::from_fn(|i| u8::from_str_radix(&text[2 * i..2 * i + 2], 16).unwrap())
}

#[test]
fn matches_the_sentences_stellars_own_library_signed() {
    let env = quiet_env();
    let examples: Examples =
        serde_json::from_str(include_str!("../../../../tests/vectors/sentences.json")).unwrap();
    assert!(!examples.cases.is_empty());
    for example in examples.cases {
        let text = |text: &str| String::from_str(&env, text);
        let context = Context {
            label: &text(&example.label),
            signer: &text(&example.signer),
            question: example.question,
            vault: &Address::from_str(&env, &examples.vault),
            assets: &assets(&env, &[(&example.asset, example.decimals)]),
        };
        let action = Action::Pay(Payment {
            payee: text(&example.payee),
            asset: text(&example.asset),
            amount: example.amount.parse().unwrap(),
        });
        let secret = BytesN::from_array(&env, &hex(&example.secret));

        let written = write(&env, &context, &action, &secret).unwrap();
        let written: std::vec::Vec<u8> = written.iter().collect();
        assert_eq!(std::str::from_utf8(&written).unwrap(), example.sentence);

        let hash = hash(&env, &context, &action, &secret).unwrap().to_array();
        assert_eq!(hash, hex(&example.hash));
        let key = VerifyingKey::from_bytes(&hex(&example.public_key)).unwrap();
        let signature = Signature::from_bytes(&hex(&example.signature));
        assert!(key.verify(&hash, &signature).is_ok());
    }
}

#[test]
fn names_are_plain_and_neat() {
    let env = Env::default();
    let ok = |name: &str| is_name(&String::from_str(&env, name));
    for good in [
        "A",
        "Acme",
        "Acme Ltd",
        "Smith & Sons 24",
        "O'Brien",
        "June/July #7",
        "a_b-c",
    ] {
        assert!(ok(good), "{good:?}");
    }
    assert!(ok(&"x".repeat(32)));
    assert!(!ok(&"x".repeat(33)));
    for bad in [
        "", " ", " A", "A ", "A  B", "A.", "A,B", "A:B", "A\tB", "A\0", "Acmé", "А",
    ] {
        assert!(!ok(bad), "{bad:?}");
    }
}

#[test]
fn codes_are_letters_and_digits() {
    let env = Env::default();
    let ok = |code: &str| is_code(&String::from_str(&env, code));
    assert!(ok("USDC") && ok("TWELVECHARS1"));
    assert!(!ok("") && !ok("THIRTEENCHARS") && !ok("US DC") && !ok("US.C"));
}

#[test]
fn lower_case_only_touches_letters() {
    let env = Env::default();
    let name = String::from_str(&env, "Smith & SONS 24");
    assert_eq!(
        lower(&env, &name),
        String::from_str(&env, "smith & sons 24")
    );
}

const VAULT: &str = "CAAXJETKPYAATU4HVVQUTE2FFBULNFGZNEOC3MS635U5K3GZLAY2HI4M";

type Fields = (
    std::string::String,
    std::string::String,
    std::string::String,
    std::string::String,
    i128,
    u32,
    [u8; 16],
);

fn name() -> impl Strategy<Value = std::string::String> {
    "[A-Za-z0-9_'&/#-]{1,9}( [A-Za-z0-9_'&/#-]{1,9}){0,2}"
}

fn fields() -> impl Strategy<Value = Fields> {
    (
        name(),
        name(),
        name(),
        "[A-Za-z0-9]{1,12}",
        1..=i128::MAX,
        any::<u32>(),
        any::<[u8; 16]>(),
    )
}

fn say(env: &Env, fields: &Fields, decimals: u32) -> std::string::String {
    let text = |text: &str| String::from_str(env, text);
    let context = Context {
        label: &text(&fields.0),
        signer: &text(&fields.1),
        question: fields.5,
        vault: &Address::from_str(env, VAULT),
        assets: &assets(env, &[(&fields.3, decimals)]),
    };
    let action = Action::Pay(Payment {
        payee: text(&fields.2),
        asset: text(&fields.3),
        amount: fields.4,
    });
    let secret = BytesN::from_array(env, &fields.6);
    let bytes: std::vec::Vec<u8> = write(env, &context, &action, &secret)
        .unwrap()
        .iter()
        .collect();
    std::string::String::from_utf8(bytes).unwrap()
}

/// Reads a sentence back the way a careful person would.
fn understand(sentence: &str, decimals: u32) -> Option<Fields> {
    let (label, rest) = sentence.split_once(": pay ")?;
    let (payment, rest) = rest.split_once(". Signer ")?;
    let (payment, asset) = payment.rsplit_once(' ')?;
    let (payee, amount) = payment.rsplit_once(' ')?;
    let (signer, rest) = rest.split_once(", question ")?;
    let (question, rest) = rest.split_once(", vault ")?;
    let (_, secret) = rest.split_once(", secret ")?;
    let amount = amount.replace(',', "");
    let (whole, fraction) = amount.split_once('.').unwrap_or((&amount, ""));
    let units = std::format!("{whole}{fraction:0<width$}", width = decimals as usize);
    Some((
        label.into(),
        signer.into(),
        payee.into(),
        asset.into(),
        units.parse().ok()?,
        question.parse().ok()?,
        hex(secret),
    ))
}

proptest! {
    #![proptest_config(ProptestConfig { cases: 2_000, failure_persistence: None, ..ProptestConfig::default() })]

    /// If every sentence can be read back exactly, no two answers can share one.
    #[test]
    fn a_sentence_has_only_one_meaning(fields in fields(), decimals in 0_u32..=18) {
        let env = quiet_env();
        let sentence = say(&env, &fields, decimals);
        prop_assert!(sentence.is_ascii() && !sentence.contains('\n'));
        prop_assert_eq!(understand(&sentence, decimals), Some(fields));
    }
}
