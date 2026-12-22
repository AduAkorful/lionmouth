//! Writes the exact words a signer's wallet showed them, so the vault can check a signature against
//! what it is about to do. It touches no storage and no clock.
//!
//! ```text
//! Invoice 1042: pay Acme 5,000 USDC. Signer Ama, question 17, vault CA3W..., secret ace0...
//! ```
//!
//! INVARIANT: two different answers never read as the same sentence. That is why names and labels
//! can't contain a colon, comma or full stop, and why each amount can be written in only one way.

use soroban_sdk::{Address, Bytes, BytesN, Env, String};

use crate::types::{Action, Payment};

/// What SEP-53 wallets put in front of a message before hashing and signing it.
const SEP53_PREFIX: &[u8] = b"Stellar Signed Message:\n";
const MAX_NAME: usize = 32;
const MAX_CODE: usize = 12;
/// A Stellar address is always this many characters.
const ADDRESS: usize = 56;
/// The longest amount: 39 digits, 12 commas and a point.
const MAX_AMOUNT: usize = 52;

/// Everything in the sentence besides the answer itself.
pub struct Context<'a> {
    pub label: &'a String,
    pub signer: &'a String,
    pub question: u32,
    pub vault: &'a Address,
}

/// The hash a SEP-53 wallet signs for this answer.
pub fn hash(
    env: &Env,
    context: &Context,
    action: &Action,
    decimals: u32,
    secret: &BytesN<16>,
) -> BytesN<32> {
    let mut message = Bytes::from_slice(env, SEP53_PREFIX);
    message.append(&write(env, context, action, decimals, secret));
    env.crypto().sha256(&message).into()
}

/// The sentence itself. Its texts must have passed `is_name` and `is_code`, and its amount must be
/// more than zero.
pub fn write(
    env: &Env,
    context: &Context,
    action: &Action,
    decimals: u32,
    secret: &BytesN<16>,
) -> Bytes {
    let mut out = Bytes::new(env);
    push_text::<MAX_NAME>(&mut out, context.label);
    match action {
        Action::Pay(Payment {
            payee,
            asset,
            amount,
        }) => {
            out.extend_from_slice(b": pay ");
            push_text::<MAX_NAME>(&mut out, payee);
            out.extend_from_slice(b" ");
            push_number(&mut out, amount.unsigned_abs(), decimals, true);
            out.extend_from_slice(b" ");
            push_text::<MAX_CODE>(&mut out, asset);
        }
    }
    out.extend_from_slice(b". Signer ");
    push_text::<MAX_NAME>(&mut out, context.signer);
    out.extend_from_slice(b", question ");
    push_number(&mut out, context.question.into(), 0, false);
    out.extend_from_slice(b", vault ");
    push_text::<ADDRESS>(&mut out, &context.vault.to_string());
    out.extend_from_slice(b", secret ");
    push_hex(&mut out, secret);
    out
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

fn push_text<const MAX: usize>(out: &mut Bytes, text: &String) {
    let mut buffer = [0; MAX];
    if let Some(bytes) = read(text, &mut buffer) {
        out.extend_from_slice(bytes);
    }
}

fn push_hex(out: &mut Bytes, bytes: &BytesN<16>) {
    const DIGITS: &[u8; 16] = b"0123456789abcdef";
    for byte in bytes.to_array() {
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
