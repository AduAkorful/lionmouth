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
    for (needed, sealed, opened, closing, expected) in [
        (2, 3, &[1, 1, 1][..], false, Verdict::Agreed(one.clone())),
        (2, 2, &[1, 1], false, Verdict::Agreed(one.clone())),
        (2, 3, &[1, 2, 1], false, Verdict::Unusual(one.clone())),
        (2, 3, &[2, 1, 1], false, Verdict::Unusual(one.clone())),
        (2, 3, &[1, 1], false, Verdict::Unusual(one.clone())),
        (2, 3, &[1, 2, 3], false, Verdict::NoMatch),
        (2, 3, &[1, 2], false, Verdict::Undecided),
        (2, 3, &[1, 2], true, Verdict::NoMatch),
        (3, 5, &[1, 1, 2, 2], false, Verdict::Undecided),
        (3, 4, &[1, 1, 2, 2], false, Verdict::NoMatch),
        (2, 1, &[1], false, Verdict::NoMatch),
        (2, 0, &[], false, Verdict::NoMatch),
    ] {
        let verdict = decide(needed, sealed, &actions(&env, opened), closing);
        assert_eq!(
            verdict, expected,
            "{opened:?} of {sealed}, needing {needed}"
        );
    }
}

/// A vault's rules, everyone's sealed answer, and which of them were opened.
fn ballots() -> impl Strategy<Value = (u32, std::vec::Vec<i128>, std::vec::Vec<bool>)> {
    (3_u32..=15)
        .prop_flat_map(|signers| (signers / 2 + 1..signers, 0..=signers as usize))
        .prop_flat_map(|(needed, sealed)| {
            (
                Just(needed),
                prop::collection::vec(1_i128..4, sealed),
                prop::collection::vec(any::<bool>(), sealed),
            )
        })
}

proptest! {
    #![proptest_config(ProptestConfig { cases: 2_000, failure_persistence: None, ..ProptestConfig::default() })]

    #[test]
    fn never_breaks_its_promises((needed, sealed, shown) in ballots(), closing: bool) {
        let env = quiet_env();
        let count = u32::try_from(sealed.len()).unwrap();
        let opened: std::vec::Vec<i128> =
            sealed.iter().zip(&shown).filter(|(_, shown)| **shown).map(|(a, _)| *a).collect();
        let votes = |from: &[i128], amount| from.iter().filter(|a| **a == amount).count();
        let winner = (1..4).find(|amount| votes(&sealed, *amount) >= needed as usize);

        let verdict = decide(needed, count, &actions(&env, &opened), closing);
        match &verdict {
            // Paying at once takes everyone, and nobody left out.
            Verdict::Agreed(Action::Pay(p)) => {
                prop_assert!(count >= needed);
                prop_assert!(sealed.iter().all(|a| *a == p.amount) && opened.len() == sealed.len());
            }
            // Whatever is shown or hidden, only the real winner can win.
            Verdict::Unusual(Action::Pay(p)) => prop_assert_eq!(winner, Some(p.amount)),
            // Before the last call, a winner can't be closed away by hiding answers.
            Verdict::NoMatch => prop_assert!(closing || winner.is_none()),
            Verdict::Undecided => prop_assert!(!closing && opened.len() < sealed.len()),
        }

        let mut reversed = opened;
        reversed.reverse();
        prop_assert_eq!(decide(needed, count, &actions(&env, &reversed), closing), verdict);
    }
}
