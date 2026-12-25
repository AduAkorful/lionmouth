# How Lionmouth is built

Last updated 25 December 2026.

The app says "multisig" for what the code and these pages call a **vault**: one contract that holds the money and knows its signers.

**Built so far:** the vault contract with payments, calls, changes to the vault itself and quantum-safe signers, the library that writes, locks and opens answers, the backend, the app with its front page, and a page where anyone can try to rob a vault. All of it has run on testnet: see [testnet.md](testnet.md). Everything marked *planned* below is designed but not built.

## One payment, start to finish

Acme sends the team an invoice for 5,000 USDC.

1. Ama opens a question in the app: "Invoice 1042", answers open at 10:00. She doesn't enter a payee or an amount, so there is nothing for the others to wave through.
2. Each signer picks Acme and types the amount from their own copy of the invoice. Their wallet shows one sentence to sign:
   `Invoice 1042: pay Acme 5,000 USDC. Signer Ama, question 17, vault CA3W…, secret ace0…`
3. The app locks each answer in the browser, so nobody can read it before 10:00, our backend included. The wallet then approves handing in the locked answer, a hash of the sentence and the signature. The backend sends that to the vault and pays the network fee. The vault checks who signed without learning what they said.
4. At 10:00 the key becomes public. The backend unlocks the answers and passes them to the vault.
5. The vault rebuilds each sentence from the answer, checks it against the hash, and counts the matches. If everyone wrote the same, it pays at once. If enough match but not all, it waits first, so that any signer can stop it. If too few match, nothing moves and everyone sees who differed.

## Any call, start to finish

A vault can also run contracts, for example as the admin of one. Its signers agree on a list of contracts. The vault can call any function of those contracts, and we never have to know what they do.

1. Kofi asks "Lower the fee". The request doesn't name the contract, the function or a value.
2. Each signer picks the contract and the function, and fills in the values. The app builds that form from the contract itself. It can also try the call out on Stellar without changing anything, which shows whether the contract would take it and how much money it would move.
3. Their wallet shows the whole call as a sentence:
   `Lower the fee: on Pool, call set_fee with owner CA3W…, bps 200. Money out: none. Signer Kofi, question 18, vault CA3W…, code 7c1e…`
4. Sealing, opening, matching, waiting and stopping work as they do for a payment. Then the vault makes the call itself.

In most multisigs, signers are sent finished calldata and asked to approve it. Here there is nothing to approve: **if you don't know what should change, you can't sign.**

- **The sentence:** the vault writes it from the exact bytes of the call, so it can't say one thing and do another. It ends with a code that covers the call and a secret. Two calls that read the same, such as a time and a plain number, still can't be swapped. A call the vault can't put into words in full is refused, never shortened.
- **Money:** a call also says how much may leave the vault, and to whom. The vault approves exactly those transfers and Stellar refuses any other, so a contract can't take more than the signers wrote. They can only go to an address on the vault's lists.
- **A token's own transfers** are payments. The vault refuses them as calls, so nobody can use a call to get around the list of payees.

## Changing a vault, start to finish

"Our bank details have changed" is how a lot of invoice fraud starts. So a vault has to be able to change who it pays, and that change must not become the easy way in.

1. Ama asks "Add Kwik Print". The request says the name, because everyone has to spell it the same, but not the address.
2. Each signer gets the address from Kwik Print themselves, and writes the change alone:
   `Add Kwik Print: allow payments to Kwik Print at GCHE… Signer Ama, question 19, vault CA3W…, secret 5e1f…`
3. Sealing, opening and matching work as they do for a payment. Whoever got a false address stands out.
4. **A change always waits, even if every signer wrote the same,** and any one signer can stop it.

The signers can add and remove payees and contracts, and add, remove and replace signers. Nothing else about a vault can change: not its name, its assets, how long it waits, or its code.

- **A name never comes to mean another address.** The vault remembers every name it removed. Only the address it stood for can have it again, so a supplier with a new account gets a new name, such as "Acme 2". Nobody who picks "Acme" can end up paying someone else.
- **How many must match** is part of adding or removing a signer, because the old number may not suit the new team. Replacing someone leaves it as it is.
- **New signers, new start.** When the signers change, everything still open is called off. Otherwise answers from the old team could be counted by the new one.
- **A stolen key can't defend its place.** Whoever stops a change that removes or replaces a signer can't stop another one that is asked for in the 30 days after. So a thief can delay their own replacement once, and an honest signer still gets one clear objection.

## Quantum-safe signers

A signer can have a second key that a quantum computer can't forge signatures for (ML-DSA-65). The wallet they already have makes it, if it can sign readable text.

1. **Making it:** the wallet signs one fixed sentence: "Make my quantum-safe key for Lionmouth. Never sign this anywhere else, because whoever has this signature has the key." The app turns that signature into the key, in the browser. The same wallet signs the same words the same way each time, so it always gives the same key. There is nothing to install or to back up. The key is never stored: it is gone when the page closes, and the wallet makes it again when it is needed.
2. **Answering:** the wallet signs the answer as always, and the key signs the same words. The vault checks both signatures itself, and one alone isn't enough. Stellar has allowed contracts to do this since Protocol 30.
3. **Switching later:** on the Signers screen, a signer without such a key has their wallet make one, and asks the others to add it. Their own answer to that is then filled in, with the key their wallet made on that page and never one from a link. The others get its code from them, and each writes it down alone. It waits, like any change.

The vault's code can never change, so this had to be in it from the start.

**What it protects.** Money leaves only when enough signers have signed the same answer. So as soon as the signers without such a key are too few to decide alone, someone who can forge ordinary signatures can't make the vault do anything. In a 2-of-3 that takes two of the three. The Signers screen counts this. They could still ask, and stop things, as with any stolen key.

**Why breaking the address doesn't reveal the key.** A Stellar wallet keeps a seed, and makes two secrets from it: a number that belongs to the address, and another that goes into each signature. A quantum computer could work out the first one from the address. It gets neither the seed nor the second one that way ([Baldimtsi, Chalkias, Roy and Sedaghat, 2025](https://eprint.iacr.org/2025/1368)). Without the second one it can't work out what the wallet signed, and that signature is never published. On chains such as Ethereum the signature follows from the number alone, so this wouldn't work there. This is our reading of published work. No cryptographer has reviewed it.

**Who signed with both.** A small key follows the name of every signer who has one. On a request that is over, it marks who signed it with both keys, and their names lead to the transactions. The vault takes no answer from a signer with two keys unless both have signed it, so the backend only has to know who the signers were then. It notes that down whenever they change. For a vault it hasn't seen before, it reads which request was the newest when they last changed, which the contract keeps for itself. About anyone's signature from before that, it says nothing.

What it doesn't protect:

- **The signature the key is made from.** Whoever has it has the key, which is why the sentence says so. The key alone is still useless, because the vault wants the wallet's signature as well. From a wallet on a phone it comes through WalletConnect, encrypted. We haven't looked at whether that encryption would hold against a quantum computer.
- **Wallets that sign differently each time.** They can't have such a key. We only know from its code that Varial always signs the same way. Any other wallet is asked twice the first time, and refused if the two differ.
- **Stellar's network.** Transactions themselves are still signed with Ed25519. [Stellar plans](https://stellar.org/quantum-readiness) quantum-safe keys for ordinary accounts in 2027.
- **The time lock.** drand's isn't quantum-safe. Someone with a quantum computer could read sealed answers early, but couldn't sign one.

On the front page anyone can make such a key with a throwaway wallet, and see that an answer without its signature is refused.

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
  vault -- "pays" --> supplier["Payee's wallet"]
  vault -- "calls" --> contracts["The team's contracts"]
```

| Piece | Job | If it is hacked or down |
|---|---|---|
| Vault contract (Rust) | Holds the money, makes the calls and enforces every rule | This is the one part that has to be right |
| Backend (TypeScript) | Sends calls and pays their fees, opens answers on time, carries out decisions whose wait is over, serves history and live updates | Down: things happen late. Hacked: it can delay or mislead, but it can't read an answer early, change one, or pay or call anyone |
| App (React) | The front page and the signers' screens. Locks answers and asks the wallet to sign | It can mislead or go down. It can't pay or call anyone who isn't on the vault's lists |
| drand | Publishes the key that unlocks the answers, at the set time | Down: nothing opens until it is back, and if that takes too long the question expires unpaid. Hacked: answers can be read early, but enough signers still have to match |

### What runs where

| In the browser | In the backend |
|---|---|
| Typing an answer, building its sentence and locking it | Test-running each call, paying its fee, sending it and retrying |
| Asking the wallet to sign | Unlocking answers at the set time and opening them |
| Reading what a contract can do, and trying a call out | Carrying out decisions once their wait is over |
| Showing what the backend sends, and checking it against the vault | Reading the vault's events and keeping the history |
| Checking a new vault against what was signed | Creating the vault that everyone signed for |

Two things never reach the backend: an answer before it is locked, and a signer's key. If the backend did the locking, it could read every answer early, and signers would have to trust us.

The app reads what is waiting from the vault as well, so a hacked backend can't hide one from the signers who could stop it.

## How the vault decides

| When the answers open | What happens |
|---|---|
| Every signer gave the same payment or call | Done at once |
| Enough gave the same change to the vault, or even all of them | Waits. Any one signer can stop it |
| Enough match, but someone differs, didn't answer, or their answer is missing | Waits. Any one signer can stop it |
| Too few match | Nothing happens |

- **The wait:** set per vault, from a minute to 14 days. A day is a sensible choice. It starts when the answers are opened, so signers always get all of it.
- **Why a missing signer means waiting:** someone who didn't answer may simply not have heard of the payment. An early version paid at once if everyone *who answered* agreed, so two signers could have paid while the third was asleep.
- **Allowance** *(planned)*: how much of each asset can leave per day without waiting, even if everyone agrees. Splitting a large payment into small ones doesn't get around it.
- **Enough:** set per vault. It must be at least two, more than half the signers, and fewer than all of them, so one lost key never locks the money. That allows 2 of 3, 3 of 5 and 4 of 5, for example.
- **Changes always wait.** See [Changing a vault](#changing-a-vault-start-to-finish).

```mermaid
stateDiagram-v2
  [*] --> Sealing: ask
  Sealing --> Opening: the set time arrives
  Opening --> Done: every signer gave the same payment or call
  Opening --> Waiting: enough match, but not everyone, or it is a change
  Opening --> Closed: too few match, or nobody opened it within a day
  Opening --> Stopped: undecided after ten minutes, and a signer gives up on it
  Waiting --> Done: the wait ends
  Waiting --> Stopped: any one signer
  Waiting --> Closed: nobody ran it within a day
```

A question that is still open when the signers change is called off, whatever stage it is at.

For the first ten minutes, the vault neither starts a wait nor says "no match" while a sealed answer is left out. So nobody can hide an answer to turn a payment everyone agreed on into one that can be stopped. After that it can go on without the missing answer. If the payment then waits, the answer can still be added, until a day after the length of a wait has passed since the opening time. If it turns out that every signer agreed, the vault pays without waiting further. Adding an answer never makes the wait longer.

If the missing answers could still change the result, the vault doesn't decide at all. The same goes for something everyone agreed on that can't be done at the moment, because the vault is short of money or the contract refuses the call. Such a question stays open for a day after its opening time, and then it expires.

**Asking again.** Until then, an undecided question could still pay. So a team that asks for the same invoice again must stop the first one before that, or both could go out. That is why any signer can stop it from ten minutes after the opening time. The app won't ask twice under the same name while the first one is open. Under another name it can't tell, so it points out every payment that is still undecided.

When the wait is over, anyone can have the vault carry it out. Until someone does, any signer can still stop it. If that hasn't worked a day after the wait, for example because the vault was empty all that time, it expires. Otherwise a payment that everyone had given up on, and paid in another way, could still go out weeks later.

## Rules that must always hold

Each of these gets a test that tries to break it.

1. The vault pays or calls only when enough different signers have signed the same answer.
2. A payment only goes to a payee on the vault's list, and a call only to a contract on it. A call never takes more of the vault's money than its signers named.
3. An answer can't be changed or withdrawn once it is sealed, and none can be added in the last 30 seconds before opening.
4. An answer counts once, for one signer, one question and one vault. Copying someone else's sealed answer is useless, because the signer's name is part of the sentence.
5. One signer can never make the vault do anything. The most they can do is make it wait, stop it while it waits, or give up on one that is still undecided ten minutes after its opening time. They can't keep stopping changes that take a signer's place away.
6. A question ends once. What is done can't be done again, and what was stopped can never happen.
7. Two different answers never read as the same sentence.
8. Nobody can change the vault's code, including us.
9. The payees, the contracts and the signers only change after a wait in which any signer could stop it. A name never stands for a second address, and nothing that the old signers left open can happen under the new ones.

## What can go wrong

| If this happens | The result |
|---|---|
| One signer is fooled by a fake invoice | Their answer doesn't match the others |
| One signer's key is stolen | The thief can delay payments, and stop ones that wait or stay undecided, until the others replace that signer. They can stop that once, and not again for 30 days |
| One signer turns hostile | They can never take money. But they can answer differently every time, or lock an answer nobody can open, and stop every payment that then waits. So payments stay locked until the others replace them, which they can stop only once in 30 days |
| A supplier's "new bank details" are false | Whoever checked with the supplier wrote another address. Even if everyone was fooled, the change waits, and the old name still pays the old address |
| Enough signers are fooled in the same way | A payment can still only go to a payee on the list. A call does what the contract allows, so think about which contracts to put on it |
| A contract on the list turns out to be hostile, or its owner changes its code | It can do as it likes with money that is already in it. From the vault it only gets what the signers named in that call |
| The app shows a wrong form for a contract | The wallet still shows the real function and the real values. The vault can't check what each value is called, because contracts don't tell it, so the names in the sentence are only as good as the app that wrote them |
| Someone breaks ordinary keys with a quantum computer | They still can't make the vault do anything, once enough signers have a quantum-safe key. See [Quantum-safe signers](#quantum-safe-signers) |
| The app is hacked while a signer answers | It can show one thing and ask the wallet to sign another. The wallet shows the true sentence |
| The backend swaps the locked copy of an answer | The vault refuses it, because the signer's wallet approved that exact copy |
| A signer seals nonsense, or a payee or contract the vault doesn't know | Their answer is left out and counts as missing. It can't block the others |
| The backend goes down | The app doesn't work, and answers open late. The vault still does: anyone can open its questions and carry out its decisions with Stellar's own tools. If nobody does for ten minutes, one signer can call it off, and after a day it expires |
| The backend is hacked | It can hold calls back, leave out an answer or show false history. A missing answer makes the decision wait, and anyone can add it. Holding everything back for a day lets it expire, but can't change it |
| The backend's fee account is drained | Calls stop until it is topped up. It never holds a team's money |
| A signer loses their key | The others still reach the number, and can give that signer's place to a new key |
| Enough signers work together to steal | They can. No multisig prevents this |
| The vault has a bug | It can't be patched. The signers move the money to a new vault |

## Inside the contract

| Function | Who can call it | What it does |
|---|---|---|
| `ask` | A signer | Opens a question with a label and an opening time |
| `seal` | The signer | Stores their signed answer, one per signer |
| `open` | Anyone, once it is time | Checks the answers, counts and decides. It pays or calls at once if everyone agrees |
| `run` | Anyone, for a day once the wait is over | Carries out a decision that was waiting. Every change to the vault goes through this |
| `stop` | Any one signer | Cancels a decision that waits, until it is carried out, or one that is still open ten minutes after its opening time |
| `former` | Anyone | Says which address a removed name stood for |
| `invite` *(planned)* | Two signers, one half each | Lets a supplier join under a name |
| `join` *(planned)* | The supplier, with both halves and their wallet | Adds that wallet to the book after the wait |

```text
contracts/vault/src
  lib.rs         the functions above: check the caller, call one module, emit one event
  questions.rs   asking, sealing, opening, running and stopping
  tally.rs       opened answers in, decision out
  sentence.rs    an answer in, its exact words out
  words.rs       any value a contract can take, in words
  book.rs        signers, payees and contracts
  changes.rs     adding, removing and replacing them, and who can't stop that again
  treasury.rs    assets and paying
  calls.rs       calling a contract, and letting go of only the money that was named
  storage.rs     the only file that reads or writes the ledger
  types.rs, errors.rs, events.rs
```

**Why sealing needs two approvals.** The signature on the sentence shows what a signer read. It can't show that they meant it for this question, because the vault only gets a hash and can't look inside. An early version took any valid signature by a signer, so a stranger could have handed in an old one and used up that signer's only answer. Now the signer's wallet approves the call as well.

`tally.rs` and `sentence.rs` hold the rules that matter most. They touch no storage and no clock, so they can be tested with thousands of random cases without a chain.

| Stored | Kind of storage | Lives for |
|---|---|---|
| Name, signers, rules, assets, contracts | Instance | For good |
| Payees, removed names and their addresses, who stopped a change of signers, and each question with its result | Persistent | For good |
| Sealed answers | Temporary | As long as the question can still be opened |

Stellar archives records that nobody has used for a long time, and brings them back when they are next needed. So the vault doesn't prepay to keep them alive. An early version did, and creating a vault cost 270 XLM on testnet.

## Inside the backend

One Node process serves the app and its API, and runs a few small jobs. When it is hosted, Vercel serves the app instead, by the rules in [`vercel.json`](../vercel.json). Everything the backend does on Stellar, anyone else could do too, so it has no special rights over a vault.

| Request | What it does |
|---|---|
| `GET /api/wallets/:wallet/vaults` | The vaults a wallet joined or has used, and what each still needs from it |
| `GET /api/vaults/:id` | Everything the vault's screen needs, in one reply |
| `GET /api/vaults/:id/records` | The vault's records, as a table for a spreadsheet |
| `GET /api/vaults/:id/live` | Sends the same reply again after each change, so the page doesn't have to keep asking |
| `POST /api/vaults/:id/calls` | Takes a call a signer's wallet has signed, test-runs it, pays the fee, sends it and waits until it is final |
| `POST /api/setups` | Proposes a new vault. The reply has an id to share, and a code that only its owner has |
| `GET /api/setups/:id` | The proposed terms, and who has joined |
| `POST /api/setups/:id/seats` | Joins as one of the signers, with a signature over the terms |
| `DELETE /api/setups/:id/seats/:seat`, `DELETE /api/setups/:id` | The owner frees a seat, or cancels |
| `POST /api/setups/:id/vault` | The owner creates the vault, once everyone has joined |
| `POST /api/thief` | Hands the visitor a demo vault to rob, or puts them in line for one |
| `PUT /api/reminders` | Turns the reminders for a wallet on or off on one device |
| `GET /api/settings` | Whether phone wallets can be used, and through which server, and the key that reminders are signed with |
| `GET /api/thief/:id` | How far their vault is, and what came of each attack |
| `POST /api/thief/:id/attacks` | Starts one of the attacks |
| Any other path | The app itself |

```text
apps/api/src
  http/        check a request, call one service, reply
  vaults/      the local copy, reading vaults again, telling open pages
  setups/      vaults before they exist: who has joined, and creating them once
  reminders/   which device belongs to which signer, what is due, and sending it
  thief/       the thief demo: keeps vaults ready and plays their signers
  jobs/        follow what the vaults announce, open answers and pay on time, settle new vaults
  stellar/     the only folder that talks to Stellar: read, test-run, pay the fee, send
  main.ts      puts the pieces together and starts them
```

- **Meeting a vault:** the first time someone asks for a vault, the backend checks that it runs Lionmouth's code, reads it, and follows it from then on. It looks after a vault until nobody has opened it for a week, nobody wants to be reminded of it, and nothing in it is undecided.
- **Setting up a vault:** each signer signs the exact terms, so nobody can change them afterwards, including us. The backend only creates the vault once every signature is right, reads it back, and shows it only if it is exactly what was signed. Each signer's app can check the same. The new vault's address is written down before it is sent, so a crash can't lose one or make two. Unfinished setups are deleted after 30 days.
- **Database:** SQLite, which comes with Node, so there is nothing extra to install. What it knows about vaults is only a copy. If it is deleted, that is rebuilt as people open their vaults, except for the times and the links to transactions, which Stellar's servers forget after a week. So those are kept when a new version of the backend rebuilds the rest. Unfinished setups exist nowhere else, so they would be lost. The list of devices to remind would be too, but each device gives its address again once a day, if its owner opens the app.
- **Hosted, where the disk is wiped at every restart:** the server works on a database in memory, and Turso keeps it. SQLite itself notes which rows change, and they are sent within a second, all in one transaction. So Turso always has the database as it was at some moment, and the next start goes on from there. Reading never waits for the network. Nobody is told that an invite, a seat or a reminder is saved before Turso has it. Only one server may write: a new one takes over, and Turso then refuses whatever the old one still sends, or sent earlier and arrives late. See `vaults/mirror.ts`.
- **Changes to a vault:** the backend reads the signers and the lists again after each change. It remembers who signed before, so an old request still shows the people who answered it.
- **Records:** one line for each signer of each request: who asked, what they signed, when, how long it took them, what came of it, and links to the transactions. The page only shows the last fifty requests, so the backend reads the older ones when someone wants the records. If it can't get them all, it says so and sends nothing, rather than records with a hole in them. Where Stellar has forgotten a time, the field is empty. Anything that a spreadsheet could take for a formula is made harmless.
- **Reminders:** a signer is told three things. Someone asked for something. The answers open within the hour, and theirs is missing. Something waits, and can still be stopped. Each comes once, and a request that opens soon isn't mentioned twice within half an hour, unless it can be stopped. Nobody hears about a multisig that merely names their wallet: they have to have joined it here, or used it.
- **How a reminder travels:** through the notification service of the browser's maker (Google, Mozilla, Microsoft or Apple), encrypted so that only that browser can read it. The service learns that a device got something from this server, and when. We use Node's own cryptography for this, and check it against the example in the standard, RFC 8291. The server only sends to the addresses of those four, whatever a visitor claims theirs is.
- **What it knows about devices:** the address a browser gave it, the wallets it is for, and which reminders it got. No name, number or e-mail. Nobody has to prove that a wallet is theirs, because a reminder says nothing that the vault doesn't tell everyone. A device is deleted when it is turned off, when its service says it is gone, or when nothing has reached it fifty times in a row.
- **Restarts:** the jobs that open answers and run payments read the vault before they act, and the vault refuses anything done twice. Stopping it halfway through can't pay an invoice twice.
- **When drand is down:** nothing is opened until its key can be fetched and checked. Otherwise the vault could close a question because the answers *seemed* unreadable.
- **When a payment can't go through,** such as an empty vault: the page says why, and the backend tries again, less and less often. It tries at once when new money comes in, and stops when the payment expires.
- **Lost replies:** each transaction stops being valid after 30 seconds. The backend waits until it was either included or never can be, so it never sends a second one while the first could still land. If the app sends the same answer twice, the second time counts as a success.
- **Several answers at once:** three fee accounts take turns, because Stellar handles one transaction per account at a time. They are made at each start, hold test money from Friendbot, and are never stored.
- **Abuse:** it only works with vaults running Lionmouth's code. It pays for a signed transaction only if that makes one allowed call to the vault and nothing else. It refuses calls that fail their test run or would cost more than a set limit. It limits how many calls each visitor can make, and new vaults most of all.
- **When Stellar is crowded:** storage on the test network gets very dear while it is full. On 22 December 2026 a small vault cost 55 XLM, and twice as much as four hours before. So the limit is high, at 5,000 XLM of free test money, and an account that runs low makes way for a new one. A transaction can't offer more than 429 XLM for itself, so each of ours is wrapped in one that pays for it. If a server has no room for a test run, we ask again.
- **Asking, answering and stopping:** the signer's wallet signs the transaction, and the backend wraps it and pays the fee. The signer's account has to exist on Stellar.
- **Look-alike vaults:** anyone can create a vault that names other people's wallets as its signers. So being named isn't enough to get a vault onto someone's list: they have to have joined it here, or used it.

Not handled yet:

- **Two people asking at the same moment.** Both would get the same number, so the second is refused and has to sign again.
- **Keeping the vault's code on testnet.** The network archives it after about a week unless someone pays to keep it. At the moment that costs more than the backend may spend, so `pnpm testnet` does that.
- **A review of the server by someone trying to break in.** The limits above are tested one by one, but nobody has gone looking for ways around them.

## Inside the app

```text
apps/web/src
  landing/     the front page, with an answer to try, and "How it works"
  thief/       robbing a demo vault
  setup/       writing a vault's terms, the invite, and joining
  vaults/      every vault of a wallet
  vault/       one vault: requests, asking, answering, results, signers, its lists, rules, adding money
  calls/       a form for any function of any contract, and trying a call out
  reminders/   turning reminders on and off, their words, and the calendar entry
  account/     connecting and switching wallets, and showing what is about to be signed
  wallet/      wallet extensions, phone wallets and test wallets behind one interface
  data/        talks to the backend, and to Stellar itself to check on it
  rings/       draws the woven rings
apps/web/worker  shows a reminder while no page of the app is open
```

- **What it trusts:** the vault, not the backend, and only a vault that runs Lionmouth's code and holds the real assets. Before anyone signs, the app reads the question, the lists and the signers from Stellar itself, and refuses if they differ from what the page shows. Every minute it compares the whole page with the vault, and warns if anything is missing or different, such as something waiting that isn't shown.
- **Writing down a change:** the app checks a new payee or contract on Stellar before anyone signs, and says if the name once stood for another address. It never fills in an address, and asks each signer to get it from its owner.
- **What a wallet is asked to sign:** a contract can ask for more than the call itself, such as moving the signer's own money, and one signature would approve all of it. So the app looks through each transaction first. It must be the one call that was asked for, and approve nothing else.
- **Forms for contracts:** a contract on Stellar carries a description of its functions and their types. The app reads it from the network each time, never from the backend. It handles every type a function can take, however deeply they are nested, and an amount can be typed as `400 XLM`, so nobody has to count zeros.
- **Trying a call out:** the test run goes to Stellar's public server, so whoever runs that server could see it. The page says so. Nothing in the request itself gives the answer away.
- **Fire drills:** see [below](#fire-drills).
- **Clocks:** many computers are minutes off. Deadlines go by Stellar's clock, and countdowns by the server's.
- **Joining:** the invite link, which a phone can also scan as a QR code, shows the terms. Joining is a signature over exactly those terms, by both keys if the signer takes a quantum-safe one. Once the vault exists, each signer's app reads it back and compares it with what they signed.
- **What it remembers:** a signer's own answer until they clear the browser, so they can look up what they signed, and the code that lets the person who started a vault create it. None of it is needed to use a vault. It never keeps a quantum-safe key.
- **Reminders:** nothing asks for permission by itself, only the button does. The part that runs in the background is one small file that shows notifications and does nothing else, so it can never show anyone an old version of the app. It writes the time as the device's own clock has it. A tap opens the request in a new tab, unless one shows it already, because any other may hold a half-written answer.
- **Where a browser can't remind anyone:** the calendar entry is made in the browser and works everywhere. iPhones and iPads only show notifications of sites on the home screen, and the app says so there.
- **Wallets in the browser:** the app looks for thirteen Stellar wallets, and lists each one it finds. It links to four of them for people who have none, because their code or documentation shows that they can sign readable text on testnet. A wallet that can't is still listed, with the reason. Whatever the wallet, the app checks each signature against the exact words or transaction it asked for.
- **Wallets on a phone:** they connect through WalletConnect, by scanning a code or, on the phone itself, by opening the wallet. A web page can't see which apps are on a phone, so it names Varial, whose app is documented to sign both text and transactions, and leaves the rest to the phone. A wallet that can't do both on testnet is turned down when it connects. WalletConnect's server passes the messages on, but they are encrypted between the browser and the phone. The page may only reach that server if the backend was given a project ID.
- **Test wallets:** so that anyone can try it without installing anything. They live in the browser, only work on testnet, and one person can play every signer.

### Loading

An invite is often opened on a phone, so a page has to show before its code has arrived.

- **Pages drawn ahead:** the front page, "How it works" and the thief's first page are drawn when the app is built, and are complete without any code. Every other page starts with its top. Until the code is there, whatever can't answer a tap yet says so.
- **Only what a page needs:** Stellar's library and the encryption are most of the code, and no page needs them to appear. They arrive once the page has nothing better to do. The build fails if a page starts with them again.
- **Nothing found out late:** each page carries its styles, and names the files it needs. For a vault, an invite or a robbery, the backend also names the data, so the browser asks for that while the code is still on its way.
- **Small files:** everything is compressed once, when the app is built. Files whose names change with their contents are kept for good, and a page is only sent again if it changed.
- **The rings:** only those near the window are drawn, their shapes are worked out a few milliseconds at a time, and the drawing stops when nothing moves.

## Around the contract

```text
packages/shared   sentence, lock and unlock, vault calls: used by the app and the backend
apps/api          the backend
apps/web          the front page and the signers' screens
tests/vectors     example sentences that both Rust and TypeScript must reproduce exactly
scripts           make real payments and calls on testnet, attack them, and print each link
docs              this file, and the evidence
```

## The thief demo

At `/thief`, anyone can attack a real vault on testnet without a wallet. Each visitor gets a vault of their own. It holds 300 XLM, its lending pool holds 500 more, and two of its three signers must match. A visitor can:

- **Send a false bill** to any of the signers. Whoever gets it believes it, and the others write what Acme is really owed. One fooled signer stands out. With two, the thief's answer wins, but it has to wait a minute, and the third signer stops it. With all three, the thief gets the money, and the page says so.
- **Use a stolen key.** The thief signs as Esi, and then tries to hand in a second answer as Ama with the same key. The vault refuses that one, and a single answer isn't enough.
- **Hide a zero in a call.** All three type 300 XLM into the call and believe it is 30. They also write that 30 may leave, so Stellar refuses the call when the pool asks for more.
- **Read the answers early.** The visitor's own browser fetches the locked answers from Stellar and asks drand for the key, which drand refuses until the opening time.

**What is real:** the vault, its code, every answer, every opening and every payment. The demo has no way around the contract: it proposes, joins, asks, seals and opens like any other vault, and each step links to its transaction. Stellar tries a call out before it takes it, so what it refuses leaves no transaction to link to. The page says so in those two places.

**What is played:** the people. The backend holds the three keys and answers for them, always in the way described above, and the page says that too.

Making a vault takes about two minutes, so the backend keeps one ready. `THIEF_VAULTS` sets how many, and 0 turns the demo off. A game lasts three hours or eight attacks. A visitor can start six games an hour, and at most twelve people can wait in line. The keys are only kept in memory, so a restart ends every game, and a vault left behind holds nothing but test money.

## Fire drills

A drill is an ordinary request called "Fire drill". The contract knows nothing about it, so it also works in a vault that was made before there were drills.

- **The bills:** each signer gets one of their own. It names a payee of the vault, a tiny amount, and an account. About half are false: the account isn't the payee's, but its first four and last four characters are the same. The app never says that the two should be compared. It only offers to show the payee's account.
- **Where they come from:** nobody hands them out, and nothing about them is stored. The app works each bill out from the vault, the number of the request and the signer's wallet. So anyone who reads the code can work out all of them, and a signer who wants to cheat can. A drill is practice, not an exam.
- **The answers:** "It's real" is signed as paying the amount on the bill, and "It's false" as paying an even smaller one, which the page explains. They are locked and opened like any others, so nobody sees who has said what until all of them open.
- **Why no money can move:** the end of every amount is the signer's own place among the signers, so no two signers can sign the same amount. A payment needs at least two answers that match. Even if someone found a way around that, a bill is for at most 0.001 of the vault's first asset.
- **The result:** who passed, who fell for a false bill, who didn't sign, and how long each of them took. Those come from the vault and its transactions, so everyone sees the same.

## How the code is checked

- Every rule that is built has a test, and so does every refusal. Each refusal has its own named error.
- A random test plays many people making random calls at random times, and checks the rules above after each call.
- Rust and TypeScript are tested against the same example sentences, so they can't drift apart.
- The TypeScript client is generated from the contract, and the checks fail if the two differ.
- The backend is tested against a stand-in for Stellar that can fail at any moment, such as between a payment and the news that it worked.
- Eight scripts run on testnet, and print a link for every transaction, failures included. The first makes four payments and the attacks on them. The second has the signers run a contract. The third goes through the real backend, kills it halfway, starts it again, and then deletes its database. In the fourth, three people use the app, each in their own browser. Two change a vault: once directly, with a thief who holds a signer's key, and once in the app. In one, three people are reminded on their own devices. In the last, three signers hold a fire drill, and a visitor downloads the records.
- Formatting, lint warnings and tests are checked on every push. Build actions are pinned to exact commits.

## Tested so far

- **Contract:** 131 tests, run on the source and on the compiled code that is on testnet, and 4 for the example pool. One plays five people making random calls at random times, changes to the vault among them, and compares it with a separate record of who signed what. Others let a hostile token, and a hostile contract the vault calls, attack it from inside.
- **Shared library:** 334 tests, using a real key that drand has published. We also took 3,975 real calls from mainnet, and Rust and TypeScript put every one into the same words.
- **Backend:** 391 tests.
- **App:** 476 tests. They cover what it writes, checks and says, but not how it looks. For 5,192 made-up calls to 35 contracts on mainnet, its forms produced the same bytes as Stellar's own library.
- **Do the tests notice?** We broke copies of the contract in 80 ways, such as skipping the signature check or letting a call take more money than it names, copies of the backend in 65, such as paying before the wait is over or creating a vault twice, what the thief demo says in 6, the reminders in 32, keeping the database at Turso and the app on Vercel in 21, fire drills and records in 31, and quantum-safe keys made by a wallet in 62, such as taking the wallet's signature alone or saying that someone signed with a key they got later. The tests now catch all 297. Of those 80, we tried 38 before calls were added, 14 after, 19 once a vault could be changed, and 9 once an answer could need both signatures.
- **Screens:** four AI testers went through the app: as a newcomer, as a team, with a keyboard and a screen reader, and with bad input and lost connections. We fixed the 63 problems they found. Nobody outside the project has tried it yet.
- **Speed:** measured in Chrome set to act like a phone on slow 4G with a processor four times slower than our computer. The front page shows after about 1.4 seconds and the thief's first page after 1. A vault's page shows its top within a second, and is complete after 3.5 to 4. Taps and keys got their answer in at most 0.4 seconds.
- **Testnet:** eighteen payments, nine calls and five changes in seven vaults, with a fooled signer, a hidden answer, an attempt to be paid twice, a call that takes more than it says, signers with quantum-safe keys made by their wallets, one of whom got theirs later, and a backend that was killed halfway. Two fire drills as well: in one a signer fell for a false bill and another never answered, and in the other all three were right, and still nobody was paid. Every attack of the thief demo was played there too. See [testnet.md](testnet.md).
- **Other wallets:** a stand-in phone that uses WalletConnect's own library connected to the app and signed a testnet transaction, through a stand-in for WalletConnect's server. In Chrome, stand-ins for four extensions were found, one signed on testnet, and one that signed for the wrong network was refused.
- **Hosting:** on one computer, with the app at one address and the backend at another. The backend had a tenth of a processor, as on Render's free plan, and a Turso server of our own. Three people created a multisig there and asked for two calls and three payments, one of which was stopped, and all 148 saves arrived. It used under 100 MB of memory. We also killed it right after it had accepted an invite, and the invite was still there. Then it went online, and three people did the same with the app on Vercel, the backend on Render and its database at Turso.
- **Reminders:** in Chrome on one computer, sent through Google's service. What we encrypt is exactly the example in the standard.

Not tested yet: a real wallet, in a browser or on a phone, and WalletConnect's own server. Nor have reminders been tested on a phone, in another browser than Chrome, or by clicking on one. The scripts sign with Stellar's own library, and the browser run with the app's test wallets. The four AI testers saw the app before it could make calls or change a vault. We checked those screens ourselves.

## Choices

1. **There is a backend.** Decided. It keeps the app light and lets payments go through with nobody online. The cost is one more thing to host and keep running.
2. **The vault's code can never change.** Decided. Nobody can swap the rules under a team's money, and anyone can check that. The cost is that fixing a bug means moving to a new vault.
3. **An open-source licence (MIT).** Decided. The hackathon requires an open-source repo.

## Not built

- Passkeys and contract accounts as signers. Signing a sentence needs an ordinary Stellar account, with a quantum-safe key next to it if wanted.
- Contracts that take money through an allowance (`approve`), or in more than one step. The vault only approves transfers that the called contract makes directly.
- Ledger. The device can sign these sentences, but the wallet kit refuses to ask it, so it needs its own adapter.
- Reminders by e-mail or in a chat app.

## Order of work

1. ~~Contract: ask, seal, open and pay, with one real payment on testnet.~~ Done, with the shared library.
2. ~~The backend, and the signers' screens.~~ Done, with the wait and stopping.
3. ~~Any call to the contracts on a vault's list, and quantum-safe signers.~~ Done.
4. ~~The thief demo.~~ Done.
5. ~~Changing payees, contracts and signers.~~ Done.
6. After the hackathon: the daily allowance, and suppliers joining with a code. Upgrading a team's own contracts needs no feature of its own: it is a call like any other.
