//! Puts a call into words, from the exact bytes the contract will be called with. It touches no
//! storage and no clock.
//!
//! ```text
//! call set_fee with bps 200, reason "Lower fees"
//! ```
//!
//! INVARIANT: every value is written in full. Anything this can't say is refused, never shortened, so
//! nobody signs a call whose words leave something out.
//!
//! Two values of different kinds can read the same, such as a time and a plain number. The code at the
//! end of the sentence tells them apart. See `sentence.rs`.
//!
//! The app writes the same words with the same steps, in `packages/shared/src/words.ts`. Both are
//! tested against `tests/vectors/calls.json`.

/// The longest description of a call, in bytes.
pub const MAX_WORDS: usize = 4_096;
/// How deep lists can be nested in each other.
const MAX_DEPTH: u32 = 12;
const MAX_NUMBER_BYTES: usize = 32;
/// The largest number a contract can take has 78 digits, which is 26 groups of three.
const MAX_GROUPS: usize = 26;
/// The first byte of each kind of address, which makes it start with G, C or M.
const ACCOUNT: u8 = 6 << 3;
const CONTRACT: u8 = 2 << 3;
const MUXED: u8 = 12 << 3;

/// The numbers Stellar's own format uses for each kind of value.
mod kind {
    pub const BOOL: u32 = 0;
    pub const NOTHING: u32 = 1;
    pub const U32: u32 = 3;
    pub const I32: u32 = 4;
    pub const U64: u32 = 5;
    pub const I64: u32 = 6;
    pub const TIME: u32 = 7;
    pub const DURATION: u32 = 8;
    pub const U128: u32 = 9;
    pub const I128: u32 = 10;
    pub const U256: u32 = 11;
    pub const I256: u32 = 12;
    pub const BYTES: u32 = 13;
    pub const TEXT: u32 = 14;
    pub const SYMBOL: u32 = 15;
    pub const LIST: u32 = 16;
    pub const MAP: u32 = 17;
    pub const ADDRESS: u32 = 18;
}

/// Writes a call, or returns nothing if it can't be put into words in full.
///
/// `head` is the pair of the function's name and the list of its arguments' names, and `args` the list
/// of their values, both in Stellar's own format.
pub fn describe(head: &[u8], args: &[u8]) -> Option<Words> {
    let mut words = Words::new();
    let mut names = Reader(head);
    let mut values = Reader(args);
    if names.list()? != 2 {
        return None;
    }
    words.push(b"call ")?;
    words.push(names.symbol()?)?;
    words.push(b" with ")?;
    let count = names.list()?;
    if values.list()? != count {
        return None;
    }
    if count == 0 {
        words.push(b"nothing")?;
    }
    for i in 0..count {
        if i > 0 {
            words.push(b", ")?;
        }
        words.push(names.symbol()?)?;
        words.push(b" ")?;
        write_value(&mut values, &mut words, 0)?;
    }
    (names.0.is_empty() && values.0.is_empty()).then_some(words)
}

/// Text that is being written, and stops with nothing once it is too long.
pub struct Words {
    buffer: [u8; MAX_WORDS],
    length: usize,
}

impl Words {
    fn new() -> Self {
        Words {
            buffer: [0; MAX_WORDS],
            length: 0,
        }
    }

    pub fn as_slice(&self) -> &[u8] {
        &self.buffer[..self.length]
    }

    fn push(&mut self, bytes: &[u8]) -> Option<()> {
        let end = self.length.checked_add(bytes.len())?;
        self.buffer
            .get_mut(self.length..end)?
            .copy_from_slice(bytes);
        self.length = end;
        Some(())
    }
}

/// What is left to read of a value in Stellar's own format.
struct Reader<'a>(&'a [u8]);

impl<'a> Reader<'a> {
    fn take(&mut self, count: usize) -> Option<&'a [u8]> {
        let (taken, rest) = self.0.split_at_checked(count)?;
        self.0 = rest;
        Some(taken)
    }

    fn u32(&mut self) -> Option<u32> {
        Some(u32::from_be_bytes(self.take(4)?.try_into().ok()?))
    }

    fn expect(&mut self, wanted: u32) -> Option<()> {
        (self.u32()? == wanted).then_some(())
    }

    /// Bytes with their length in front, filled up with zeros to a multiple of four.
    fn bytes(&mut self) -> Option<&'a [u8]> {
        let length = usize::try_from(self.u32()?).ok()?;
        let bytes = self.take(length)?;
        let filling = self.take(length.next_multiple_of(4) - length)?;
        filling.iter().all(|byte| *byte == 0).then_some(bytes)
    }

    /// The length of the list or map that follows. The format can also say that there is none.
    fn length(&mut self) -> Option<u32> {
        self.expect(1)?;
        self.u32()
    }

    fn list(&mut self) -> Option<u32> {
        self.expect(kind::LIST)?;
        self.length()
    }

    /// A name in a contract's own code: letters, digits and underscores, so it needs no quotes.
    fn symbol(&mut self) -> Option<&'a [u8]> {
        self.expect(kind::SYMBOL)?;
        self.bytes().filter(|name| is_symbol(name))
    }
}

fn is_symbol(name: &[u8]) -> bool {
    let plain = |byte: &u8| byte.is_ascii_alphanumeric() || *byte == b'_';
    !name.is_empty() && name.iter().all(plain)
}

fn write_value(from: &mut Reader, words: &mut Words, depth: u32) -> Option<()> {
    if depth > MAX_DEPTH {
        return None;
    }
    match from.u32()? {
        kind::BOOL => match from.u32()? {
            0 => words.push(b"no"),
            1 => words.push(b"yes"),
            _ => None,
        },
        kind::NOTHING => words.push(b"nothing"),
        kind::U32 => write_number(from.take(4)?, false, words),
        kind::I32 => write_number(from.take(4)?, true, words),
        kind::U64 | kind::TIME | kind::DURATION => write_number(from.take(8)?, false, words),
        kind::I64 => write_number(from.take(8)?, true, words),
        kind::U128 => write_number(from.take(16)?, false, words),
        kind::I128 => write_number(from.take(16)?, true, words),
        kind::U256 => write_number(from.take(32)?, false, words),
        kind::I256 => write_number(from.take(32)?, true, words),
        kind::BYTES => write_bytes(from.bytes()?, words),
        kind::TEXT | kind::SYMBOL => write_text(from.bytes()?, words),
        kind::LIST => {
            words.push(b"[")?;
            for i in 0..from.length()? {
                if i > 0 {
                    words.push(b", ")?;
                }
                write_value(from, words, depth + 1)?;
            }
            words.push(b"]")
        }
        kind::MAP => {
            words.push(b"{")?;
            for i in 0..from.length()? {
                if i > 0 {
                    words.push(b", ")?;
                }
                // The parts of a contract's own types are named by symbols.
                if from.0.starts_with(&kind::SYMBOL.to_be_bytes()) {
                    words.push(from.symbol()?)?;
                } else {
                    write_value(from, words, depth + 1)?;
                }
                words.push(b": ")?;
                write_value(from, words, depth + 1)?;
            }
            words.push(b"}")
        }
        kind::ADDRESS => write_address(from, words),
        _ => None,
    }
}

/// A whole number of up to 32 bytes, with commas. A contract alone knows whether it stands for an
/// amount, so it is never given a decimal point.
// A digit is below ten.
#[allow(clippy::cast_possible_truncation)]
fn write_number(bytes: &[u8], signed: bool, words: &mut Words) -> Option<()> {
    let negative = signed && bytes[0] & 0x80 != 0;
    let mut parts = [0; MAX_NUMBER_BYTES / 4];
    for (part, bytes) in parts.iter_mut().zip(bytes.as_chunks().0) {
        *part = u32::from_be_bytes(*bytes);
    }
    let number = &mut parts[..bytes.len() / 4];
    if negative {
        words.push(b"-")?;
        negate(number);
    }
    // From the last three digits to the first, which is how the commas divide them.
    let mut groups = [0; MAX_GROUPS];
    let mut count = 0;
    while count == 0 || number.iter().any(|part| *part != 0) {
        *groups.get_mut(count)? = divide_by_a_thousand(number);
        count += 1;
    }
    for (i, group) in groups[..count].iter().rev().enumerate() {
        let digits = [group / 100, group / 10 % 10, group % 10].map(|digit| b'0' + digit as u8);
        if i > 0 {
            words.push(b",")?;
            words.push(&digits)?;
        } else {
            let zeros = usize::from(*group < 100) + usize::from(*group < 10);
            words.push(&digits[zeros..])?;
        }
    }
    Some(())
}

/// Turns a negative number into the same number without its sign.
fn negate(number: &mut [u32]) {
    let mut carry = true;
    for part in number.iter_mut().rev() {
        (*part, carry) = (!*part).overflowing_add(u32::from(carry));
    }
}

/// Divides a number in place, and returns what is left over.
// What is left over is below a thousand, so what follows it divides into less than 2^32.
#[allow(clippy::cast_possible_truncation)]
fn divide_by_a_thousand(number: &mut [u32]) -> u32 {
    let mut rest = 0;
    for part in number {
        let whole = u64::from(rest) << 32 | u64::from(*part);
        *part = (whole / 1_000) as u32;
        rest = (whole % 1_000) as u32;
    }
    rest
}

fn write_bytes(bytes: &[u8], words: &mut Words) -> Option<()> {
    const DIGITS: &[u8; 16] = b"0123456789abcdef";
    if bytes.is_empty() {
        return words.push(b"empty bytes");
    }
    words.push(b"hex ")?;
    for byte in bytes {
        words.push(&[
            DIGITS[usize::from(byte >> 4)],
            DIGITS[usize::from(byte & 0xf)],
        ])?;
    }
    Some(())
}

/// Text goes in quotes. If it has a quote of its own, or anything a screen could show as something
/// else, it is written as hex instead.
fn write_text(text: &[u8], words: &mut Words) -> Option<()> {
    let plain = |byte: &u8| (b' '..=b'~').contains(byte) && !b"\"\\".contains(byte);
    if text.iter().all(plain) {
        words.push(b"\"")?;
        words.push(text)?;
        words.push(b"\"")
    } else {
        words.push(b"text in ")?;
        write_bytes(text, words)
    }
}

/// An address as Stellar writes it. The kinds that only exist inside the network are refused.
fn write_address(from: &mut Reader, words: &mut Words) -> Option<()> {
    match from.u32()? {
        0 => {
            from.expect(0)?;
            write_key(ACCOUNT, from.take(32)?, &[], words)
        }
        1 => write_key(CONTRACT, from.take(32)?, &[], words),
        2 => {
            let id = from.take(8)?;
            write_key(MUXED, from.take(32)?, id, words)
        }
        _ => None,
    }
}

/// Writes a key in base 32, with its kind in front and a checksum behind it.
fn write_key(kind: u8, key: &[u8], id: &[u8], words: &mut Words) -> Option<()> {
    const LETTERS: &[u8; 32] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
    let checksum = [kind]
        .iter()
        .chain(key)
        .chain(id)
        .fold(0, |sum, byte| add_to_checksum(sum, *byte))
        .to_le_bytes();
    let mut waiting = 0_u32;
    let mut bits = 0;
    for byte in [kind].iter().chain(key).chain(id).chain(&checksum) {
        waiting = waiting << 8 | u32::from(*byte);
        bits += 8;
        while bits >= 5 {
            bits -= 5;
            words.push(&[LETTERS[(waiting >> bits & 31) as usize]])?;
        }
        waiting &= (1 << bits) - 1;
    }
    if bits > 0 {
        words.push(&[LETTERS[(waiting << (5 - bits) & 31) as usize]])?;
    }
    Some(())
}

/// CRC-16 as Stellar's addresses use it.
fn add_to_checksum(mut sum: u16, byte: u8) -> u16 {
    sum ^= u16::from(byte) << 8;
    for _ in 0..8 {
        let carries = sum & 0x8000 != 0;
        sum <<= 1;
        if carries {
            sum ^= 0x1021;
        }
    }
    sum
}
