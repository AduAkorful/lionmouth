use soroban_sdk::testutils::{Events as _, Ledger};
use soroban_sdk::{vec, Event};

use super::{World, FUNDS, USDC, WAIT};
use crate::{events, Action, Answer, Error, Payment, Status};

fn paid(status: &Status) -> bool {
    matches!(status, Status::Paid(_))
}

#[test]
fn matching_answers_pay_at_once() {
    let world = World::new();
    let id = world.ask();
    let action = world.pay("Acme", 5_000 * USDC);
    let answers = [0, 1, 2].map(|who| world.seal(id, who, &action));
    world.open_time(id);

    let status = world.vault.open(&id, &world.all(&answers.each_ref()));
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

    let Action::Pay(payment) = action;
    assert_eq!(status, Status::Paid(payment));
    assert_eq!(world.token.balance(&world.acme), 5_000 * USDC);
    assert_eq!(
        world.token.balance(&world.vault.address),
        FUNDS - 5_000 * USDC
    );
    let question = world.vault.question(&id);
    assert_eq!(question.status, status);
    assert_eq!(question.answers, world.all(&answers.each_ref()));
}

#[test]
fn a_signer_who_never_answers_does_not_hold_anyone_up() {
    let world = World::new();
    let id = world.ask();
    let action = world.pay("Acme", 5_000 * USDC);
    let answers = [world.seal(id, 0, &action), world.seal(id, 2, &action)];
    world.open_time(id);
    assert!(paid(
        &world.vault.open(&id, &world.all(&answers.each_ref()))
    ));
}

#[test]
fn opening_needs_nobodys_permission() {
    let world = World::new();
    let id = world.ask();
    let action = world.pay("Acme", USDC);
    let answers = [world.seal(id, 0, &action), world.seal(id, 1, &action)];
    world.open_time(id);
    world.env.set_auths(&[]);
    assert!(paid(
        &world.vault.open(&id, &world.all(&answers.each_ref()))
    ));
}

#[test]
fn one_fooled_signer_cannot_move_money() {
    let world = World::new();
    let id = world.ask();
    let fooled = world.seal(id, 0, &world.pay("Osu Landlord", 5_000 * USDC));
    let careful = world.seal(id, 1, &world.pay("Acme", 5_000 * USDC));
    world.open_time(id);
    let status = world.vault.open(&id, &world.all(&[&fooled, &careful]));
    assert_eq!(status, Status::NoMatch);
    world.assert_nothing_moved();
    // Everyone can see who said what.
    assert_eq!(
        world.vault.question(&id).answers,
        world.all(&[&fooled, &careful])
    );
}

#[test]
fn a_single_unit_of_difference_is_not_a_match() {
    let world = World::new();
    let id = world.ask();
    let answers = [
        world.seal(id, 0, &world.pay("Acme", 5_000 * USDC)),
        world.seal(id, 1, &world.pay("Acme", 5_000 * USDC + 1)),
    ];
    world.open_time(id);
    assert_eq!(
        world.vault.open(&id, &world.all(&answers.each_ref())),
        Status::NoMatch
    );
    world.assert_nothing_moved();
}

#[test]
fn someone_disagreeing_makes_the_payment_wait() {
    let world = World::new();
    let id = world.ask();
    let action = world.pay("Acme", 5_000 * USDC);
    let answers = [
        world.seal(id, 0, &action),
        world.seal(id, 1, &world.pay("Acme", 4_500 * USDC)),
        world.seal(id, 2, &action),
    ];
    world.open_time(id);
    let status = world.vault.open(&id, &world.all(&answers.each_ref()));
    assert_eq!(status, Status::Waiting(action, world.now() + WAIT));
    world.assert_nothing_moved();
    // Nobody can skip the wait by opening it again without the answer that differs.
    assert_eq!(
        world
            .vault
            .try_open(&id, &world.all(&[&answers[0], &answers[2]])),
        Err(Ok(Error::AlreadyDecided))
    );
    world.assert_nothing_moved();
}

#[test]
fn hiding_an_answer_that_differs_does_not_help() {
    let world = World::new();
    let id = world.ask();
    let action = world.pay("Acme", 5_000 * USDC);
    let answers = [world.seal(id, 0, &action), world.seal(id, 1, &action)];
    world.seal(id, 2, &world.pay("Acme", 4_500 * USDC));
    world.open_time(id);
    let status = world.vault.open(&id, &world.all(&answers.each_ref()));
    assert_eq!(status, Status::Waiting(action, world.now() + WAIT));
    world.assert_nothing_moved();
}

#[test]
fn a_missing_answer_that_agrees_ends_the_wait() {
    let world = World::new();
    let id = world.ask();
    let action = world.pay("Acme", 5_000 * USDC);
    let answers = [0, 1, 2].map(|who| world.seal(id, who, &action));
    world.open_time(id);
    let first = world
        .vault
        .open(&id, &world.all(&[&answers[0], &answers[1]]));
    assert!(matches!(first, Status::Waiting(..)));
    world.assert_nothing_moved();
    assert!(paid(
        &world.vault.open(&id, &world.all(&answers.each_ref()))
    ));
    assert_eq!(world.token.balance(&world.acme), 5_000 * USDC);
}

#[test]
fn a_waiting_payment_cannot_be_cancelled_by_opening_less() {
    let world = World::new();
    let id = world.ask();
    let action = world.pay("Acme", 5_000 * USDC);
    let answers = [0, 1, 2].map(|who| world.seal(id, who, &action));
    world.open_time(id);
    world
        .vault
        .open(&id, &world.all(&[&answers[0], &answers[1]]));
    let waiting = world.vault.question(&id);
    world.env.ledger().set_timestamp(world.now() + WAIT);
    for fewer in [world.all(&[]), world.all(&[&answers[0]])] {
        assert_eq!(
            world.vault.try_open(&id, &fewer),
            Err(Ok(Error::AlreadyDecided))
        );
    }
    assert_eq!(world.vault.question(&id), waiting);
}

#[test]
fn a_result_a_missing_answer_could_change_is_not_settled_early() {
    let world = World::new();
    let id = world.ask();
    let action = world.pay("Acme", 5_000 * USDC);
    let answers = [0, 1, 2].map(|who| world.seal(id, who, &action));
    world.open_time(id);
    for some in [world.all(&[]), world.all(&[&answers[0]])] {
        assert_eq!(
            world.vault.try_open(&id, &some),
            Err(Ok(Error::AnswersMissing))
        );
    }
    assert!(paid(
        &world.vault.open(&id, &world.all(&answers.each_ref()))
    ));
}

#[test]
fn answers_still_missing_after_the_wait_no_longer_count() {
    let world = World::new();
    let id = world.ask();
    let action = world.pay("Acme", 5_000 * USDC);
    let only = world.seal(id, 0, &action);
    world.seal(id, 1, &action);
    world.open_time(id);
    world.env.ledger().set_timestamp(world.now() + WAIT);
    assert_eq!(world.vault.open(&id, &world.all(&[&only])), Status::NoMatch);
}

#[test]
fn a_question_too_few_people_answered_closes() {
    let world = World::new();
    for answered in [0, 1] {
        let id = world.ask();
        for who in 0..answered {
            world.seal(id, who, &world.pay("Acme", USDC));
        }
        world.open_time(id);
        assert_eq!(world.vault.open(&id, &world.all(&[])), Status::NoMatch);
    }
    world.assert_nothing_moved();
}

#[test]
fn answers_stay_shut_until_their_time() {
    let world = World::new();
    let id = world.ask();
    let action = world.pay("Acme", USDC);
    let answers = [world.seal(id, 0, &action), world.seal(id, 1, &action)];
    let opens_at = world.vault.question(&id).opens_at;
    world.env.ledger().set_timestamp(opens_at - 1);
    assert_eq!(
        world.vault.try_open(&id, &world.all(&answers.each_ref())),
        Err(Ok(Error::TooEarly))
    );
    world.env.ledger().set_timestamp(opens_at);
    assert!(paid(
        &world.vault.open(&id, &world.all(&answers.each_ref()))
    ));
}

#[test]
fn an_old_question_expires() {
    let world = World::new();
    let id = world.ask();
    let action = world.pay("Acme", USDC);
    let answers = [world.seal(id, 0, &action), world.seal(id, 1, &action)];
    let opens_at = world.vault.question(&id).opens_at;
    world.env.ledger().set_timestamp(opens_at + WAIT + 86_400);
    assert_eq!(
        world.vault.try_open(&id, &world.all(&answers.each_ref())),
        Err(Ok(Error::TooLate))
    );
    world.assert_nothing_moved();
}

#[test]
fn a_late_opening_still_leaves_the_whole_wait_to_object() {
    let world = World::new();
    let id = world.ask();
    let action = world.pay("Acme", USDC);
    let answers = [world.seal(id, 0, &action), world.seal(id, 1, &action)];
    world.seal(id, 2, &world.pay("Acme", 2 * USDC));
    world.open_time(id);
    world.env.ledger().set_timestamp(world.now() + WAIT + 1_000);
    let status = world.vault.open(&id, &world.all(&answers.each_ref()));
    assert_eq!(status, Status::Waiting(action, world.now() + WAIT));
}

#[test]
fn a_paid_question_never_pays_again() {
    let world = World::new();
    let id = world.ask();
    let action = world.pay("Acme", 5_000 * USDC);
    let answers = [world.seal(id, 0, &action), world.seal(id, 1, &action)];
    world.open_time(id);
    let all = world.all(&answers.each_ref());
    world.vault.open(&id, &all);
    assert_eq!(
        world.vault.try_open(&id, &all),
        Err(Ok(Error::AlreadyDecided))
    );
    assert_eq!(world.token.balance(&world.acme), 5_000 * USDC);
}

#[test]
fn an_answer_only_opens_with_the_words_that_were_signed() {
    let world = World::new();
    let id = world.ask();
    let action = world.pay("Acme", 5_000 * USDC);
    let real = world.seal(id, 0, &action);
    world.seal(id, 1, &action);
    world.open_time(id);
    let mut other_secret = real.clone();
    other_secret.secret = world.answer(1, &action).secret;
    for changed in [
        world.answer(0, &world.pay("Acme", 5_001 * USDC)),
        world.answer(0, &world.pay("Osu Landlord", 5_000 * USDC)),
        other_secret,
    ] {
        assert_eq!(
            world.vault.try_open(&id, &world.all(&[&changed])),
            Err(Ok(Error::NotWhatWasSealed))
        );
    }
}

#[test]
fn copying_another_signers_sealed_answer_is_useless() {
    let world = World::new();
    let id = world.ask();
    let amas = world.seal(id, 0, &world.pay("Acme", 5_000 * USDC));
    // Kofi signs Ama's hash without knowing what it says.
    let hash = world.hash(id, 0, &amas);
    let kofi = &world.people[1].wallet;
    world
        .vault
        .seal(&id, kofi, &hash, &world.sign(1, &hash), &world.locked());
    world.open_time(id);
    let copied = Answer {
        signer: kofi.clone(),
        ..amas.clone()
    };
    assert_eq!(
        world.vault.try_open(&id, &world.all(&[&amas, &copied])),
        Err(Ok(Error::NotWhatWasSealed))
    );
}

#[test]
fn an_answer_belongs_to_one_question() {
    let world = World::new();
    let (first, second) = (world.ask(), world.ask());
    let answer = world.seal(first, 0, &world.pay("Acme", 5_000 * USDC));
    let hash = world.hash(first, 0, &answer);
    world.vault.seal(
        &second,
        &answer.signer,
        &hash,
        &world.sign(0, &hash),
        &world.locked(),
    );
    world.open_time(second);
    assert_eq!(
        world.vault.try_open(&second, &world.all(&[&answer])),
        Err(Ok(Error::NotWhatWasSealed))
    );
}

#[test]
fn one_signer_cannot_count_twice() {
    let world = World::new();
    let id = world.ask();
    let answer = world.seal(id, 0, &world.pay("Acme", 5_000 * USDC));
    world.open_time(id);
    assert_eq!(
        world.vault.try_open(&id, &world.all(&[&answer, &answer])),
        Err(Ok(Error::AnswerRepeated))
    );
    let never_sealed = world.answer(1, &world.pay("Acme", 5_000 * USDC));
    assert_eq!(
        world
            .vault
            .try_open(&id, &world.all(&[&answer, &never_sealed])),
        Err(Ok(Error::NothingSealed))
    );
}

#[test]
fn answers_the_vault_could_not_act_on_are_refused() {
    let world = World::new();
    let id = world.ask();
    let nobody = world.seal(id, 0, &world.pay("Nobody", USDC));
    let wrong_case = world.seal(id, 1, &world.pay("ACME", USDC));
    let nothing = world.seal(id, 2, &world.pay("Acme", 0));
    world.open_time(id);
    let refused = |answer: &Answer| world.vault.try_open(&id, &world.all(&[answer]));
    assert_eq!(refused(&nobody), Err(Ok(Error::UnknownPayee)));
    assert_eq!(refused(&wrong_case), Err(Ok(Error::UnknownPayee)));
    assert_eq!(refused(&nothing), Err(Ok(Error::WrongAmount)));

    let Action::Pay(payment) = world.pay("Acme", USDC);
    let other_asset = Action::Pay(Payment {
        asset: world.text("EURC"),
        ..payment
    });
    assert_eq!(
        refused(&world.answer(0, &other_asset)),
        Err(Ok(Error::UnknownAsset))
    );
    let negative = world.answer(0, &world.pay("Acme", -5 * USDC));
    assert_eq!(refused(&negative), Err(Ok(Error::WrongAmount)));
}

#[test]
fn a_payment_the_vault_cannot_afford_can_be_tried_again() {
    let world = World::new();
    let id = world.ask();
    let action = world.pay("Acme", FUNDS + 1);
    let answers = [world.seal(id, 0, &action), world.seal(id, 1, &action)];
    world.open_time(id);
    let all = world.all(&answers.each_ref());
    assert_eq!(
        world.vault.try_open(&id, &all),
        Err(Ok(Error::PaymentFailed))
    );
    assert_eq!(world.vault.question(&id).status, Status::Asked);
    world.assert_nothing_moved();

    let issuer = soroban_sdk::token::StellarAssetClient::new(&world.env, &world.token.address);
    issuer.mint(&world.vault.address, &1);
    assert!(paid(&world.vault.open(&id, &all)));
    assert_eq!(world.token.balance(&world.vault.address), 0);
}

#[test]
fn three_of_five_can_outvote_two_after_a_wait() {
    let world = World::with(&["Ama", "Kofi", "Esi", "Yaw", "Abena"], 3);
    let id = world.ask();
    let good = world.pay("Acme", 5_000 * USDC);
    let bad = world.pay("Osu Landlord", 5_000 * USDC);
    let answers = [
        world.seal(id, 0, &bad),
        world.seal(id, 1, &good),
        world.seal(id, 2, &bad),
        world.seal(id, 3, &good),
        world.seal(id, 4, &good),
    ];
    world.open_time(id);
    let status = world.vault.open(&id, &world.all(&answers.each_ref()));
    assert_eq!(status, Status::Waiting(good, world.now() + WAIT));
}

#[test]
fn an_empty_vault_address_book_pays_nobody() {
    let world = World::new();
    let id = world.ask();
    world.open_time(id);
    assert_eq!(world.vault.open(&id, &vec![&world.env]), Status::NoMatch);
}
