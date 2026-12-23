use soroban_sdk::testutils::{Address as _, MockAuth, MockAuthInvoke};
use soroban_sdk::token::{StellarAssetClient, TokenClient};
use soroban_sdk::{Address, Env, IntoVal};

use crate::{Error, Pool, PoolClient};

struct World {
    env: Env,
    pool: PoolClient<'static>,
    token: TokenClient<'static>,
    ama: Address,
    kofi: Address,
}

/// Ama and Kofi hold 100 each.
fn world() -> World {
    let env = Env::default();
    env.mock_all_auths();
    let pool = PoolClient::new(&env, &env.register(Pool, ()));
    let asset = env.register_stellar_asset_contract_v2(Address::generate(&env));
    let [ama, kofi] = [Address::generate(&env), Address::generate(&env)];
    let mint = StellarAssetClient::new(&env, &asset.address());
    mint.mint(&ama, &100);
    mint.mint(&kofi, &100);
    let token = TokenClient::new(&env, &asset.address());
    World {
        env,
        pool,
        token,
        ama,
        kofi,
    }
}

#[test]
fn everyone_has_a_pool_of_their_own() {
    let World {
        pool,
        token,
        ama,
        kofi,
        ..
    } = world();
    pool.set_fee(&ama, &200);
    pool.set_paused(&ama, &true);
    pool.deposit(&kofi, &token.address, &30);
    assert_eq!((pool.fee(&ama), pool.fee(&kofi)), (200, 0));
    assert_eq!((pool.paused(&ama), pool.paused(&kofi)), (true, false));
    assert_eq!(pool.deposited(&ama, &token.address), 0);
    assert_eq!(pool.deposited(&kofi, &token.address), 30);
}

#[test]
fn gives_back_no_more_than_was_put_in() {
    let World {
        pool,
        token,
        ama,
        kofi,
        ..
    } = world();
    pool.deposit(&ama, &token.address, &60);
    pool.deposit(&kofi, &token.address, &60);
    let too_much = pool.try_withdraw(&ama, &token.address, &61, &ama);
    assert_eq!(too_much, Err(Ok(Error::NotEnough)));
    pool.withdraw(&ama, &token.address, &60, &kofi);
    assert_eq!((token.balance(&ama), token.balance(&kofi)), (40, 100));
    assert_eq!(pool.deposited(&ama, &token.address), 0);
    assert_eq!(token.balance(&pool.address), 60);
}

#[test]
fn refuses_what_makes_no_sense() {
    let World {
        pool, token, ama, ..
    } = world();
    pool.set_fee(&ama, &1_000);
    assert_eq!(pool.try_set_fee(&ama, &1_001), Err(Ok(Error::FeeTooHigh)));
    for amount in [0, -1, i128::MIN] {
        let put = pool.try_deposit(&ama, &token.address, &amount);
        let taken = pool.try_withdraw(&ama, &token.address, &amount, &ama);
        assert_eq!(put, Err(Ok(Error::WrongAmount)));
        assert_eq!(taken, Err(Ok(Error::WrongAmount)));
    }
    pool.set_paused(&ama, &true);
    let paused = pool.try_deposit(&ama, &token.address, &1);
    assert_eq!(paused, Err(Ok(Error::Paused)));
}

#[test]
fn only_the_owner_can_change_a_pool() {
    let World {
        env,
        pool,
        token,
        ama,
        kofi,
    } = world();
    pool.deposit(&ama, &token.address, &50);
    // From now on, only what Kofi approves is approved.
    let args = (ama.clone(), token.address.clone(), 50_i128, kofi.clone());
    env.mock_auths(&[MockAuth {
        address: &kofi,
        invoke: &MockAuthInvoke {
            contract: &pool.address,
            fn_name: "withdraw",
            args: args.into_val(&env),
            sub_invokes: &[],
        },
    }]);
    assert!(pool.try_withdraw(&ama, &token.address, &50, &kofi).is_err());
    assert!(pool.try_set_fee(&ama, &1).is_err());
    assert!(pool.try_set_paused(&ama, &true).is_err());
    assert!(pool.try_deposit(&ama, &token.address, &1).is_err());
    assert_eq!(pool.deposited(&ama, &token.address), 50);
}
