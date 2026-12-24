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
    /// A name, a signer's wallet or key, or the address of an asset or a contract is there twice.
    Duplicate = 5,
    /// A vault needs at least one asset, and each may have at most 18 decimals.
    AssetNotSupported = 6,
    /// A vault can't be its own payee.
    PayeeNotAllowed = 7,
    /// A new vault needs at least one payee or contract. A change has to change something.
    NothingToDo = 8,
    /// A contract on the list doesn't exist, or is the vault itself.
    ContractNotAllowed = 9,
    /// This name stood for another address before. A new address needs a new name, so nobody can mix
    /// them up.
    NameTaken = 10,
    /// A vault can have at most 50 payees and 50 contracts.
    ListFull = 11,

    // Asking and sealing
    /// Only a signer of this vault can do this.
    NotASigner = 20,
    /// A question must open between one minute and 14 days from now.
    WrongOpeningTime = 21,
    /// There is no question with this number.
    NoSuchQuestion = 22,
    /// Answers close 30 seconds before they open, or when the signers change.
    SealingClosed = 23,
    /// This signer has already answered. An answer can't be changed.
    AlreadySealed = 24,
    /// The locked copy of an answer is empty or too long.
    WrongLockedSize = 25,
    /// The signature was made with another key than the one this signer has in the vault.
    WrongKey = 26,

    // Opening
    /// It isn't time to open the answers yet, or to give up on them.
    TooEarly = 40,
    /// This question has already been decided, or it was called off.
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
    /// Some answers haven't been opened yet. For the first ten minutes all of them are needed, and
    /// after that only those that could still change the result.
    AnswersMissing = 48,
    /// Nobody opened this question in time. Nothing moved, and it has to be asked again.
    TooLate = 49,
    /// The token refused the payment. The vault may not hold enough, or the payee may not be able to
    /// receive this asset yet. Nothing was recorded, so it can be tried again.
    PaymentFailed = 50,
    /// The contract isn't on the vault's list.
    UnknownContract = 51,
    /// This call can't be put into words in full, so nobody could know what they signed.
    CantBeSaid = 52,
    /// This would spend one of the vault's assets by calling its token. A payment does that, to a
    /// payee.
    UsePayment = 53,
    /// The contract refused the call, or it tried to take money the call doesn't name. Nothing was
    /// recorded, so it can be tried again.
    CallFailed = 54,

    // Waiting
    /// There is nothing here to run or stop.
    NotWaiting = 60,
    /// The wait isn't over yet, so any signer can still stop this.
    StillWaiting = 61,
    /// This signer has already stopped a change that takes away a signer's place. The others have
    /// asked again since, so now it is for someone else to stop.
    CantStopAgain = 62,
}
