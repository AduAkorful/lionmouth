//! Turns the opened answers into a decision. It touches no storage and no clock.

use soroban_sdk::Vec;

use crate::types::Action;

#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Verdict {
    /// Every signer gave the same answer.
    Agreed(Action),
    /// Enough match, but someone differs, didn't answer, or their answer is still missing.
    Unusual(Action),
    /// Too few match, and nothing still missing could change that.
    NoMatch,
    /// Too few match so far, but a missing answer could still change that.
    Undecided,
}

/// Decides what the opened answers add up to.
///
/// `signers` is how many the vault has, and `sealed` how many of them answered, opened or not.
///
/// `needed` is always more than half of the signers, so two different answers can't both win.
pub fn decide(needed: u32, signers: u32, sealed: u32, opened: &Vec<Action>) -> Verdict {
    let mut most = 0;
    for action in opened.iter() {
        let matching = count(opened, &action);
        if matching >= needed {
            return if matching == signers {
                Verdict::Agreed(action)
            } else {
                Verdict::Unusual(action)
            };
        }
        most = most.max(matching);
    }
    let missing = sealed.saturating_sub(opened.len());
    if most + missing < needed {
        Verdict::NoMatch
    } else {
        Verdict::Undecided
    }
}

fn count(opened: &Vec<Action>, wanted: &Action) -> u32 {
    let mut matching = 0;
    for action in opened.iter() {
        if action == *wanted {
            matching += 1;
        }
    }
    matching
}
