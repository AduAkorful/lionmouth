# How Lionmouth is built

Last updated 22 December 2026.

**Built so far:** asking, sealing, opening and paying in the contract, the library that writes, locks and opens answers, and the backend. All three are tested and have run on testnet: see [testnet.md](testnet.md). Everything marked *planned* below is designed but not built.

## One payment, start to finish

Acme sends the team an invoice for 5,000 USDC.

1. Ama opens a question in the app: "Invoice 1042", answers open at 10:00. She doesn't enter a payee or an amount, so there is nothing for the others to wave through.
2. Each signer picks Acme and types the amount from their own copy of the invoice. Their wallet shows one sentence to sign:
   `Invoice 1042: pay Acme 5,000 USDC. Signer Ama, question 17, vault CA3W…, secret ace0…`
3. The app locks each answer in the browser, so nobody can read it before 10:00, our backend included. The backend passes the locked answer, a hash of the sentence and the signature to the vault, and pays the network fee. The vault checks who signed without learning what they said.
4. At 10:00 the key becomes public. The backend unlocks the answers and passes them to the vault.
5. The vault rebuilds each sentence from the answer, checks it against the hash, and counts the matches. If enough match, it pays. If not, nothing moves and everyone sees who differed.

## The pieces

```mermaid
flowchart LR
  subgraph browser["In each person's browser"]
    app["App<br/>screens, locks the answer"] <--> wallet["Wallet<br/>shows and signs the sentence"]
  end
  subgraph backend["Backend"]
    api["API<br/>checks and sends calls"]
    worker["Worker<br/>opens and pays on time"]
    db[("Database<br/>copy of the vault's history")]
  end
  app -- "locked answers" --> api
  api -- "live updates" --> app
  drand["drand<br/>publishes the key on time"] --> worker
  api --> vault["Vault contract<br/>the money and every rule"]
  worker --> vault
  vault -- "events" --> db
  db --> api
  vault -- "pays" --> supplier["Supplier's wallet"]
  vault -- "name and version" --> registry["Stellar Registry"]
```

| Piece | Job | If it is hacked or down |
|---|---|---|
| Vault contract (Rust) | Holds the money and enforces every rule | This is the one part that has to be right |
| Backend (TypeScript) | Sends calls and pays their fees, opens answers on time, runs payments whose wait is over, serves history and live updates | Down: things happen late. Hacked: it can delay or mislead, but it can't read an answer early, change one, or pay anyone |
| App (React) | Screens for signers and suppliers, and the thief demo. Locks answers and asks the wallet to sign | It can mislead or go down. It can't pay a wallet that isn't in the vault's book |
| drand | Publishes the key that unlocks the answers, at the set time | Down: signers open their own answers by hand. Hacked: answers can be read early, but enough signers still have to match |
| Stellar Registry | Turns a name and version into code | Only affects releases, and those always wait a day |

### What runs where

| In the browser | In the backend |
|---|---|
| Typing an answer, building its sentence and locking it | Test-running each call, paying its fee, sending it and retrying |
| Asking the wallet to sign | Unlocking answers at the set time and opening them |
| Using a supplier's code to add their wallet | Running payments once their wait is over |
| Showing what the backend sends | Reading the vault's events and keeping the history |
| Checking the waiting payments against the vault | Creating demo vaults and playing the other demo signers |

Three things never reach the backend: an answer before it is locked, a supplier's code, and a real signer's key. If the backend did the locking, it could read every answer early, and signers would have to trust us.

The app reads the list of waiting payments from the vault as well, so a hacked backend can't hide one from the signers who could stop it.

## How the vault decides

| When the answers open | What happens |
|---|---|
| Enough match, everyone who answered agrees, and it fits today's allowance | Paid at once |
| Enough match, but someone differs, an answer is missing, or it is over the allowance | Waits. Any one signer can stop it |
| Too few match | Nothing moves |

- **The wait:** set per vault, from a minute to 14 days. A day is a sensible choice. It starts when the answers are opened, so signers always get all of it.
- **Allowance** *(planned)*: how much of each asset can leave per day without waiting. Splitting a large payment into small ones doesn't get around it.
- **Enough:** set per vault. It must be at least two, more than half the signers, and fewer than all of them, so one lost key never locks the money. That allows 2 of 3, 3 of 5 and 4 of 5, for example.
- **Always waits** *(planned)*: new suppliers, signer changes and releases. A signer who is being replaced can't stop their own replacement.

```mermaid
stateDiagram-v2
  [*] --> Sealing: ask
  Sealing --> Opening: the set time arrives
  Opening --> Paid: enough match, nothing unusual
  Opening --> Waiting: enough match, something unusual
  Opening --> Closed: too few match, or nobody opened it in time
  Waiting --> Paid: the wait ends
  Waiting --> Stopped: any one signer
```

If a sealed answer is missing when the others open, it can still be added during the wait. If it then turns out that everyone agreed, the vault pays without waiting further. So nobody can slow a payment down by opening only some of the answers.

If the missing answers could still change the result, the vault doesn't decide yet. Once a wait's length has passed since the opening time, it decides without them. A day after that, an unopened question expires and has to be asked again.

*Planned:* running a payment once its wait is over, and stopping one. Until then, a waiting payment is only paid if every sealed answer turns out to match.

## Rules that must always hold

Each of these gets a test that tries to break it.

1. Money leaves only when enough different, current signers have signed the same answer.
2. Money only goes to a wallet in the vault's book. After setup, a wallet gets into the book only with both halves of a code.
3. An answer can't be changed or withdrawn once it is sealed, and none can be added in the last 30 seconds before opening.
4. An answer counts once, for one signer, one question and one vault. Copying someone else's sealed answer is useless, because the signer's name is part of the sentence.
5. One signer can never cause a payment. The most they can do is make it wait, or stop it while it waits.
6. A question ends once. A paid question can't pay again.
7. Two different answers never read as the same sentence.
8. Nobody can change the vault's code, including us.

## What can go wrong

| If this happens | The result |
|---|---|
| One signer is fooled by a fake invoice | Their answer doesn't match the others |
| One signer's key is stolen | The thief can delay payments, and stop ones that are waiting, until the others replace that signer |
| Enough signers are fooled in the same way | The money can still only go to someone in the book. A thief would first have to join as a supplier, and wait a day in the open |
| A thief gets both halves of a supplier's code | They join under the supplier's name and wait a day. The real supplier's code stops working, which is the warning, and any signer can stop it |
| The app is hacked while a signer answers | It can show one thing and ask the wallet to sign another. The wallet shows the true sentence |
| The app is hacked while a supplier joins | It can put a thief's wallet in the book instead. That waits a day, in the open, and any signer can stop it |
| The backend swaps the locked copy of an answer | The copy isn't covered by the signature, so it no longer opens to what was signed. The answer counts as missing, the payment waits, and the signer can open their answer by hand |
| A signer seals nonsense, or a payee the vault doesn't know | Their answer is left out and counts as missing. It can't block the others |
| The backend goes down | Answers open late. The app can still send calls straight to Stellar, with the signer's wallet paying the fee |
| The backend is hacked | It can hold calls back, leave out an answer or show false history. A missing answer makes the payment wait, and anyone can add it |
| The backend's fee account is drained | Calls stop until it is topped up. It never holds a team's money |
| A signer loses their key | The others still reach the number |
| Enough signers work together to steal | They can. No multisig prevents this |
| The vault has a bug | It can't be patched. The signers move the money to a new vault |

## Inside the contract

| Function | Who can call it | What it does |
|---|---|---|
| `ask` | A signer | Opens a question with a label and an opening time |
| `seal` | Anyone holding a signer's signed answer | Stores it, one per signer |
| `open` | Anyone, once it is time | Checks the answers, counts and decides |
| `run` *(planned)* | Anyone, once the wait is over | Carries out a decision that was waiting |
| `stop` *(planned)* | Any one signer | Cancels a decision that is waiting |
| `invite` *(planned)* | Two signers, one half each | Lets a supplier join under a name |
| `join` *(planned)* | The supplier, with both halves and their wallet | Adds that wallet to the book after the wait |

```text
contracts/vault/src
  lib.rs         the functions above: check the caller, call one module, emit one event
  questions.rs   asking, sealing, opening
  tally.rs       opened answers in, decision out
  sentence.rs    an answer in, its exact words out
  book.rs        signers and suppliers
  treasury.rs    assets and paying
  releases.rs    moving the team's own contracts to a named version (planned)
  storage.rs     the only file that reads or writes the ledger
  types.rs, errors.rs, events.rs
```

`tally.rs` and `sentence.rs` hold the rules that matter most. They touch no storage and no clock, so they can be tested with thousands of random cases without a chain.

| Stored | Kind of storage | Lives for |
|---|---|---|
| Signers, rules, assets | Instance | For good |
| Suppliers, and each question with its result | Persistent | For good |
| Sealed answers | Temporary | As long as the question can still be opened |

Stellar archives records that nobody has used for a long time, and brings them back when they are next needed. So the vault doesn't prepay to keep them alive. An early version did, and creating a vault cost 270 XLM on testnet.

**Releases** *(planned)*. Since Protocol 30 a contract can own a code reference that many other contracts run from. The team's contracts point at a reference the vault owns. Signers type a name and version, such as `lending-pool 1.2.0`. The vault gets that version's hash from Stellar Registry, shows it to the signers, waits a day, and moves every contract on that reference at once.

## Inside the backend

One Node process runs the web server and two jobs. Everything the backend does on Stellar, anyone else could do too, so it has no special rights over a vault.

| Request | What it does |
|---|---|
| `GET /vaults/:id` | Everything the vault's screen needs, in one reply |
| `GET /vaults/:id/live` | Sends the same reply again after each change, so the page doesn't have to keep asking |
| `POST /vaults/:id/calls` | Takes a signed answer or signed transaction, test-runs it, pays the fee, sends it and waits until it is final |
| `POST /demo` *(planned)* | Creates a demo vault with simulated signers |

```text
apps/api/src
  http/        check a request, call one service, reply
  vaults/      the local copy, reading vaults again, telling open pages
  jobs/        follow what the vaults announce, and open answers on time
  stellar/     the only folder that talks to Stellar: read, test-run, pay the fee, send
  main.ts      puts the pieces together and starts them
```

- **Meeting a vault:** the first time someone asks for a vault, the backend checks that it runs code Lionmouth released, reads it, and follows it from then on. It looks after a vault until nobody has opened it for a week and nothing in it is undecided.
- **Database:** SQLite, which comes with Node, so there is nothing extra to install. It is only a copy. If it is deleted, it is rebuilt from the vaults, except that Stellar's servers forget the links to transactions after a week.
- **Restarts:** the opening job reads the vault before it acts, and the vault refuses anything done twice. Stopping it halfway through can't pay an invoice twice.
- **When drand is down:** nothing is opened until its key can be fetched and checked. Otherwise the vault could close a question because the answers *seemed* unreadable.
- **When a payment can't go through,** such as an empty vault: the page says why, and the backend tries again, less and less often, until the question expires.
- **Lost replies:** each transaction stops being valid after 30 seconds. The backend waits until it was either included or never can be, so it never sends a second one while the first could still land. If the app sends the same answer twice, the second time counts as a success.
- **Several answers at once:** three fee accounts take turns, because Stellar handles one transaction per account at a time. They are made at each start, hold test money from Friendbot, and are never stored.
- **Abuse:** it only works with vaults running Lionmouth's code. It pays for a signed transaction only if that makes one allowed call to the vault and nothing else. It refuses calls that fail their test run or would cost more than 2 XLM, and limits how many each visitor can make.
- **Transactions a signer must send themselves,** such as asking a question: their wallet signs, and the backend wraps the transaction and pays the fee. The signer's account has to exist on Stellar.

Not handled yet: two people asking at the same moment. Both would get the same number, so the second is refused and has to sign again.

## Around the contract

```text
packages/shared   sentence, lock and unlock, vault calls: used by the app and the backend
apps/api          the backend
apps/web          signers' desk, supplier's join page, thief demo
tests/vectors     example sentences that both Rust and TypeScript must reproduce exactly
scripts           create a vault on testnet, run a payment and the attacks on it, print each link
docs              this file, and the evidence
```

**Thief demo** *(planned)*. Each visitor gets their own vault on testnet, with three signers. The visitor sends a fake invoice or takes over a signer, and the backend plays the others. Those signers are simulated, so the backend holds their keys, and the page says so. Every signature and transaction is real and linked.

## How the code is checked

- Every rule that is built has a test, and so does every refusal. Each refusal has its own named error.
- A random test plays many people making random calls at random times, and checks the rules above after each call.
- Rust and TypeScript are tested against the same example sentences, so they can't drift apart.
- The TypeScript client is generated from the contract, and the checks fail if the two differ.
- The backend is tested against a stand-in for Stellar that can fail at any moment, such as between a payment and the news that it worked.
- A second script kills the real backend in the middle of a testnet payment and starts it again, then deletes its database.
- A script runs a payment and the attacks on it on testnet, and prints the transaction links, failures included.
- Formatting, lint warnings and tests are checked on every push. Build actions are pinned to exact commits.

## Tested so far

- **Contract:** 58 tests. One plays five people making random calls at random times and compares the vault with a separate record of who signed what.
- **Shared library:** 81 tests, using a real key that drand has published.
- **Backend:** 70 tests.
- **Do the tests notice?** We broke copies of the contract in 15 ways, such as skipping the signature check or paying with one signature too few, and copies of the backend in 14. The tests caught all 29.
- **Testnet:** a real payment, a fooled signer, an attempt to be paid twice, and a payment through the backend while it was killed and restarted. See [testnet.md](testnet.md).

Not tested yet: a real wallet extension. On testnet the scripts sign the sentences themselves, with Stellar's own library.

## Choices

1. **There is a backend.** Decided. It keeps the app light and lets payments go through with nobody online. The cost is one more thing to host and keep running.
2. **The vault's code can never change.** Decided. Nobody can swap the rules under a team's money, and anyone can check that. The cost is that fixing a bug means moving to a new vault.
3. **An open-source licence (MIT).** Decided. The hackathon requires an open-source repo.

## Not in the first version

- Passkeys and contract accounts as signers. Signing a sentence needs an ordinary Stellar key.
- Ledger. The device can sign these sentences, but the wallet kit refuses to ask it, so it needs its own adapter.
- Exchange deposit addresses as suppliers. The supplier has to sign with their own wallet to join.
- Email or message reminders for signers.

## Order of work

1. ~~Contract: ask, seal, open and pay, with one real payment on testnet.~~ Done, with the shared library.
2. ~~The backend.~~ Done. Next, the signers' screens for that same payment.
3. The wait, the daily allowance and stopping.
4. The thief demo.
5. Suppliers joining with a code.
6. Replacing signers, and releases.
