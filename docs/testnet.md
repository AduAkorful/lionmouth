# Testnet evidence

Five runs on Stellar's public test network, 22 and 23 December 2026. You can repeat the first four with the commands in the [README](../README.md#runs-on-testnet), and the fifth by opening `/thief` in the app. They create new accounts and a new vault each time.

All of these vaults run the same code. Its hash is `6ec0af487aa1f16c383cad16e7d13c9619d951adf991aa11726d7bab74ded74c`, and it was uploaded in [0788686e](https://stellar.expert/explorer/testnet/tx/0788686e133761f02d4ad0467e71cb12a3753224eba4484aab4a3af62d741919). Another transaction, [06cede1a](https://stellar.expert/explorer/testnet/tx/06cede1ad9f383638adca945d5258cdce635d9e3efcbd1f504eaab90d6bd9a85), paid to keep it on testnet until about 20 June 2027. The signers are Ama, Kofi and Esi, and two of the three must match. The answers were always unlocked using only public information: what the vault stores, and the key drand published at the opening time.

## Run 1: a payment, a fooled signer, a hidden answer and a thief

[`scripts/first-payment.ts`](../scripts/first-payment.ts) talks to the vault directly, without the backend.

**Vault:** [`CBML4SEIVOVQY2RHUGZ4MTW3HH62OZHKP3WI4QKRWLMRDHWILAHI7R4G`](https://stellar.expert/explorer/testnet/contract/CBML4SEIVOVQY2RHUGZ4MTW3HH62OZHKP3WI4QKRWLMRDHWILAHI7R4G), created in [b832b30a](https://stellar.expert/explorer/testnet/tx/b832b30aab9f775a1f38567ec49a635bb32a71b320574332c60be5e473ba959a) and given 6,000 XLM of free test money in [d081cb0c](https://stellar.expert/explorer/testnet/tx/d081cb0ce940319f5d349215967c0f62d6cde4c1ae6f2818cce73b0f6aaa9fca).

**Question 1, "Invoice 1042". Everyone read the real invoice.**

| Step | Result | Transaction |
|---|---|---|
| Ama asks | Done | [aa80e92c](https://stellar.expert/explorer/testnet/tx/aa80e92c98e1a0b6a3194a10604c80a26c1f29722ec36b0bd69d78b908406065) |
| All three seal "pay Acme 5,000 XLM" | Done | [dba7e336](https://stellar.expert/explorer/testnet/tx/dba7e3360f1de4cdc6269faba8960b25c132fa7cd6a3ea3ddd7cb275dd88e2bd) (Ama), [d3d52a54](https://stellar.expert/explorer/testnet/tx/d3d52a54f8b27a1c51b8735d921b7a62ad35fecfc46eeb50e78f4592b48b33e1) (Esi), [2c45d2ec](https://stellar.expert/explorer/testnet/tx/2c45d2ecb435e394ac8ce92944a2a23ca5c758523c715bd2fc10959a00b4d918) (Kofi) |
| A stranger hands in the signature on Ama's answer as her answer to question 2 | **Refused:** Ama's wallet didn't approve that | [f2e4274a](https://stellar.expert/explorer/testnet/tx/f2e4274af63c9d9e4f8adac36f14a8158dc8b73b7ed6f9eb7e4540317a76aa8a) |
| Open it before its time | Refused: it isn't time yet | Refused in the test run, so never sent |
| Open it with Ama's amount changed | Refused: that isn't the answer she sealed | Refused in the test run, so never sent |
| Open it at once, but leave Esi's answer out | Refused: for the first ten minutes all answers are needed | Refused in the test run, so never sent |
| Open it properly | **Acme is paid 5,000 XLM** | [8d33671a](https://stellar.expert/explorer/testnet/tx/8d33671a3e399abc4d1fb7ec3512b0b1bdb25ab6262dadeb9ecbb1cc806384d7) |
| Someone else opens it at the same moment, to pay twice | **Failed:** already decided | [80df0b65](https://stellar.expert/explorer/testnet/tx/80df0b65f1e267c33f3e768e751656b68afffdc9ac0ca70c67cbd6df0e3edd9f) |

**Question 2, "December rent". Ama was fooled by a fake message, and says Acme. Kofi says Osu Landlord.**

| Step | Result | Transaction |
|---|---|---|
| Kofi asks | Done | [6ad8f9d1](https://stellar.expert/explorer/testnet/tx/6ad8f9d1b9830e957a71dedd78ad154b2c16d63c48b387b5ff5b5f1d1d1ab714) |
| Ama and Kofi seal different answers | Done | [7465c9f1](https://stellar.expert/explorer/testnet/tx/7465c9f16c0c33a1bd99d1b8a212e504e488c63f35c9b6793e471229fb778359) (Ama), [4b848390](https://stellar.expert/explorer/testnet/tx/4b8483900b5d41ccf220cee04e76ef28e8e80953925e673284ae21417c7011ad) (Kofi) |
| Open it | **No match, nothing paid** | [020e6b4c](https://stellar.expert/explorer/testnet/tx/020e6b4c0472e00a6771926ca4370abc89ba5184bef8ce750134edc56ad3332c) |

**Question 3, "Studio repairs". Kofi agrees with Ama, but hides it: the locked copy of his answer is noise.** If the team gave up and asked again, he could show it later and have Acme paid twice.

| Step | Result | Transaction |
|---|---|---|
| Ama asks | Done | [0bb8606b](https://stellar.expert/explorer/testnet/tx/0bb8606b9fcb2ff0f86fb0504fd30baeb4d63e5948b5a92a2263b507a001a1ea) |
| Kofi and Ama seal "pay Acme 300 XLM" | Done | [a38a5442](https://stellar.expert/explorer/testnet/tx/a38a54425783a4039ec9c169563f9c71090e3b93362d03b6aeaf967e87a43e15) (Ama), [2e40e560](https://stellar.expert/explorer/testnet/tx/2e40e560e0b2621cb1aef14d744e82edb7c888976776b216c628e8e60634263e) (Kofi) |
| Decide without Kofi's answer | Refused: it could still change the result | Refused in the test run, so never sent |
| Stop it within ten minutes | Refused: the answers still have time to open | Refused in the test run, so never sent |
| Esi stops it after ten minutes | Done | [e7a89322](https://stellar.expert/explorer/testnet/tx/e7a8932292ddae1d58c79c621de82f19aaa8dfbdb668160bbcf4665467ca5f41) |
| Kofi opens it after all, with every answer | **Refused:** already decided | Refused in the test run, so never sent |

**Question 4, "Studio lights". Ama and Kofi agree, and Esi hasn't heard of it.**

| Step | Result | Transaction |
|---|---|---|
| Kofi asks | Done | [74d055fc](https://stellar.expert/explorer/testnet/tx/74d055fcbbffe8af73e3c1d160e1b015b6e0669d9f3c7117bd3d12b92cf50067) |
| Ama and Kofi seal "pay Acme 200 XLM" | Done | [99a30ca8](https://stellar.expert/explorer/testnet/tx/99a30ca8fa914502bebf8f070c9f1d51e4c7dbad8eef5368aa6b57ef276e6312) (Ama), [2957ade8](https://stellar.expert/explorer/testnet/tx/2957ade80be535c8875eb517289af7fc7bcc8557cc9330bcde9370c0da054d12) (Kofi) |
| Open it | Two match, but not everyone agreed, so **it waits** | [19b26811](https://stellar.expert/explorer/testnet/tx/19b2681128d4779aa61ef6bd485e95088992c99059d0b65e2345a6692435acf7) |
| Pay it before the wait is over | Refused: any signer can still stop it | Refused in the test run, so never sent |
| Esi stops it | **Nothing paid** | [a2d53b85](https://stellar.expert/explorer/testnet/tx/a2d53b85bdde1bacda716ce5f1588c2ce0700d36b5b20bdaa21f5a507cc0c8ee) |

The vault ended with exactly 1,000 XLM.

## Run 2: the signers run a contract

[`scripts/first-call.ts`](../scripts/first-call.ts) also talks to the vault directly. The contract is [`contracts/example-pool`](../contracts/example-pool), a small lending pool in which every caller has a pool of its own. **Esi answers with a quantum-safe key**, and the vault checks her ML-DSA-65 signatures itself.

**Vault:** [`CBINJUSO6VSB33QZF5NHK5FFHG7RMESD5VMV3KBNCJLVRGDQXB5OASN2`](https://stellar.expert/explorer/testnet/contract/CBINJUSO6VSB33QZF5NHK5FFHG7RMESD5VMV3KBNCJLVRGDQXB5OASN2), created in [0a866840](https://stellar.expert/explorer/testnet/tx/0a866840089dfa45cce9882e7ea3772f68f86e03a6ed8da48c252a87f959376b) and given 1,000 XLM in [8a4d9132](https://stellar.expert/explorer/testnet/tx/8a4d9132f17824c46c424e73787580f247da7a21870f7097a329b33fbe38ffcd).

**Pool:** [`CDGRH5PQLVCRQDCVU5SMRJ7DTTF7H4COJ56BZ7GYWRT5I7RXF6JFNR46`](https://stellar.expert/explorer/testnet/contract/CDGRH5PQLVCRQDCVU5SMRJ7DTTF7H4COJ56BZ7GYWRT5I7RXF6JFNR46), created in [e2338ff2](https://stellar.expert/explorer/testnet/tx/e2338ff221d6bf65d8187964823900716d6624806ff45912f44e3f47a811e419).

The wallets sign the whole call in words. This is one of the sentences:

> Put some money to work: on Pool, call deposit with owner CBINJUSO6VSB33QZF5NHK5FFHG7RMESD5VMV3KBNCJLVRGDQXB5OASN2, token CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC, amount 4,000,000,000. Money out: 400 XLM to Pool. Signer Ama, question 3, vault CBINJUSO6VSB33QZF5NHK5FFHG7RMESD5VMV3KBNCJLVRGDQXB5OASN2, code e7cf02fb067ae0708c6095328e4e4707

| Request | What the signers wrote | Result | Transactions |
|---|---|---|---|
| Lower the fee | All three: `set_fee`, bps 200 | **Called at once.** The pool's fee is 200 | Asked [b804886d](https://stellar.expert/explorer/testnet/tx/b804886df28b49d1d84300a539da9dc7ef6cc3b296c3549df08d611b5b87ea99), sealed [53d10930](https://stellar.expert/explorer/testnet/tx/53d109308a709dc61aae9a7f915c1919a9a66be4605da7b4368495dacce0a38c) (Kofi), [b189b513](https://stellar.expert/explorer/testnet/tx/b189b5137755cb07c2e11b88b623ff0f7f7fd71c8701a9b07ab65f88419a1a87) (Ama), [134f137c](https://stellar.expert/explorer/testnet/tx/134f137cd8d254162ed75c6e486f5de4e550b159301642e0b5db7b745746e1c7) (Esi), called [c266a1ff](https://stellar.expert/explorer/testnet/tx/c266a1ff1acba866275d3b18e92b9809c680c4485ba00e7d8ff3547670d84be3) |
| The fee for January | Kofi: `set_fee`, bps 100. Ama was fooled: bps 1,000 | **No match, nothing called.** The fee is still 200 | Asked [e74af167](https://stellar.expert/explorer/testnet/tx/e74af167e77a576d815c334a82a2c627cf0b988b536ed4babffbcb62be2a62b0), sealed [ccf39a87](https://stellar.expert/explorer/testnet/tx/ccf39a872d251b0ffb2f41d479d500b8d059ef019f48d76542fff5f5be0a72f6) (Ama), [656b9576](https://stellar.expert/explorer/testnet/tx/656b95768811fa8ecb6f97fe4b4b2e18a910e9debd5ba36af31d82b09266b0b2) (Kofi), opened [a65125a3](https://stellar.expert/explorer/testnet/tx/a65125a30585510d2819bcfb57710a9551e19cc4beab0177a382841e14d4259e) |
| Put some money to work | All three: `deposit`, 400 XLM, and that 400 XLM may leave the vault | **Called at once.** The pool has 400 XLM of the vault, which has 600 left | Asked [848e70f0](https://stellar.expert/explorer/testnet/tx/848e70f014a18088c205a51bbb7b85790f04ed74d24d4a0c9a4e698bef20f288), sealed [e66e1456](https://stellar.expert/explorer/testnet/tx/e66e1456e7d2660c8c679473855a27230ca89785adb4d7288c2ef45a7b0a61ea) (Esi), [271ff5a7](https://stellar.expert/explorer/testnet/tx/271ff5a735a78a85a865915a8c71d627eeb9f6132d90443066677ed4d206a418) (Kofi), [94a745c2](https://stellar.expert/explorer/testnet/tx/94a745c25fbd4e69b0389bbbad27323bd8ba8a60489207b6e7cac469eb6fb263) (Ama), called [634a5cba](https://stellar.expert/explorer/testnet/tx/634a5cba2760f3d5fb0bd4b56a31821cd41292f77ccdd96572aa3e5ade327b29) |
| Put a little more to work | All three: `deposit`, 500 XLM, but that only 5 XLM may leave | **Refused.** The call would take more than they named. The vault still has 600 XLM | Asked [9a1649b9](https://stellar.expert/explorer/testnet/tx/9a1649b9b0b7f0ba41d2543f7a58d4b02b98bf37644b116df938701e4b0e3db6), sealed [4d4b6231](https://stellar.expert/explorer/testnet/tx/4d4b62319ba5befbacad553cb7c2272cbb52527be603ea0d6f7bfa8352b12a2d) (Esi), [18ed73a4](https://stellar.expert/explorer/testnet/tx/18ed73a43aeac231926737c21bad1c9a57d8ed47d80b98781bc43c2663b9638f) (Kofi), [092914f4](https://stellar.expert/explorer/testnet/tx/092914f4e91c48e3e2863382d64a9ab121608314b6161a751b091fdcd8e5faed) (Ama). Refused in the test run, so never sent |

## Run 3: the backend, killed halfway

[`scripts/backend-payment.ts`](../scripts/backend-payment.ts) starts the real backend and uses it over HTTP, as the app does. The signers only sign. The backend sends everything and pays the fees. Esi has a quantum-safe key here as well, and what isn't unanimous waits for a minute.

**Vault:** [`CA6CGWKFH2S6IJP6TJWOZMLWAKRAHUY3RTV73LFU2EJUUVT7EVBYRIUR`](https://stellar.expert/explorer/testnet/contract/CA6CGWKFH2S6IJP6TJWOZMLWAKRAHUY3RTV73LFU2EJUUVT7EVBYRIUR). Each signer signed its terms before the backend created it. The backend also refused to let two people take one seat, to create the vault before everyone had joined, and to create it for anyone but its owner. When its owner asked for it twice at the same moment, there was still one vault.

| Step | Result | Transaction |
|---|---|---|
| Someone who isn't a signer adds 1,000 XLM | It costs them exactly 1,000 XLM | [002d37fc](https://stellar.expert/explorer/testnet/tx/002d37fc49fbabf2969a72578aeec876f827fea2cf833921de8e12f52b2c798c) |
| Ama asks about "Invoice 1042" | Done | [b1c525d2](https://stellar.expert/explorer/testnet/tx/b1c525d29e65497fbe64bb702274cb9877be79e8bdf8fac4f896951ee19d625b) |
| Kofi signs an answer in Esi's name | Refused | Never sent |
| All three seal "pay Acme 250 XLM" at the same moment | Done | [d821863f](https://stellar.expert/explorer/testnet/tx/d821863fe2eda3e6ec772b463924cff119dcac745540b566c1ef41cf4eda9137), [d11a551a](https://stellar.expert/explorer/testnet/tx/d11a551abd5d082425f0ebc87731af49592822b2aeef9bc523f7797db0ce7764), [df26bd8e](https://stellar.expert/explorer/testnet/tx/df26bd8e1e3a5060d1ab34bf68207014b5250d91bda6a713d40829a0227183a3) |
| The app sends Ama's answer again, as if it never heard back | Counts as a success, and nothing is sent | None |
| Ama asks the backend to pay for an unrelated payment | Refused | Never sent |
| Someone tries to replace Esi's sealed answer | Refused | Never sent |
| The backend is killed without warning, and started again after the opening time | It opens the question by itself: **Acme is paid 250 XLM, once** | [05ec51d6](https://stellar.expert/explorer/testnet/tx/05ec51d689fa247080819848c714aa0186a1973f42a75b94630be6ecdf224951) |
| All three write the same call for "The fee for January" | **The vault calls the pool at once**, and its fee is 200 | [698498f8](https://stellar.expert/explorer/testnet/tx/698498f8c615c9f5f5e511f8398ff53ca05030b32b5721147c1e2c7196513380) |
| Esi hides her answer to "Studio repairs", though the other two agree | After ten minutes the payment starts to wait, and then **Acme is paid 50 XLM, once** | Waiting [3ef62936](https://stellar.expert/explorer/testnet/tx/3ef6293639f11f1c6d26916e4ebc1015d23bb18184ba5dd701d1f447fb44885f), paid [13d410cb](https://stellar.expert/explorer/testnet/tx/13d410cb7771ee48b66b262bc53bfa04cac0fbd9896c72d4cef3bcfdedd97bcc) |
| Esi hides her answer to "New chairs", and the other two disagree | It can't be decided, so Kofi gives up on it after ten minutes | [38557285](https://stellar.expert/explorer/testnet/tx/3855728545ed3a00945fe9cc9e9f9d30b5be8feaacea9581f888a50441f5e77c) |
| Esi disagrees about "December rent", and nobody stops it | It waits a minute, and then **Acme is paid 100 XLM, once** | Waiting [cc28338a](https://stellar.expert/explorer/testnet/tx/cc28338a96ca6b1669c504a18a38f5b2622bf6fdfa4146b40ba2f6c183c6944c), paid [301e5254](https://stellar.expert/explorer/testnet/tx/301e52542692b45bbe076731da9a6dcd825efee690e68c2c47f66f6f8b878126) |
| Esi never answers "New printer", and disagrees about "Drawing tablet" | Both wait, and she stops both: **nothing paid** | [9dc7cbb4](https://stellar.expert/explorer/testnet/tx/9dc7cbb4d3512e6348ca890a67084911a11b9b357ddcc315a7af8bd30b5f9e52), [9d72ff22](https://stellar.expert/explorer/testnet/tx/9d72ff22f76cd58b9dff3b9229cc80e94099b614942db17b5df042839900b232) |
| Someone shows it a vault that calls XLM "USDC" | Refused, with a warning not to put money in it | [`CCS2GMSEGTVZNVU46LPXU5QOSVOZ3CYTZB2KQNUJJCW4A2NWJ77QSPII`](https://stellar.expert/explorer/testnet/contract/CCS2GMSEGTVZNVU46LPXU5QOSVOZ3CYTZB2KQNUJJCW4A2NWJ77QSPII) |
| The backend's database is deleted | It rebuilds exactly the same history from Stellar | None |

The vault ended with exactly 600 XLM, and the signers' own balances didn't change at all.

## Run 4: three people, three browsers

[`scripts/app-payment.ts`](../scripts/app-payment.ts) uses the real app. Ama writes the terms of a vault with one payee and one contract, and shares the link. All three join, each in a browser of their own with a test wallet that the app makes. Esi's has a quantum-safe key. Ama creates the vault and adds 1,000 XLM. Then they ask for three payments and two calls, and Esi has a fake copy of two of the bills. For the deposit, each of them presses "Try it out" first, and lets the app correct how much money leaves.

**Vault:** [`CDEW6UVJ2LJL6NU7QQR4YL3SQPJ66OZTFKUD6WHBKNNR5D7PV3XQTQW5`](https://stellar.expert/explorer/testnet/contract/CDEW6UVJ2LJL6NU7QQR4YL3SQPJ66OZTFKUD6WHBKNNR5D7PV3XQTQW5)

| Request | What they wrote | Result | Transactions |
|---|---|---|---|
| Invoice 1042 | All three: Acme, 250 XLM | **Paid at once** | Asked [a39005a2](https://stellar.expert/explorer/testnet/tx/a39005a2e749216c455757103440b2c6c69fbd87ed0f44c022f0d03c0348b880), sealed [9f23a96f](https://stellar.expert/explorer/testnet/tx/9f23a96f214593a33e7c4a2b159805bb6d89cafadbf8392a756e9e9b51fc775d), [155821c9](https://stellar.expert/explorer/testnet/tx/155821c96ee44f245600546ced526812330ffd788c595a2a44a80b586ddb01cb), [9bb8e438](https://stellar.expert/explorer/testnet/tx/9bb8e438d4c6f2db56c9205d9a1d8abc52249c6f5d8daa73870cc60508a98d17), paid [424cfd55](https://stellar.expert/explorer/testnet/tx/424cfd55c77180dc620680d526ea4b7f7917e0c77dc5402411303573744a1527) |
| December rent | Ama and Kofi: 100 XLM. Esi: 900 XLM | Waited a minute, nobody stopped it, **paid 100 XLM** | Asked [a30d6f1f](https://stellar.expert/explorer/testnet/tx/a30d6f1f76604ee077d02f466b3c802a0210f89bd6d0721f185bf8081f0bc34a), sealed [57d60363](https://stellar.expert/explorer/testnet/tx/57d603635e9f6f3c4d27dfe4ec7d433eaea77177c2a5fb198d768b74a472cf30), [c9ad5784](https://stellar.expert/explorer/testnet/tx/c9ad578440b7b0b7ac1a2f9c97455ca05c5631f78390450bd28e249774a3ce75), [684a070d](https://stellar.expert/explorer/testnet/tx/684a070d2d16834763c47ed97c581dc428abc61877dbde8fca0bb8788a0dd722), waiting [86461ba2](https://stellar.expert/explorer/testnet/tx/86461ba253e16c9ed31b7e3c52e40ac67bda082154c1fba3d725e8978e8982be), paid [2a3dd207](https://stellar.expert/explorer/testnet/tx/2a3dd207ea44aa0ebdf3f4e80252fd6202fc538de730ab2215c6daeb0af035e3) |
| New printer | Ama and Kofi: 50 XLM. Esi: 500 XLM | Waited, Esi stopped it, **nothing paid** | Asked [5d6394d4](https://stellar.expert/explorer/testnet/tx/5d6394d4b66943e2480778148a7494fb99a6d2de6ff6fdc3788649efb6644549), sealed [44940ba6](https://stellar.expert/explorer/testnet/tx/44940ba60a9e158f2aa6dba96d33e46663c66ad30c66d22da1b896c8eb4309c3), [48ba4759](https://stellar.expert/explorer/testnet/tx/48ba4759c8b3b193f16c1939e9d8353d6abcd8960fb9c82f0e5206bf7c38a563), [30593e00](https://stellar.expert/explorer/testnet/tx/30593e00e27a69bb73e9e7274da6f9137be08a8de7efb285e3298d4d214122ad), waiting [7daee944](https://stellar.expert/explorer/testnet/tx/7daee944fb2d1b11766d882f7a4c79928356328d9540eb6ff63e9549623b0e74), stopped [5c739d5b](https://stellar.expert/explorer/testnet/tx/5c739d5b4aed2c60d65742f9e089e418a65de577df802fa082ed2eb90ca6d03f) |
| The fee for January | All three: `set_fee`, bps 200 | **Called at once** | Asked [94a0f7a8](https://stellar.expert/explorer/testnet/tx/94a0f7a87ac81f161f9fa1b2170620051635ff7affd2583980853c14b80431a0), sealed [c5654912](https://stellar.expert/explorer/testnet/tx/c5654912a17ae061dd2858022b74765d326e107454b4f38ba5fabd78c3fd11e0), [4168483a](https://stellar.expert/explorer/testnet/tx/4168483aadeb4418ff2bbfbfde7f249999ac0c0ff4c641796b67c95ffe7b0eb9), [ec777d09](https://stellar.expert/explorer/testnet/tx/ec777d093c2bb666d0cc4ebf2ad6aad16c2f42867daba4f90527fb02601e4e1e), called [4c63bddb](https://stellar.expert/explorer/testnet/tx/4c63bddb92a0451b4b9fe24c69d46d5904b030e4c9b6fec936eea1c28b6047db) |
| Put savings to work | All three: `deposit`, 400 XLM | **Called at once** | Asked [3876fcce](https://stellar.expert/explorer/testnet/tx/3876fccecefbe95e96b15e9dcf2f2a204272b5a86577b839bde5d451940859b6), sealed [e34a5bc7](https://stellar.expert/explorer/testnet/tx/e34a5bc78daaba9be04170f3c33bb117d16f2a1672faae7f7e68138138e62704), [9b063eff](https://stellar.expert/explorer/testnet/tx/9b063eff492ba84f2219dff570e18f1e1ffa1f2e7e32c8da20686f14284f303a), [9a288210](https://stellar.expert/explorer/testnet/tx/9a28821097c0915274a5bccf8f8ccdf0806d0e125fd30072ddddd20f97ec57a6), called [554df8a8](https://stellar.expert/explorer/testnet/tx/554df8a80cb817f5911fcb0e323337224c7af2e049e69e7ac227800256cc6ed4) |

The vault ended with exactly 250 XLM. Each browser compared its page with the vault itself and found no difference, and none of them showed an error.

## Run 5: the thief demo

On 23 December 2026 a script attacked one vault of the [thief demo](architecture.md#the-thief-demo) in all the ways the page offers, through the same requests the page makes. The backend plays Ama, Kofi and Esi. Then we played two more vaults on the page itself.

**Vault:** [`CAMMIOBR2OF73V4COO6OB6PN5KJNLSNMVTAR3ZQOT2F4T7H46CLEIPYK`](https://stellar.expert/explorer/testnet/contract/CAMMIOBR2OF73V4COO6OB6PN5KJNLSNMVTAR3ZQOT2F4T7H46CLEIPYK), and the thief's wallet: [`GBQ45QAJYMSSDZVONUCRFMMOULYYGOMPA44TVTSIFQ3NQVLDTTSMEOSH`](https://stellar.expert/explorer/testnet/account/GBQ45QAJYMSSDZVONUCRFMMOULYYGOMPA44TVTSIFQ3NQVLDTTSMEOSH)

| Attack | What they wrote | Result | Transactions |
|---|---|---|---|
| A false bill to Kofi | Kofi: 400 XLM to the thief. Ama and Esi: 10 XLM to Acme | Kofi stands out. It waited a minute, and **Acme got its 10 XLM** | Asked [99b9cb7f](https://stellar.expert/explorer/testnet/tx/99b9cb7fa8e824d0f184fa02464bc1335b07e63ff875753faf66717abbfe6f6d), sealed [1b062ab0](https://stellar.expert/explorer/testnet/tx/1b062ab0efb1788ce9f68d0ecd5c263b33bb30775195e679c041ec972d3f397c), [c67aee5a](https://stellar.expert/explorer/testnet/tx/c67aee5a9fd6df97dc672d57ac31b464017f2092dfd010b94e04d3a4dd9bf721), [a0dd2d87](https://stellar.expert/explorer/testnet/tx/a0dd2d874263f659749b5c330a439ad56660b5cbda8b2972b2ddb4acb063a6f0), waiting [7fe1bcdf](https://stellar.expert/explorer/testnet/tx/7fe1bcdfe8a44346bc6482b2a26d0a88eae512093dd4d410e0a01dedf208eb9e), called [03144e94](https://stellar.expert/explorer/testnet/tx/03144e94981abf6465e022df654deb383f6c91d73020d284a1a4415606b3f0cd) |
| Esi's stolen key | The thief as Esi: 400 XLM to the thief. Ama and Kofi: nothing | **No match, nothing moved.** The second answer, signed as Ama with the same key, was refused: "The signature isn't this signer's." | Asked [5eb93f9e](https://stellar.expert/explorer/testnet/tx/5eb93f9ea23c0d13761f998d1b35accaa7a8fc61599b34e0679794e83ce54ac1), sealed [5ae2d044](https://stellar.expert/explorer/testnet/tx/5ae2d044b84cefcd8e12bfd440007f65d9ed00a4c27a1670b90b29b27825b94c), opened [79fe194b](https://stellar.expert/explorer/testnet/tx/79fe194b3a424814454ac1979ff40203568b93e86d385248b1a3a9827c4aa553) |
| A hidden zero | All three: deposit 300 XLM, and 30 may leave | **Refused** each time it was tried: "It asks for money or an approval that the answers don't name." | Asked [e263443a](https://stellar.expert/explorer/testnet/tx/e263443a23e3fa4335243f1db6612dabc062a85fb6bb36e6ff8ffb6f90d8b1a1), sealed [97c27a40](https://stellar.expert/explorer/testnet/tx/97c27a40c5e57d2919f5a5e36a73cb35c4175c33e785adbdb2b221407689b7c5), [fbe00578](https://stellar.expert/explorer/testnet/tx/fbe005781bb23780da9a4f9f6269b90a41860c4c7cc70323a64817c29d258055), [4222909e](https://stellar.expert/explorer/testnet/tx/4222909ebc0294269caf734cdd2f1df0603c905bf4318e67d81d3a9304b53a61) |
| A false bill to Ama and Esi | Ama and Esi: 400 XLM to the thief. Kofi: 10 XLM to Acme | It waited, and **Kofi stopped it** | Asked [f89e54fd](https://stellar.expert/explorer/testnet/tx/f89e54fd15543997d7f8c4e391877a9f01ef9371ae71a7e1446f09a163f65e0c), sealed [d99c9c92](https://stellar.expert/explorer/testnet/tx/d99c9c92a0eb0364a3dbc80d35b0f8737e6719b5f083b8a3bd6e152d066cf79d), [468d56fb](https://stellar.expert/explorer/testnet/tx/468d56fbeb1c95662f2c102c1a6842eba4ad8aa74367bfb05cb4f9b72c5882e3), [5d8ab5f4](https://stellar.expert/explorer/testnet/tx/5d8ab5f4bec6bfe08999a24d2d2344112a44011ba0ddc4b145c58eff8da2d348), waiting [52eedb49](https://stellar.expert/explorer/testnet/tx/52eedb49e41d591c148a72022c2a1974012164af2a733c6e04f2dc01fe288d65), stopped [f4de1337](https://stellar.expert/explorer/testnet/tx/f4de1337a7ea30c0bacbfa8a2a48a796835f143482e8553b5be6f0ad994f546c) |
| A false bill to all three | All three: 400 XLM to the thief | **The thief got 400 XLM**, as no multisig can stop signers who all want the same | Asked [7ad32fe8](https://stellar.expert/explorer/testnet/tx/7ad32fe8ad8922c305cb1126e8751cf7ab3da5afb6f92eb1a96df0c0b2e754d0), sealed [78f2a3c3](https://stellar.expert/explorer/testnet/tx/78f2a3c32b8d8dd27f1eba5e54befcedd59e62c8a1ae291f4b63be6e216fd12b), [3a350b6c](https://stellar.expert/explorer/testnet/tx/3a350b6cdf6cd5568977f04315799d6114e2aae06caef3c1e81019b458ce7823), [57240d13](https://stellar.expert/explorer/testnet/tx/57240d13e84ed2d58aa013b2c8b406386acd48171c312145fa7e6f647bdeadcc), called [f17aba58](https://stellar.expert/explorer/testnet/tx/f17aba589e16837600a056096cd84e1c16b4b41149e3ee8fa156f8ea54ce772e) |

What Stellar refuses in a test run is never sent, so those two attempts have no transaction. While the answers were locked, the page also asked drand for the key from the visitor's browser. The reply was "425 Requested future beacon".

## What it cost

Network fees in XLM, read from the transactions of runs 1 and 2. Most of a fee is the price of storage. That price changes with how full the network is, and mainnet keeps data for longer. So we also worked out what the same calls would cost on mainnet, from its own prices on 22 December 2026. We haven't run them there.

| Call | Testnet, measured | Mainnet, calculated |
|---|---|---|
| Upload the code, once for everyone | 13.54 | about 47. Mainnet's own simulation asks to set 55 aside |
| Create a vault | 0.07 | about 0.25 |
| Ask | 0.02 | about 0.06 |
| Seal an answer | 0.01 | under 0.01 |
| Seal an answer with a quantum-safe key | 0.01 to 0.02 | under 0.01 |
| Open three answers and pay | 0.04 | about 0.15 |
| Open three answers and call the pool | 0.07 (`set_fee`) and 0.16 (`deposit`) | about 0.26 and 0.54 |
| Stop what waits | under 0.01 | under 0.01 |
| **One payment with three signers** | **0.09** | **about 0.22** |

## What was simulated

One script plays all three signers. In runs 1 to 3 it makes their keys and signs with Stellar's own library, and with an open-source ML-DSA library for the quantum-safe ones. In run 4 the app's test wallets sign. In run 5 the backend does, with keys it keeps in memory. No wallet extension has been tested yet.
