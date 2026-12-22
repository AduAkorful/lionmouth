use soroban_sdk::contracterror;

/// Every way the vault can refuse a call.
#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    // Setting up
    /// A vault needs between 3 and 15 signers.
    WrongNumberOfSigners = 1,
    /// The number needed must be at least two, over half of the signers, and fewer than all of them.
    WrongNumberNeeded = 2,
    /// The wait must be between one minute and 14 days.
    WrongWait = 3,
    /// Names, labels and codes may only use plain characters, so a signed sentence has one meaning.
    TextNotAllowed = 4,
    /// Two signers, assets or payees share a name, or two signers share a wallet or a key.
    Duplicate = 5,
    /// A vault needs at least one asset, and each may have at most 18 decimals.
    AssetNotSupported = 6,
    /// A vault can't be its own payee.
    PayeeNotAllowed = 7,

    // Asking and sealing
    /// Only a signer of this vault can do this.
    NotASigner = 20,
    /// A question must open between one minute and 14 days from now.
    WrongOpeningTime = 21,
    /// There is no question with this number.
    NoSuchQuestion = 22,
    /// Answers close 30 seconds before they open.
    SealingClosed = 23,
    /// This signer has already answered. An answer can't be changed.
    AlreadySealed = 24,
    /// The locked copy of an answer is empty or too long.
    WrongLockedSize = 25,

    // Opening
    /// It isn't time to open the answers yet.
    TooEarly = 40,
    /// This question has already been decided.
    AlreadyDecided = 41,
    /// The same signer's answer was passed twice.
    AnswerRepeated = 42,
    /// This signer didn't seal an answer to this question.
    NothingSealed = 43,
    /// The answer isn't the one this signer sealed.
    NotWhatWasSealed = 44,
    /// The payee isn't in the vault's book.
    UnknownPayee = 45,
    /// The vault doesn't hold this asset.
    UnknownAsset = 46,
    /// An amount must be more than zero.
    WrongAmount = 47,
    /// Some answers haven't been opened yet, and they could still change the result.
    AnswersMissing = 48,
    /// Nobody opened this question in time. Nothing moved, and it has to be asked again.
    TooLate = 49,
    /// The token refused the payment. The vault may not hold enough, or the payee may not be able to
    /// receive this asset yet. Nothing was recorded, so it can be tried again.
    PaymentFailed = 50,
}
