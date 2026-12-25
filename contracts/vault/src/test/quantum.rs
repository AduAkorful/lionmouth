//! Signers with a quantum-safe key next to their ordinary one.

use ml_dsa::signature::Keypair;
use ml_dsa::{MlDsa65, Seed, SigningKey};
use soroban_sdk::testutils::Address as _;
use soroban_sdk::{contract, contractimpl, Address, BytesN, Env, Symbol, Val, Vec};

use super::{person, quantum_person, quiet_env, Person, PrivateKey, World, USDC};
use crate::{Error, Key, Signature, Status};

/// The key a signer shows when they sign.
pub fn shown(env: &Env, key: &SigningKey<MlDsa65>) -> BytesN<1952> {
    let key = key.verifying_key().encode();
    BytesN::from_array(env, key.as_slice().try_into().unwrap())
}

/// The key of an ordinary wallet, as anyone can see it.
pub fn ordinary(env: &Env, key: &ed25519_dalek::SigningKey) -> BytesN<32> {
    BytesN::from_array(env, &key.verifying_key().to_bytes())
}

/// Ama and Esi have a quantum-safe key as well as their ordinary one. Kofi has only an ordinary one.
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
    let (_, key, _) = world.signatures(0, &BytesN::from_array(&world.env, &[7; 32]));
    let fingerprint = world.env.crypto().sha256(&key.into()).to_bytes();
    let signer = world.vault.settings().signers.get_unchecked(0);
    let PrivateKey::Hybrid(wallet, _) = &world.people[0].key else {
        panic!("Ama has both keys");
    };
    assert_eq!(
        signer.key,
        Key::Hybrid(ordinary(&world.env, wallet), fingerprint)
    );
}

impl World {
    /// Everything someone with both keys gives, one by one.
    fn signatures(
        &self,
        who: usize,
        hash: &BytesN<32>,
    ) -> (BytesN<64>, BytesN<1952>, BytesN<3309>) {
        match self.sign(who, hash) {
            Signature::Hybrid(ordinary, key, quantum_safe) => (ordinary, key, quantum_safe),
            Signature::Ed25519(_) => panic!("this signer has only an ordinary key"),
        }
    }
}

#[test]
fn both_signatures_have_to_be_the_signers_own() {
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
    let (ordinary, key, quantum_safe) = world.signatures(0, &hash);
    let (others_ordinary, others_key, others_quantum_safe) = world.signatures(2, &hash);
    let (old_ordinary, _, old_quantum_safe) = world.signatures(0, &other_hash);

    // One of the two alone, in both directions. Everything here is genuine, but something isn't Ama's
    // or isn't about this answer.
    assert_eq!(
        seal(&Signature::Ed25519(ordinary.clone())),
        Err(Ok(Error::WrongKey))
    );
    for (ordinary, quantum_safe) in [
        (&ordinary, &others_quantum_safe),
        (&ordinary, &old_quantum_safe),
        (&others_ordinary, &quantum_safe),
        (&old_ordinary, &quantum_safe),
    ] {
        let signature = Signature::Hybrid(ordinary.clone(), key.clone(), quantum_safe.clone());
        assert!(seal(&signature).is_err());
    }
    // Esi's quantum-safe key and signature fit each other, but the vault knows Ama by another key.
    assert_eq!(
        seal(&Signature::Hybrid(
            ordinary.clone(),
            others_key,
            others_quantum_safe
        )),
        Err(Ok(Error::WrongKey))
    );
    assert_eq!(world.vault.sealed(&id, &answer.signer), None);

    assert!(seal(&Signature::Hybrid(ordinary, key, quantum_safe)).is_ok());
}

#[test]
fn an_ordinary_key_takes_no_hybrid_signature() {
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

#[test]
fn signers_can_not_share_either_half_of_a_key() {
    let world = world();
    let new = |ordinary: u8, quantum_safe: u8| {
        let mut yaw = quantum_person(&world.env, "Yaw", ordinary);
        let PrivateKey::Hybrid(_, key) = &mut yaw.key else {
            unreachable!()
        };
        **key = SigningKey::from_seed(&Seed::from([quantum_safe; 32]));
        world.add_signer(&yaw, 3)
    };
    // Ama has the first of each, and Kofi only the second of the ordinary ones.
    for shared in [new(1, 9), new(9, 1), new(1, 1), new(2, 9)] {
        assert_eq!(world.refuses(&shared), Error::Duplicate);
    }
    let ordinary = world.add_signer(&person(&world.env, "Yaw", 3), 3);
    assert_eq!(world.refuses(&ordinary), Error::Duplicate);
    // Kofi has no quantum-safe key, so the second one is still free.
    world.change(&new(9, 2));
}

#[test]
fn a_signer_can_get_a_quantum_safe_key_and_keep_their_wallet() {
    let mut world = world();
    let stronger = Person {
        wallet: world.people[1].wallet.clone(),
        ..quantum_person(&world.env, "Kofi", 2)
    };
    world.change(&world.replace_signer("Kofi", &stronger));
    let before = std::mem::replace(&mut world.people[1], stronger);
    assert_eq!(world.names(), ["Ama", "Kofi", "Esi"]);

    // From then on Kofi's ordinary signature isn't enough.
    let id = world.ask();
    let action = world.pay("Acme", USDC);
    let answer = world.answer(1, &action);
    let hash = world.hash(id, 1, &answer);
    let seal = |signature: &Signature| {
        world
            .vault
            .try_seal(&id, &answer.signer, &hash, signature, &world.locked())
    };
    assert_eq!(
        seal(&before.key.sign(&world.env, &hash)),
        Err(Ok(Error::WrongKey))
    );
    assert!(seal(&world.sign(1, &hash)).is_ok());
}

/// Stands for a smart wallet. Those are contracts of their own, which check signatures themselves.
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
