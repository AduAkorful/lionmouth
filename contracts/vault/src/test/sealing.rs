use soroban_sdk::testutils::{Address as _, Events as _, Ledger};
use soroban_sdk::{Address, Bytes, Event};

use super::{World, USDC, WAIT};
use crate::{events, Error, Status};

#[test]
fn a_sealed_answer_shows_who_answered_but_not_what_they_said() {
    let world = World::new();
    let id = world.ask();
    let answer = world.seal(id, 0, &world.pay("Acme", 5_000 * USDC));
    let hash = world.hash(id, 0, &answer);

    let seal = world.vault.sealed(&id, &answer.signer).unwrap();
    assert_eq!(seal.hash, hash);
    assert_eq!(seal.locked, world.locked());
    assert_eq!(world.vault.sealed(&id, &world.people[1].wallet), None);
    assert_eq!(world.vault.question(&id).status, Status::Asked);
}

#[test]
fn sealing_announces_the_hash_only() {
    let world = World::new();
    let id = world.ask();
    let answer = world.answer(0, &world.pay("Acme", 5_000 * USDC));
    let hash = world.hash(id, 0, &answer);
    let signature = world.sign(0, &hash);
    world
        .vault
        .seal(&id, &answer.signer, &hash, &signature, &world.locked());
    let sealed = events::Sealed {
        question: id,
        signer: answer.signer,
        hash,
    };
    assert_eq!(
        world.env.events().all(),
        [sealed.to_xdr(&world.env, &world.vault.address)]
    );
}

#[test]
fn anyone_can_hand_in_a_signed_answer() {
    let world = World::new();
    let id = world.ask();
    world.env.set_auths(&[]);
    world.seal(id, 0, &world.pay("Acme", 5_000 * USDC));
    assert!(world.vault.sealed(&id, &world.people[0].wallet).is_some());
}

#[test]
fn an_answer_cannot_be_changed() {
    let world = World::new();
    let id = world.ask();
    let first = world.seal(id, 0, &world.pay("Acme", 5_000 * USDC));
    let second = world.answer(0, &world.pay("Acme", 9_000 * USDC));
    let hash = world.hash(id, 0, &second);
    assert_eq!(
        world.vault.try_seal(
            &id,
            &second.signer,
            &hash,
            &world.sign(0, &hash),
            &world.locked()
        ),
        Err(Ok(Error::AlreadySealed))
    );
    let kept = world.vault.sealed(&id, &first.signer).unwrap().hash;
    assert_eq!(kept, world.hash(id, 0, &first));
}

#[test]
fn nobody_can_answer_for_someone_else() {
    let world = World::new();
    let id = world.ask();
    let answer = world.answer(0, &world.pay("Acme", 5_000 * USDC));
    let hash = world.hash(id, 0, &answer);
    // Kofi signs, but claims to be Ama.
    let forged = world.sign(1, &hash);
    assert!(world
        .vault
        .try_seal(
            &id,
            &world.people[0].wallet,
            &hash,
            &forged,
            &world.locked()
        )
        .is_err());
    assert_eq!(world.vault.sealed(&id, &world.people[0].wallet), None);
}

#[test]
fn strangers_cannot_answer() {
    let world = World::new();
    let id = world.ask();
    let hash = world.hash(id, 0, &world.answer(0, &world.pay("Acme", USDC)));
    let stranger = Address::generate(&world.env);
    assert_eq!(
        world.vault.try_seal(
            &id,
            &stranger,
            &hash,
            &world.sign(0, &hash),
            &world.locked()
        ),
        Err(Ok(Error::NotASigner))
    );
}

#[test]
fn sealing_stops_thirty_seconds_before_the_answers_open() {
    let world = World::new();
    let id = world.ask();
    let opens_at = world.vault.question(&id).opens_at;
    let action = world.pay("Acme", 5_000 * USDC);

    world.env.ledger().set_timestamp(opens_at - 31);
    world.seal(id, 0, &action);

    for late in [opens_at - 30, opens_at - 1, opens_at, opens_at + 1] {
        world.env.ledger().set_timestamp(late);
        let hash = world.hash(id, 1, &world.answer(1, &action));
        assert_eq!(
            world.vault.try_seal(
                &id,
                &world.people[1].wallet,
                &hash,
                &world.sign(1, &hash),
                &world.locked()
            ),
            Err(Ok(Error::SealingClosed))
        );
    }
}

#[test]
fn a_question_that_was_never_asked_takes_no_answers() {
    let world = World::new();
    let id = world.ask();
    let hash = world.hash(id, 0, &world.answer(0, &world.pay("Acme", USDC)));
    assert_eq!(
        world.vault.try_seal(
            &(id + 1),
            &world.people[0].wallet,
            &hash,
            &world.sign(0, &hash),
            &world.locked()
        ),
        Err(Ok(Error::NoSuchQuestion))
    );
}

#[test]
fn the_locked_copy_has_a_size_limit() {
    let world = World::new();
    let id = world.ask();
    let hash = world.hash(id, 0, &world.answer(0, &world.pay("Acme", USDC)));
    let seal = |size: usize| {
        let locked = Bytes::from_slice(&world.env, &std::vec![7; size]);
        world
            .vault
            .try_seal(
                &id,
                &world.people[0].wallet,
                &hash,
                &world.sign(0, &hash),
                &locked,
            )
            .map(|done| done.is_ok())
    };
    assert_eq!(seal(0), Err(Ok(Error::WrongLockedSize)));
    assert_eq!(seal(2_049), Err(Ok(Error::WrongLockedSize)));
    assert_eq!(seal(2_048), Ok(true));
}

#[test]
fn sealed_answers_outlive_the_time_for_opening_them() {
    let world = World::new();
    let id = world.ask();
    let first_ledger = world.env.ledger().sequence();
    let answer = world.seal(id, 0, &world.pay("Acme", USDC));
    let last_moment = world.vault.question(&id).opens_at + WAIT + 86_400;

    // Even if ledgers closed every two seconds instead of every five.
    let ledgers = u32::try_from((last_moment - world.now()) / 2).unwrap();
    world
        .env
        .ledger()
        .set_sequence_number(first_ledger + ledgers);
    assert!(world.vault.sealed(&id, &answer.signer).is_some());
}
