//! Many people doing random things at random times. After every step, the vault's promises are
//! checked against a separate record of who really signed what.

use std::cell::Cell;
use std::collections::BTreeMap;

use proptest::prelude::*;
use proptest::test_runner::TestRunner;
use soroban_sdk::testutils::Ledger;

use super::{World, FUNDS, USDC, WAIT};
use crate::{Action, Answer, Status};

const PEOPLE: usize = 5;
const NEEDED: usize = 3;

#[derive(Clone, Debug)]
enum Step {
    Ask {
        who: usize,
        notice: u64,
    },
    Seal {
        question: usize,
        who: usize,
        choice: usize,
    },
    /// Pretends to be someone else.
    Forge {
        question: usize,
        who: usize,
        claims: usize,
    },
    /// Opens a question, showing only some of the answers.
    Open {
        question: usize,
        shown: [bool; PEOPLE],
    },
    Wait {
        seconds: u64,
    },
    /// A whole question from start to finish, where some signers may stay silent.
    Round {
        choices: [Option<usize>; PEOPLE],
        shown: [bool; PEOPLE],
    },
}

/// Most people read the invoice correctly, so most answers are the first one.
fn choice() -> impl Strategy<Value = usize> {
    prop_oneof![8 => Just(0_usize), 1 => Just(1), 1 => Just(2)]
}

fn step() -> impl Strategy<Value = Step> {
    let person = 0..PEOPLE;
    prop_oneof![
        1 => (person.clone(), 60_u64..2_000).prop_map(|(who, notice)| Step::Ask { who, notice }),
        6 => (0_usize..3, person.clone(), choice())
            .prop_map(|(question, who, choice)| Step::Seal { question, who, choice }),
        1 => (0_usize..3, person.clone(), person)
            .prop_map(|(question, who, claims)| Step::Forge { question, who, claims }),
        3 => (0_usize..3, any::<[bool; PEOPLE]>())
            .prop_map(|(question, shown)| Step::Open { question, shown }),
        1 => (0_usize..3).prop_map(|question| Step::Open { question, shown: [true; PEOPLE] }),
        2 => prop_oneof![1_u64..900, Just(WAIT), Just(WAIT + 86_400)]
            .prop_map(|seconds| Step::Wait { seconds }),
        4 => (
            prop::array::uniform5(prop::option::weighted(0.8, choice())),
            prop::array::uniform5(prop::bool::weighted(0.8)),
        )
            .prop_map(|(choices, shown)| Step::Round { choices, shown }),
    ]
}

/// What really happened, kept apart from the vault.
#[derive(Default)]
struct Record {
    signed: BTreeMap<(u32, usize), Answer>,
    decided: BTreeMap<u32, Status>,
}

fn run(steps: std::vec::Vec<Step>, seen: &Seen) {
    let world = World::with(&["Ama", "Kofi", "Esi", "Yaw", "Abena"], 3);
    let choices = [
        world.pay("Acme", 10 * USDC),
        world.pay("Acme", 11 * USDC),
        world.pay("Osu Landlord", 10 * USDC),
    ];
    let mut record = Record::default();
    world.ask();
    // Questions are chosen counting back from the newest.
    let pick = |back: usize| {
        let latest = world.vault.latest();
        latest.saturating_sub(u32::try_from(back).unwrap()).max(1)
    };

    for step in steps {
        match step {
            Step::Ask { who, notice } => {
                let opens_at = world.now() + notice;
                world
                    .vault
                    .ask(&world.people[who].wallet, &world.text("Rent"), &opens_at);
            }
            Step::Seal {
                question,
                who,
                choice,
            } => {
                let id = pick(question);
                let answer = world.answer(who, &choices[choice]);
                let hash = world.hash(id, who, &answer);
                let in_time = world.now() + 30 < world.vault.question(&id).opens_at;
                let done = world
                    .vault
                    .try_seal(
                        &id,
                        &answer.signer,
                        &hash,
                        &world.sign(who, &hash),
                        &world.locked(),
                    )
                    .is_ok();
                assert_eq!(done, in_time && !record.signed.contains_key(&(id, who)));
                if done {
                    record.signed.insert((id, who), answer);
                }
            }
            Step::Forge {
                question,
                who,
                claims,
            } => {
                if who != claims {
                    let id = pick(question);
                    let hash = world.hash(id, claims, &world.answer(claims, &choices[1]));
                    let claimed = &world.people[claims].wallet;
                    let forged = world.sign(who, &hash);
                    assert!(world
                        .vault
                        .try_seal(&id, claimed, &hash, &forged, &world.locked())
                        .is_err());
                }
            }
            Step::Open { question, shown } => {
                let id = pick(question);
                open(&world, &record, id, shown);
            }
            Step::Round {
                choices: chosen,
                shown,
            } => {
                let id = world.ask();
                for (who, choice) in chosen.iter().enumerate() {
                    if let Some(choice) = choice {
                        let answer = world.seal(id, who, &choices[*choice]);
                        record.signed.insert((id, who), answer);
                    }
                }
                world.open_time(id);
                check(&world, &mut record);
                open(&world, &record, id, shown);
            }
            Step::Wait { seconds } => world.env.ledger().set_timestamp(world.now() + seconds),
        }
        check(&world, &mut record);
    }

    for status in record.decided.values() {
        let ending = match status {
            Status::Paid(_) => &seen.paid,
            Status::Waiting(..) => &seen.waiting,
            Status::NoMatch | Status::Asked => &seen.no_match,
        };
        ending.set(ending.get() + 1);
    }
}

/// Opens a question with the chosen answers. The vault may refuse. `check` then makes sure that
/// whatever it did was allowed.
fn open(world: &World, record: &Record, id: u32, shown: [bool; PEOPLE]) {
    let answers: std::vec::Vec<&Answer> = (0..PEOPLE)
        .filter(|who| shown[*who])
        .filter_map(|who| record.signed.get(&(id, who)))
        .collect();
    let _ = world.vault.try_open(&id, &world.all(&answers));
}

fn check(world: &World, record: &mut Record) {
    let mut left = 0;
    for id in 1..=world.vault.latest() {
        let question = world.vault.question(&id);
        let signed: std::vec::Vec<&Action> = record
            .signed
            .range((id, 0)..=(id, PEOPLE))
            .map(|(_, answer)| &answer.action)
            .collect();
        let backers = |wanted: &Action| signed.iter().filter(|a| **a == wanted).count();

        match &question.status {
            Status::Paid(payment) => {
                left += payment.amount;
                let action = Action::Pay(payment.clone());
                assert!(backers(&action) >= NEEDED, "paid without enough signers");
                assert_eq!(
                    backers(&action),
                    signed.len(),
                    "paid at once despite a difference"
                );
            }
            Status::Waiting(action, until) => {
                assert!(backers(action) >= NEEDED, "waiting without enough signers");
                assert!(*until >= question.opens_at + WAIT, "the wait was cut short");
            }
            Status::NoMatch | Status::Asked => {}
        }
        if question.status != Status::Asked {
            assert!(world.now() >= question.opens_at, "opened early");
        }
        // Once decided, a question stays decided. Only a waiting one can still become paid.
        if let Some(before) = record.decided.get(&id) {
            let hurried =
                matches!(before, Status::Waiting(..)) && matches!(question.status, Status::Paid(_));
            assert!(before == &question.status || hurried, "a decision changed");
        }
        if question.status != Status::Asked {
            record.decided.insert(id, question.status);
        }
    }
    let balance = world.token.balance(&world.vault.address);
    assert_eq!(balance, FUNDS - left, "money left without a paid question");
}

/// How each question of a run ended.
#[derive(Default)]
struct Seen {
    paid: Cell<u32>,
    waiting: Cell<u32>,
    no_match: Cell<u32>,
}

#[test]
fn the_vaults_promises_hold_whatever_people_do() {
    let config = ProptestConfig {
        cases: 128,
        failure_persistence: None,
        ..ProptestConfig::default()
    };
    let seen = Seen::default();
    TestRunner::new(config)
        .run(&prop::collection::vec(step(), 1..40), |steps| {
            run(steps, &seen);
            Ok(())
        })
        .unwrap();
    // A run where nothing ever happens would prove nothing.
    for ending in [&seen.paid, &seen.waiting, &seen.no_match] {
        assert!(
            ending.get() >= 50,
            "one kind of ending came up only {} times",
            ending.get()
        );
    }
}
