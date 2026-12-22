# Testnet evidence

Two runs on Stellar's public test network, 22 December 2026. You can repeat both with the commands in the [README](../README.md#how-to-run). They create new accounts and a new vault each time.

Both vaults run the same code. Its hash is `ed74b76c0ed2bb19c0b93212eb8a15f2cde2d53d399e6aea550a96097ce9f47c`, and it was uploaded in [125042c1](https://stellar.expert/explorer/testnet/tx/125042c134b1e9e8708152711f40a2b505c47fd65f2745f5ed590d1eac11b984). In both, the signers are Ama, Kofi and Esi, and two of the three must match.

## Run 1: a payment, a fooled signer and a thief

[`scripts/first-payment.ts`](../scripts/first-payment.ts) talks to the vault directly, without the backend.

**Vault:** [`CBNVY2UVFX4HIRI5EE47AFEPXAJFDVX6F5HT5ILBHH43OER5IKW4OBMB`](https://stellar.expert/explorer/testnet/contract/CBNVY2UVFX4HIRI5EE47AFEPXAJFDVX6F5HT5ILBHH43OER5IKW4OBMB), created in [1dd7f6ff](https://stellar.expert/explorer/testnet/tx/1dd7f6ffd2b1c8450aa35443ffa3bd539561e807b02a7406f53bd833a61c387a) and given 6,000 XLM of free test money in [2cbcfa9a](https://stellar.expert/explorer/testnet/tx/2cbcfa9aa964a0b1006161a874ea9f7d86f2d9d625fe2a2bd0f1b5b19f6373a3).

**Question 1, "Invoice 1042". Everyone read the real invoice.**

| Step | Result | Transaction |
|---|---|---|
| Ama asks | Done | [fb19ceb9](https://stellar.expert/explorer/testnet/tx/fb19ceb914ac29651a6df00f8e02d118896fa85910fed5b59bf5e19ce8729afa) |
| Ama, Kofi and Esi seal "pay Acme 5,000 XLM" | Done | [8962c9b0](https://stellar.expert/explorer/testnet/tx/8962c9b00e94b7e5751ed8a5e908fe9fe314458202917d3966cfe71282f15bb9), [69ce7930](https://stellar.expert/explorer/testnet/tx/69ce793050af4044eeec0a7bf001b88041b3e247164345d0d83348512d1b601b), [90efdc16](https://stellar.expert/explorer/testnet/tx/90efdc166a9dfbb2f61b7f1f4e339a16073ef5923804a313dcb8de8978e3fcd6) |
| Open it before its time | Refused: "It isn't time to open the answers yet." | Refused in the test run, so never sent |
| Open it with Ama's amount changed | Refused: "The answer isn't the one this signer sealed." | Refused in the test run, so never sent |
| Open it properly | **Acme is paid 5,000 XLM** | [6ca90edd](https://stellar.expert/explorer/testnet/tx/6ca90edd10bf7a57f8dc3b71d95e8e63131c5481624187f2e7e4dfa1246f8a88) |
| Someone else opens it at the same moment, to pay twice | **Failed:** already decided | [ad01098c](https://stellar.expert/explorer/testnet/tx/ad01098c7b18c2143536fcc35b7f2895f230492207446bf22e7496d09c32f4dd) |

**Question 2, "December rent". Ama was fooled by a fake message.**

| Step | Result | Transaction |
|---|---|---|
| Kofi asks | Done | [34736376](https://stellar.expert/explorer/testnet/tx/3473637689399076f1c3fc4d50448b72d27212367b4555939e15c21714e03b6a) |
| Ama seals "pay Acme 800 XLM" | Done | [9c7a8898](https://stellar.expert/explorer/testnet/tx/9c7a889849ac9ce762b8170194bce26a93ebb402f369bc2c2fa12a6c5e8df73f) |
| Kofi seals "pay Osu Landlord 800 XLM" | Done | [ce7764b8](https://stellar.expert/explorer/testnet/tx/ce7764b8387945cb30aba83bdb5063edf0786f09406ddb661bed7cc29efa1f3c) |
| Open it | **No match, nothing paid** | [19d20722](https://stellar.expert/explorer/testnet/tx/19d20722e6fae2dc6f9cbb0d8eef54966dfe73ffea4e1e5af5f1486fac4a6fa0) |

The vault ended with exactly 1,000 XLM. The answers were unlocked using only public information: what the vault stores, and the key drand published at the opening time.

## Run 2: the backend, killed halfway

[`scripts/backend-payment.ts`](../scripts/backend-payment.ts) starts the real backend and uses it the way the app will, over HTTP. The signers only sign. The backend sends everything and pays the fees.

**Vault:** [`CAWH5G4X25UKLMWD6EDXEODQ7RC7R2KUKIG45IJTMQSJCU5GITMUUOQZ`](https://stellar.expert/explorer/testnet/contract/CAWH5G4X25UKLMWD6EDXEODQ7RC7R2KUKIG45IJTMQSJCU5GITMUUOQZ), created in [49a9134c](https://stellar.expert/explorer/testnet/tx/49a9134c9ce2114061951e50ab36d8f1368880c264c5b051b9fc8ab7e39a08e9) and given 1,000 XLM.

| Step | Result | Transaction |
|---|---|---|
| Ama signs a question, and the backend wraps it and pays the fee | Done | [839bb452](https://stellar.expert/explorer/testnet/tx/839bb452deb8890e74c0cca77df8cf033c21e2ec3c669fd5ddcbb449224c847a) |
| Ama, Kofi and Esi seal "pay Acme 250 XLM" at the same moment | Done | [648068a1](https://stellar.expert/explorer/testnet/tx/648068a1ecc8a6532a7d7f94052a021312e14f4592909fb3ff8934041b75b1ee), [e6d1cdde](https://stellar.expert/explorer/testnet/tx/e6d1cddea163101e6c5653bf61a2ccab74650ac281d0efccd5af27c4feb901ce), [779390fb](https://stellar.expert/explorer/testnet/tx/779390fb2963c4ebfb7ee49ca1085a4d0ca3701a433de31157921c461a92e467) |
| The app sends Ama's answer again, as if it never heard back | Counts as a success, and nothing is sent | None |
| Ama asks the backend to pay the fee of an unrelated payment | Refused: "The transaction must make one call to the vault, and nothing else." | Never sent |
| Someone tries to replace Esi's sealed answer | Refused: "This signer has already answered. An answer can't be changed." | Never sent |
| The backend is killed without warning, and started again after the opening time | It finds the question and opens it by itself: **Acme is paid 250 XLM, once** | [1e197193](https://stellar.expert/explorer/testnet/tx/1e1971938169525e48d79ed9e253caeef56e6f31ed7d259f0f5968ecddcf3958) |
| The backend's database is deleted | It rebuilds exactly the same history from Stellar | None |

The vault ended with exactly 750 XLM, and the signers' own balances didn't change at all.

## What it cost

Network fees on testnet, in XLM. Mainnet prices storage differently, and we haven't measured it there.

| Call | Fee |
|---|---|
| Upload the code, once per release and shared by every vault | 16.58 |
| Create a vault | 0.13 |
| Ask | 0.04 |
| Seal, each | 0.02 |
| Open and pay | 0.09 |
| One whole payment with three signers | 0.17 |

## What was simulated

The scripts play all three signers. They make their keys, sign their sentences with Stellar's own library, and forget the keys when they end. No wallet extension has been tested yet.
