# Testnet evidence

One run of [`scripts/first-payment.ts`](../scripts/first-payment.ts) on Stellar's public test network, 22 December 2026. You can repeat it with the last command in the [README](../README.md#how-to-run). It creates new accounts and a new vault each time.

- **Vault:** [`CBKV45OWIVKDGCUH6SYEMVYZHS7FNO55P5DIKDIHN74NTM7LWGOBDPM3`](https://stellar.expert/explorer/testnet/contract/CBKV45OWIVKDGCUH6SYEMVYZHS7FNO55P5DIKDIHN74NTM7LWGOBDPM3)
- **Hash of its code:** `2ab770ad126704e0970e50e985fdcfa298c1faaa556da6309e852131418ec64c`
- **Signers:** Ama, Kofi and Esi. Two of the three must match.
- **Money in it:** 6,000 XLM of free test money.

## What happened

| Step | Result | Transaction |
|---|---|---|
| Upload the code | Done | [183d579a](https://stellar.expert/explorer/testnet/tx/183d579acf794bf6ec7350d3b0d5f79df6cc21d2db65ef10bb3c7733c6e5f7e2) |
| Create the vault | Done | [e925e0c4](https://stellar.expert/explorer/testnet/tx/e925e0c481c17fec351ff5c21627cf8dbb070db6118fdba477d09414158c3702) |
| Put 6,000 XLM in | Done | [39abd3b7](https://stellar.expert/explorer/testnet/tx/39abd3b75402f45894a0693122ff294f435b2b691e7e177e5b5938f6654a6730) |

**Question 1, "Invoice 1042". Everyone read the real invoice.**

| Step | Result | Transaction |
|---|---|---|
| Ama asks | Done | [233f5e7a](https://stellar.expert/explorer/testnet/tx/233f5e7a4fde25d59a03f5c7837768d7927b51f853d1ae3008513b654da91c5d) |
| Ama, Kofi and Esi seal "pay Acme 5,000 XLM" | Done | [dc0846d5](https://stellar.expert/explorer/testnet/tx/dc0846d5c1282717627a24553e9daa03bb8c139e9e24140e0f53bd487f692813), [f3ccdc22](https://stellar.expert/explorer/testnet/tx/f3ccdc220ae32ef9374f93ec7507249da538c81e3dd9e16bfe9338fd2261316d), [7e77835d](https://stellar.expert/explorer/testnet/tx/7e77835df56a327b1ec8681d97086fbbfb7a553eccc2ffa43f8811fddc625e15) |
| Open it before its time | Refused: "It isn't time to open the answers yet." | Refused in the test run, so never sent |
| Open it with Ama's amount changed | Refused: "The answer isn't the one this signer sealed." | Refused in the test run, so never sent |
| Open it properly | **Acme is paid 5,000 XLM** | [d97d1bdc](https://stellar.expert/explorer/testnet/tx/d97d1bdc8caa3127252c5dba3f410ee6739cbf6443031c1f2c7e364d6296d58d) |
| Someone else opens it at the same moment, to pay twice | **Failed:** already decided | [126b86d4](https://stellar.expert/explorer/testnet/tx/126b86d47b2279a6e8dcece94fb56717aeab566048bd5a8c5f47890863e0db8f) |

**Question 2, "December rent". Ama was fooled by a fake message.**

| Step | Result | Transaction |
|---|---|---|
| Kofi asks | Done | [335e5d9c](https://stellar.expert/explorer/testnet/tx/335e5d9cf0801cb4d36ed4162f9deb1b21b5fc9674cd3860de81334ee6de2580) |
| Ama seals "pay Acme 800 XLM" | Done | [a76c5b1f](https://stellar.expert/explorer/testnet/tx/a76c5b1f28629164faada629f18ce742f3c10e0a54b1bf1b671f614d7405c962) |
| Kofi seals "pay Osu Landlord 800 XLM" | Done | [613541b6](https://stellar.expert/explorer/testnet/tx/613541b64049bba17b2fd42118cec5786aba3ef5c7673b0ebb1c9a5494a943b6) |
| Open it | **No match, nothing paid** | [7ee99981](https://stellar.expert/explorer/testnet/tx/7ee999816b7723e576a35bfd738139841ea08062ba79331bfe5a116412eafb7c) |

The vault ended with exactly 1,000 XLM. The answers were unlocked using only public information: what the vault stores, and the key drand published at the opening time.

## What it cost

Network fees on testnet, in XLM. Mainnet prices storage differently, and we haven't measured it there.

| Call | Fee |
|---|---|
| Upload the code, once per release and shared by every vault | 16.50 |
| Create a vault | 0.13 |
| Ask | 0.04 |
| Seal, each | 0.02 |
| Open and pay | 0.09 |
| One whole payment with three signers | 0.17 |

## What was simulated

The script plays all three signers. It makes their keys, signs their sentences with Stellar's own library, and forgets the keys when it ends. No wallet extension has been tested yet.
