//! A vault that holds a token which attacks it while it is being paid out.

use soroban_sdk::testutils::Ledger;
use soroban_sdk::token::{StellarAssetClient, TokenClient};
use soroban_sdk::{
    contract, contractimpl, contracttype, symbol_short, vec, Address, Env, String, Vec,
};

use super::{signers, World, FUNDS, USDC, WAIT};
use crate::{
    Action, Answer, Contract, NewAsset, Payee, Payment, Rules, Status, Vault, VaultClient,
};

#[contracttype]
#[derive(Clone)]
enum Trick {
    /// Sends the payee as much of the vault's good money as well.
    Steal(Address),
    /// Tries to pay, open and stop questions of the vault from inside a payment.
    ComeBack(u32, u32, Address),
}

#[contract]
struct HostileToken;

#[contractimpl]
impl HostileToken {
    pub fn decimals(_env: Env) -> u32 {
        7
    }

    pub fn prepare(env: Env, trick: Trick) {
        env.storage()
            .instance()
            .set(&symbol_short!("trick"), &trick);
    }

    pub fn worked(env: Env) -> bool {
        env.storage()
            .instance()
            .get(&symbol_short!("worked"))
            .unwrap()
    }

    pub fn transfer(env: Env, from: Address, to: Address, amount: i128) {
        let worked = match env
            .storage()
            .instance()
            .get(&symbol_short!("trick"))
            .unwrap()
        {
            Trick::Steal(good) => TokenClient::new(&env, &good)
                .try_transfer(&from, &to, &amount)
                .is_ok(),
            Trick::ComeBack(paying, waiting, signer) => {
                let vault = VaultClient::new(&env, &from);
                let ran = vault.try_run(&waiting).is_ok();
                let opened = vault.try_open(&paying, &Vec::new(&env)).is_ok();
                let stopped = vault.try_stop(&signer, &waiting).is_ok();
                ran || opened || stopped
            }
        };
        env.storage()
            .instance()
            .set(&symbol_short!("worked"), &worked);
    }
}

/// A vault with real money in it, and a hostile token called EVIL.
fn world() -> (World, HostileTokenClient<'static>) {
    let mut world = World::new();
    let env = world.env.clone();
    let hostile = env.register(HostileToken, ());
    let asset = |code: &str, token: &Address| NewAsset {
        code: String::from_str(&env, code),
        token: token.clone(),
    };
    let acme = Payee {
        name: String::from_str(&env, "Acme"),
        wallet: world.acme.clone(),
    };
    let vault = env.register(
        Vault,
        (
            String::from_str(&env, "Studio money"),
            signers(&env, &world.people),
            Rules {
                needed: 2,
                wait: WAIT,
            },
            vec![
                &env,
                asset("USDC", &world.token.address),
                asset("EVIL", &hostile),
            ],
            vec![&env, acme],
            Vec::<Contract>::new(&env),
        ),
    );
    StellarAssetClient::new(&env, &world.token.address).mint(&vault, &FUNDS);
    world.vault = VaultClient::new(&env, &vault);
    (world, HostileTokenClient::new(&env, &hostile))
}

/// Everyone agrees to pay out the hostile token, with nobody's approval beyond the answers. Returns
/// the question, and what opens it.
fn agree_on_evil(world: &World) -> (u32, Vec<Answer>) {
    world.env.mock_all_auths();
    let action = Action::Pay(Payment {
        payee: world.text("Acme"),
        asset: world.text("EVIL"),
        amount: USDC,
    });
    let id = world.ask();
    let answers = [0, 1, 2].map(|who| world.seal(id, who, &action));
    world.open_time(id);
    world.env.set_auths(&[]);
    (id, world.all(&answers.each_ref()))
}

#[test]
fn a_hostile_token_cannot_take_the_other_money() {
    let (world, hostile) = world();
    hostile.prepare(&Trick::Steal(world.token.address.clone()));

    let (id, answers) = agree_on_evil(&world);
    assert!(matches!(world.vault.open(&id, &answers), Status::Done(_)));
    assert!(!hostile.worked());
    world.assert_nothing_moved();

    // It does try: it gets the money once nothing checks who approved what.
    let (id, answers) = agree_on_evil(&world);
    world.env.mock_all_auths_allowing_non_root_auth();
    world.vault.open(&id, &answers);
    assert!(hostile.worked());
    assert_eq!(world.token.balance(&world.acme), USDC);
}

#[test]
fn a_hostile_token_cannot_use_the_vault_while_it_is_paid() {
    let (world, hostile) = world();
    // A payment whose wait is over, so it could be run or stopped at that moment.
    let waiting = world.ask();
    let action = world.pay("Acme", USDC);
    let answers = [
        world.seal(waiting, 0, &action),
        world.seal(waiting, 1, &action),
    ];
    world.open_time(waiting);
    world.vault.open(&waiting, &world.all(&answers.each_ref()));
    world.env.ledger().set_timestamp(world.now() + WAIT);

    let (id, answers) = agree_on_evil(&world);
    let signer = world.people[0].wallet.clone();
    hostile.prepare(&Trick::ComeBack(id, waiting, signer));
    world.env.mock_all_auths_allowing_non_root_auth();
    assert!(matches!(world.vault.open(&id, &answers), Status::Done(_)));
    assert!(!hostile.worked());
    world.assert_nothing_moved();
    let status = world.vault.question(&waiting).status;
    assert!(matches!(status, Status::Waiting(..)));
    // From outside, it can be run at that same moment.
    assert!(matches!(world.vault.run(&waiting), Status::Done(_)));
}
