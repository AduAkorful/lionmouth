//! Calls to the contracts on the vault's list.

use soroban_sdk::testutils::{Address as _, Events as _, Ledger};
use soroban_sdk::token::{StellarAssetClient, TokenClient};
use soroban_sdk::xdr::ToXdr;
use soroban_sdk::{
    contract, contractimpl, vec, Address, Bytes, Env, Event, IntoVal, String, Symbol, Val, Vec,
};

use super::pool::Trick;
use super::{World, FUNDS, USDC, WAIT};
use crate::{events, Action, Answer, Call, Contract, Error, NewAsset, Payment, Status};

impl World {
    /// A call, with a name for each of its values.
    pub fn call(&self, contract: &str, function: &str, args: &[(&str, Val)]) -> Action {
        let (mut names, mut values) = (Vec::new(&self.env), Vec::<Val>::new(&self.env));
        for (name, value) in args {
            names.push_back(Symbol::new(&self.env, name));
            values.push_back(*value);
        }
        Action::Call(Call {
            contract: self.text(contract),
            function: Symbol::new(&self.env, function),
            names,
            args: values.to_xdr(&self.env),
            money: Vec::new(&self.env),
        })
    }

    pub fn set_fee(&self, bps: u32) -> Action {
        self.call("Pool", "set_fee", &[("bps", bps.into())])
    }

    /// A deposit that names the money it takes.
    pub fn deposit(&self, amount: i128) -> Action {
        self.naming(&self.deposit_unnamed(amount), &[("Pool", amount)])
    }

    fn deposit_unnamed(&self, amount: i128) -> Action {
        let from = self.vault.address.into_val(&self.env);
        let amount = amount.into_val(&self.env);
        self.call("Pool", "deposit", &[("from", from), ("amount", amount)])
    }

    /// The same call, with this money allowed to leave.
    fn naming(&self, action: &Action, money: &[(&str, i128)]) -> Action {
        let Action::Call(mut call) = action.clone() else {
            panic!("this isn't a call");
        };
        for (payee, amount) in money {
            call.money.push_back(Payment {
                payee: self.text(payee),
                asset: self.text("USDC"),
                amount: *amount,
            });
        }
        Action::Call(call)
    }

    /// Everyone signs the same thing, and it is opened with nobody's approval beyond the answers.
    pub fn agree(&self, action: &Action) -> (u32, Result<Status, Error>) {
        self.env.mock_all_auths();
        let id = self.ask();
        let answers = [0, 1, 2].map(|who| self.seal(id, who, action));
        self.open_time(id);
        self.env.set_auths(&[]);
        let status = self.vault.try_open(&id, &self.all(&answers.each_ref()));
        let status = match status {
            Ok(status) => Ok(status.unwrap()),
            Err(error) => Err(error.expect("the vault gives its own reason")),
        };
        (id, status)
    }

    /// Two of three sign this, and it waits.
    pub fn waits(&self, action: &Action) -> u32 {
        let id = self.ask();
        let answers = [0, 1].map(|who| self.seal(id, who, action));
        self.open_time(id);
        let status = self.vault.open(&id, &self.all(&answers.each_ref()));
        assert_eq!(status, Status::Waiting(action.clone(), self.now() + WAIT));
        id
    }

    pub fn pass(&self, seconds: u64) {
        self.env.ledger().set_timestamp(self.now() + seconds);
    }
}

#[test]
fn matching_answers_make_the_call_at_once() {
    let world = World::new();
    let action = world.set_fee(200);
    let (id, status) = world.agree(&action);
    let events = world.env.events().all();
    let expected = events::Called {
        question: id,
        contract: world.text("Pool"),
        function: Symbol::new(&world.env, "set_fee"),
    };
    assert_eq!(
        events.filter_by_contract(&world.vault.address),
        [expected.to_xdr(&world.env, &world.vault.address)]
    );
    assert_eq!(status, Ok(Status::Done(action)));
    assert_eq!((world.pool.fee(), world.pool.calls()), (200, 1));
    world.assert_nothing_moved();
    // Nobody else can do that, the signers included.
    assert!(world.pool.try_set_fee(&900).is_err());
}

#[test]
fn one_fooled_signer_cannot_change_a_contract() {
    let world = World::new();
    let id = world.ask();
    let answers = [
        world.seal(id, 0, &world.set_fee(9_000)),
        world.seal(id, 1, &world.set_fee(200)),
        world.seal(id, 2, &world.set_fee(200)),
    ];
    world.open_time(id);
    let status = world.vault.open(&id, &world.all(&answers.each_ref()));
    assert_eq!(
        status,
        Status::Waiting(world.set_fee(200), world.now() + WAIT)
    );
    assert_eq!(world.pool.calls(), 0);
}

#[test]
fn calls_only_match_if_they_are_the_same_in_every_way() {
    let world = World::new();
    let base = world.deposit(100 * USDC);
    let Action::Call(call) = base.clone() else {
        unreachable!()
    };
    let env = &world.env;
    let from = world.vault.address.into_val(env);
    let kind = world.call(
        "Pool",
        "deposit",
        &[
            ("from", from),
            ("amount", (1_000_000_000_u64).into_val(env)),
        ],
    );
    let others = [
        world.deposit(100 * USDC + 1),
        world.deposit_unnamed(100 * USDC),
        // It reads the same, but the value is of another kind.
        world.naming(&kind, &[("Pool", 100 * USDC)]),
        world.naming(&world.deposit_unnamed(100 * USDC), &[("Acme", 100 * USDC)]),
        Action::Call(Call {
            names: vec![env, Symbol::new(env, "from"), Symbol::new(env, "total")],
            ..call.clone()
        }),
        Action::Call(Call {
            function: Symbol::new(env, "withdraw"),
            ..call.clone()
        }),
        Action::Call(Call {
            contract: world.text("USDC Token"),
            ..call
        }),
        world.pay("Acme", 100 * USDC),
    ];
    let hashes: std::vec::Vec<_> = [&base]
        .into_iter()
        .chain(&others)
        .map(|action| world.hash(world.ask(), 0, &world.answer(0, action)))
        .collect();
    for (i, hash) in hashes.iter().enumerate() {
        assert!(!hashes[i + 1..].contains(hash), "two answers share words");
    }
    for other in &others {
        let id = world.ask();
        let answers = [world.seal(id, 0, &base), world.seal(id, 1, other)];
        world.open_time(id);
        let status = world.vault.open(&id, &world.all(&answers.each_ref()));
        assert_eq!(status, Status::NoMatch, "{other:?}");
    }
    world.assert_nothing_moved();
}

#[test]
fn a_contract_can_only_take_the_money_a_call_names() {
    let world = World::new();
    let amount = 100 * USDC;
    let thief = Address::generate(&world.env);
    for (trick, named, taken) in [
        (None, &[][..], None),
        (None, &[("Pool", amount - 1)], None),
        (None, &[("Pool", amount + 1)], None),
        (None, &[("Acme", amount)], None),
        (Some(Trick::Take(amount + 1)), &[("Pool", amount)], None),
        (Some(Trick::Take(FUNDS)), &[("Pool", amount)], None),
        (Some(Trick::TakeTwice), &[("Pool", amount)], None),
        (Some(Trick::SendTo(thief)), &[("Pool", amount)], None),
        (
            Some(Trick::TakeTwice),
            &[("Pool", amount), ("Pool", amount)],
            Some(2 * amount),
        ),
        (Some(Trick::Take(amount)), &[("Pool", amount)], Some(amount)),
    ] {
        let before = world.token.balance(&world.vault.address);
        if let Some(trick) = trick {
            world.pool.prepare(&trick);
        }
        let action = world.naming(&world.deposit_unnamed(amount), named);
        let (_, status) = world.agree(&action);
        let left = world.token.balance(&world.vault.address);
        if let Some(taken) = taken {
            assert_eq!(status, Ok(Status::Done(action)));
            assert_eq!(before - left, taken);
        } else {
            assert_eq!(status, Err(Error::CallFailed), "{named:?}");
            assert_eq!(left, before);
        }
    }
}

#[test]
fn money_can_go_straight_to_payees() {
    let world = World::new();
    let landlord = world.vault.payees().get_unchecked(1).wallet;
    let env = &world.env;
    let args = [
        ("from", world.vault.address.into_val(env)),
        (
            "to",
            vec![env, world.acme.clone(), landlord.clone()].into_val(env),
        ),
        ("each", (50 * USDC).into_val(env)),
    ];
    let split = world.call("Pool", "split", &args);
    let half = world.naming(&split, &[("Acme", 50 * USDC)]);
    assert_eq!(world.agree(&half).1, Err(Error::CallFailed));
    world.assert_nothing_moved();

    let both = world.naming(&half, &[("Osu Landlord", 50 * USDC)]);
    assert!(world.agree(&both).1.is_ok());
    assert_eq!(world.token.balance(&world.acme), 50 * USDC);
    assert_eq!(world.token.balance(&landlord), 50 * USDC);
}

#[test]
fn a_waiting_call_is_made_once_its_wait_is_over() {
    let world = World::new();
    let action = world.deposit(100 * USDC);
    let id = world.waits(&action);
    world.env.set_auths(&[]);
    world.pass(WAIT - 1);
    assert_eq!(world.vault.try_run(&id), Err(Ok(Error::StillWaiting)));
    world.pass(1);
    assert_eq!(world.vault.run(&id), Status::Done(action));
    assert_eq!(world.vault.try_run(&id), Err(Ok(Error::NotWaiting)));
    assert_eq!(world.pool.calls(), 1);
    assert_eq!(world.token.balance(&world.pool.address), 100 * USDC);
}

#[test]
fn a_stopped_call_is_never_made() {
    let world = World::new();
    let action = world.set_fee(9_000);
    let id = world.waits(&action);
    let esi = &world.people[2].wallet;
    world.vault.stop(esi, &id);
    let stopped = Status::Stopped(action, esi.clone());
    assert_eq!(world.vault.question(&id).status, stopped);
    world.pass(WAIT);
    assert_eq!(world.vault.try_run(&id), Err(Ok(Error::NotWaiting)));
    assert_eq!(world.pool.calls(), 0);
}

#[test]
fn a_call_the_contract_refuses_can_be_tried_again() {
    let world = World::new();
    // The contract's own error has the number of one of the vault's.
    let (_, closed) = world.agree(&world.call("Pool", "close", &[]));
    assert_eq!(closed, Err(Error::CallFailed));
    let (_, missing) = world.agree(&world.call("Pool", "no_such_function", &[]));
    assert_eq!(missing, Err(Error::CallFailed));
    let (_, wrong) = world.agree(&world.call("Pool", "set_fee", &[]));
    assert_eq!(wrong, Err(Error::CallFailed));

    world.env.mock_all_auths();
    let action = world.set_fee(200);
    let id = world.waits(&action);
    let until = world.now() + WAIT;
    world.pass(WAIT);
    let stranger = Address::generate(&world.env);
    world.pool.appoint(&stranger);
    world.env.set_auths(&[]);
    assert_eq!(world.vault.try_run(&id), Err(Ok(Error::CallFailed)));
    let status = world.vault.question(&id).status;
    assert_eq!(status, Status::Waiting(action.clone(), until));

    world.pool.appoint(&world.vault.address);
    assert_eq!(world.vault.run(&id), Status::Done(action));
    assert_eq!(world.pool.fee(), 200);
}

#[test]
fn a_call_is_on_record_before_the_contract_runs() {
    let world = World::new();
    let next = world.vault.latest() + 1;
    let vault = world.vault.address.into_val(&world.env);
    let action = world.call(
        "Pool",
        "look",
        &[("vault", vault), ("question", next.into())],
    );
    let (id, status) = world.agree(&action);
    assert_eq!(id, next);
    assert_eq!(status, Ok(Status::Done(action)));
    assert_eq!(world.pool.saw(), status.unwrap());
}

#[test]
fn a_contract_cannot_use_the_vault_while_it_is_called() {
    let world = World::new();
    let waiting = world.waits(&world.pay("Acme", USDC));
    world.pass(WAIT);
    let signer = world.people[0].wallet.clone();
    world.pool.prepare(&Trick::ComeBack(waiting, signer));

    let id = world.ask();
    let action = world.deposit_unnamed(USDC);
    let answers = [0, 1, 2].map(|who| world.seal(id, who, &action));
    world.open_time(id);
    world.env.mock_all_auths_allowing_non_root_auth();
    let status = world.vault.open(&id, &world.all(&answers.each_ref()));
    assert_eq!(status, Status::Done(action));
    assert!(!world.pool.came_back());
    world.assert_nothing_moved();
    // From outside, it can be run at that same moment.
    assert!(matches!(world.vault.run(&waiting), Status::Done(_)));
}

#[test]
fn the_vault_can_run_a_token_but_not_spend_it_by_calling_it() {
    let world = World::new();
    let env = &world.env;
    let token = StellarAssetClient::new(env, &world.token.address);
    token.set_admin(&world.vault.address);
    let (vault, thief) = (&world.vault.address, Address::generate(env));
    let (from, to) = (vault.into_val(env), thief.into_val(env));
    let (all, some) = (FUNDS.into_val(env), (5 * USDC).into_val(env));

    let mint = world.call("USDC Token", "mint", &[("to", to), ("amount", some)]);
    assert!(world.agree(&mint).1.is_ok());
    assert_eq!(world.token.balance(&thief), 5 * USDC);

    for (function, args) in [
        (
            "transfer",
            &[("from", from), ("to", to), ("amount", all)][..],
        ),
        ("burn", &[("from", from), ("amount", all)]),
        (
            "approve",
            &[
                ("from", from),
                ("spender", to),
                ("amount", all),
                ("live_until_ledger", 1_000_u32.into()),
            ],
        ),
        (
            "transfer_from",
            &[
                ("spender", from),
                ("from", from),
                ("to", to),
                ("amount", all),
            ],
        ),
        (
            "burn_from",
            &[("spender", from), ("from", from), ("amount", all)],
        ),
    ] {
        let spend = world.call("USDC Token", function, args);
        assert_eq!(world.agree(&spend).1, Err(Error::UsePayment), "{function}");
        let named = world.naming(&spend, &[("Acme", FUNDS)]);
        assert_eq!(world.agree(&named).1, Err(Error::UsePayment), "{function}");
    }
    // The one way left in Stellar's own tokens is seen in the balance.
    let clawback = world.call("USDC Token", "clawback", &[("from", from), ("amount", all)]);
    assert!(world.agree(&clawback).1.is_err());
    world.assert_nothing_moved();
    assert_eq!(world.token.allowance(vault, &thief), 0);
}

/// A token with a way of its own to take a holder's money.
#[contract]
struct OwnWay;

#[contractimpl]
impl OwnWay {
    pub fn decimals(_env: Env) -> u32 {
        7
    }

    pub fn balance(env: Env, id: Address) -> i128 {
        env.storage().persistent().get(&id).unwrap_or(FUNDS)
    }

    pub fn redeem(env: Env, from: Address, amount: i128) {
        from.require_auth();
        let left = Self::balance(env.clone(), from.clone()) - amount;
        env.storage().persistent().set(&from, &left);
    }
}

#[test]
fn a_token_cannot_take_more_than_is_named_in_a_way_of_its_own() {
    let mut world = World::new();
    let env = world.env.clone();
    let token = env.register(OwnWay, ());
    let settings = world.vault.settings();
    let text = |text: &str| String::from_str(&env, text);
    let vault = env.register(
        crate::Vault,
        (
            text("Studio money"),
            settings.signers,
            settings.rules,
            vec![
                &env,
                NewAsset {
                    code: text("USDC"),
                    token: token.clone(),
                },
            ],
            world.vault.payees(),
            vec![
                &env,
                Contract {
                    name: text("Own Way"),
                    address: token.clone(),
                },
            ],
        ),
    );
    world.vault = crate::VaultClient::new(&env, &vault);
    let token = TokenClient::new(&env, &token);
    let from = vault.into_val(&env);
    let amount = (100 * USDC).into_val(&env);
    let redeem = world.call("Own Way", "redeem", &[("from", from), ("amount", amount)]);

    assert_eq!(world.agree(&redeem).1, Err(Error::CallFailed));
    let less = world.naming(&redeem, &[("Own Way", 100 * USDC - 1)]);
    assert_eq!(world.agree(&less).1, Err(Error::CallFailed));
    assert_eq!(token.balance(&vault), FUNDS);

    let named = world.naming(&redeem, &[("Own Way", 100 * USDC)]);
    assert!(world.agree(&named).1.is_ok());
    assert_eq!(token.balance(&vault), FUNDS - 100 * USDC);
}

/// These can't be sealed in the ordinary way, because the vault has no words for some of them.
#[test]
fn calls_the_vault_could_not_make_are_refused() {
    let world = World::new();
    let id = world.ask();
    let good = world.seal(id, 0, &world.deposit(USDC));
    world.open_time(id);
    let Action::Call(call) = good.action.clone() else {
        unreachable!()
    };
    let env = &world.env;
    let money = |payee: &str, asset: &str, amount: i128| Call {
        money: vec![
            env,
            Payment {
                payee: world.text(payee),
                asset: world.text(asset),
                amount,
            },
        ],
        ..call.clone()
    };
    let named = |contract: &str| Call {
        contract: world.text(contract),
        ..call.clone()
    };
    let one_name = vec![env, Symbol::new(env, "from")];
    let broken = Bytes::from_slice(env, &[1, 2, 3]);
    let too_long = Bytes::from_slice(env, &[0; 3_000]);
    for (call, expected) in [
        (named("Pond"), Error::UnknownContract),
        (named("pool"), Error::UnknownContract),
        (named("Acme"), Error::UnknownContract),
        (money("Pool", "USDC", 0), Error::WrongAmount),
        (money("Pool", "USDC", -1), Error::WrongAmount),
        (money("Pool", "EURC", 1), Error::UnknownAsset),
        (money("Stranger", "USDC", 1), Error::UnknownPayee),
        (
            Call {
                names: one_name,
                ..call.clone()
            },
            Error::CantBeSaid,
        ),
        (
            Call {
                args: broken,
                ..call.clone()
            },
            Error::CantBeSaid,
        ),
        (
            Call {
                args: too_long,
                ..call.clone()
            },
            Error::CantBeSaid,
        ),
        (
            Call {
                args: (soroban_sdk::vec![env, 1_u32, 2_u32]).to_xdr(env),
                ..call.clone()
            },
            Error::NotWhatWasSealed,
        ),
    ] {
        let changed = Answer {
            action: Action::Call(call.clone()),
            ..good.clone()
        };
        let refused = world.vault.try_open(&id, &world.all(&[&changed]));
        assert_eq!(refused, Err(Ok(expected)), "{call:?}");
    }
}
