use ed25519_dalek::{Signature, Verifier, VerifyingKey};
use proptest::prelude::*;
use serde::Deserialize;
use soroban_sdk::{Address, BytesN, Env, String};

use super::quiet_env;
use crate::sentence::{hash, is_code, is_name, lower, write, Context};
use crate::{Action, Payment};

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
        };
        let action = Action::Pay(Payment {
            payee: text(&example.payee),
            asset: text(&example.asset),
            amount: example.amount.parse().unwrap(),
        });
        let secret = BytesN::from_array(&env, &hex(&example.secret));

        let written = write(&env, &context, &action, example.decimals, &secret);
        let written: std::vec::Vec<u8> = written.iter().collect();
        assert_eq!(std::str::from_utf8(&written).unwrap(), example.sentence);

        let hash = hash(&env, &context, &action, example.decimals, &secret).to_array();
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
    };
    let action = Action::Pay(Payment {
        payee: text(&fields.2),
        asset: text(&fields.3),
        amount: fields.4,
    });
    let secret = BytesN::from_array(env, &fields.6);
    let bytes: std::vec::Vec<u8> = write(env, &context, &action, decimals, &secret)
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
