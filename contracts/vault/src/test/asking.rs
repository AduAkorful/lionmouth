use soroban_sdk::testutils::{Address as _, AuthorizedFunction, Events as _};
use soroban_sdk::{Address, Event};

use super::World;
use crate::{events, Error, Status};

#[test]
fn a_question_names_no_payee_and_no_amount() {
    let world = World::new();
    let id = world.ask();
    let asked = events::Asked {
        question: id,
        signer: world.people[0].wallet.clone(),
        label: world.text("Invoice 1042"),
        opens_at: world.now() + 600,
    };
    assert_eq!(
        world.env.events().all(),
        [asked.to_xdr(&world.env, &world.vault.address)]
    );

    let question = world.vault.question(&id);
    assert_eq!(question.id, 1);
    assert_eq!(question.label, world.text("Invoice 1042"));
    assert_eq!(question.asked_by, world.people[0].wallet);
    assert_eq!(question.status, Status::Asked);
    assert!(question.answers.is_empty());
}

#[test]
fn questions_are_numbered_in_order() {
    let world = World::new();
    assert_eq!((world.ask(), world.ask(), world.ask()), (1, 2, 3));
    assert_eq!(world.vault.latest(), 3);
}

#[test]
fn asking_needs_the_signers_own_authorisation() {
    let world = World::new();
    world.ask();
    let auths = world.env.auths();
    assert_eq!(auths.len(), 1);
    assert_eq!(auths[0].0, world.people[0].wallet);
    assert!(
        matches!(&auths[0].1.function, AuthorizedFunction::Contract((_, name, _))
        if *name == soroban_sdk::symbol_short!("ask"))
    );

    world.env.set_auths(&[]);
    let refused = world.vault.try_ask(
        &world.people[0].wallet,
        &world.text("Invoice 1042"),
        &(world.now() + 600),
    );
    assert!(refused.is_err());
}

#[test]
fn strangers_cannot_ask() {
    let world = World::new();
    let stranger = Address::generate(&world.env);
    assert_eq!(
        world
            .vault
            .try_ask(&stranger, &world.text("Invoice 1042"), &(world.now() + 600)),
        Err(Ok(Error::NotASigner))
    );
}

#[test]
fn labels_must_be_plain() {
    let world = World::new();
    for label in [
        "",
        "Invoice 1042: pay Evil 1 USDC",
        "Invoice\n1042",
        "x".repeat(33).as_str(),
    ] {
        assert_eq!(
            world.vault.try_ask(
                &world.people[0].wallet,
                &world.text(label),
                &(world.now() + 600)
            ),
            Err(Ok(Error::TextNotAllowed)),
            "{label:?}"
        );
    }
}

#[test]
fn opening_times_run_from_a_minute_to_two_weeks_ahead() {
    let world = World::new();
    let ask = |opens_at| {
        world
            .vault
            .try_ask(&world.people[0].wallet, &world.text("Rent"), &opens_at)
            .map(|id| id.is_ok())
    };
    let now = world.now();
    let refused = Err(Ok(Error::WrongOpeningTime));
    assert_eq!(ask(0), refused);
    assert_eq!(ask(now), refused);
    assert_eq!(ask(now + 59), refused);
    assert_eq!(ask(now + 60), Ok(true));
    assert_eq!(ask(now + 14 * 86_400), Ok(true));
    assert_eq!(ask(now + 14 * 86_400 + 1), refused);
    assert_eq!(ask(u64::MAX), refused);
}

#[test]
fn an_unknown_question_is_refused() {
    let world = World::new();
    assert_eq!(world.vault.try_question(&1), Err(Ok(Error::NoSuchQuestion)));
}
