use proptest::prelude::*;
use soroban_sdk::{Env, String, Vec};

use super::quiet_env;
use crate::tally::{decide, Verdict};
use crate::{Action, Payment};

fn action(env: &Env, amount: i128) -> Action {
    Action::Pay(Payment {
        payee: String::from_str(env, "Acme"),
        asset: String::from_str(env, "USDC"),
        amount,
    })
}

fn actions(env: &Env, amounts: &[i128]) -> Vec<Action> {
    let mut all = Vec::new(env);
    for amount in amounts {
        all.push_back(action(env, *amount));
    }
    all
}

#[test]
fn decides_each_case_in_the_design() {
    let env = quiet_env();
    let one = action(&env, 1);
    for (needed, signers, sealed, opened, expected) in [
        (2, 3, 3, &[1, 1, 1][..], Verdict::Agreed(one.clone())),
        (2, 3, 2, &[1, 1], Verdict::Unusual(one.clone())),
        (4, 5, 4, &[1, 1, 1, 1], Verdict::Unusual(one.clone())),
        (2, 3, 3, &[1, 2, 1], Verdict::Unusual(one.clone())),
        (2, 3, 3, &[2, 1, 1], Verdict::Unusual(one.clone())),
        (2, 3, 3, &[1, 1], Verdict::Unusual(one.clone())),
        (2, 3, 3, &[1, 2, 3], Verdict::NoMatch),
        (2, 3, 3, &[1, 2], Verdict::Undecided),
        (3, 5, 5, &[1, 1, 2, 2], Verdict::Undecided),
        (3, 5, 4, &[1, 1, 2, 2], Verdict::NoMatch),
        (2, 3, 1, &[1], Verdict::NoMatch),
        (2, 3, 0, &[], Verdict::NoMatch),
    ] {
        let verdict = decide(needed, signers, sealed, &actions(&env, opened));
        assert_eq!(
            verdict, expected,
            "{opened:?} of {sealed} sealed and {signers} signers, needing {needed}"
        );
    }
}

/// A vault's rules, everyone's sealed answer, and which of them were opened.
fn ballots() -> impl Strategy<Value = ((u32, u32), std::vec::Vec<i128>, std::vec::Vec<bool>)> {
    (3_u32..=15)
        .prop_flat_map(|signers| {
            (
                (signers / 2 + 1..signers, Just(signers)),
                0..=signers as usize,
            )
        })
        .prop_flat_map(|(rules, sealed)| {
            (
                Just(rules),
                prop::collection::vec(1_i128..4, sealed),
                prop::collection::vec(any::<bool>(), sealed),
            )
        })
}

proptest! {
    #![proptest_config(ProptestConfig { cases: 2_000, failure_persistence: None, ..ProptestConfig::default() })]

    #[test]
    fn never_breaks_its_promises(((needed, signers), sealed, shown) in ballots()) {
        let env = quiet_env();
        let count = u32::try_from(sealed.len()).unwrap();
        let opened: std::vec::Vec<i128> =
            sealed.iter().zip(&shown).filter(|(_, shown)| **shown).map(|(a, _)| *a).collect();
        let votes = |from: &[i128], amount| from.iter().filter(|a| **a == amount).count();
        let winner = (1..4).find(|amount| votes(&sealed, *amount) >= needed as usize);

        let verdict = decide(needed, signers, count, &actions(&env, &opened));
        match &verdict {
            // Paying at once takes every signer of the vault, with nobody away and nobody left out.
            Verdict::Agreed(Action::Pay(p)) => {
                prop_assert_eq!(votes(&opened, p.amount), signers as usize);
            }
            // Whatever is shown or hidden, only the real winner can win.
            Verdict::Unusual(Action::Pay(p)) => prop_assert_eq!(winner, Some(p.amount)),
            // A winner can't be closed away by hiding answers.
            Verdict::NoMatch => prop_assert!(winner.is_none()),
            Verdict::Undecided => prop_assert!(opened.len() < sealed.len()),
            Verdict::Agreed(Action::Call(_)) | Verdict::Unusual(Action::Call(_)) => unreachable!(),
        }

        let mut reversed = opened;
        reversed.reverse();
        prop_assert_eq!(decide(needed, signers, count, &actions(&env, &reversed)), verdict);
    }
}
