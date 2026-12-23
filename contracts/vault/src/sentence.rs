//! Writes the exact words a signer's wallet showed them, so the vault can check a signature against
//! what it is about to do. It touches no storage and no clock.
//!
//! ```text
//! Invoice 1042: pay Acme 5,000 USDC. Signer Ama, question 17, vault CA3W..., secret ace0...
//! Lower fees: on Pool, call set_fee with bps 200. Money out: none. Signer Ama, question 18,
//! vault CA3W..., code 91bc...
//! ```
//!
//! INVARIANT: two different answers never read as the same sentence. That is why names and labels
//! can't contain a colon, comma or full stop, and why each amount can be written in only one way. The
//! values of a call can read the same and still differ in kind, so a call ends in a code instead of
//! the secret: the start of the SHA-256 of the secret and the exact values.

use soroban_sdk::xdr::ToXdr;
use soroban_sdk::{Address, Bytes, BytesN, Env, String, Vec};

use crate::types::{Action, Asset, Call, Payment};
use crate::{treasury, words};

/// What SEP-53 wallets put in front of a message before hashing and signing it.
const SEP53_PREFIX: &[u8] = b"Stellar Signed Message:\n";
const MAX_NAME: usize = 32;
const MAX_CODE: usize = 12;
/// A Stellar address is always this many characters.
const ADDRESS: usize = 56;
/// The longest amount: 39 digits, 12 commas and a point.
const MAX_AMOUNT: usize = 52;
/// The most the values of a call can take, in Stellar's own format. It has to fit in a locked answer.
const MAX_ARGS: usize = 2_048;
/// The same for the names of a function and its arguments.
const MAX_HEAD: usize = 1_024;
/// How much of a SHA-256 goes into the sentence of a call.
const CODE: usize = 16;

/// Everything in the sentence besides the answer itself.
pub struct Context<'a> {
    pub label: &'a String,
    pub signer: &'a String,
    pub question: u32,
    pub vault: &'a Address,
    pub assets: &'a Vec<Asset>,
}

/// The hash a SEP-53 wallet signs for this answer, or nothing if the answer can't be put into words.
pub fn hash(
    env: &Env,
    context: &Context,
    action: &Action,
    secret: &BytesN<16>,
) -> Option<BytesN<32>> {
    let mut message = Bytes::from_slice(env, SEP53_PREFIX);
    message.append(&write(env, context, action, secret)?);
    Some(env.crypto().sha256(&message).into())
}

/// The sentence itself. Its texts must have passed `is_name` and `is_code`, and its amounts must be
/// more than zero.
pub fn write(env: &Env, context: &Context, action: &Action, secret: &BytesN<16>) -> Option<Bytes> {
    let mut out = Bytes::new(env);
    push_text::<MAX_NAME>(&mut out, context.label);
    match action {
        Action::Pay(payment) => {
            out.extend_from_slice(b": pay ");
            push_text::<MAX_NAME>(&mut out, &payment.payee);
            out.extend_from_slice(b" ");
            push_money(&mut out, context.assets, payment)?;
        }
        Action::Call(call) => push_call(env, &mut out, context.assets, call)?,
    }
    out.extend_from_slice(b". Signer ");
    push_text::<MAX_NAME>(&mut out, context.signer);
    out.extend_from_slice(b", question ");
    push_number(&mut out, context.question.into(), 0, false);
    out.extend_from_slice(b", vault ");
    push_text::<ADDRESS>(&mut out, &context.vault.to_string());
    match action {
        Action::Pay(_) => {
            out.extend_from_slice(b", secret ");
            push_hex(&mut out, &secret.to_array());
        }
        Action::Call(call) => {
            let mut exact: Bytes = secret.clone().into();
            exact.append(&call.args);
            out.extend_from_slice(b", code ");
            push_hex(&mut out, &env.crypto().sha256(&exact).to_array()[..CODE]);
        }
    }
    Some(out)
}

fn push_call(env: &Env, out: &mut Bytes, assets: &Vec<Asset>, call: &Call) -> Option<()> {
    let (mut head, mut args) = ([0; MAX_HEAD], [0; MAX_ARGS]);
    let named = (call.function.clone(), call.names.clone()).to_xdr(env);
    let described = words::describe(copy(&named, &mut head)?, copy(&call.args, &mut args)?)?;
    out.extend_from_slice(b": on ");
    push_text::<MAX_NAME>(out, &call.contract);
    out.extend_from_slice(b", ");
    out.extend_from_slice(described.as_slice());
    out.extend_from_slice(b". Money out: ");
    if call.money.is_empty() {
        out.extend_from_slice(b"none");
    }
    for (i, payment) in call.money.iter().enumerate() {
        if i > 0 {
            out.extend_from_slice(b", ");
        }
        push_money(out, assets, &payment)?;
        out.extend_from_slice(b" to ");
        push_text::<MAX_NAME>(out, &payment.payee);
    }
    Some(())
}

/// An amount and its asset, such as "5,000 USDC".
fn push_money(out: &mut Bytes, assets: &Vec<Asset>, payment: &Payment) -> Option<()> {
    let decimals = treasury::asset(assets, &payment.asset).ok()?.decimals;
    push_number(out, payment.amount.unsigned_abs(), decimals, true);
    out.extend_from_slice(b" ");
    push_text::<MAX_CODE>(out, &payment.asset);
    Some(())
}

/// A name or label: up to 32 plain characters, with single spaces and only between words.
pub fn is_name(text: &String) -> bool {
    let mut buffer = [0; MAX_NAME];
    let Some(bytes) = read(text, &mut buffer) else {
        return false;
    };
    // Starting from a space refuses a leading one.
    let mut previous = b' ';
    for &byte in bytes {
        let plain = byte.is_ascii_alphanumeric() || b" -_'&/#".contains(&byte);
        if !plain || (byte == b' ' && previous == b' ') {
            return false;
        }
        previous = byte;
    }
    previous != b' '
}

/// An asset code: up to 12 letters and digits, as on Stellar.
pub fn is_code(text: &String) -> bool {
    let mut buffer = [0; MAX_CODE];
    read(text, &mut buffer).is_some_and(|bytes| bytes.iter().all(u8::is_ascii_alphanumeric))
}

/// The same name in lower case, for telling whether two names are really the same.
pub fn lower(env: &Env, name: &String) -> String {
    let mut buffer = [0; MAX_NAME];
    match read(name, &mut buffer).map(<[u8]>::len) {
        Some(length) => {
            buffer.make_ascii_lowercase();
            String::from_bytes(env, &buffer[..length])
        }
        None => name.clone(),
    }
}

/// Copies a text into a buffer, or returns nothing if it is empty or doesn't fit.
fn read<'a>(text: &String, buffer: &'a mut [u8]) -> Option<&'a [u8]> {
    let length = text.len() as usize;
    if length == 0 || length > buffer.len() {
        return None;
    }
    let bytes = &mut buffer[..length];
    text.copy_into_slice(bytes);
    Some(bytes)
}

/// The same for bytes.
fn copy<'a>(bytes: &Bytes, buffer: &'a mut [u8]) -> Option<&'a [u8]> {
    let copied = buffer.get_mut(..bytes.len() as usize)?;
    bytes.copy_into_slice(copied);
    Some(copied)
}

fn push_text<const MAX: usize>(out: &mut Bytes, text: &String) {
    let mut buffer = [0; MAX];
    if let Some(bytes) = read(text, &mut buffer) {
        out.extend_from_slice(bytes);
    }
}

fn push_hex(out: &mut Bytes, bytes: &[u8]) {
    const DIGITS: &[u8; 16] = b"0123456789abcdef";
    for byte in bytes {
        out.push_back(DIGITS[usize::from(byte >> 4)]);
        out.push_back(DIGITS[usize::from(byte & 0xf)]);
    }
}

/// Writes units as people read them: 50,000,000,000 units with 7 decimals is "5,000". Zeros at the
/// end of a fraction are left out, so each amount has exactly one spelling.
fn push_number(out: &mut Bytes, units: u128, decimals: u32, commas: bool) {
    let mut buffer = [0; MAX_AMOUNT];
    let mut start = buffer.len();
    let mut push = |byte: u8| {
        start -= 1;
        buffer[start] = byte;
    };
    let mut rest = units;
    let mut place = 0;
    let mut has_fraction = false;
    // From the last digit to the first, always including the one before the point.
    while rest > 0 || place <= decimals {
        // A remainder of ten always fits.
        #[allow(clippy::cast_possible_truncation)]
        let digit = (rest % 10) as u8;
        rest /= 10;
        if place == decimals && has_fraction {
            push(b'.');
        }
        if commas && place > decimals && (place - decimals).is_multiple_of(3) {
            push(b',');
        }
        if place >= decimals || has_fraction || digit != 0 {
            push(b'0' + digit);
            has_fraction |= place < decimals;
        }
        place += 1;
    }
    out.extend_from_slice(&buffer[start..]);
}
