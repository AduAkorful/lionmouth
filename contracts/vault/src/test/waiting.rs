use soroban_sdk::testutils::{Address as _, AuthorizedFunction, Events as _, Ledger};
use soroban_sdk::{contract, contractimpl, Address, Env, Event, Vec};

use super::{World, DAY, FUNDS, USDC, WAIT};
use crate::{events, storage, Action, Answer, Error, Status, VaultClient};

/// A token that notes each transfer, and how the vault's question stood at that moment.
#[contract]
struct Witness;

#[contractimpl]
impl Witness {
    pub fn transfer(env: Env, from: Address, to: Address, amount: i128) {
        let question = env.as_contract(&from, || storage::question(&env, 1));
        let status = question.unwrap().status;
        env.storage().instance().set(&0, &(status, to, amount));
    }

    pub fn saw(env: Env) -> (Status, Address, i128) {
        env.storage().instance().get(&0).unwrap()
    }
}

/// A payment that waits because Kofi's answer differs. Returns its number and what is waiting.
fn waiting(world: &World, amount: i128) -> (u32, Action) {
    let id = world.ask();
    let action = world.pay("Acme", amount);
    let answers = [
        world.seal(id, 0, &action),
        world.seal(id, 1, &world.pay("Osu Landlord", amount)),
        world.seal(id, 2, &action),
    ];
    world.open_time(id);
    let status = world.vault.open(&id, &world.all(&answers.each_ref()));
    assert_eq!(status, Status::Waiting(action.clone(), world.now() + WAIT));
    (id, action)
}

/// A payment that waits only because one of three matching answers was left out.
fn waiting_for_one_answer(world: &World) -> (u32, [Answer; 3]) {
    let id = world.ask();
    let action = world.pay("Acme", 5_000 * USDC);
    let answers = [0, 1, 2].map(|who| world.seal(id, who, &action));
    world.time_for_some(id);
    let status = world
        .vault
        .open(&id, &world.all(&[&answers[0], &answers[1]]));
    assert!(matches!(status, Status::Waiting(..)));
    (id, answers)
}

fn pass(world: &World, seconds: u64) {
    world.env.ledger().set_timestamp(world.now() + seconds);
}

#[test]
fn a_waiting_payment_is_paid_once_its_wait_is_over() {
    let world = World::new();
    let (id, action) = waiting(&world, 5_000 * USDC);
    let answers = world.vault.question(&id).answers;
    pass(&world, WAIT);

    let status = world.vault.run(&id);
    let events = world
        .env
        .events()
        .all()
        .filter_by_contract(&world.vault.address);
    let expected = events::Paid {
        question: id,
        payee: world.text("Acme"),
        asset: world.text("USDC"),
        amount: 5_000 * USDC,
    };
    assert_eq!(events, [expected.to_xdr(&world.env, &world.vault.address)]);

    assert_eq!(status, Status::Done(action));
    assert_eq!(world.token.balance(&world.acme), 5_000 * USDC);
    assert_eq!(
        world.token.balance(&world.vault.address),
        FUNDS - 5_000 * USDC
    );
    let question = world.vault.question(&id);
    assert_eq!(question.status, status);
    assert_eq!(question.answers, answers);
}

#[test]
fn nobody_can_cut_the_wait_short() {
    let world = World::new();
    let (id, action) = waiting(&world, 5_000 * USDC);
    let until = world.now() + WAIT;
    for early in [world.now(), until - 1] {
        world.env.ledger().set_timestamp(early);
        assert_eq!(world.vault.try_run(&id), Err(Ok(Error::StillWaiting)));
    }
    assert_eq!(
        world.vault.question(&id).status,
        Status::Waiting(action, until)
    );
    world.assert_nothing_moved();

    world.env.ledger().set_timestamp(until);
    assert!(matches!(world.vault.run(&id), Status::Done(_)));
}

#[test]
fn running_needs_nobodys_permission() {
    let world = World::new();
    let (id, _) = waiting(&world, USDC);
    pass(&world, WAIT);
    world.env.set_auths(&[]);
    assert!(matches!(world.vault.run(&id), Status::Done(_)));
}

#[test]
fn a_payment_nobody_ran_expires_a_day_after_its_wait() {
    let world = World::new();
    let (first, _) = waiting(&world, USDC);
    let (second, _) = waiting(&world, USDC);
    let status = world.vault.question(&first).status;
    let Status::Waiting(_, until) = status else {
        panic!("it should wait");
    };
    world.env.ledger().set_timestamp(until + DAY - 1);
    assert!(matches!(world.vault.run(&first), Status::Done(_)));

    let Status::Waiting(_, until) = world.vault.question(&second).status else {
        panic!("it should wait");
    };
    for late in [until + DAY, until + 365 * DAY] {
        world.env.ledger().set_timestamp(late);
        assert_eq!(world.vault.try_run(&second), Err(Ok(Error::TooLate)));
    }
    assert_eq!(world.token.balance(&world.acme), USDC);
}

/// Opens with an answer left out and stops what then waits, before anyone else gets a turn.
#[contract]
struct Spoiler;

#[contractimpl]
impl Spoiler {
    pub fn spoil(env: Env, vault: Address, signer: Address, id: u32, some: Vec<Answer>) {
        let vault = VaultClient::new(&env, &vault);
        vault.open(&id, &some);
        vault.stop(&signer, &id);
    }
}

#[test]
fn one_signer_cannot_spoil_what_everyone_agreed_on() {
    let world = World::new();
    let id = world.ask();
    let action = world.pay("Acme", 5_000 * USDC);
    let answers = [0, 1, 2].map(|who| world.seal(id, who, &action));
    world.open_time(id);
    let spoiler = SpoilerClient::new(&world.env, &world.env.register(Spoiler, ()));
    world.env.mock_all_auths_allowing_non_root_auth();
    let some = world.all(&[&answers[0], &answers[1]]);
    let esi = &world.people[2].wallet;
    assert!(spoiler
        .try_spoil(&world.vault.address, esi, &id, &some)
        .is_err());
    let status = world.vault.open(&id, &world.all(&answers.each_ref()));
    assert!(matches!(status, Status::Done(_)));
}

#[test]
fn a_payment_that_was_run_never_pays_again() {
    let world = World::new();
    let (id, answers) = waiting_for_one_answer(&world);
    pass(&world, WAIT);
    let paid = world.vault.run(&id);
    assert_eq!(world.vault.try_run(&id), Err(Ok(Error::NotWaiting)));
    assert_eq!(
        world.vault.try_open(&id, &world.all(&answers.each_ref())),
        Err(Ok(Error::AlreadyDecided))
    );
    assert_eq!(world.token.balance(&world.acme), 5_000 * USDC);
    assert_eq!(world.vault.question(&id).status, paid);
}

#[test]
fn a_missing_answer_that_agrees_still_pays_after_the_wait_but_only_once() {
    let world = World::new();
    let (id, answers) = waiting_for_one_answer(&world);
    pass(&world, WAIT);
    let status = world.vault.open(&id, &world.all(&answers.each_ref()));
    assert!(matches!(status, Status::Done(_)));
    assert_eq!(world.vault.try_run(&id), Err(Ok(Error::NotWaiting)));
    assert_eq!(world.token.balance(&world.acme), 5_000 * USDC);
}

#[test]
fn a_payment_the_token_refuses_goes_on_waiting() {
    let world = World::new();
    let (id, action) = waiting(&world, FUNDS + 1);
    let until = world.now() + WAIT;
    pass(&world, WAIT);
    assert_eq!(world.vault.try_run(&id), Err(Ok(Error::PaymentFailed)));
    assert_eq!(
        world.vault.question(&id).status,
        Status::Waiting(action, until)
    );
    world.assert_nothing_moved();

    let issuer = soroban_sdk::token::StellarAssetClient::new(&world.env, &world.token.address);
    issuer.mint(&world.vault.address, &1);
    assert!(matches!(world.vault.run(&id), Status::Done(_)));
    assert_eq!(world.token.balance(&world.vault.address), 0);
}

#[test]
fn a_payment_is_on_record_before_the_money_moves() {
    for by_running in [false, true] {
        let world = World::new();
        let witness = world.env.register(Witness, ());
        world.env.as_contract(&world.vault.address, || {
            let mut settings = storage::settings(&world.env);
            let mut asset = settings.assets.get_unchecked(0);
            asset.token = witness.clone();
            settings.assets.set(0, asset);
            storage::save_settings(&world.env, &settings);
        });

        let (id, answers) = waiting_for_one_answer(&world);
        let paid = if by_running {
            pass(&world, WAIT);
            world.vault.run(&id)
        } else {
            world.vault.open(&id, &world.all(&answers.each_ref()))
        };
        assert!(matches!(paid, Status::Done(_)));
        assert_eq!(
            WitnessClient::new(&world.env, &witness).saw(),
            (paid, world.acme.clone(), 5_000 * USDC)
        );
    }
}

#[test]
fn any_one_signer_can_stop_a_waiting_payment() {
    for who in 0..3 {
        let world = World::new();
        let (id, action) = waiting(&world, 5_000 * USDC);
        let signer = world.people[who].wallet.clone();
        world.vault.stop(&signer, &id);
        let stopped = events::Stopped {
            question: id,
            signer: signer.clone(),
        };
        assert_eq!(
            world.env.events().all(),
            [stopped.to_xdr(&world.env, &world.vault.address)]
        );
        assert_eq!(
            world.vault.question(&id).status,
            Status::Stopped(action, signer)
        );
        world.assert_nothing_moved();
    }
}

#[test]
fn a_payment_can_be_stopped_until_the_moment_it_is_paid() {
    let world = World::new();
    let (id, _) = waiting(&world, 5_000 * USDC);
    pass(&world, WAIT + 1_000);
    world.vault.stop(&world.people[1].wallet, &id);
    assert_eq!(world.vault.try_run(&id), Err(Ok(Error::NotWaiting)));
    world.assert_nothing_moved();
}

#[test]
fn stopping_needs_the_signers_own_authorisation() {
    let world = World::new();
    let ama = &world.people[0].wallet;
    let (first, _) = waiting(&world, USDC);
    world.vault.stop(ama, &first);
    let auths = world.env.auths();
    assert_eq!(auths.len(), 1);
    assert_eq!(auths[0].0, *ama);
    assert!(
        matches!(&auths[0].1.function, AuthorizedFunction::Contract((_, name, _))
        if *name == soroban_sdk::symbol_short!("stop"))
    );

    let (second, action) = waiting(&world, USDC);
    let until = world.now() + WAIT;
    world.env.set_auths(&[]);
    assert!(world.vault.try_stop(ama, &second).is_err());
    assert_eq!(
        world.vault.question(&second).status,
        Status::Waiting(action, until)
    );
}

#[test]
fn strangers_cannot_stop_a_payment() {
    let world = World::new();
    let (id, _) = waiting(&world, 5_000 * USDC);
    // Being paid by the vault gives no say in it either.
    for stranger in [Address::generate(&world.env), world.acme.clone()] {
        assert_eq!(
            world.vault.try_stop(&stranger, &id),
            Err(Ok(Error::NotASigner))
        );
    }
    pass(&world, WAIT);
    assert!(matches!(world.vault.run(&id), Status::Done(_)));
}

#[test]
fn a_stopped_payment_stays_stopped() {
    let world = World::new();
    let (id, answers) = waiting_for_one_answer(&world);
    world.vault.stop(&world.people[0].wallet, &id);
    let stopped = world.vault.question(&id);
    // Straight away, and again once the wait would have been over.
    for seconds in [0, WAIT] {
        pass(&world, seconds);
        assert_eq!(world.vault.try_run(&id), Err(Ok(Error::NotWaiting)));
        // Every sealed answer matches, so this would have paid at once.
        assert_eq!(
            world.vault.try_open(&id, &world.all(&answers.each_ref())),
            Err(Ok(Error::AlreadyDecided))
        );
        assert_eq!(
            world.vault.try_stop(&world.people[1].wallet, &id),
            Err(Ok(Error::NotWaiting))
        );
    }
    assert_eq!(world.vault.question(&id), stopped);
    world.assert_nothing_moved();
}

/// Has a signer give up on a question, and makes sure that it really is over.
fn give_up(world: &World, id: u32, answers: &Vec<Answer>) {
    let ama = world.people[0].wallet.clone();
    let opens_at = world.vault.question(&id).opens_at;
    for early in [opens_at - 1, opens_at, opens_at + 599] {
        world.env.ledger().set_timestamp(early);
        assert_eq!(world.vault.try_stop(&ama, &id), Err(Ok(Error::TooEarly)));
    }
    world.env.ledger().set_timestamp(opens_at + 600);
    world.vault.stop(&ama, &id);
    let stopped = events::Stopped {
        question: id,
        signer: ama.clone(),
    };
    assert_eq!(
        world.env.events().all(),
        [stopped.to_xdr(&world.env, &world.vault.address)]
    );
    let question = world.vault.question(&id);
    assert_eq!(question.status, Status::Abandoned(ama.clone()));
    assert_eq!(
        world.vault.try_open(&id, answers),
        Err(Ok(Error::AlreadyDecided))
    );
    assert_eq!(world.vault.try_run(&id), Err(Ok(Error::NotWaiting)));
    assert_eq!(world.vault.try_stop(&ama, &id), Err(Ok(Error::NotWaiting)));
    assert_eq!(world.vault.question(&id), question);
}

#[test]
fn an_answer_held_back_cannot_pay_a_second_time() {
    let world = World::new();
    let id = world.ask();
    let action = world.pay("Acme", 5_000 * USDC);
    // Kofi's locked copy can't be read, so only he can open his answer. He waits until the others
    // have given up and paid the same invoice again.
    let answers = [world.seal(id, 0, &action), world.seal(id, 1, &action)];
    world.open_time(id);
    assert_eq!(
        world.vault.try_open(&id, &world.all(&[&answers[0]])),
        Err(Ok(Error::AnswersMissing))
    );
    give_up(&world, id, &world.all(&answers.each_ref()));
    world.assert_nothing_moved();
}

#[test]
fn a_payment_the_vault_could_not_afford_can_be_given_up() {
    let world = World::new();
    let id = world.ask();
    let action = world.pay("Acme", FUNDS + 1);
    let answers = [0, 1, 2].map(|who| world.seal(id, who, &action));
    let all = world.all(&answers.each_ref());
    world.open_time(id);
    assert_eq!(
        world.vault.try_open(&id, &all),
        Err(Ok(Error::PaymentFailed))
    );
    let issuer = soroban_sdk::token::StellarAssetClient::new(&world.env, &world.token.address);
    issuer.mint(&world.vault.address, &1);
    give_up(&world, id, &all);
    assert_eq!(world.token.balance(&world.acme), 0);
}

#[test]
fn only_a_signer_can_give_up_on_a_question() {
    let world = World::new();
    let id = world.ask();
    world.time_for_some(id);
    for stranger in [Address::generate(&world.env), world.acme.clone()] {
        assert_eq!(
            world.vault.try_stop(&stranger, &id),
            Err(Ok(Error::NotASigner))
        );
    }
    world.env.set_auths(&[]);
    assert!(world.vault.try_stop(&world.people[0].wallet, &id).is_err());
    assert_eq!(world.vault.question(&id).status, Status::Asked);
}

#[test]
fn a_settled_question_can_not_be_run_or_stopped() {
    let world = World::new();
    let ama = &world.people[0].wallet;
    let refused = |id: u32| {
        let before = world.vault.question(&id);
        assert_eq!(world.vault.try_run(&id), Err(Ok(Error::NotWaiting)));
        assert_eq!(world.vault.try_stop(ama, &id), Err(Ok(Error::NotWaiting)));
        assert_eq!(world.vault.question(&id), before);
    };

    let paid = world.ask();
    let action = world.pay("Acme", USDC);
    let answers = [0, 1, 2].map(|who| world.seal(paid, who, &action));
    world.open_time(paid);
    assert_eq!(world.vault.try_run(&paid), Err(Ok(Error::NotWaiting)));
    world.vault.open(&paid, &world.all(&answers.each_ref()));
    pass(&world, WAIT);
    refused(paid);
    assert_eq!(world.token.balance(&world.acme), USDC);

    let unanswered = world.ask();
    world.open_time(unanswered);
    world.vault.open(&unanswered, &world.all(&[]));
    pass(&world, WAIT);
    refused(unanswered);

    let never_asked = unanswered + 1;
    assert_eq!(
        world.vault.try_run(&never_asked),
        Err(Ok(Error::NoSuchQuestion))
    );
    assert_eq!(
        world.vault.try_stop(ama, &never_asked),
        Err(Ok(Error::NoSuchQuestion))
    );
}
