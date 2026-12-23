use soroban_sdk::testutils::{Events as _, Ledger};
use soroban_sdk::{vec, Event};

use super::{World, DAY, FUNDS, USDC, WAIT};
use crate::{events, Action, Answer, Error, Payment, Status};

fn paid(status: &Status) -> bool {
    matches!(status, Status::Done(_))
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

    assert_eq!(status, Status::Done(action));
    assert_eq!(world.token.balance(&world.acme), 5_000 * USDC);
    assert_eq!(
        world.token.balance(&world.vault.address),
        FUNDS - 5_000 * USDC
    );
    let question = world.vault.question(&id);
    assert_eq!(question.status, status);
    assert_eq!(question.answers, world.all(&answers.each_ref()));
}

/// Otherwise two signers could ask, answer and pay before the third even knows.
#[test]
fn a_payment_waits_for_a_signer_who_never_answered() {
    let world = World::new();
    let id = world.vault.ask(
        &world.people[0].wallet,
        &world.text("Invoice 1042"),
        &(world.now() + 60),
    );
    let action = world.pay("Acme", 5_000 * USDC);
    let answers = [world.seal(id, 0, &action), world.seal(id, 1, &action)];
    world.open_time(id);
    let until = world.now() + WAIT;
    let status = world.vault.open(&id, &world.all(&answers.each_ref()));
    assert_eq!(status, Status::Waiting(action.clone(), until));
    world.assert_nothing_moved();

    let away = &world.people[2].wallet;
    world.vault.stop(away, &id);
    let status = world.vault.question(&id).status;
    assert_eq!(status, Status::Stopped(action, away.clone()));
}

#[test]
fn a_signer_who_never_answers_cannot_block_a_payment_by_that() {
    let world = World::new();
    let id = world.ask();
    let action = world.pay("Acme", 5_000 * USDC);
    let answers = [world.seal(id, 0, &action), world.seal(id, 2, &action)];
    world.open_time(id);
    world.vault.open(&id, &world.all(&answers.each_ref()));
    world.env.ledger().set_timestamp(world.now() + WAIT);
    assert!(paid(&world.vault.run(&id)));
    assert_eq!(world.token.balance(&world.acme), 5_000 * USDC);
}

#[test]
fn opening_needs_nobodys_permission() {
    let world = World::new();
    let id = world.ask();
    let action = world.pay("Acme", USDC);
    let answers = [0, 1, 2].map(|who| world.seal(id, who, &action));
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
    let hidden = world.seal(id, 2, &world.pay("Acme", 4_500 * USDC));
    let some = world.all(&answers.each_ref());
    world.time_for_some(id);
    let waiting = Status::Waiting(action, world.now() + WAIT);
    assert_eq!(world.vault.open(&id, &some), waiting);

    // Whoever hid it can't keep it off the record, and adding it doesn't start the wait again.
    world.env.ledger().set_timestamp(world.now() + 1_000);
    let [first, second] = &answers;
    let all = world.all(&[&hidden, first, second]);
    assert_eq!(world.vault.open(&id, &all), waiting);
    assert_eq!(world.vault.question(&id).answers, all);
    for not_more in [&some, &all, &world.all(&[&hidden, first])] {
        assert_eq!(
            world.vault.try_open(&id, not_more),
            Err(Ok(Error::AlreadyDecided))
        );
    }
    assert_eq!(world.vault.question(&id).answers, all);
    world.assert_nothing_moved();
}

#[test]
fn every_answer_gets_a_head_start_before_a_payment_waits() {
    let world = World::new();
    let id = world.ask();
    let action = world.pay("Acme", 5_000 * USDC);
    let answers = [0, 1, 2].map(|who| world.seal(id, who, &action));
    let some = world.all(&[&answers[0], &answers[1]]);
    let opens_at = world.vault.question(&id).opens_at;
    for early in [opens_at, opens_at + 599] {
        world.env.ledger().set_timestamp(early);
        assert_eq!(
            world.vault.try_open(&id, &some),
            Err(Ok(Error::AnswersMissing))
        );
    }
    world.env.ledger().set_timestamp(opens_at + 600);
    assert!(matches!(world.vault.open(&id, &some), Status::Waiting(..)));
}

#[test]
fn a_missing_answer_that_agrees_ends_the_wait() {
    let world = World::new();
    let id = world.ask();
    let action = world.pay("Acme", 5_000 * USDC);
    let answers = [0, 1, 2].map(|who| world.seal(id, who, &action));
    world.time_for_some(id);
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
    world.time_for_some(id);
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
fn hiding_answers_never_calls_a_payment_off() {
    let world = World::new();
    let id = world.ask();
    let action = world.pay("Acme", 5_000 * USDC);
    let answers = [world.seal(id, 0, &action), world.seal(id, 1, &action)];
    let opens_at = world.vault.question(&id).opens_at;
    for late in [opens_at + 600, opens_at + DAY - 1] {
        world.env.ledger().set_timestamp(late);
        for some in [world.all(&[]), world.all(&[&answers[0]])] {
            assert_eq!(
                world.vault.try_open(&id, &some),
                Err(Ok(Error::AnswersMissing))
            );
        }
    }
    let status = world.vault.open(&id, &world.all(&answers.each_ref()));
    assert_eq!(status, Status::Waiting(action, world.now() + WAIT));
}

#[test]
fn a_question_too_few_people_answered_closes() {
    let world = World::new();
    let nobody = world.ask();
    world.open_time(nobody);
    assert_eq!(world.vault.open(&nobody, &world.all(&[])), Status::NoMatch);

    let id = world.ask();
    let only = world.seal(id, 0, &world.pay("Acme", USDC));
    world.open_time(id);
    let all = world.all(&[&only]);
    assert_eq!(world.vault.open(&id, &all), Status::NoMatch);
    assert_eq!(world.vault.question(&id).answers, all);
    world.assert_nothing_moved();
}

#[test]
fn every_answer_gets_a_head_start_before_a_question_fails() {
    let world = World::with(&["Ama", "Kofi", "Esi", "Yaw", "Abena"], 3);
    let id = world.ask();
    let shown = world.seal(id, 0, &world.pay("Acme", USDC));
    world.seal(id, 1, &world.pay("Osu Landlord", USDC));
    let opens_at = world.vault.question(&id).opens_at;
    // Whatever is left out, too few can match. But then nobody would see what was left out.
    for some in [world.all(&[]), world.all(&[&shown])] {
        for early in [opens_at, opens_at + 599] {
            world.env.ledger().set_timestamp(early);
            assert_eq!(
                world.vault.try_open(&id, &some),
                Err(Ok(Error::AnswersMissing))
            );
        }
    }
    world.env.ledger().set_timestamp(opens_at + 600);
    let status = world.vault.open(&id, &world.all(&[&shown]));
    assert_eq!(status, Status::NoMatch);
}

#[test]
fn answers_stay_shut_until_their_time() {
    let world = World::new();
    let id = world.ask();
    let action = world.pay("Acme", USDC);
    let answers = [0, 1, 2].map(|who| world.seal(id, who, &action));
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
    for late in [opens_at + DAY, opens_at + WAIT] {
        world.env.ledger().set_timestamp(late);
        assert_eq!(
            world.vault.try_open(&id, &world.all(&answers.each_ref())),
            Err(Ok(Error::TooLate))
        );
    }
    world.assert_nothing_moved();
}

#[test]
fn a_missing_answer_can_be_added_until_the_wait_is_over() {
    let world = World::new();
    let id = world.ask();
    let action = world.pay("Acme", USDC);
    let answers = [world.seal(id, 0, &action), world.seal(id, 1, &action)];
    let hidden = world.seal(id, 2, &world.pay("Acme", 2 * USDC));
    // The very last moment to open it, so nothing can start to wait later than this.
    let opens_at = world.vault.question(&id).opens_at;
    world.env.ledger().set_timestamp(opens_at + DAY - 1);
    let waiting = world.vault.open(&id, &world.all(&answers.each_ref()));
    assert_eq!(waiting, Status::Waiting(action, world.now() + WAIT));

    world.env.ledger().set_timestamp(world.now() + WAIT);
    let [first, second] = &answers;
    let all = world.all(&[first, second, &hidden]);
    assert_eq!(world.vault.open(&id, &all), waiting);
    assert_eq!(world.vault.question(&id).answers, all);
}

#[test]
fn no_answer_can_be_added_once_a_sealed_one_may_be_gone() {
    let world = World::new();
    let id = world.ask();
    let action = world.pay("Acme", USDC);
    let answers = [0, 1, 2].map(|who| world.seal(id, who, &action));
    let opens_at = world.vault.question(&id).opens_at;
    world.time_for_some(id);
    let some = world.all(&[&answers[0], &answers[1]]);
    assert!(matches!(world.vault.open(&id, &some), Status::Waiting(..)));
    world.env.ledger().set_timestamp(opens_at + WAIT + DAY);
    assert_eq!(
        world.vault.try_open(&id, &world.all(&answers.each_ref())),
        Err(Ok(Error::TooLate))
    );
}

#[test]
fn a_late_opening_still_leaves_the_whole_wait_to_object() {
    let world = World::new();
    let id = world.ask();
    let action = world.pay("Acme", USDC);
    let answers = [world.seal(id, 0, &action), world.seal(id, 1, &action)];
    world.seal(id, 2, &world.pay("Acme", 2 * USDC));
    world.open_time(id);
    world.env.ledger().set_timestamp(world.now() + DAY - 1);
    let status = world.vault.open(&id, &world.all(&answers.each_ref()));
    assert_eq!(status, Status::Waiting(action, world.now() + WAIT));
}

#[test]
fn a_paid_question_never_pays_again() {
    let world = World::new();
    let id = world.ask();
    let action = world.pay("Acme", 5_000 * USDC);
    let answers = [0, 1, 2].map(|who| world.seal(id, who, &action));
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

    let other_asset = Action::Pay(Payment {
        payee: world.text("Acme"),
        asset: world.text("EURC"),
        amount: USDC,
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
    let answers = [0, 1, 2].map(|who| world.seal(id, who, &action));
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
