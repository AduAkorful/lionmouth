//! Turns the opened answers into a decision. It touches no storage and no clock.

use soroban_sdk::Vec;

use crate::types::Action;

#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Verdict {
    /// Enough match, and everyone who answered agrees.
    Agreed(Action),
    /// Enough match, but someone differs or an answer is still missing.
    Unusual(Action),
    /// Too few match, and nothing still missing could change that.
    NoMatch,
    /// Too few match so far, but a missing answer could still change that.
    Undecided,
}

/// Decides what the opened answers add up to.
///
/// `sealed` is how many signers answered, opened or not. `closing` means the time for adding
/// missing answers has run out.
///
/// `needed` is always more than half of the signers, so two different answers can't both win.
pub fn decide(needed: u32, sealed: u32, opened: &Vec<Action>, closing: bool) -> Verdict {
    let mut most = 0;
    for action in opened.iter() {
        let matching = count(opened, &action);
        if matching >= needed {
            return if matching == sealed {
                Verdict::Agreed(action)
            } else {
                Verdict::Unusual(action)
            };
        }
        most = most.max(matching);
    }
    let missing = sealed.saturating_sub(opened.len());
    if closing || most + missing < needed {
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
