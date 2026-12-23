<img src="apps/web/public/logo.svg" alt="" width="96">

# Lionmouth

A multisig on Stellar with no approve button. It pays, and it runs contracts.

In most multisigs one person prepares a transaction, and the others are asked to approve it. If that first person was fooled, or their screen was lying, everyone after them approves the same mistake. That is how Bybit lost about 1.5 billion dollars in February 2025.

Here there is nothing to approve. A request only says what it is about, such as "Invoice 1042" or "Lower the fee". Each signer writes the payment or the contract call themselves, from what they know. **If you don't know it, you can't sign it.**

The answers stay locked until a set time, so nobody can see or copy anyone else's. If everyone wrote the same, the vault acts at once. If enough match but not all, it waits, and any one signer can stop it. If too few match, nothing happens and everyone sees who differed.

Signers can also answer with a quantum-safe key (ML-DSA-65), which the vault checks itself.

The name comes from the stone lions' mouths of Venice, letterboxes that took secret letters for the state.

## Status

| Part | State |
|---|---|
| Contract: ask, seal, open, act, wait and stop | Works on testnet |
| Any call to the contracts on a vault's list, and payments to its payees | Works on testnet |
| Quantum-safe signers | Works on testnet, with test wallets. No wallet app has such keys yet |
| Library that writes, locks and opens answers | Works on testnet |
| Backend: pays fees, opens answers on time, live updates | Works on testnet |
| App: front page, creating vaults, inviting signers, paying, calling | Works on testnet, with test wallets |
| Thief demo: anyone can try to rob a vault, without a wallet | Works on testnet. We play the signers |
| Daily allowance, suppliers joining with a code, replacing signers | Not built yet |

Real payments and contract calls, a fooled signer, a signer who hides their answer, a call that asks for more money than it said, and a backend that was killed halfway are recorded in [docs/testnet.md](docs/testnet.md), with a link to each transaction. The contract has not been audited, and no wallet extension has been tested yet, so don't put real money in it.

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

Open http://localhost:8787, or go straight to http://localhost:8787/thief and try to rob a vault. The first one takes about two minutes to set up. You don't need a wallet, an account or any settings: the app can make test wallets with free test money, and one person can play every signer. It works with any vault that runs the released code and holds only the assets Lionmouth knows. The settings you can change are in [`apps/api/src/config.ts`](apps/api/src/config.ts).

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

Testnet only keeps a contract's code for as long as someone has paid for. The released code is paid for until about 20 June 2027. If it is ever gone, for example because Stellar has reset the test network, the app can't create vaults. Running any of these puts it back.

Build the contract first:

```bash
stellar contract build --locked
```

Then run four payments on testnet, and the attacks on them. It takes about a quarter of an hour, because the vault gives everyone ten minutes to show a hidden answer. It needs no account or keys, and prints a link for every step:

```bash
pnpm testnet
```

Have the signers run a contract, one of them with a quantum-safe key. It takes about six minutes:

```bash
pnpm testnet:call
```

Go through the backend, which is killed and restarted halfway:

```bash
pnpm testnet:backend
```

Or have three people use the app, each in their own browser. This needs Google Chrome:

```bash
pnpm testnet:app
```

## What is where

| Folder | What is in it |
|---|---|
| `contracts/vault` | The contract, in Rust |
| `contracts/example-pool` | A small lending pool to try calls with |
| `apps/api` | The backend, in TypeScript |
| `apps/web` | The app: the front page, the signers' screens and the thief demo, in React |
| `packages/shared` | The TypeScript library. `src/vault` is generated from the contract with `pnpm generate` |
| `scripts` | The testnet runs |
| `tests/vectors` | Example sentences that Rust and TypeScript must both reproduce exactly |
| `docs` | The design, and the evidence |

## Licence

[MIT](LICENSE)
