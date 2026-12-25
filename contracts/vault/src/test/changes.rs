//! Changes to who the vault can pay, what it can call and who its signers are.

use soroban_sdk::testutils::{Address as _, Events as _, Ledger};
use soroban_sdk::{Address, Event};

use super::{person, quantum_person, Person, World, DAY, FUNDS, USDC, WAIT};
use crate::{events, Action, Change, Contract, Error, Key, Payee, Signer, Status};

const MONTH: u64 = 30 * DAY;

impl World {
    pub fn add_payee(&self, name: &str, wallet: &Address) -> Action {
        Action::Change(Change::AddPayee(Payee {
            name: self.text(name),
            wallet: wallet.clone(),
        }))
    }

    fn remove_payee(&self, name: &str) -> Action {
        Action::Change(Change::RemovePayee(self.text(name)))
    }

    fn add_contract(&self, name: &str, address: &Address) -> Action {
        Action::Change(Change::AddContract(Contract {
            name: self.text(name),
            address: address.clone(),
        }))
    }

    fn remove_contract(&self, name: &str) -> Action {
        Action::Change(Change::RemoveContract(self.text(name)))
    }

    fn signer(&self, person: &Person) -> Signer {
        Signer {
            name: self.text(person.name),
            wallet: person.wallet.clone(),
            key: person.key.public(&self.env),
        }
    }

    pub fn add_signer(&self, new: &Person, needed: u32) -> Action {
        Action::Change(Change::AddSigner(self.signer(new), needed))
    }

    fn remove_signer(&self, name: &str, needed: u32) -> Action {
        Action::Change(Change::RemoveSigner(self.text(name), needed))
    }

    pub fn replace_signer(&self, name: &str, new: &Person) -> Action {
        Action::Change(Change::ReplaceSigner(self.text(name), self.signer(new)))
    }

    /// These signers sign the same thing, and it is opened.
    fn sign_all(&self, who: &[usize], action: &Action) -> (u32, Status) {
        let id = self.ask();
        let answers: std::vec::Vec<_> = who.iter().map(|who| self.seal(id, *who, action)).collect();
        self.open_time(id);
        let answers: std::vec::Vec<_> = answers.iter().collect();
        (id, self.vault.open(&id, &self.all(&answers)))
    }

    /// Ama and Kofi want this, and it goes through once its wait is over.
    pub fn change(&self, action: &Action) {
        let id = self.waits(action);
        self.pass(WAIT);
        assert_eq!(self.vault.run(&id), Status::Done(action.clone()));
    }

    /// Why the vault won't do what everyone wants.
    pub fn refuses(&self, action: &Action) -> Error {
        let id = self.ask();
        let answers = [0, 1, 2].map(|who| self.seal(id, who, action));
        self.open_time(id);
        let refused = self.vault.try_open(&id, &self.all(&answers.each_ref()));
        refused
            .unwrap_err()
            .expect("the vault gives its own reason")
    }

    fn payees(&self) -> std::vec::Vec<Payee> {
        self.vault.payees().iter().collect()
    }

    pub fn names(&self) -> std::vec::Vec<std::string::String> {
        let signers = self.vault.settings().signers;
        signers.iter().map(|s| std::format!("{}", s.name)).collect()
    }
}

#[test]
fn a_change_waits_even_if_everyone_agrees() {
    let world = World::new();
    let print = Address::generate(&world.env);
    let action = world.add_payee("Kwik Print", &print);
    let (id, status) = world.sign_all(&[0, 1, 2], &action);
    let until = world.now() + WAIT;
    assert_eq!(status, Status::Waiting(action.clone(), until));
    assert_eq!(world.payees().len(), 2);

    world.env.ledger().set_timestamp(until - 1);
    assert_eq!(world.vault.try_run(&id), Err(Ok(Error::StillWaiting)));
    world.env.ledger().set_timestamp(until);
    // Anyone can run it, as with a payment.
    world.env.set_auths(&[]);
    let status = world.vault.run(&id);
    let Action::Change(change) = action.clone() else {
        panic!("it is a change");
    };
    let expected = events::Changed {
        question: id,
        change,
    };
    assert_eq!(
        world.env.events().all(),
        [expected.to_xdr(&world.env, &world.vault.address)]
    );
    assert_eq!(status, Status::Done(action));
    let added = Payee {
        name: world.text("Kwik Print"),
        wallet: print,
    };
    assert_eq!(world.payees().last(), Some(&added));
    assert_eq!(world.vault.try_run(&id), Err(Ok(Error::NotWaiting)));
}

#[test]
fn a_missing_answer_that_agrees_does_not_cut_a_change_short() {
    let world = World::new();
    let id = world.ask();
    let action = world.add_payee("Kwik Print", &Address::generate(&world.env));
    let answers = [0, 1, 2].map(|who| world.seal(id, who, &action));
    world.open_time(id);
    let waiting = Status::Waiting(action, world.now() + WAIT);
    // It starts at once, so nobody gains time by leaving an answer out.
    let some = world.all(&[&answers[0], &answers[1]]);
    assert_eq!(world.vault.open(&id, &some), waiting);
    world.pass(WAIT / 2);
    let all = world.all(&answers.each_ref());
    assert_eq!(world.vault.open(&id, &all), waiting);
    assert_eq!(world.vault.question(&id).answers, all);
    assert_eq!(world.payees().len(), 2);
}

#[test]
fn one_signer_cannot_change_anything() {
    let world = World::new();
    let thief = Address::generate(&world.env);
    let id = world.ask();
    let answers = [
        world.seal(id, 0, &world.add_payee("Acme New", &thief)),
        world.seal(id, 1, &world.pay("Acme", USDC)),
        world.seal(id, 2, &world.add_payee("Acme New", &world.acme)),
    ];
    world.open_time(id);
    let status = world.vault.open(&id, &world.all(&answers.each_ref()));
    assert_eq!(status, Status::NoMatch);
}

/// Whoever opens the answers can't always tell that a change is impossible, so it mustn't spoil the rest.
#[test]
fn one_impossible_answer_spoils_nothing() {
    let world = World::new();
    world.change(&world.remove_payee("Osu Landlord"));
    let nowhere = Address::generate(&world.env);
    let pay = world.pay("Acme", USDC);
    for impossible in [
        world.add_payee("Osu Landlord", &nowhere),
        world.add_contract("Nothing", &nowhere),
        world.remove_payee("Nobody"),
        world.remove_signer("Kofi", 2),
    ] {
        let id = world.ask();
        let answers = [
            world.seal(id, 0, &pay),
            world.seal(id, 1, &impossible),
            world.seal(id, 2, &pay),
        ];
        world.open_time(id);
        let status = world.vault.open(&id, &world.all(&answers.each_ref()));
        assert!(matches!(status, Status::Waiting(..)));
    }
}

#[test]
fn any_signer_can_stop_a_new_payee() {
    let world = World::new();
    let thief = Address::generate(&world.env);
    // As often as it takes, unlike a change that takes away a signer's place.
    for _ in 0..3 {
        let id = world.waits(&world.add_payee("Acme New", &thief));
        world.vault.stop(&world.people[2].wallet, &id);
        world.pass(WAIT);
        assert_eq!(world.vault.try_run(&id), Err(Ok(Error::NotWaiting)));
    }
    assert_eq!(world.payees().len(), 2);
}

#[test]
fn a_new_payee_can_be_paid_and_a_removed_one_can_not() {
    let world = World::new();
    let print = Address::generate(&world.env);
    let pay = world.pay("Kwik Print", USDC);
    assert_eq!(world.refuses(&pay), Error::UnknownPayee);
    world.change(&world.add_payee("Kwik Print", &print));
    assert_eq!(world.agree(&pay).1, Ok(Status::Done(pay.clone())));
    assert_eq!(world.token.balance(&print), USDC);

    world.env.mock_all_auths();
    world.change(&world.remove_payee("Kwik Print"));
    assert_eq!(world.refuses(&pay), Error::UnknownPayee);
    assert_eq!(world.payees().len(), 2);
}

#[test]
fn a_vault_without_lists_moves_nothing_until_its_signers_fill_them() {
    let world = World::without_lists();
    let pay = world.pay("Acme", USDC);
    let call = world.set_fee(200);
    assert_eq!(world.refuses(&pay), Error::UnknownPayee);
    assert_eq!(world.refuses(&call), Error::UnknownContract);
    for change in [world.remove_payee("Acme"), world.remove_contract("Pool")] {
        let missing = world.refuses(&change);
        assert!(matches!(
            missing,
            Error::UnknownPayee | Error::UnknownContract
        ));
    }
    world.assert_nothing_moved();

    // The first ones wait and can be stopped, like any other change.
    let first = world.add_payee("Acme", &world.acme);
    let id = world.waits(&first);
    world.vault.stop(&world.people[2].wallet, &id);
    assert!(world.payees().is_empty());
    world.change(&first);
    assert_eq!(world.agree(&pay).1, Ok(Status::Done(pay)));
    assert_eq!(world.token.balance(&world.acme), USDC);

    world.env.mock_all_auths();
    world.change(&world.add_contract("Pool", &world.pool.address));
    assert_eq!(world.agree(&call).1, Ok(Status::Done(call)));
    assert_eq!(world.pool.calls(), 1);
}

/// "Our bank details have changed" is how most invoice fraud starts.
#[test]
fn a_name_never_comes_to_mean_another_address() {
    let world = World::new();
    let thief = Address::generate(&world.env);
    let swap = world.add_payee("Acme", &thief);
    assert_eq!(world.refuses(&swap), Error::Duplicate);
    let waiting = world.waits(&world.pay("Acme", 5_000 * USDC));

    assert_eq!(world.vault.former(&world.text("Acme")), None);
    world.change(&world.remove_payee("Acme"));
    for name in ["Acme", "ACME"] {
        let former = world.vault.former(&world.text(name));
        assert_eq!(former, Some(world.acme.clone()));
        let swap = world.add_payee(name, &thief);
        assert_eq!(world.refuses(&swap), Error::NameTaken);
        let swap = world.add_contract(name, &world.pool.address);
        assert_eq!(world.refuses(&swap), Error::NameTaken);
    }
    // A payment to someone who was removed meanwhile has nowhere to go.
    assert_eq!(world.vault.try_run(&waiting), Err(Ok(Error::UnknownPayee)));
    world.assert_nothing_moved();

    // The same address can have its name back, and a new address gets a name of its own.
    world.change(&world.add_payee("Acme", &world.acme));
    world.change(&world.add_payee("Acme 2026", &thief));
    assert_eq!(world.payees().len(), 3);
    world.change(&world.remove_payee("Acme"));
    let swap = world.add_payee("Acme", &thief);
    assert_eq!(world.refuses(&swap), Error::NameTaken);
}

#[test]
fn contracts_come_and_go_the_same_way() {
    let world = World::new();
    let other = world
        .env
        .register(super::pool::Pool, (&world.token.address,));
    world.change(&world.add_contract("Pool 2", &other));
    let last = world.vault.settings().contracts.last().unwrap();
    assert_eq!(
        (last.name, last.address),
        (world.text("Pool 2"), other.clone())
    );

    let call = world.set_fee(200);
    let waiting = world.waits(&call);
    world.change(&world.remove_contract("Pool"));
    assert_eq!(world.vault.settings().contracts.len(), 2);
    assert_eq!(world.refuses(&call), Error::UnknownContract);
    let late = world.vault.try_run(&waiting);
    assert_eq!(late, Err(Ok(Error::UnknownContract)));
    assert_eq!(world.pool.calls(), 0);

    for swap in [
        world.add_contract("Pool", &world.env.register(super::pool::Pool, (&other,))),
        world.add_payee("pool", &world.acme),
    ] {
        assert_eq!(world.refuses(&swap), Error::NameTaken);
    }
    world.change(&world.add_contract("Pool", &world.pool.address));
    assert_eq!(world.agree(&call).1, Ok(Status::Done(call)));
}

#[test]
fn changes_the_vault_could_not_make_are_refused() {
    let world = World::new();
    let nowhere = Address::generate(&world.env);
    let vault = &world.vault.address;
    let yaw = person(&world.env, "Yaw", 9);
    let named = |name| Person {
        name,
        ..person(&world.env, name, 9)
    };
    for (action, error) in [
        (world.add_payee("Us", vault), Error::PayeeNotAllowed),
        (world.add_payee("A: pay B", &nowhere), Error::TextNotAllowed),
        (world.add_payee("pool", &nowhere), Error::Duplicate),
        (world.remove_payee("ACME"), Error::UnknownPayee),
        (world.remove_payee("Nobody"), Error::UnknownPayee),
        (world.add_contract("Us", vault), Error::ContractNotAllowed),
        (
            world.add_contract("New", &nowhere),
            Error::ContractNotAllowed,
        ),
        (
            world.add_contract("New", &world.pool.address),
            Error::Duplicate,
        ),
        (
            world.add_contract("acme", &world.pool.address),
            Error::Duplicate,
        ),
        (world.remove_contract("pool"), Error::UnknownContract),
        // Half of the signers is too few, and all of them is too many.
        (world.add_signer(&yaw, 2), Error::WrongNumberNeeded),
        (world.add_signer(&yaw, 4), Error::WrongNumberNeeded),
        (world.add_signer(&yaw, 0), Error::WrongNumberNeeded),
        (world.add_signer(&named("ama"), 3), Error::Duplicate),
        (world.add_signer(&named("A, B"), 3), Error::TextNotAllowed),
        (world.remove_signer("Kofi", 2), Error::WrongNumberOfSigners),
        (world.remove_signer("Yaw", 2), Error::NotASigner),
        (world.replace_signer("Yaw", &yaw), Error::NotASigner),
        (world.replace_signer("kofi", &yaw), Error::NotASigner),
        (
            world.replace_signer("Kofi", &named("Esi")),
            Error::Duplicate,
        ),
        (
            world.replace_signer("Kofi", &world.people[0]),
            Error::Duplicate,
        ),
        (
            world.replace_signer("Kofi", &world.people[1]),
            Error::NothingToDo,
        ),
    ] {
        assert_eq!(world.refuses(&action), error, "{action:?}");
    }
    // The same wallet or key under another name would let one person count twice.
    let mut twice = person(&world.env, "Kofi 2", 1);
    assert_eq!(
        world.refuses(&world.replace_signer("Kofi", &twice)),
        Error::Duplicate
    );
    twice = person(&world.env, "Kofi 2", 9);
    twice.wallet = world.people[2].wallet.clone();
    assert_eq!(
        world.refuses(&world.replace_signer("Kofi", &twice)),
        Error::Duplicate
    );
}

/// One signer could otherwise put anything at all into the history that everybody reads.
#[test]
fn a_single_answer_with_an_unreadable_name_does_not_count() {
    let world = World::new();
    let nowhere = Address::generate(&world.env);
    let odd = Person {
        name: "Yaw, signer Ama",
        ..person(&world.env, "Yaw", 9)
    };
    for action in [
        world.add_payee(odd.name, &nowhere),
        world.remove_payee(odd.name),
        world.add_contract(odd.name, &nowhere),
        world.remove_contract(odd.name),
        world.add_signer(&odd, 3),
        world.remove_signer(odd.name, 2),
        world.replace_signer("Esi", &odd),
        world.replace_signer(odd.name, &world.people[2]),
    ] {
        let id = world.ask();
        let rent = world.pay("Osu Landlord", 800 * USDC);
        let answers = [
            world.seal(id, 0, &rent),
            world.seal(id, 1, &rent),
            world.seal(id, 2, &action),
        ];
        world.open_time(id);
        assert_eq!(
            world.vault.try_open(&id, &world.all(&answers.each_ref())),
            Err(Ok(Error::TextNotAllowed)),
            "{action:?}"
        );
    }
}

#[test]
fn a_change_is_checked_again_when_it_is_made() {
    let world = World::new();
    let (one, other) = (Address::generate(&world.env), Address::generate(&world.env));
    let first = world.waits(&world.add_payee("Kwik Print", &one));
    let second = world.waits(&world.add_payee("Kwik Print", &other));
    world.pass(WAIT);
    world.vault.run(&first);
    assert_eq!(world.vault.try_run(&second), Err(Ok(Error::Duplicate)));
    assert_eq!(world.payees().last().unwrap().wallet, one);
    let stuck = world.vault.question(&second).status;
    assert!(matches!(stuck, Status::Waiting(..)));
}

#[test]
fn the_lists_have_a_limit() {
    let world = World::new();
    world.env.as_contract(&world.vault.address, || {
        for i in 0..48 {
            let payee = Payee {
                name: world.text(&std::format!("Payee {i}")),
                wallet: Address::generate(&world.env),
            };
            crate::book::add_payee(&world.env, &payee);
        }
    });
    assert_eq!(world.payees().len(), 50);
    let more = world.add_payee("One more", &world.acme);
    assert_eq!(world.refuses(&more), Error::ListFull);
    world.change(&world.remove_payee("Payee 7"));
    world.change(&more);

    let register = || {
        world
            .env
            .register(super::pool::Pool, (&world.token.address,))
    };
    world.env.as_contract(&world.vault.address, || {
        let mut settings = crate::storage::settings(&world.env);
        for i in 0..48 {
            settings.contracts.push_back(Contract {
                name: world.text(&std::format!("Contract {i}")),
                address: Address::generate(&world.env),
            });
        }
        crate::storage::save_settings(&world.env, &settings);
    });
    let more = world.add_contract("One more pool", &register());
    assert_eq!(world.refuses(&more), Error::ListFull);
}

#[test]
fn a_team_can_grow_and_shrink() {
    let mut world = World::new();
    let yaw = quantum_person(&world.env, "Yaw", 9);
    world.change(&world.add_signer(&yaw, 3));
    world.people.push(yaw);
    assert_eq!(world.names(), ["Ama", "Kofi", "Esi", "Yaw"]);
    let settings = world.vault.settings();
    assert_eq!((settings.rules.needed, settings.rules.wait), (3, WAIT));
    assert!(matches!(
        settings.signers.last().unwrap().key,
        Key::Hybrid(..)
    ));

    // Two are no longer enough, and three that match leave one who was away.
    let pay = world.pay("Acme", USDC);
    assert_eq!(world.sign_all(&[0, 1], &pay).1, Status::NoMatch);
    assert!(matches!(
        world.sign_all(&[0, 1, 3], &pay).1,
        Status::Waiting(..)
    ));
    let paid = Status::Done(pay.clone());
    assert_eq!(world.sign_all(&[0, 1, 2, 3], &pay).1, paid);

    let remove = world.remove_signer("Kofi", 2);
    let (id, _) = world.sign_all(&[0, 2, 3], &remove);
    world.pass(WAIT);
    world.vault.run(&id);
    assert_eq!(world.names(), ["Ama", "Esi", "Yaw"]);
    assert_eq!(world.vault.settings().rules.needed, 2);
    let kofi = &world.people[1].wallet;
    let opens_at = world.now() + 600;
    let asked = world.vault.try_ask(kofi, &world.text("Rent"), &opens_at);
    assert_eq!(asked, Err(Ok(Error::NotASigner)));
    // He would have been the fourth, so three are everyone now.
    assert_eq!(world.sign_all(&[0, 2, 3], &pay).1, paid);
}

#[test]
fn a_replaced_signers_old_key_is_worth_nothing() {
    let mut world = World::new();
    let old = person(&world.env, "Kofi", 2);
    let new = person(&world.env, "Kofi", 9);
    let old_wallet = world.people[1].wallet.clone();
    // Kofi's answer to this is sealed before his place is taken.
    let pay = world.pay("Acme", USDC);
    let early = world
        .vault
        .ask(&old_wallet, &world.text("Rent"), &(world.now() + 13 * DAY));
    world.seal(early, 1, &pay);
    let waiting = world.waits(&pay);

    let (id, _) = world.sign_all(&[0, 2], &world.replace_signer("Kofi", &new));
    let newest = world.ask();
    world.pass(WAIT);
    world.vault.run(&id);
    assert_eq!(world.names(), ["Ama", "Kofi", "Esi"]);

    // Everything that was still open is over, and what was done stays done.
    assert!(matches!(world.vault.question(&id).status, Status::Done(_)));
    for id in [early, waiting, newest] {
        assert_eq!(world.vault.question(&id).status, Status::CalledOff);
        assert_eq!(world.vault.try_run(&id), Err(Ok(Error::NotWaiting)));
        let nothing = world.all(&[]);
        assert_eq!(
            world.vault.try_open(&id, &nothing),
            Err(Ok(Error::AlreadyDecided))
        );
        let ama = &world.people[0].wallet;
        assert_eq!(world.vault.try_stop(ama, &id), Err(Ok(Error::NotWaiting)));
    }
    let answer = world.answer(0, &pay);
    let hash = world.hash(early, 0, &answer);
    let signed = world.sign(0, &hash);
    let late = world
        .vault
        .try_seal(&early, &answer.signer, &hash, &signed, &world.locked());
    assert_eq!(late, Err(Ok(Error::SealingClosed)));

    // The old key can't answer, alone or with the new wallet, and can't stop anything.
    let fresh = world.ask();
    let answer = world.answer(1, &pay);
    let hash = world.hash(fresh, 1, &answer);
    let by_old = old.key.sign(&world.env, &hash);
    let sealed = world
        .vault
        .try_seal(&fresh, &old_wallet, &hash, &by_old, &world.locked());
    assert_eq!(sealed, Err(Ok(Error::NotASigner)));
    let sealed = world
        .vault
        .try_seal(&fresh, &new.wallet, &hash, &by_old, &world.locked());
    assert!(sealed.is_err());
    world.people[1] = new;
    let status = world.sign_all(&[0, 1, 2], &pay).1;
    assert_eq!(status, Status::Done(pay.clone()));
    let id = world.waits(&pay);
    assert_eq!(
        world.vault.try_stop(&old_wallet, &id),
        Err(Ok(Error::NotASigner))
    );
}

#[test]
fn a_signer_can_stop_losing_their_place_only_once() {
    let world = World::new();
    let kofi = world.people[1].wallet.clone();
    let replace = world.replace_signer("Kofi", &person(&world.env, "Kofi", 9));
    let ask = || world.sign_all(&[0, 2], &replace).0;
    // Both of these were asked before anyone knew that he objects.
    let (first, second) = (ask(), ask());
    world.vault.stop(&kofi, &first);
    world.vault.stop(&kofi, &second);

    let again = ask();
    let refused = world.vault.try_stop(&kofi, &again);
    assert_eq!(refused, Err(Ok(Error::CantStopAgain)));
    // He can still stop everything else.
    let payment = world.waits(&world.pay("Acme", USDC));
    world.vault.stop(&kofi, &payment);
    // Esi can still change her mind.
    world.vault.stop(&world.people[2].wallet, &again);

    let last = ask();
    world.pass(WAIT);
    let refused = world.vault.try_stop(&kofi, &last);
    assert_eq!(refused, Err(Ok(Error::CantStopAgain)));
    world.vault.run(&last);
    assert_eq!(
        world.vault.try_stop(&kofi, &last),
        Err(Ok(Error::NotASigner))
    );
}

#[test]
fn an_objection_counts_for_a_month() {
    for (later, result) in [
        (600, Err(Ok(Error::CantStopAgain))),
        (MONTH - 1, Err(Ok(Error::CantStopAgain))),
        (MONTH, Ok(Ok(()))),
    ] {
        let world = World::new();
        let kofi = world.people[1].wallet.clone();
        let replace = world.replace_signer("Kofi", &person(&world.env, "Kofi", 9));
        let stop = |opens_at: u64| {
            let ama = &world.people[0].wallet;
            let id = world.vault.ask(ama, &world.text("New phone"), &opens_at);
            let answers = [0, 2].map(|who| world.seal(id, who, &replace));
            world.open_time(id);
            world.vault.open(&id, &world.all(&answers.each_ref()));
            world.vault.try_stop(&kofi, &id)
        };
        assert_eq!(stop(world.now() + 600), Ok(Ok(())));
        let opens_at = world.now() + later;
        world.env.ledger().set_timestamp(opens_at - 600);
        assert_eq!(stop(opens_at), result);
        if result.is_ok() {
            // That was a new objection, so it counts for another month.
            let again = stop(world.now() + 600);
            assert_eq!(again, Err(Ok(Error::CantStopAgain)));
        }
    }
}

/// Three honest signers of five can always get rid of two stolen keys, however these work together.
#[test]
fn stolen_keys_cannot_cover_for_each_other() {
    let world = World::with(&["Ama", "Kofi", "Esi", "Yaw", "Abena"], 3);
    let thieves = [&world.people[3].wallet, &world.people[4].wallet];
    let replace = world.replace_signer("Yaw", &person(&world.env, "Yaw", 9));
    // Each thief can stop it once.
    for thief in thieves {
        let (id, _) = world.sign_all(&[0, 1, 2], &replace);
        assert_eq!(world.vault.try_stop(thief, &id), Ok(Ok(())));
    }
    let (id, _) = world.sign_all(&[0, 1, 2], &replace);
    for thief in thieves {
        let refused = world.vault.try_stop(thief, &id);
        assert_eq!(refused, Err(Ok(Error::CantStopAgain)));
    }
    world.pass(WAIT);
    assert_eq!(world.vault.run(&id), Status::Done(replace));
    assert_eq!(world.token.balance(&world.vault.address), FUNDS);
}

#[test]
fn a_signer_who_is_to_leave_can_stop_that_only_once_too() {
    let world = World::with(&["Ama", "Kofi", "Esi", "Yaw"], 3);
    let yaw = &world.people[3].wallet;
    let remove = world.remove_signer("Yaw", 2);
    let (id, _) = world.sign_all(&[0, 1, 2], &remove);
    assert_eq!(world.vault.try_stop(yaw, &id), Ok(Ok(())));
    // Asking for it in another way doesn't give them another go.
    let replace = world.replace_signer("Yaw", &person(&world.env, "Yaw", 9));
    for action in [&replace, &remove] {
        let (id, _) = world.sign_all(&[0, 1, 2], action);
        let refused = world.vault.try_stop(yaw, &id);
        assert_eq!(refused, Err(Ok(Error::CantStopAgain)), "{action:?}");
    }
}

/// Holding an answer back would otherwise let its signer give up on the question after ten minutes, as
/// often as they like.
#[test]
fn nobody_keeps_their_place_by_hiding_an_answer() {
    let world = World::new();
    let id = world.ask();
    let replace = world.replace_signer("Kofi", &person(&world.env, "Kofi", 9));
    let answers = [world.seal(id, 0, &replace), world.seal(id, 2, &replace)];
    world.seal(id, 1, &world.pay("Acme", USDC));
    world.open_time(id);
    let status = world.vault.open(&id, &world.all(&answers.each_ref()));
    assert_eq!(status, Status::Waiting(replace, world.now() + WAIT));
}
