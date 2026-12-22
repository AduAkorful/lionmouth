# Lionmouth

A shared wallet on Stellar with no approve button and no address box.

When an invoice needs paying, each signer says who to pay and how much, from their own copy of it. The answers stay locked until a set time, so nobody can see or copy anyone else's. If enough of them match, the contract pays. If they don't, nothing moves and everyone sees who differed.

It is for teams that share a wallet, where one person prepares a payment and the others are asked to approve it. If that first person was fooled, everyone after them approves the same mistake. Here there is nothing to approve: every signer has to work it out for themselves.

The name comes from the stone lions' mouths of Venice, letterboxes that took secret letters for the state.

## Status

| Part | State |
|---|---|
| Contract: ask, seal, open, pay | Works on testnet |
| Library that writes, locks and opens answers | Works on testnet |
| Backend: pays fees, opens answers on time, live updates | Works on testnet |
| Signers' screens | Not built yet |
| Running or stopping a waiting payment, daily allowance | Not built yet |
| Suppliers joining with a code, replacing signers, releases | Not built yet |

A real payment, a fooled signer, an attempt to be paid twice and a backend that was killed halfway are recorded in [docs/testnet.md](docs/testnet.md), with a link to each transaction. The contract has not been audited, so don't put real money in it.

How it works, and what can go wrong, is in [docs/architecture.md](docs/architecture.md).

## How to run

You need [Rust](https://rustup.rs), the [Stellar CLI](https://developers.stellar.org/docs/tools/cli/install-cli) 30 or newer, [Node](https://nodejs.org) 22.18 or newer, and [pnpm](https://pnpm.io/installation) 10.

Test the contract:

```bash
cargo test
```

Install the TypeScript packages, build them and test them:

```bash
pnpm install
```

```bash
pnpm run build
```

```bash
pnpm test
```

Build the contract:

```bash
stellar contract build --locked
```

Then run a whole payment on testnet. It takes about three minutes, needs no account or keys, and prints a link for every step:

```bash
pnpm testnet
```

Run one through the backend, which is killed and restarted halfway:

```bash
pnpm testnet:backend
```

Or start the backend yourself. It needs no settings, and listens on http://localhost:8787:

```bash
pnpm start
```

It works with any vault that runs the released code. The settings you can change are in [`apps/api/src/config.ts`](apps/api/src/config.ts).

## What is where

| Folder | What is in it |
|---|---|
| `contracts/vault` | The contract, in Rust |
| `apps/api` | The backend, in TypeScript |
| `packages/shared` | The TypeScript library. `src/vault` is generated from the contract with `pnpm generate` |
| `scripts` | The testnet runs |
| `tests/vectors` | Example sentences that Rust and TypeScript must both reproduce exactly |
| `docs` | The design, and the evidence |

## Licence

[MIT](LICENSE)
