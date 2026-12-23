//! Signers with quantum-safe keys.

use ml_dsa::signature::Keypair;
use ml_dsa::{MlDsa65, SigningKey};
use soroban_sdk::testutils::Address as _;
use soroban_sdk::{contract, contractimpl, Address, BytesN, Env, Symbol, Val, Vec};

use super::{person, quantum_person, quiet_env, World, USDC};
use crate::{Error, Key, Signature, Status};

/// The key a signer shows when they sign.
pub fn shown(env: &Env, key: &SigningKey<MlDsa65>) -> BytesN<1952> {
    let key = key.verifying_key().encode();
    BytesN::from_array(env, key.as_slice().try_into().unwrap())
}

/// Ama and Esi have quantum-safe keys, and Kofi an ordinary one.
fn world() -> World {
    let env = quiet_env();
    let people = std::vec![
        quantum_person(&env, "Ama", 1),
        person(&env, "Kofi", 2),
        quantum_person(&env, "Esi", 3),
    ];
    World::of(env, people, 2)
}

#[test]
fn both_kinds_of_key_can_sign_the_same_payment() {
    let world = world();
    let id = world.ask();
    let action = world.pay("Acme", 5_000 * USDC);
    let answers = [0, 1, 2].map(|who| world.seal(id, who, &action));
    world.open_time(id);
    let status = world.vault.open(&id, &world.all(&answers.each_ref()));
    assert_eq!(status, Status::Done(action));
    assert_eq!(world.token.balance(&world.acme), 5_000 * USDC);
}

#[test]
fn the_vault_keeps_only_a_fingerprint_of_a_quantum_safe_key() {
    let world = world();
    let Signature::MlDsa65(key, _) = world.sign(0, &BytesN::from_array(&world.env, &[7; 32]))
    else {
        panic!("Ama's key is quantum-safe");
    };
    let fingerprint = world.env.crypto().sha256(&key.into()).to_bytes();
    let signer = world.vault.settings().signers.get_unchecked(0);
    assert_eq!(signer.key, Key::MlDsa65(fingerprint));
}

#[test]
fn a_signature_only_works_with_the_signers_own_key() {
    let world = world();
    let id = world.ask();
    let answer = world.answer(0, &world.pay("Acme", 5_000 * USDC));
    let hash = world.hash(id, 0, &answer);
    let other_hash = world.hash(id, 0, &world.answer(0, &world.pay("Acme", USDC)));
    let seal = |signature: &Signature| {
        world
            .vault
            .try_seal(&id, &answer.signer, &hash, signature, &world.locked())
    };
    let (Signature::MlDsa65(amas_key, _), Signature::MlDsa65(_, esis)) =
        (world.sign(0, &hash), world.sign(2, &hash))
    else {
        panic!("both keys are quantum-safe");
    };

    // Esi's own key and signature, which are genuine, and Kofi's ordinary one.
    assert_eq!(seal(&world.sign(2, &hash)), Err(Ok(Error::WrongKey)));
    assert_eq!(seal(&world.sign(1, &hash)), Err(Ok(Error::WrongKey)));
    // Ama's key with something Ama never signed.
    assert!(seal(&Signature::MlDsa65(amas_key, esis)).is_err());
    assert!(seal(&world.sign(0, &other_hash)).is_err());
    assert_eq!(world.vault.sealed(&id, &answer.signer), None);

    assert!(seal(&world.sign(0, &hash)).is_ok());
}

#[test]
fn an_ordinary_key_takes_no_quantum_safe_signature() {
    let world = world();
    let id = world.ask();
    let answer = world.answer(1, &world.pay("Acme", 5_000 * USDC));
    let hash = world.hash(id, 1, &answer);
    let refused = world.vault.try_seal(
        &id,
        &answer.signer,
        &hash,
        &world.sign(0, &hash),
        &world.locked(),
    );
    assert_eq!(refused, Err(Ok(Error::WrongKey)));
}

/// Stands for a quantum-safe wallet. Those are contracts of their own, which check signatures
/// themselves.
#[contract]
struct ContractWallet;

#[contractimpl]
impl ContractWallet {
    pub fn seal(env: Env, vault: Address, args: Vec<Val>) {
        env.invoke_contract::<()>(&vault, &Symbol::new(&env, "seal"), args);
    }
}

#[test]
fn a_signers_wallet_can_be_a_contract() {
    let env = quiet_env();
    let wallet = env.register(ContractWallet, ());
    let mut people = std::vec![
        quantum_person(&env, "Ama", 1),
        person(&env, "Kofi", 2),
        person(&env, "Esi", 3),
    ];
    people[0].wallet = wallet.clone();
    let world = World::of(env, people, 2);
    let id = world.ask();
    let action = world.pay("Acme", USDC);
    let answer = world.answer(0, &action);
    let hash = world.hash(id, 0, &answer);
    let args = |signer: &Address| {
        soroban_sdk::IntoVal::into_val(
            &(
                id,
                signer,
                hash.clone(),
                world.sign(0, &hash),
                world.locked(),
            ),
            &world.env,
        )
    };
    // Without the test's blanket approval, only the wallet itself can say yes.
    world.env.set_auths(&[]);
    let wallet = ContractWalletClient::new(&world.env, &wallet);
    let stranger = Address::generate(&world.env);
    assert!(wallet
        .try_seal(&world.vault.address, &args(&stranger))
        .is_err());
    wallet.seal(&world.vault.address, &args(&wallet.address));
    assert!(world.vault.sealed(&id, &wallet.address).is_some());
}
