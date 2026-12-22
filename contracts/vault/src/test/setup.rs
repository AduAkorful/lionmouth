use soroban_sdk::testutils::Address as _;
use soroban_sdk::{contract, contractimpl, vec, Address, Env, String, Vec};

use super::{person, quiet_env, signers, Person, World, WAIT};
use crate::{Error, NewAsset, Payee, Rules, Signer, Vault, VaultClient};

/// A token that only knows how many decimals it has.
#[contract]
struct OddToken;

#[contractimpl]
impl OddToken {
    pub fn __constructor(env: Env, decimals: u32) {
        env.storage().instance().set(&0, &decimals);
    }

    pub fn decimals(env: Env) -> u32 {
        env.storage().instance().get(&0).unwrap()
    }
}

struct Setup {
    env: Env,
    signers: Vec<Signer>,
    rules: Rules,
    assets: Vec<NewAsset>,
    payees: Vec<Payee>,
}

impl Setup {
    fn new(people: usize, needed: u32) -> Self {
        const NAMES: [&str; 16] = [
            "Ama", "Kofi", "Esi", "Yaw", "Abena", "Kojo", "Akua", "Kwame", "Adwoa", "Kwesi", "Yaa",
            "Kwaku", "Afia", "Fiifi", "Efua", "Ekow",
        ];
        let env = quiet_env();
        let people: std::vec::Vec<Person> = (1..)
            .zip(NAMES)
            .take(people)
            .map(|(seed, name)| person(&env, name, seed))
            .collect();
        let setup = Setup {
            signers: signers(&env, &people),
            rules: Rules { needed, wait: WAIT },
            assets: vec![&env],
            payees: vec![&env],
            env,
        };
        setup.asset("USDC", 6)
    }

    fn asset(mut self, code: &str, decimals: u32) -> Self {
        self.assets.push_back(NewAsset {
            code: String::from_str(&self.env, code),
            token: self.env.register(OddToken, (decimals,)),
        });
        self
    }

    fn payee(mut self, name: &str) -> Self {
        self.payees.push_back(Payee {
            name: String::from_str(&self.env, name),
            wallet: Address::generate(&self.env),
        });
        self
    }

    fn change(mut self, index: u32, change: impl FnOnce(&Setup, &mut Signer)) -> Self {
        let mut signer = self.signers.get(index).unwrap();
        change(&self, &mut signer);
        self.signers.set(index, signer);
        self
    }

    fn wait(mut self, wait: u64) -> Self {
        self.rules.wait = wait;
        self
    }

    /// Creates the vault, or says why it was refused.
    fn create(self) -> Result<VaultClient<'static>, Error> {
        // Registering a contract panics if it refuses, so the reason is read here first.
        let trial = self.env.register(Shell, ());
        self.env.as_contract(&trial, || {
            Vault::__constructor(
                self.env.clone(),
                self.signers.clone(),
                self.rules.clone(),
                self.assets.clone(),
                self.payees.clone(),
            )
        })?;
        let args = (self.signers, self.rules, self.assets, self.payees);
        let vault = self.env.register(Vault, args);
        Ok(VaultClient::new(&self.env, &vault))
    }

    fn refused(self) -> Error {
        self.create().err().expect("the vault should be refused")
    }
}

/// An empty contract that gives the constructor somewhere to run.
#[contract]
struct Shell;

#[contractimpl]
impl Shell {}

#[test]
fn keeps_what_it_was_given() {
    let world = World::new();
    let settings = world.vault.settings();
    assert_eq!(settings.signers, signers(&world.env, &world.people));
    assert_eq!(settings.rules.needed, 2);
    assert_eq!(settings.rules.wait, WAIT);
    assert_eq!(world.vault.payees().len(), 2);
    assert_eq!(world.vault.payees().get_unchecked(0).wallet, world.acme);
    assert_eq!(world.vault.latest(), 0);
}

#[test]
fn reads_each_assets_decimals_from_its_token() {
    let vault = Setup::new(3, 2)
        .asset("WBTC", 8)
        .asset("DAI", 18)
        .create()
        .unwrap();
    let decimals: std::vec::Vec<u32> = vault.settings().assets.iter().map(|a| a.decimals).collect();
    assert_eq!(decimals, [6, 8, 18]);
}

#[test]
fn accepts_only_safe_numbers_of_signers() {
    for (people, needed, expected) in [
        (3, 2, None),
        (4, 3, None),
        (5, 3, None),
        (5, 4, None),
        (15, 8, None),
        (15, 14, None),
        // Too few or too many people.
        (0, 0, Some(Error::WrongNumberOfSigners)),
        (1, 1, Some(Error::WrongNumberOfSigners)),
        (2, 2, Some(Error::WrongNumberOfSigners)),
        (16, 9, Some(Error::WrongNumberOfSigners)),
        // One person could pay alone.
        (3, 0, Some(Error::WrongNumberNeeded)),
        (3, 1, Some(Error::WrongNumberNeeded)),
        // One lost key would lock the money.
        (3, 3, Some(Error::WrongNumberNeeded)),
        (5, 5, Some(Error::WrongNumberNeeded)),
        // Two different answers could both win.
        (4, 2, Some(Error::WrongNumberNeeded)),
        (5, 2, Some(Error::WrongNumberNeeded)),
        (15, 7, Some(Error::WrongNumberNeeded)),
    ] {
        let result = Setup::new(people, needed).create().err();
        assert_eq!(result, expected, "{needed} of {people}");
    }
}

#[test]
fn accepts_only_waits_from_a_minute_to_two_weeks() {
    assert_eq!(Setup::new(3, 2).wait(59).refused(), Error::WrongWait);
    assert!(Setup::new(3, 2).wait(60).create().is_ok());
    assert!(Setup::new(3, 2).wait(14 * 86_400).create().is_ok());
    let too_long = Setup::new(3, 2).wait(14 * 86_400 + 1);
    assert_eq!(too_long.refused(), Error::WrongWait);
}

#[test]
fn refuses_one_person_counted_twice() {
    let same_name = Setup::new(3, 2).change(2, |setup, signer| {
        signer.name = String::from_str(&setup.env, "AMA");
    });
    assert_eq!(same_name.refused(), Error::Duplicate);
    let same_wallet = Setup::new(3, 2).change(2, |setup, signer| {
        signer.wallet = setup.signers.get_unchecked(0).wallet;
    });
    assert_eq!(same_wallet.refused(), Error::Duplicate);
    let same_key = Setup::new(3, 2).change(2, |setup, signer| {
        signer.key = setup.signers.get_unchecked(0).key;
    });
    assert_eq!(same_key.refused(), Error::Duplicate);
}

#[test]
fn refuses_names_that_could_confuse_a_sentence() {
    for name in [
        "",
        " Ama",
        "Ama ",
        "A  ma",
        "Ama.",
        "Ama, question 2",
        "Ama: pay",
        "Åma",
        "A\nB",
    ] {
        let setup = Setup::new(3, 2).change(0, |setup, signer| {
            signer.name = String::from_str(&setup.env, name);
        });
        assert_eq!(setup.refused(), Error::TextNotAllowed, "{name:?}");
        assert_eq!(
            Setup::new(3, 2).payee(name).refused(),
            Error::TextNotAllowed
        );
    }
}

#[test]
fn refuses_payees_that_look_the_same() {
    let setup = Setup::new(3, 2).payee("Acme").payee("ACME");
    assert_eq!(setup.refused(), Error::Duplicate);
}

#[test]
fn refuses_assets_it_cannot_handle() {
    assert_eq!(
        Setup::new(3, 2).asset("USDC", 7).refused(),
        Error::Duplicate
    );
    assert_eq!(
        Setup::new(3, 2).asset("US DC", 7).refused(),
        Error::TextNotAllowed
    );
    assert_eq!(
        Setup::new(3, 2).asset("", 7).refused(),
        Error::TextNotAllowed
    );
    assert_eq!(
        Setup::new(3, 2).asset("DEEP", 19).refused(),
        Error::AssetNotSupported
    );

    let mut none = Setup::new(3, 2);
    none.assets = vec![&none.env];
    assert_eq!(none.refused(), Error::AssetNotSupported);

    let mut twice = Setup::new(3, 2);
    let mut same_token = twice.assets.get_unchecked(0);
    same_token.code = String::from_str(&twice.env, "OTHER");
    twice.assets.push_back(same_token);
    assert_eq!(twice.refused(), Error::Duplicate);
}

#[test]
fn reports_the_release_it_was_built_from() {
    let world = World::new();
    assert_eq!(world.vault.version(), world.text(env!("CARGO_PKG_VERSION")));
}
