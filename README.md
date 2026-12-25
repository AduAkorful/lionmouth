<img src="apps/web/public/logo.svg" alt="" width="96">

# Lionmouth

A multisig on Stellar with no approve button. It pays, and it runs contracts.

**Try it on testnet: https://lionmouth.vercel.app**. You can look around, and [try to rob a multisig](https://lionmouth.vercel.app/thief), without a wallet.

In most multisigs one person prepares a transaction, and the others are asked to approve it. If that first person was fooled, or their screen was lying, everyone after them approves the same mistake. That is how Bybit lost about 1.5 billion dollars in February 2025.

Here there is nothing to approve. A request only says what it is about, such as "Invoice 1042" or "Lower the fee". Each signer writes the payment or the contract call themselves, from what they know. **If you don't know it, you can't sign it.**

The answers stay locked until a set time, so nobody can see or copy anyone else's. If everyone wrote the same, it happens at once. If enough match but not all, it waits, and any one signer can stop it. If too few match, nothing happens and everyone sees who differed.

A multisig can only pay and call who is on its lists. The signers change those lists, and each other, in the same way: everyone writes the new address themselves. Such a change always waits, even if all of them agree, and a name can never come to mean another address. So a message that says "our bank details have changed" has to fool enough of them, and then stay unnoticed as well.

Most teams never find out who checks before signing until it matters. So signers can hold a fire drill: everyone gets a practice bill, about half of them false, with an account that begins and ends like the real one. Then the team sees who answered, how fast, and who got it right. No money moves. And anyone can download a multisig's records: who asked, who signed what, when, and the proof on Stellar.

Signers can be quantum-safe with the wallet they already have. The wallet signs one sentence, and the app makes a second key (ML-DSA-65) from that signature. There is nothing to install or to back up. From then on every answer needs both signatures, and the contract checks them itself. Once enough signers have such a key, forged ordinary signatures alone can't make anything happen, and the multisig says when it gets there. You can try it on the front page, without a wallet. [How it works, and what it doesn't protect](docs/architecture.md#quantum-safe-signers).

The name comes from the stone lions' mouths of Venice, letterboxes that took secret letters for the state.

## Status

| Part | State |
|---|---|
| Contract: ask, seal, open, act, wait and stop | Works on testnet |
| Any call to the contracts on a multisig's list, and payments to its payees | Works on testnet |
| Changing a multisig's payees, contracts and signers, and replacing a stolen key | Works on testnet |
| Quantum-safe signing with an ordinary wallet | Works on testnet, with test wallets |
| Library that writes, locks and opens answers | Works on testnet |
| Backend: pays fees, opens answers on time, live updates | Works on testnet |
| App: front page, creating multisigs, inviting signers, paying, calling, changing a multisig | Works on testnet, with test wallets |
| Reminders on a signer's own device, and a calendar entry | Works in Chrome on a computer. No phone has been tested yet |
| Fire drills, and records to download | Works on testnet |
| Thief demo: anyone can try to rob a multisig, without a wallet | Works on testnet. We play the signers |
| Daily allowance, suppliers joining with a code | Not built yet |

Real payments and contract calls, a fooled signer, a signer who hides their answer, a call that asks for more money than it said, a thief who fights for a stolen key's place, a fire drill, and a backend that was killed halfway are recorded in [docs/testnet.md](docs/testnet.md), with a link to each transaction. The contract has not been audited, and no real wallet, in a browser or on a phone, has been tested yet, so don't put real money in it.

How it works, and what can go wrong, is in [docs/architecture.md](docs/architecture.md).

## How to run

You need [Rust](https://rustup.rs), the [Stellar CLI](https://developers.stellar.org/docs/tools/cli/install-cli) 30 or newer, [Node](https://nodejs.org) 22.18 or newer, and [pnpm](https://pnpm.io/installation) 10.

Install the TypeScript packages, then start the app and its backend:

```bash
pnpm install
```

```bash
pnpm start
```

Open http://localhost:8787, or go straight to http://localhost:8787/thief and try to rob a multisig. The first one takes about two minutes to set up. You don't need a wallet, an account or any settings: the app can make test wallets with free test money, and one person can play every signer. It works with any multisig that runs this code and holds only the assets Lionmouth knows. The settings you can change are in [`apps/api/src/config.ts`](apps/api/src/config.ts).

### Wallets

The app shows every Stellar wallet it finds in the browser, links to four that others could install, and can make a test wallet. If a wallet can't sign what a multisig needs, it says why.

A wallet on a phone connects through WalletConnect, which needs a free project ID. Without one, the app works but doesn't offer phone wallets. Make a project at https://dashboard.walletconnect.com, copy [`.env.example`](.env.example) to `.env`, paste the ID there, and start the app again.

### Reminders

A signer can turn on reminders after joining or answering, or in their account. Their browser then tells them when someone asks for something, an hour before the answers open if theirs is missing, and when something waits and can still be stopped. A reminder names the multisig, the request and the time. It never says who gets paid, how much, or what anyone answered.

This works at http://localhost:8787 on your own computer, while the browser is running. Other devices need the app at an `https` address. iPhones and iPads also need two more things: the app on the home screen, and a `CONTACT` in `.env`, because Apple asks who is sending. Where a browser can't remind anyone, "Add to calendar" still works.

### Hosting

The app can run on Vercel, the backend on Render and its database at Turso, all on their free plans. [`scripts/host-api.sh`](scripts/host-api.sh) puts the backend and its database online the first time, and [`vercel.json`](vercel.json) has the settings of the app. After that, a push to `main` updates both.

### Tests

Test the contract:

```bash
cargo test
```

Build the TypeScript packages and test them:

```bash
pnpm run build
```

```bash
pnpm test
```

### Runs on testnet

Testnet only keeps a contract's code for as long as someone has paid for. This one is paid for until about 23 June 2027. If it is ever gone, for example because Stellar has reset the test network, the app can't create multisigs. Running any of these puts it back.

Build the contract first:

```bash
stellar contract build --locked
```

Then run four payments on testnet, and the attacks on them. It takes about a quarter of an hour, because the contract gives everyone ten minutes to show a hidden answer. It needs no account or keys, and prints a link for every step:

```bash
pnpm testnet
```

Have the signers run a contract. One of them signs with a quantum-safe key as well, made from their wallet's signature. It takes about six minutes:

```bash
pnpm testnet:call
```

Let a multisig pay someone new, and replace a signer whose key was stolen. It takes about ten minutes:

```bash
pnpm testnet:change
```

Go through the backend, which is killed and restarted halfway:

```bash
pnpm testnet:backend
```

Or have three people use the app, each in their own browser. This needs Google Chrome:

```bash
pnpm testnet:app
```

And have four people change a multisig in the app: someone new to pay, a new signer, and a quantum-safe key for a signer who had none. It takes about a quarter of an hour:

```bash
pnpm testnet:app-change
```

Or have three people turn on reminders. They arrive through Google's notification service, as they would for anyone:

```bash
pnpm testnet:app-reminders
```

Or have three people hold a fire drill, in which one of them gets it wrong. It takes about five minutes:

```bash
pnpm testnet:app-drill
```

## What is where

| Folder | What is in it |
|---|---|
| `contracts/vault` | The contract, in Rust. In the code and in the sentences people sign, a multisig is called a vault |
| `contracts/example-pool` | A small lending pool to try calls with |
| `apps/api` | The backend, in TypeScript |
| `apps/web` | The app: the front page, the signers' screens and the thief demo, in React |
| `packages/shared` | The TypeScript library. `src/vault` is generated from the contract with `pnpm generate` |
| `scripts` | The testnet runs |
| `tests/vectors` | Example sentences that Rust and TypeScript must both reproduce exactly |
| `docs` | The design, the evidence, and how to host it |

## Licence

[MIT](LICENSE)
