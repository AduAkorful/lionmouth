//! Many people doing random things at random times. After every step, the vault's promises are
//! checked against a separate record of who really signed what.

use std::cell::Cell;
use std::collections::{BTreeMap, BTreeSet};

use proptest::prelude::*;
use proptest::test_runner::TestRunner;
use soroban_sdk::testutils::{Address as _, Ledger};
use soroban_sdk::Address;

use super::{person, Person, World, DAY, FUNDS, USDC, WAIT};
use crate::{Action, Answer, Change, Status};

const PEOPLE: usize = 5;
const NEEDED: usize = 3;
const HEAD_START: u64 = 600;
const MONTH: u64 = 30 * DAY;
/// Stands for someone who isn't a signer.
const STRANGER: usize = PEOPLE;
/// The signer whose place someone else may get.
const LEAVING: usize = PEOPLE - 1;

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
    /// Hands in what someone really signed, without asking them.
    Replay {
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
    Run {
        question: usize,
    },
    Stop {
        question: usize,
        who: usize,
    },
    Wait {
        seconds: u64,
    },
    /// A whole question from start to finish, where some signers may stay silent.
    Round {
        choices: [Option<usize>; PEOPLE],
        shown: [bool; PEOPLE],
        delay: u64,
        then: Then,
    },
}

/// What happens to a question once it is opened.
#[derive(Clone, Copy, Debug)]
enum Then {
    Leave,
    Run { after: u64 },
    Stop { who: usize },
}

/// How many things there are to answer: two payments, two calls of which one takes money, a new payee
/// and a new signer.
const CHOICES: usize = 6;

/// Most people read the invoice correctly, so most answers are the first one.
fn choice() -> impl Strategy<Value = usize> {
    prop_oneof![8 => Just(0_usize), 5 => 1..CHOICES]
}

fn then() -> impl Strategy<Value = Then> {
    prop_oneof![
        2 => Just(Then::Leave),
        4 => prop_oneof![1 => Just(WAIT - 1), 8 => WAIT..WAIT + DAY, 1 => Just(WAIT + DAY)]
            .prop_map(|after| Then::Run { after }),
        4 => (0..=STRANGER).prop_map(|who| Then::Stop { who }),
    ]
}

/// What each signer answers in a round. Now and then everyone does, and agrees, or everyone but one.
fn answers() -> impl Strategy<Value = [Option<usize>; PEOPLE]> {
    prop_oneof![
        3 => (0_usize..4).prop_map(|choice| [Some(choice); PEOPLE]),
        2 => (0..=PEOPLE, 4..CHOICES).prop_map(|(differs, choice)| {
            std::array::from_fn(|who| Some(if who == differs { 0 } else { choice }))
        }),
        3 => prop::array::uniform5(prop::option::weighted(0.8, choice())),
    ]
}

fn shown() -> impl Strategy<Value = [bool; PEOPLE]> {
    prop_oneof![
        1 => Just([true; PEOPLE]),
        2 => prop::array::uniform5(prop::bool::weighted(0.7)),
    ]
}

fn step() -> impl Strategy<Value = Step> {
    let person = 0..PEOPLE;
    prop_oneof![
        1 => (person.clone(), 60_u64..2_000).prop_map(|(who, notice)| Step::Ask { who, notice }),
        6 => (0_usize..3, person.clone(), choice())
            .prop_map(|(question, who, choice)| Step::Seal { question, who, choice }),
        1 => (0_usize..3, person.clone(), choice())
            .prop_map(|(question, who, choice)| Step::Replay { question, who, choice }),
        1 => (0_usize..3, person.clone(), person)
            .prop_map(|(question, who, claims)| Step::Forge { question, who, claims }),
        3 => (0_usize..3, any::<[bool; PEOPLE]>())
            .prop_map(|(question, shown)| Step::Open { question, shown }),
        1 => (0_usize..3).prop_map(|question| Step::Open { question, shown: [true; PEOPLE] }),
        3 => (0_usize..3).prop_map(|question| Step::Run { question }),
        1 => (0_usize..3, 0..=STRANGER)
            .prop_map(|(question, who)| Step::Stop { question, who }),
        2 => prop_oneof![1_u64..900, Just(WAIT), Just(WAIT + DAY)]
            .prop_map(|seconds| Step::Wait { seconds }),
        9 => (
            answers(),
            shown(),
            prop_oneof![1 => 0..HEAD_START, 2 => Just(HEAD_START)],
            then(),
        )
            .prop_map(|(choices, shown, delay, then)| Step::Round { choices, shown, delay, then }),
    ]
}

/// What really happened, kept apart from the vault.
#[derive(Default)]
struct Record {
    signed: BTreeMap<(u32, usize), Answer>,
    /// How each question last stood, once it was opened.
    decided: BTreeMap<u32, Status>,
    /// How many answers each question showed.
    shown: BTreeMap<u32, u32>,
    /// Questions someone ran after their whole wait.
    ran: BTreeSet<u32>,
    /// Questions a signer ended, while they waited or because nothing came of them.
    stopped: BTreeMap<u32, Address>,
    /// When a signer last kept someone's place for them, and the newest question at that time.
    objected: BTreeMap<usize, (u64, u32)>,
    /// Questions up to this one ended when the signers changed, unless they were settled by then.
    called_off: u32,
}

impl Record {
    /// When a question's wait ends, if it is waiting.
    fn waits_until(&self, id: u32) -> Option<u64> {
        match self.decided.get(&id) {
            Some(Status::Waiting(_, until)) => Some(*until),
            _ => None,
        }
    }
}

fn run(steps: std::vec::Vec<Step>, seen: &Seen) {
    let mut world = World::with(&["Ama", "Kofi", "Esi", "Yaw", "Abena"], 3);
    let mut next = Some(person(&world.env, "Abena", 9));
    let choices: [Action; CHOICES] = [
        world.pay("Acme", 10 * USDC),
        world.pay("Acme", 11 * USDC),
        world.deposit(12 * USDC),
        world.set_fee(200),
        world.add_payee("Kwik Print", &Address::generate(&world.env)),
        world.replace_signer("Abena", next.as_ref().unwrap()),
    ];
    let mut record = Record::default();
    world.ask();

    for step in steps {
        // Questions are chosen counting back from the newest.
        let latest = world.vault.latest();
        let pick = |back: usize| latest.saturating_sub(u32::try_from(back).unwrap()).max(1);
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
            } => seal(&world, &mut record, pick(question), who, &choices[choice]),
            Step::Replay {
                question,
                who,
                choice,
            } => replay(&world, &record, pick(question), who, &choices[choice]),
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
            Step::Run { question } => run_payment(&world, &mut record, pick(question)),
            Step::Stop { question, who } => {
                stop_payment(&world, &mut record, pick(question), who);
            }
            Step::Round {
                choices: chosen,
                shown,
                delay,
                then,
            } => {
                let id = world.ask();
                for (who, choice) in chosen.iter().enumerate() {
                    if let Some(choice) = choice {
                        let answer = world.seal(id, who, &choices[*choice]);
                        record.signed.insert((id, who), answer);
                    }
                }
                world.open_time(id);
                world.env.ledger().set_timestamp(world.now() + delay);
                check(&mut world, &mut record, &mut next);
                open(&world, &record, id, shown);
                check(&mut world, &mut record, &mut next);
                match then {
                    Then::Leave => {}
                    Then::Run { after } => {
                        world.env.ledger().set_timestamp(world.now() + after);
                        run_payment(&world, &mut record, id);
                    }
                    Then::Stop { who } => stop_payment(&world, &mut record, id, who),
                }
            }
            Step::Wait { seconds } => world.env.ledger().set_timestamp(world.now() + seconds),
        }
        check(&mut world, &mut record, &mut next);
    }

    count_endings(&record, seen);
}

fn count_endings(record: &Record, seen: &Seen) {
    for (id, status) in &record.decided {
        let ending = match status {
            Status::Done(Action::Change(Change::AddPayee(_))) => &seen.new_payee,
            Status::Done(Action::Change(_)) => &seen.new_signer,
            Status::Done(_) if record.ran.contains(id) => &seen.ran,
            Status::Done(Action::Pay(_)) => &seen.paid,
            Status::Done(Action::Call(_)) => &seen.called,
            Status::Waiting(..) => &seen.waiting,
            Status::Stopped(..) => &seen.stopped,
            Status::Abandoned(_) => &seen.abandoned,
            Status::CalledOff => &seen.called_off,
            Status::NoMatch | Status::Asked => &seen.no_match,
        };
        ending.set(ending.get() + 1);
    }
}

/// Must work for a signer's first answer while there is time, and for nothing else.
fn seal(world: &World, record: &mut Record, id: u32, who: usize, action: &Action) {
    let answer = world.answer(who, action);
    let hash = world.hash(id, who, &answer);
    let in_time = world.now() + 30 < world.vault.question(&id).opens_at && id > record.called_off;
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

/// Must never work, however genuine the signature: neither for this question nor for a later one.
fn replay(world: &World, record: &Record, id: u32, who: usize, action: &Action) {
    let old = record
        .signed
        .range(..(id, 0))
        .rfind(|((_, by), _)| *by == who);
    let hash = match old {
        Some(((earlier, _), answer)) => world.hash(*earlier, who, answer),
        None => world.hash(id, who, &world.answer(who, action)),
    };
    let wallet = &world.people[who].wallet;
    let before = world.vault.sealed(&id, wallet);
    world.env.set_auths(&[]);
    let signature = world.sign(who, &hash);
    let done = world
        .vault
        .try_seal(&id, wallet, &hash, &signature, &world.locked());
    world.env.mock_all_auths();
    assert!(done.is_err(), "someone else handed in an answer");
    assert_eq!(world.vault.sealed(&id, wallet), before);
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

/// Must work for a decision for a day once its whole wait is over, and for nothing else.
fn run_payment(world: &World, record: &mut Record, id: u32) {
    let due = record
        .waits_until(id)
        .is_some_and(|until| (until..until + DAY).contains(&world.now()));
    // Nobody can be added a second time.
    let is_new_payee = |status: &Status| {
        matches!(
            status,
            Status::Waiting(Action::Change(Change::AddPayee(_)), _)
        )
    };
    let again = record.decided.get(&id).is_some_and(is_new_payee) && world.vault.payees().len() > 2;
    let due = due && !again;
    let done = world.vault.try_run(&id).is_ok();
    assert_eq!(done, due, "run at the wrong moment");
    if done {
        record.ran.insert(id);
    }
}

/// Must work for a signer while the decision waits or once it has gone unsettled for too long, and for
/// nobody else.
fn stop_payment(world: &World, record: &mut Record, id: u32, who: usize) {
    let signer = world.people.get(who).map(|person| person.wallet.clone());
    let unsettled = !record.decided.contains_key(&id)
        && world.now() >= world.vault.question(&id).opens_at + HEAD_START;
    let unsettled = unsettled && id > record.called_off;
    let waits = record.waits_until(id).is_some();
    // Nobody can keep a signer's place for them twice in a month, if the others knew when they asked.
    let keeps_a_place = matches!(
        record.decided.get(&id),
        Some(Status::Waiting(
            Action::Change(Change::ReplaceSigner(..)),
            _
        ))
    );
    let objected = record.objected.get(&who).filter(|_| keeps_a_place);
    let opens_at = world.vault.question(&id).opens_at;
    let objected = objected.filter(|(at, _)| opens_at < at + MONTH);
    let again = objected.is_some_and(|(_, latest)| id > *latest);
    let allowed = signer.is_some() && (unsettled || waits) && !again;
    let signer = signer.unwrap_or_else(|| Address::generate(&world.env));
    let done = world.vault.try_stop(&signer, &id).is_ok();
    assert_eq!(done, allowed, "stopped by a stranger or out of turn");
    if done && keeps_a_place && objected.is_none() {
        let objection = (world.now(), world.vault.latest());
        record.objected.insert(who, objection);
    }
    if done {
        record.stopped.insert(id, signer);
    }
}

/// Lets whoever got a place take it.
fn seat(world: &mut World, record: &mut Record, next: &mut Option<Person>) {
    let last = world.vault.settings().signers.last().unwrap();
    if last.wallet != world.people[LEAVING].wallet {
        world.people[LEAVING] = next.take().expect("only one person was offered a place");
        assert_eq!(last.wallet, world.people[LEAVING].wallet);
        record.called_off = world.vault.latest();
        // Someone new hasn't objected to anything yet.
        record.objected.remove(&LEAVING);
    }
}

/// `next` is whoever may still get someone's place.
fn check(world: &mut World, record: &mut Record, next: &mut Option<Person>) {
    seat(world, record, next);
    let (mut left, mut calls, mut payees, mut signers) = (0, 0, 0, 0);
    for id in 1..=world.vault.latest() {
        let question = world.vault.question(&id);
        let signed: std::vec::Vec<&Action> = record
            .signed
            .range((id, 0)..=(id, PEOPLE))
            .map(|(_, answer)| &answer.action)
            .collect();
        let hidden = signed.len() - question.answers.len() as usize;
        let backers = |wanted: &Action| signed.iter().filter(|a| **a == wanted).count();

        match &question.status {
            Status::Done(action) => {
                match action {
                    Action::Pay(payment) => left += payment.amount,
                    Action::Call(call) => {
                        calls += 1;
                        left += call.money.iter().map(|money| money.amount).sum::<i128>();
                    }
                    Action::Change(Change::AddPayee(_)) => payees += 1,
                    Action::Change(_) => signers += 1,
                }
                assert!(backers(action) >= NEEDED, "done without enough signers");
                let is_change = matches!(action, Action::Change(_));
                let everyone_agreed = backers(action) == PEOPLE && !is_change;
                assert!(
                    everyone_agreed || record.ran.contains(&id),
                    "done at once although it had to wait"
                );
                assert!(!record.stopped.contains_key(&id), "done after a stop");
            }
            Status::Waiting(action, until) => {
                assert!(backers(action) >= NEEDED, "waiting without enough signers");
                assert!(*until >= question.opens_at + WAIT, "the wait was cut short");
                let head_start = question.opens_at + HEAD_START;
                let is_change = matches!(action, Action::Change(_));
                assert!(
                    hidden == 0 || is_change || until - WAIT >= head_start,
                    "it waits although an answer was left out too soon"
                );
            }
            Status::Stopped(_, by) | Status::Abandoned(by) => {
                assert_eq!(record.stopped.get(&id), Some(by), "stopped by nobody");
            }
            Status::NoMatch => {
                let most = signed.iter().map(|action| backers(action)).max();
                assert!(most.unwrap_or(0) < NEEDED, "called off what enough signed");
                assert!(
                    hidden == 0 || world.now() >= question.opens_at + HEAD_START,
                    "it failed although an answer was left out too soon"
                );
            }
            Status::CalledOff => {
                assert!(id <= record.called_off, "called off for no reason");
            }
            Status::Asked => assert!(id > record.called_off, "still open for old signers"),
        }
        let shown = record.shown.insert(id, question.answers.len());
        assert!(
            shown <= Some(question.answers.len()),
            "an answer left the record"
        );
        let undecided = matches!(question.status, Status::Asked | Status::CalledOff);
        if !undecided {
            assert!(world.now() >= question.opens_at, "opened early");
        }
        // Once decided, a question stays decided. Only a waiting decision can still be carried out,
        // stopped or called off, and it stays the same decision.
        if let Some(before) = record.decided.get(&id) {
            let allowed = match (before, &question.status) {
                (Status::Waiting(action, _), Status::Done(done)) => action == done,
                (Status::Waiting(action, _), Status::Stopped(stopped, _)) => action == stopped,
                (Status::Waiting(..), Status::CalledOff) => true,
                (before, after) => before == after,
            };
            assert!(allowed, "a decision changed");
        }
        if question.status != Status::Asked
            && record.decided.insert(id, question.status.clone()).is_none()
        {
            let given_up = matches!(question.status, Status::Abandoned(_) | Status::CalledOff);
            assert!(
                given_up || world.now() < question.opens_at + DAY,
                "opened after it had expired"
            );
        }
    }
    check_money(world, left, calls);
    assert_eq!(
        world.vault.payees().len(),
        2 + payees,
        "a payee without a question for them"
    );
    assert_eq!(
        u32::from(next.is_none()),
        signers,
        "a signer without a question for them"
    );
}

/// Holds what left the vault and what it called against what the questions say.
fn check_money(world: &World, left: i128, calls: u32) {
    let balance = world.token.balance(&world.vault.address);
    assert_eq!(
        balance,
        FUNDS - left,
        "money left without a question for it"
    );
    assert_eq!(
        world.pool.calls(),
        calls,
        "a call without a question for it"
    );
}

/// How each question of a run ended.
#[derive(Default)]
struct Seen {
    paid: Cell<u32>,
    called: Cell<u32>,
    ran: Cell<u32>,
    stopped: Cell<u32>,
    abandoned: Cell<u32>,
    waiting: Cell<u32>,
    no_match: Cell<u32>,
    new_payee: Cell<u32>,
    new_signer: Cell<u32>,
    called_off: Cell<u32>,
}

fn many_runs(cases: u32) -> Seen {
    let config = ProptestConfig {
        cases,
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
    seen
}

#[test]
fn the_vaults_promises_hold_whatever_people_do() {
    // Each share of the runs has its own randomness, so they can go at the same time.
    let seen: std::vec::Vec<Seen> = std::thread::scope(|scope| {
        let shares: std::vec::Vec<_> = (0..3).map(|_| scope.spawn(|| many_runs(48))).collect();
        shares.into_iter().map(|s| s.join().unwrap()).collect()
    });
    // A run where nothing ever happens would prove nothing.
    let count = |ending: fn(&Seen) -> &Cell<u32>| seen.iter().map(|s| ending(s).get()).sum::<u32>();
    for (ending, at_least, times) in [
        ("paid", 25, count(|s| &s.paid)),
        ("called", 25, count(|s| &s.called)),
        ("ran", 25, count(|s| &s.ran)),
        ("stopped", 25, count(|s| &s.stopped)),
        ("abandoned", 25, count(|s| &s.abandoned)),
        ("waiting", 25, count(|s| &s.waiting)),
        ("no match", 25, count(|s| &s.no_match)),
        // Each of these can happen only once in a run.
        ("new payee", 8, count(|s| &s.new_payee)),
        ("new signer", 8, count(|s| &s.new_signer)),
        ("called off", 8, count(|s| &s.called_off)),
    ] {
        std::println!("{ending}: {times}");
        assert!(times >= at_least, "{ending} came up only {times} times");
    }
}
