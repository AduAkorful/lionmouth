# Testnet evidence

Ten runs on Stellar's public test network, on 25 December 2026 and all with the same code. You can repeat them with the commands in the [README](../README.md#runs-on-testnet), and the fifth by opening `/thief` in the app. They create new accounts and a new vault each time.

The hash of the vault's code is `6e4a7d7c9a7b9e8e7406773eae5f265b1b09f668b70baac8be4d1ae2dec369c7`. It was uploaded in [48b763ff](https://stellar.expert/explorer/testnet/tx/48b763fff283ccc608f5cae8c6a3327667b319bdf840cc936b00a3e49f873676), and [5138d756](https://stellar.expert/explorer/testnet/tx/5138d7562b1601f9e428f1c27a1c8540fa5b8a13f64c0f249b321df05dfcf7f0) paid to keep it on testnet until about 23 June 2027.

The signers are Ama, Kofi and Esi, and two of the three must match. The answers were always unlocked using only public information: what the vault stores, and the key drand published at the opening time.

## Run 1: a payment, a fooled signer, a hidden answer and a thief

[`scripts/first-payment.ts`](../scripts/first-payment.ts) talks to the vault directly, without the backend.

**Vault:** [`CBFFKT4MXBWWCIRQZTI2HPSUTSGKGJWLT6B26MGQQBNHFWAHXDPNYLA5`](https://stellar.expert/explorer/testnet/contract/CBFFKT4MXBWWCIRQZTI2HPSUTSGKGJWLT6B26MGQQBNHFWAHXDPNYLA5), created in [c765bf5d](https://stellar.expert/explorer/testnet/tx/c765bf5d5274eaf86ee603489d7ac9a872d256e840436f4fde7e86f1162da7bc) and given 6,000 XLM of free test money in [ee3a432b](https://stellar.expert/explorer/testnet/tx/ee3a432b67f996db29c397ea1843f6e681305297b932b9a4d53b745880d65676).

**Question 1, "Invoice 1042". Everyone read the real invoice.**

| Step | Result | Transaction |
|---|---|---|
| Ama asks | Done | [04289061](https://stellar.expert/explorer/testnet/tx/0428906176488c49fe291575eaec6e9a78fd77eba3627e0420c6e58ca8a27421) |
| All three seal "pay Acme 5,000 XLM" | Done | [131848d6](https://stellar.expert/explorer/testnet/tx/131848d6239955cf48b5e2407680ca716958f34992048b47ccfea49ccfa5dd26) (Ama), [f6c69f9d](https://stellar.expert/explorer/testnet/tx/f6c69f9d1d16254dd080764b6ba51adb8946b6d7bf02dfdb3f73bb6dda0c9e4a) (Kofi), [3184a73e](https://stellar.expert/explorer/testnet/tx/3184a73ee1e04c976cfbe5e76444c8d8dc399cf19d3bdb2efaac2176f3b87401) (Esi) |
| A stranger hands in the signature on Ama's answer as her answer to question 2 | **Refused:** Ama's wallet didn't approve that | [28f25f66](https://stellar.expert/explorer/testnet/tx/28f25f665e5c5873bc809cb4d99a53270fac904f3275f9df818339af748781e5) |
| Open it before its time | Refused: it isn't time yet | Refused in the test run, so never sent |
| Open it with Ama's amount changed | Refused: that isn't the answer she sealed | Refused in the test run, so never sent |
| Open it at once, but leave Esi's answer out | Refused: for the first ten minutes all answers are needed | Refused in the test run, so never sent |
| Open it properly | **Acme is paid 5,000 XLM** | [7c17012a](https://stellar.expert/explorer/testnet/tx/7c17012a398432142b0809ecbe61a1503864eb9741792a4e629887f996a15487) |
| Someone else opens it at the same moment, to pay twice | **Failed:** already decided | [980b979a](https://stellar.expert/explorer/testnet/tx/980b979a07673ba1e3155d0765114924c4fff2b9abe5c33d41c6ff3f316272f8) |

**Question 2, "December rent". Ama was fooled by a fake message, and says Acme. Kofi says Osu Landlord.**

| Step | Result | Transaction |
|---|---|---|
| Kofi asks | Done | [5d2b93e9](https://stellar.expert/explorer/testnet/tx/5d2b93e97cc92548a2cbd60b88a3c1ebdffdb1cf58c1409a72d3a6bb0f8d190a) |
| Ama and Kofi seal different answers | Done | [4b91ef9c](https://stellar.expert/explorer/testnet/tx/4b91ef9c8e1fb21c6a26740569f4094fe8ec43e4df5fabf448224a1ea807245c) (Kofi), [a5ec30df](https://stellar.expert/explorer/testnet/tx/a5ec30dfcba562042ab198c9c76774cef997a09e2999fcea89003d87a049056e) (Ama) |
| Open it | **No match, nothing paid** | [d097a5fc](https://stellar.expert/explorer/testnet/tx/d097a5fc900e61ac8eaeee0e263959bb616413d3d572253ed544e6f22e5224f7) |

**Question 3, "Studio repairs". Kofi agrees with Ama, but hides it: the locked copy of his answer is noise.** If the team gave up and asked again, he could show it later and have Acme paid twice.

| Step | Result | Transaction |
|---|---|---|
| Ama asks | Done | [95206dbe](https://stellar.expert/explorer/testnet/tx/95206dbe14bfa79d07b2b3f92108f33e6678731ea97f4ba012f95d93b3933953) |
| Kofi and Ama seal "pay Acme 300 XLM" | Done | [dbdbfde1](https://stellar.expert/explorer/testnet/tx/dbdbfde18906fe3f114ba4829d80bca035a19f44a196702af4704b16968132f2) (Kofi), [81418358](https://stellar.expert/explorer/testnet/tx/81418358125b5209130481ea0c1cce642c407bd5aa8548519c9c3d01f3afefb5) (Ama) |
| Decide without Kofi's answer | Refused: it could still change the result | Refused in the test run, so never sent |
| Stop it within ten minutes | Refused: the answers still have time to open | Refused in the test run, so never sent |
| Esi stops it after ten minutes | Done | [a9df7269](https://stellar.expert/explorer/testnet/tx/a9df72691d3905b35e5a49f3387bf7399fc335189f87b4118de93e85084b4b50) |
| Kofi opens it after all, with every answer | **Refused:** already decided | Refused in the test run, so never sent |

**Question 4, "Studio lights". Ama and Kofi agree, and Esi hasn't heard of it.**

| Step | Result | Transaction |
|---|---|---|
| Kofi asks | Done | [05cfbe57](https://stellar.expert/explorer/testnet/tx/05cfbe57b12ae84045fea3a05e85a25eda2afca0018efd5880848920dc7bc0cf) |
| Ama and Kofi seal "pay Acme 200 XLM" | Done | [01066936](https://stellar.expert/explorer/testnet/tx/0106693658c4ad910a8f01080ed91e9aed7f1242fc6fb46650ca9ad8593c63c9) (Ama), [9efe5a7b](https://stellar.expert/explorer/testnet/tx/9efe5a7bc8763a34f8340a918791c669f79498ecc55ff1d8f1e6d92d2b36630f) (Kofi) |
| Open it | Two match, but not everyone agreed, so **it waits** | [b729e836](https://stellar.expert/explorer/testnet/tx/b729e8368d6a3a9823dc064e0f4856f926136cf9d15bb32c29acc9852296c0ac) |
| Pay it before the wait is over | Refused: any signer can still stop it | Refused in the test run, so never sent |
| Esi stops it | **Nothing paid** | [0899c408](https://stellar.expert/explorer/testnet/tx/0899c408274edc014301f20045515670a98fde4c89bcc406964c8dea04144803) |

The vault ended with exactly 1,000 XLM.

## Run 2: the signers run a contract

[`scripts/first-call.ts`](../scripts/first-call.ts) also talks to the vault directly. The contract is [`contracts/example-pool`](../contracts/example-pool), a small lending pool in which every caller has a pool of its own. **Esi answers with two keys**: her wallet's, and a [quantum-safe one](architecture.md#quantum-safe-signers) made from her wallet's signature. The vault checks both signatures itself.

**Vault:** [`CCLK4EWNMAUAZYNOS5YRMGXGV7A2EINUAEJ7FJYURCNVLFDMDJQFL4BS`](https://stellar.expert/explorer/testnet/contract/CCLK4EWNMAUAZYNOS5YRMGXGV7A2EINUAEJ7FJYURCNVLFDMDJQFL4BS), created in [9bd7b30f](https://stellar.expert/explorer/testnet/tx/9bd7b30feacf19735fd9fb9e609ebe8b81f83e73fe161e06da375a685436f36d) and given 1,000 XLM in [d40acdff](https://stellar.expert/explorer/testnet/tx/d40acdff9cfea413c9262e8681d012b647f62c3212d61d637a2536212a533b7d).

**Pool:** [`CBLGTUIQLVCONJ6APNIOX7RVPJPIANW47RNMKOXFROTF2D6MJ7ZGJWUI`](https://stellar.expert/explorer/testnet/contract/CBLGTUIQLVCONJ6APNIOX7RVPJPIANW47RNMKOXFROTF2D6MJ7ZGJWUI), created in [94f648fa](https://stellar.expert/explorer/testnet/tx/94f648fa0dae2a1f1915d67bfc9f99cc34fb02f26bc0a6dfbdcecb13e4d23286).

The wallets sign the whole call in words. This is one of the sentences:

> Put some money to work: on Pool, call deposit with owner CCLK4EWNMAUAZYNOS5YRMGXGV7A2EINUAEJ7FJYURCNVLFDMDJQFL4BS, token CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC, amount 4,000,000,000. Money out: 400 XLM to Pool. Signer Ama, question 3, vault CCLK4EWNMAUAZYNOS5YRMGXGV7A2EINUAEJ7FJYURCNVLFDMDJQFL4BS, code 18209c23008e00e8d22ad6b349b6e9e3

| Request | What the signers wrote | Result | Transactions |
|---|---|---|---|
| Lower the fee | All three: `set_fee`, bps 200 | **Called at once.** The pool's fee is 200 | Asked [27b090d7](https://stellar.expert/explorer/testnet/tx/27b090d7cf2fe3b8a0e76ccad6665d1ed083753324ad4aa7f1e5f9a4c96ac10e), sealed [a694bbb1](https://stellar.expert/explorer/testnet/tx/a694bbb131b96eea4f5567bd8dd810caa406952538bc44b60b74e6a9ba42afab) (Kofi), [ee7775a8](https://stellar.expert/explorer/testnet/tx/ee7775a84b6b01ecd05e12141b6020e23da96d5dbc6e565e65ebad6ce921081e) (Ama), [61de1d6e](https://stellar.expert/explorer/testnet/tx/61de1d6e5a17f099c4d14411f06c1d69fcbaf6e823d2cb9b10af4f66e7a20891) (Esi), called [32f93f6b](https://stellar.expert/explorer/testnet/tx/32f93f6b09d05af37f3c83a4bfcd5777b60540dbad51e62bf6e45eebae5c81e3) |
| The fee for January | Kofi: `set_fee`, bps 100. Ama was fooled: bps 1,000 | **No match, nothing called.** The fee is still 200 | Asked [d2816262](https://stellar.expert/explorer/testnet/tx/d2816262d74f98c0884628fe514334d31d86e3884c4512222ad9cb6762bff0de), sealed [71dcb65b](https://stellar.expert/explorer/testnet/tx/71dcb65b2bf546e6d265e06f9d1e9b464094a75aab4c7ff3e2dbc5f33f419fa0) (Kofi), [de88aa55](https://stellar.expert/explorer/testnet/tx/de88aa5582e0b424395d4d45fc143069e73074d932cc8eb2bf23610cb1e0da1b) (Ama), opened [2240dcd2](https://stellar.expert/explorer/testnet/tx/2240dcd2d0c9139110f135aa851d18efac7535160fe87179982c65b74deff817) |
| Put some money to work | All three: `deposit`, 400 XLM, and that 400 XLM may leave the vault | **Called at once.** The pool has 400 XLM of the vault, which has 600 left | Asked [8e58b939](https://stellar.expert/explorer/testnet/tx/8e58b939f3cf263d5a6229d0e7c1d8e9bc07fd05071454cc1e11886e4277ecaf), sealed [64586d46](https://stellar.expert/explorer/testnet/tx/64586d467092eef49dda16b7ddaa424868f0eb1b332f78e6f4e3f0f3fe679be3) (Esi), [ffe7bf35](https://stellar.expert/explorer/testnet/tx/ffe7bf35e00df715dd9276c69d20c89ff5da90e64b4d63ad201490721a971578) (Kofi), [89902899](https://stellar.expert/explorer/testnet/tx/89902899eaea68288a34c88e97b57a27cb09745954e66ca7f2f4fe41d12bff2a) (Ama), called [fd0a5904](https://stellar.expert/explorer/testnet/tx/fd0a5904316bfe1e17341f2947391d7eb693a9fd2e23c171726fbd87c53fe6d7) |
| Put a little more to work | All three: `deposit`, 500 XLM, but that only 5 XLM may leave | **Refused.** The call would take more than they named. The vault still has 600 XLM | Asked [b5b746b1](https://stellar.expert/explorer/testnet/tx/b5b746b1f9fecdb1d59ee15f3c73421ac4001c067bfdd75a664f50498065ae8e), sealed [827e474a](https://stellar.expert/explorer/testnet/tx/827e474a3f620cbb776067d04180e97770c596f745979106e14ce2fc6c58ea51) (Esi), [4aea9e97](https://stellar.expert/explorer/testnet/tx/4aea9e9768cc3b1a11078be62d930dbffbc23a6f14705f9857f9986a50fd557c) (Kofi), [9b629a29](https://stellar.expert/explorer/testnet/tx/9b629a295e6941e8b1b820d0e675f19da7e479cc4fc44da8e7391c9549fe548a) (Ama). Refused in the test run, so never sent |

## Run 3: the backend, killed halfway

[`scripts/backend-payment.ts`](../scripts/backend-payment.ts) starts the real backend and uses it over HTTP, as the app does. The signers only sign. The backend sends everything and pays the fees. Esi has a quantum-safe key here as well, and what isn't unanimous waits for a minute.

**Vault:** [`CBNRXUMKO2G4TIY4SRJOXWEK742BOTX6HONDHPGGQMM66MOAC2BGZ4G7`](https://stellar.expert/explorer/testnet/contract/CBNRXUMKO2G4TIY4SRJOXWEK742BOTX6HONDHPGGQMM66MOAC2BGZ4G7). Each signer signed its terms before the backend created it. The backend also refused to let two people take one seat, to create the vault before everyone had joined, and to create it for anyone but its owner. When its owner asked for it twice at the same moment, there was still one vault.

| Step | Result | Transaction |
|---|---|---|
| Someone who isn't a signer adds 1,000 XLM | It costs them exactly 1,000 XLM | [eb7b51a2](https://stellar.expert/explorer/testnet/tx/eb7b51a29cba54fd040f040460c22e76b37bda461293a20c398716cb47470a29) |
| Ama asks about "Invoice 1042" | Done | [801f8f0b](https://stellar.expert/explorer/testnet/tx/801f8f0b1887727a2acf3bdc4bf66ae3b973b0819143a36ec6bf892451049ad3) |
| Kofi signs an answer in Esi's name | Refused | Never sent |
| All three seal "pay Acme 250 XLM" at the same moment | Done | [b832da0c](https://stellar.expert/explorer/testnet/tx/b832da0cd041923bc64abb737c0b5d441cd11e0b40b64c91f2970bf7a1e9eb98), [67e00cef](https://stellar.expert/explorer/testnet/tx/67e00cef3987de29cfcda80fd1ad5e74233f60be860c2410950a87b118bb6439), [9dc003f3](https://stellar.expert/explorer/testnet/tx/9dc003f32fc17c577ec57b26b142b7eb4e71cbbfea7a7e8cc7db8496c3f0ea71) |
| The app sends Ama's answer again, as if it never heard back | Counts as a success, and nothing is sent | None |
| Ama asks the backend to pay for an unrelated payment | Refused | Never sent |
| Someone tries to replace Esi's sealed answer | Refused | Never sent |
| The backend is killed without warning, and started again after the opening time | It opens the question by itself: **Acme is paid 250 XLM, once** | [66b21fc4](https://stellar.expert/explorer/testnet/tx/66b21fc4f760f743acc28e923964115cf5f410e60357b0c3b33e5283fd1c4d00) |
| All three write the same call for "The fee for January" | **The vault calls the pool at once**, and its fee is 200 | [af7d3dbf](https://stellar.expert/explorer/testnet/tx/af7d3dbf70e7f0056cf9054e224beb62eca8774c95905b211ae86504a837eb15) |
| Esi hides her answer to "Studio repairs", though the other two agree | After ten minutes the payment starts to wait, and then **Acme is paid 50 XLM, once** | Waiting [0fc8b72d](https://stellar.expert/explorer/testnet/tx/0fc8b72d798c2ccfe3a90e06f543b929bd50e3660f0bda89457ad60a526b548e), paid [a6e8d13e](https://stellar.expert/explorer/testnet/tx/a6e8d13ee95a3b7863366f2ea3236e8a5d61a7babcb5a624955e003b3f7665e6) |
| Esi hides her answer to "New chairs", and the other two disagree | It can't be decided, so Kofi gives up on it after ten minutes | [180354c5](https://stellar.expert/explorer/testnet/tx/180354c596f1e58c975e38e012b22b58714cfd53d989bdf028d74cd6564f3548) |
| Esi disagrees about "December rent", and nobody stops it | It waits a minute, and then **Acme is paid 100 XLM, once** | Waiting [bfb48c90](https://stellar.expert/explorer/testnet/tx/bfb48c90a983f274527d9be76f159015ff8bd05d487973d9cd2e7a15ca2637d3), paid [e985c2ed](https://stellar.expert/explorer/testnet/tx/e985c2ed76fa240e377de7c3172082f1eba3dcfd8af238568448c1620109e48e) |
| Esi never answers "New printer", and disagrees about "Drawing tablet" | Both wait, and she stops both: **nothing paid** | [1af522c6](https://stellar.expert/explorer/testnet/tx/1af522c6dac30ad5e248bd457c6e1bef2fcd5d163f6b6c8b9278066797d7990e), [f715de77](https://stellar.expert/explorer/testnet/tx/f715de777f5e6233b0a71eb138aafd4cdd43804d265fe7175c13ea972bd693c5) |
| Someone shows it a vault that calls XLM "USDC" | Refused, with a warning not to put money in it | [`CDFOYZSORQBHHNFA2AKIRG3PSDZR3UD3E2LRL7YIR2TDQXAEI4THIBQI`](https://stellar.expert/explorer/testnet/contract/CDFOYZSORQBHHNFA2AKIRG3PSDZR3UD3E2LRL7YIR2TDQXAEI4THIBQI) |
| The backend's database is deleted | It rebuilds exactly the same history from Stellar | None |

The vault ended with exactly 600 XLM, and the signers' own balances didn't change at all.

## Run 4: three people, three browsers

[`scripts/app-payment.ts`](../scripts/app-payment.ts) uses the real app. Ama writes the terms of a vault with one payee and one contract, and shares the link. All three join, each in a browser of their own with a test wallet that the app makes. Esi's wallet makes a quantum-safe key as she joins, and signs every answer together with it. Ama creates the vault and adds 1,000 XLM. Then they ask for three payments and two calls, and Esi has a fake copy of two of the bills. For the deposit, each of them presses "Try it out" first, and lets the app correct how much money leaves.

**Vault:** [`CB6446QM6OMYQAW22KZQP42PYVQE7GA2UN42LPCUBN33SKXD5EV45QS3`](https://stellar.expert/explorer/testnet/contract/CB6446QM6OMYQAW22KZQP42PYVQE7GA2UN42LPCUBN33SKXD5EV45QS3)

| Request | What they wrote | Result | Transactions |
|---|---|---|---|
| Invoice 1042 | All three: Acme, 250 XLM | **Paid at once** | Asked [2167abff](https://stellar.expert/explorer/testnet/tx/2167abff367c07ac21186c9f19ce8e3d59eac9089a28a37314bf749fcea2f12b), sealed [1778cbb3](https://stellar.expert/explorer/testnet/tx/1778cbb38ac4929cf557714b0596426f8f1282f3dbda5ba87f6005f989497496), [3e8106d1](https://stellar.expert/explorer/testnet/tx/3e8106d155662f0bead5b8366e02f7f2abb1263ad43a9fb934903c05109b3d5b), [8461db84](https://stellar.expert/explorer/testnet/tx/8461db84516e19962221c9e27744a77da1f4c5fd7af1b06024e050cd31981cbd), paid [e968ff04](https://stellar.expert/explorer/testnet/tx/e968ff044009b014eb07ee6f81e65079e3adbc9f8e52d05840381bd0659e4bb7) |
| December rent | Ama and Kofi: 100 XLM. Esi: 900 XLM | Waited a minute, nobody stopped it, **paid 100 XLM** | Asked [1b6ca9cf](https://stellar.expert/explorer/testnet/tx/1b6ca9cf120b9e3d59d455bdacd23385ac9c5683aa6f77c07b8a9bdccfd97dc6), sealed [4ed630e6](https://stellar.expert/explorer/testnet/tx/4ed630e6488ca21cb3754e30d12721f9833f78d6f306cc08cfe230b937f89f06), [03a22352](https://stellar.expert/explorer/testnet/tx/03a223526a352cb81f9ce83485e49be3d5b004c9219522fe72c14a8f99f1c330), [e2776685](https://stellar.expert/explorer/testnet/tx/e277668522da04807b3faaa3fc98c134cbf2f97069a57a47bea3cecd86437a2f), waiting [4104d663](https://stellar.expert/explorer/testnet/tx/4104d663b55d30082d06c915a41784b97c41b431d6d160d695083055a6c3321f), paid [1850825f](https://stellar.expert/explorer/testnet/tx/1850825f0274d64b082d71fb0bb644d10966bc3ec45e567758a12c344c3e86c0) |
| New printer | Ama and Kofi: 50 XLM. Esi: 500 XLM | Waited, Esi stopped it, **nothing paid** | Asked [40f4426c](https://stellar.expert/explorer/testnet/tx/40f4426cf98a86cf77e3c6833fb6dc922754a6ea4454dd72160ed42483569186), sealed [3c7f1b2f](https://stellar.expert/explorer/testnet/tx/3c7f1b2f948402408e1121e8b6645ce6368f3e21134b6d53cd4d25e3b19abbde), [eb886816](https://stellar.expert/explorer/testnet/tx/eb886816f49c75ed56421231fefd9e379d7a8fe2b83dd4581d45635e0f921248), [3df7bdb5](https://stellar.expert/explorer/testnet/tx/3df7bdb507e70710cf8bad98cbc3fb1f310eb82bf7d4162a22b85537e2007fa9), waiting [5752bf34](https://stellar.expert/explorer/testnet/tx/5752bf34e8f83d5564d34785357534764eafdb148ca4bb4f50fd556acb5863ca), stopped [72f56916](https://stellar.expert/explorer/testnet/tx/72f5691664f7589b79f6d378d8e2582af98d02053aac8fd931f34448fe1544d7) |
| The fee for January | All three: `set_fee`, bps 200 | **Called at once** | Asked [53732ddf](https://stellar.expert/explorer/testnet/tx/53732ddfce5e844709626496fd390a23135bb2e56de4cd8677649f42b7018bc5), sealed [695291c7](https://stellar.expert/explorer/testnet/tx/695291c71d50f501867a727aff414b3730b20a73d522f1151248f88610676a23), [bab45fb7](https://stellar.expert/explorer/testnet/tx/bab45fb78f5131040bdfd8c701904df166dd473983a24a6dcfab412abc3f6d12), [69f9eb61](https://stellar.expert/explorer/testnet/tx/69f9eb616bbcdb81a0267f215bdbae98bf721670f037526a808e7fd53ddc10ce), called [485a4c90](https://stellar.expert/explorer/testnet/tx/485a4c90c06ef0e41317f465f2a6c984d860b9f56f06660811786179f7f878e3) |
| Put savings to work | All three: `deposit`, 400 XLM | **Called at once** | Asked [ee4276c1](https://stellar.expert/explorer/testnet/tx/ee4276c1646809cae285e9e272e9916de00bf1ea19bc90f812278d4f91eea7d5), sealed [ef4941b6](https://stellar.expert/explorer/testnet/tx/ef4941b6abca543e2a063dc367579d8251b896e8c128c880f3ec59369de3a222), [97303240](https://stellar.expert/explorer/testnet/tx/973032401a0c6338fe82b482f6274affb992d9626bba8fd616b1ad93ac4d553a), [f40e0339](https://stellar.expert/explorer/testnet/tx/f40e0339a67cb3ddba4b1c4ad72ae9a8510439a46e0f90402d870eee69a503f4), called [7f66ea62](https://stellar.expert/explorer/testnet/tx/7f66ea62414a8688f81741547829593e2d09604b04ab792d6962040b09180033) |

The vault ended with exactly 250 XLM. Each browser compared its page with the vault itself and found no difference, and none of them showed an error.

## Run 5: the thief demo

A script attacked one vault of the [thief demo](architecture.md#the-thief-demo) in all the ways the page offers, through the same requests the page makes. The backend plays Ama, Kofi and Esi.

**Vault:** [`CAOS6QDY7QHVWBT6LFMDBFXKV6ZOPYAH2OEIWYIDK3777OE2RZXTDPN4`](https://stellar.expert/explorer/testnet/contract/CAOS6QDY7QHVWBT6LFMDBFXKV6ZOPYAH2OEIWYIDK3777OE2RZXTDPN4), and the thief's wallet: [`GBMNGY6K4RCSD3TW3EEG5NEXBTSCXFMRABFAIIP377JECNRAXL7MYTMJ`](https://stellar.expert/explorer/testnet/account/GBMNGY6K4RCSD3TW3EEG5NEXBTSCXFMRABFAIIP377JECNRAXL7MYTMJ)

| Attack | What they wrote | Result | Transactions |
|---|---|---|---|
| A false bill to Kofi | Kofi: 400 XLM to the thief. Ama and Esi: 10 XLM to Acme | Kofi stands out. It waited a minute, and **Acme got its 10 XLM** | Asked [8768694d](https://stellar.expert/explorer/testnet/tx/8768694d3b56b8d0f8b23ae4b8a57a325b1595da03f896781b74597d180ff11b), sealed [3d237c26](https://stellar.expert/explorer/testnet/tx/3d237c2667af3cf2efb43baf98101595bb35ea2ddd7124de0f1a8297448cd603), [3e8f4d22](https://stellar.expert/explorer/testnet/tx/3e8f4d22e23789f323314ddaeeb4f5c02851be44eb2f9788832e10fca3a4f49c), [0c0fe14b](https://stellar.expert/explorer/testnet/tx/0c0fe14b540863c51d9bc4c6f4b0de46a2ad0d8ef4e6bc7594324da90acc1094), waiting [fcbc2ff5](https://stellar.expert/explorer/testnet/tx/fcbc2ff5f3b36a395464c50ecd7d00ed2de0993cb81d75f4886692ba212365dc), called [95387778](https://stellar.expert/explorer/testnet/tx/95387778334cfb83bc91de76ffcfeccb3d1db2ddac902d35d1b038a644a6f6b1) |
| Esi's stolen key | The thief as Esi: 400 XLM to the thief. Ama and Kofi: nothing | **No match, nothing moved.** The second answer, signed as Ama with the same key, was refused: "The signature isn't this signer's." | Asked [519aa71b](https://stellar.expert/explorer/testnet/tx/519aa71b03f9d1c46a2b038efdcf0816842ec5b79f4ebaed1894ec8b04cf2333), sealed [1c751a56](https://stellar.expert/explorer/testnet/tx/1c751a56417c0d61ba34e1ab547a4785305e12769a04b2b4bfda7030802527ba), opened [4da70107](https://stellar.expert/explorer/testnet/tx/4da70107d5967564a3eea95dc7c271fa3489a4974e9ee8cc19569be70fd5682d) |
| A hidden zero | All three: deposit 300 XLM, and 30 may leave | **Refused** each time it was tried: "It asks for money or an approval that the answers don't name." | Asked [1ec0fd5b](https://stellar.expert/explorer/testnet/tx/1ec0fd5b596ab002fa86292b99036cfce48bf8ab73ad1f464f03b345162f85d7), sealed [253dfaff](https://stellar.expert/explorer/testnet/tx/253dfaff905922dac2cccd028f0bc090e1d259501fed4f5775fcab1307d63871), [a1333a2b](https://stellar.expert/explorer/testnet/tx/a1333a2bc9bf0439f3d12bc5e19f29becb42695ef91d3a5e4a1b3f02088dce6c), [d2aefb6b](https://stellar.expert/explorer/testnet/tx/d2aefb6b8ab2f0586a9be207499281aa2fd8d4040a526917d821730ab96e20bb) |
| A false bill to Ama and Esi | Ama and Esi: 400 XLM to the thief. Kofi: 10 XLM to Acme | It waited, and **Kofi stopped it** | Asked [ff459626](https://stellar.expert/explorer/testnet/tx/ff459626a4df0d5619e40e67f05735b1ed3f3af84d5b0d99c13484b65abc5dff), sealed [6bb89cfa](https://stellar.expert/explorer/testnet/tx/6bb89cfa3722efecc5407f22ea00df12a5ef0310a6c1bf1a41d665b9dd4fe08a), [76ee8ba3](https://stellar.expert/explorer/testnet/tx/76ee8ba3ecb497e19bbe0c37768150a8838fb8ca7cee424bd0d4a76f268e9f21), [8aab7904](https://stellar.expert/explorer/testnet/tx/8aab790424ec1c8a912e9536e7ab96d1358de167c097525c46a844e311b5638f), waiting [84021289](https://stellar.expert/explorer/testnet/tx/8402128988be2d80a2ab60cf8c68ff0ea78cfa888e51b131874100c8d94e64dc), stopped [442854e6](https://stellar.expert/explorer/testnet/tx/442854e6d02a4714dc219369f72b3013344dcd0243218a196dd2cb7815b48a03) |
| A false bill to all three | All three: 400 XLM to the thief | **The thief got 400 XLM**, as no multisig can stop signers who all want the same | Asked [122e899e](https://stellar.expert/explorer/testnet/tx/122e899e3fa1624f027202573e948ba982ad1b0d5a4988891077fe3977e466a9), sealed [1093c723](https://stellar.expert/explorer/testnet/tx/1093c723db0da5e119b41d826b5754ff9b40d2eeefbc840f21f8b323f806de4c), [2ac150db](https://stellar.expert/explorer/testnet/tx/2ac150dbe20c35e57b653f20cca493da78c13f2dfdc572d798c6de611e19e67a), [0dd77d1a](https://stellar.expert/explorer/testnet/tx/0dd77d1a6d3752910c42e5379d1a5006861cfdd8d685ba4d66561ec261bbb6ed), called [755ee310](https://stellar.expert/explorer/testnet/tx/755ee3108a83c6f9866fdec8bcda45ae5f7101e4fd96f56f336dfc3b86e69ad1) |

What Stellar refuses in a test run is never sent, so those two attempts have no transaction. While the answers were locked, the page also asked drand for the key from the visitor's browser. The reply was "425 Requested future beacon".

## Run 6: a false signer, and changing who gets paid

[`scripts/first-change.ts`](../scripts/first-change.ts) talks to the vault directly. A thief has Esi's key. Ama and Kofi want to pay someone new, and to give Esi's place to Yaw. This vault makes a change after a minute.

**Vault:** [`CC2VSJOXEAKHKGJ3YK5BMVPFP6YWNBJ2QET4BSKQ3LKIM5XKPRJYQHRC`](https://stellar.expert/explorer/testnet/contract/CC2VSJOXEAKHKGJ3YK5BMVPFP6YWNBJ2QET4BSKQ3LKIM5XKPRJYQHRC), created in [ce3afcec](https://stellar.expert/explorer/testnet/tx/ce3afcecf8fffa81e1bb79cab5243cfeb9b030f72653a1cf80b737c91f4c8b1c) and given 1,000 XLM in [910c0d35](https://stellar.expert/explorer/testnet/tx/910c0d35c4910a50a837cf9ab82d9c711b4230234c8c1e06e5ca099bf060e3b0). At first it could only pay Acme.

| Step | Result | Transaction |
|---|---|---|
| Ama asks "Add Kwik Print" and Kofi asks "Replace Esi" | Neither request says an address | [2804bb9c](https://stellar.expert/explorer/testnet/tx/2804bb9cd419a1df9980693b840486774f96c20cc6f1fe6fb94ec74ef5c536ba), [d3af3e01](https://stellar.expert/explorer/testnet/tx/d3af3e019d29d81e0998c6f2dabea0e9b8c08b69862879faa379502e8ea26a38) |
| All three seal the same address for Kwik Print | Done | [8687ceb3](https://stellar.expert/explorer/testnet/tx/8687ceb384adf151f15580eeaca07bf5787f2bd1a528a549c6303f06bb0b13a0) (Ama), [2037d570](https://stellar.expert/explorer/testnet/tx/2037d5704b39370454666b97a643433082eb68458857a1fef7e3451477024add) (Kofi), [eddb6bcc](https://stellar.expert/explorer/testnet/tx/eddb6bccc5be8cfcc41c9177ddcec1e0e0f706b270872f26f516dfad1f8d6660) (Esi) |
| Ama and Kofi seal "replace signer Esi, new signer Yaw" | Done | [267c0a9f](https://stellar.expert/explorer/testnet/tx/267c0a9f4ddf43f0d3e122802dc5430cb2473dbf5363a794c8741796ac4ce13b) (Ama), [6c1af887](https://stellar.expert/explorer/testnet/tx/6c1af887b31746d7d4c790aff4a9a2f4d83d7b3f1881298faa86acd49cd4fb62) (Kofi) |
| Open "Add Kwik Print" | Everyone agreed, and **it still waits** | [f6f51629](https://stellar.expert/explorer/testnet/tx/f6f51629a9b3151fc740bde5598be23b47218b63a2f22fd7e169664b210350b3) |
| Make the change before the wait is over | Refused: any signer can still stop it | Refused in the test run, so never sent |
| Open "Replace Esi" | It waits | [4066f562](https://stellar.expert/explorer/testnet/tx/4066f562623e181ab0461773d6a433f25a548366c194d0937088406f42317948) |
| The thief stops it with Esi's key | Done. It works once | [5b81236d](https://stellar.expert/explorer/testnet/tx/5b81236d40c9e4242167011366982146bac95b1fc0eb9a436614b5c798bc4733) |
| The wait for Kwik Print is over | **Kwik Print is on the list,** at the address that all three wrote | [13449164](https://stellar.expert/explorer/testnet/tx/134491648c7a153b8fe4beb4fcac645fd66dfd8247bfbbd2d25eabb26c63f0c4) |
| Ama asks again, and she and Kofi seal the same answers | Done | [16f037d4](https://stellar.expert/explorer/testnet/tx/16f037d41a1a65287a2d75278432944f20b07b7a6b4221eddf566ce762212eb3), [21ed6b67](https://stellar.expert/explorer/testnet/tx/21ed6b6714cd189536728197c70792c33c6ef28eb918b8aec5751b419c7f4101) (Ama), [fd7a2fa1](https://stellar.expert/explorer/testnet/tx/fd7a2fa17a917234a20e71f12da9dbb512fc4977b19741d8c6990df8bfbcf493) (Kofi) |
| The thief asks for "A refund", and for a second Kwik Print | Anyone who signs can ask | [da20c16a](https://stellar.expert/explorer/testnet/tx/da20c16ae1f2ea3f080e3af16e28edc225e8d7c53535826325577d36dad715cc), [776f8db9](https://stellar.expert/explorer/testnet/tx/776f8db9da5a0af1448d9dd44951a056d51f4867c0bf8f85ff2ccad1fae45fc2) |
| Write down another address for Kwik Print | Refused: that name is on the list already | Never signed |
| Open the second "Replace Esi" | It waits | [29efbd60](https://stellar.expert/explorer/testnet/tx/29efbd60276ca153830df720e8d75d64e6f893ef21c65f520319f03247df5d21) |
| The thief tries to stop it again | **Refused:** they have done that already | Refused in the test run, so never sent |
| The wait is over | **Yaw signs instead of Esi,** and both of the thief's requests are called off | [77f7762a](https://stellar.expert/explorer/testnet/tx/77f7762aa64a5a06d9544f7763ee7fb7a1b1ac3ad58eb5bdccf0d85b2a59b5dc) |
| The thief asks for something with the old key | Refused: only a signer can | Refused in the test run, so never sent |
| Yaw asks about "Invoice 7", and all three seal "pay Kwik Print 250 XLM" | Done | [1a6672d8](https://stellar.expert/explorer/testnet/tx/1a6672d8fdb414d3e419cd23b7ab7221616b84b1353f5120a280a23e40868554), [228e5bdd](https://stellar.expert/explorer/testnet/tx/228e5bdd2c9b082f384ed2dc430edb1c6baaa13ed9217f0d3956d8772e24b410) (Ama), [5a4e2014](https://stellar.expert/explorer/testnet/tx/5a4e20143f19e1c1f37c1afd109302633cb045a5a58217857641855ebc165e3b) (Kofi), [1bc0ab5c](https://stellar.expert/explorer/testnet/tx/1bc0ab5c0093334957dfdc662772146f42f424bd8ceb743211cc50e2782196e3) (Yaw) |
| Open it | **Kwik Print is paid 250 XLM** at once | [41f0b9af](https://stellar.expert/explorer/testnet/tx/41f0b9af4d9bb78fe2d0c9fc3e8bded33aa9469184ee0821f7bcd6bb5710530a) |

The vault ended with exactly 750 XLM.

## Run 7: changing a vault in the app

[`scripts/app-change.ts`](../scripts/app-change.ts) uses the real app, with four people in four browsers. Ama, Kofi and Esi make a vault that can only pay Acme. Yaw makes a test wallet and a quantum-safe key with it, and tells the others both codes. At the end Kofi asks for such a key with one button, and keeps the same wallet. Kofi's own answer is filled in, and the others type the key themselves.

**Vault:** [`CBOAZP7LHYUIUIHVGR3YY6FCY4NYUO7FSWZQDVP4A6BWSEXHLV67FWMB`](https://stellar.expert/explorer/testnet/contract/CBOAZP7LHYUIUIHVGR3YY6FCY4NYUO7FSWZQDVP4A6BWSEXHLV67FWMB)

| Request | What they wrote | Result | Transactions |
|---|---|---|---|
| Add Kwik Print | All three: the same address | Waited a minute although everyone agreed, and then **Kwik Print was added** | Asked [4e33b4a8](https://stellar.expert/explorer/testnet/tx/4e33b4a8c65a3a9ed10b1e435f7c97167ee165c2ad980e61afd613ab33869788), sealed [2a2b81b8](https://stellar.expert/explorer/testnet/tx/2a2b81b89a9b70f6b5fed7844d3d3023e8f64f5692daf49ab376ea5abcd1810c), [a89bc251](https://stellar.expert/explorer/testnet/tx/a89bc2512ab0a0723660252124dfca727a3689868c4f4cb4cad920030ce61a81), [67a38db0](https://stellar.expert/explorer/testnet/tx/67a38db05c0dfe194322d4903df4377d55e36519841d0e54a39ae95712ce348c), waiting [4ffe28b5](https://stellar.expert/explorer/testnet/tx/4ffe28b5f8e61bb419a478b847f98f7c41c7612dfee66cf12a013503c8d73718), changed [0280decc](https://stellar.expert/explorer/testnet/tx/0280decc516c9012aa833db25baf2e09e016091cf90466012029cbee7e706c82) |
| Replace Esi | Ama and Kofi: Yaw, with a quantum-safe key. Esi: nothing | Waited a minute, nobody stopped it, and **Yaw signs instead of Esi** | Asked [8bb87486](https://stellar.expert/explorer/testnet/tx/8bb8748678d5bfb4802f9bf8ef9dc8c24ded3f8ed0492b7f611fe81e8a0b03a7), sealed [132cad10](https://stellar.expert/explorer/testnet/tx/132cad1005129751cffb678cdcd72d8fc7d18583fb50b7c11c44f9d6c8e4e6ce), [113b277b](https://stellar.expert/explorer/testnet/tx/113b277be094a17bd8061460e15073dd2f97bbc72b6a4b4c592e4d5b552c67db), waiting [5f842693](https://stellar.expert/explorer/testnet/tx/5f842693919f51fbfd98c9018634bee5a20c886a01110505ad152a65452df6f0), changed [0e3f8eec](https://stellar.expert/explorer/testnet/tx/0e3f8eec6304b5d38dd272553a38a914721783278b0934e9b6751679fc4b976e) |
| Lamps | Nobody had answered yet | **Called off** when the signers changed | Asked [bbdf4a14](https://stellar.expert/explorer/testnet/tx/bbdf4a1479c409b48350b2598df0ec3652e2cf7c6d311e5359c40538f4dcfa12) |
| Invoice 7 | Ama, Kofi and Yaw: Kwik Print, 250 XLM | **Paid at once** | Asked [9311cef6](https://stellar.expert/explorer/testnet/tx/9311cef6cbaaac7cdf3e7b45929b0454f60eeb60f99c1ea8384a25722c13bbcf), sealed [da68c7d2](https://stellar.expert/explorer/testnet/tx/da68c7d2536390fdbf54d1ee2b7c3f23154de5307b5a63c32457fb6220edb798), [e6c24e57](https://stellar.expert/explorer/testnet/tx/e6c24e579424c3c0bf67626582d775868d366111a83daa162ed86c79df3f9849), [6ba93b53](https://stellar.expert/explorer/testnet/tx/6ba93b53ed6018e103a4ea186caa24dc0a1834393ab9540abe177e139fada173), paid [8ade6d18](https://stellar.expert/explorer/testnet/tx/8ade6d18515150f5faa2b91ea8c406c587e9e15231d8cdfe5133ac1e4a284e0b) |
| Quantum-safe key for Kofi | All three: Kofi's own address, and the new key | Waited a minute, and **Kofi's answers need both signatures from now on** | Asked [6a7bac77](https://stellar.expert/explorer/testnet/tx/6a7bac77520bfcd5d63b8e2ce86c36afd26ac099bc9970a9ef409b7e3a0c9206), sealed [5a1b0834](https://stellar.expert/explorer/testnet/tx/5a1b0834a7a7c53c72e09164f63b8ec3f68ea6c4894fe8baabf89dfd947d16d3), [e7cf60aa](https://stellar.expert/explorer/testnet/tx/e7cf60aaaaf31d005575563b9a6880c49a7fb73d0c088ffb0804435c697cd05c), [d2708937](https://stellar.expert/explorer/testnet/tx/d2708937e721eace3eaaf1457159c166255a81a82513d15aa56163829ee44db1), waiting [cc7e676e](https://stellar.expert/explorer/testnet/tx/cc7e676e8618ce759e1b9dc501527ee8bbfaab2f1c6c081bfab9200c87b09827), changed [50ce0de5](https://stellar.expert/explorer/testnet/tx/50ce0de560dc1143681bc05cfb9e4f0dfcf992ccf682564b416cf651b588a5ea) |
| Invoice 8 | All three: Kwik Print, 50 XLM. Kofi and Yaw sign with both keys | **Paid at once** | Asked [3b00bce7](https://stellar.expert/explorer/testnet/tx/3b00bce7469ab9f22df24ba026bce3822fa010200a4585856c3d48af76f6ac8e), sealed [39bb16cd](https://stellar.expert/explorer/testnet/tx/39bb16cd5fa5ac8dcf58f88afdec67430da65ba1b46fe2d6f6b8ca806ee153f6), [d6f74220](https://stellar.expert/explorer/testnet/tx/d6f742201d3eeedfbcd67515a133536d78030fa3f94faeacf891375b19aa029b), [b52bb5f7](https://stellar.expert/explorer/testnet/tx/b52bb5f7fdd51f2b53b4cf1d382e7aa4879b92610cafc7fb387aa203203b6017), paid [49b70352](https://stellar.expert/explorer/testnet/tx/49b703522032fe1c3428cde744d221553fe35c201604914237e099f88a89c526) |

After the signers changed, Esi's page no longer let her ask for anything. The page of Invoice 8 names Kofi and Yaw as the ones who signed with both keys. The page of Invoice 7, from before Kofi had one, still names only Yaw. A backend that first sees this vault today says nothing there, because it can't know who had which key at the time. Each browser compared its page with the vault itself and found no difference, and none of them showed an error.

## Run 8: reminders on three devices

[`scripts/app-reminders.ts`](../scripts/app-reminders.ts) uses the real app and the real way a reminder travels. Ama, Kofi and Esi each have a Chrome of their own and turn on reminders. The backend sends each one through Google's notification service to that Chrome, which shows it. The script reads what is shown.

**Vault:** [`CCZLLKHMHQRIKYYZ5UND63HQWJMSWSC6K772GLTLXWJXYU353UDWBSTR`](https://stellar.expert/explorer/testnet/contract/CCZLLKHMHQRIKYYZ5UND63HQWJMSWSC6K772GLTLXWJXYU353UDWBSTR)

| Moment | What the devices showed | Transactions |
|---|---|---|
| Ama asks about "Invoice 1042" | Kofi's and Esi's: "Studio money: Invoice 1042. Answer before 8:36 AM." Ama's: nothing | Asked [6edbf4b5](https://stellar.expert/explorer/testnet/tx/6edbf4b518ae5587482215d523722231bf8d258a92af6cfc83a2207740f9dfe6) |
| Ama and Kofi write the same, and Esi another amount, so it waits | All three: "Studio money: Invoice 1042 is waiting. You can stop it until 8:38 AM." | Sealed [1149b16f](https://stellar.expert/explorer/testnet/tx/1149b16f25c0a62864b1d5dfd7a533b8a2d537c56f50e22819d4e1d29bc3db17), [8ecb2c15](https://stellar.expert/explorer/testnet/tx/8ecb2c153dab37fc37c30e04c8be9dac6c39ec3ef6702638c1fc28604093a1ef), [065a5534](https://stellar.expert/explorer/testnet/tx/065a553409b348e56db9377d7d99541b9329d3416ab82ead9d2667dcd35e6d8d), waiting [20048c49](https://stellar.expert/explorer/testnet/tx/20048c49a7249e8aada7d2b88e5886f44b71d82433acb0911b424c14efa2ccce) |
| Esi stops it | Nothing more | Stopped [72565e48](https://stellar.expert/explorer/testnet/tx/72565e4847a16e3be4e628e386dd24398aaf8ad36f070095d9f4e9ce136d5746) |
| Kofi turns reminders off, and Ama asks about "December rent" | Esi's: "Studio money: December rent. Answer before 8:40 AM." Kofi's: nothing | Asked [e05dd0f3](https://stellar.expert/explorer/testnet/tx/e05dd0f3490d35c0a31bb6104af6ad939cd92be8d1e6017b42cb8c606910e38d) |

The reminder an hour before the opening wasn't part of this run. The backend's tests cover it. Nobody clicked on a notification either, because a script can't.

## Run 9: two fire drills

A [fire drill](architecture.md#fire-drills) is a request like any other, so the contract doesn't know that it is one. In the first, [`scripts/app-drill.ts`](../scripts/app-drill.ts) uses the real app: Ama checks her practice bill, Kofi doesn't, and Esi never answers. In the second everyone answers correctly, and Esi signs with both keys. That one ran from a changed copy of the script, which isn't in this repository.

| Vault | What they signed | Result | Transactions |
|---|---|---|---|
| [`CBWFLKK3SDPY4FVI3VIXOYC5AZEAHKTJ3QMG7JTSKXLZSXMEJT4RWS7Z`](https://stellar.expert/explorer/testnet/contract/CBWFLKK3SDPY4FVI3VIXOYC5AZEAHKTJ3QMG7JTSKXLZSXMEJT4RWS7Z) | Ama, about a false bill: it's false. Kofi, about another false bill: it's real. Esi: nothing | **"1 of 3 passed", and nothing paid.** The vault still has its 1,000 XLM | Asked [14fae6b2](https://stellar.expert/explorer/testnet/tx/14fae6b245f2a42236d33e5f89ddafafd0392a818f7bf231c3ea92cc170e54d9), sealed [ed2b35c9](https://stellar.expert/explorer/testnet/tx/ed2b35c92f335eaa2348b5631aa5414c78c33f6a5d75edcd44ab8ce87a40daeb), [f5c4ee64](https://stellar.expert/explorer/testnet/tx/f5c4ee64fc62514eac2619adad5f6837794f3642d9136084286ca6b8d2e9dca4), opened [28325839](https://stellar.expert/explorer/testnet/tx/283258394d0130f5f4967588b1f60c7d8083dc1614fcef7d728a828c87276709) |
| [`CC24CJ4HTHURZYNYVAS3CMAJMACH6SOE5B75MSCNJJ2EYOSPVI6LTAGX`](https://stellar.expert/explorer/testnet/contract/CC24CJ4HTHURZYNYVAS3CMAJMACH6SOE5B75MSCNJJ2EYOSPVI6LTAGX) | All three, about real bills: they're real | **"Everyone passed", and nothing paid,** because the three right answers name three different amounts. This vault still has its 1,000 XLM too | Asked [7b58b2db](https://stellar.expert/explorer/testnet/tx/7b58b2db4a9cc974e497be1770af2bc9e225e5659a554d8df779a61e5a46b377), sealed [0f37334b](https://stellar.expert/explorer/testnet/tx/0f37334bc042e201e67354f20a0ca36dc6130d03dfd5ab6704f6d206d92630ab) (Ama), [029a7073](https://stellar.expert/explorer/testnet/tx/029a707351f826e2e3687374bb735838bcc76dcc4b56f22564276d77f897551b) (Kofi), [ae761258](https://stellar.expert/explorer/testnet/tx/ae7612587fbf5a2d66f738dc820fdc72af12a7f5575216fd89f9bdc18b79cafe) (Esi), opened [373ac74f](https://stellar.expert/explorer/testnet/tx/373ac74fa8b98743fdb54a0673a3db13611268a522a095d6357f94c880dc4cc4) |

After the first drill, someone who isn't a signer downloaded the records. They say who was right, who was wrong and who didn't sign, and link to all four transactions.

## Run 10: the hosted app

The same as run 4, but on the app that anyone can open: https://lionmouth.vercel.app, with its backend on Render and its database at Turso. The script then talks to those instead of starting a backend of its own.

**Vault:** [`CCVGIX73UG2O2J7CUC2P3CLM544DFRQ3IMVMHLQZKGN3EUNUMGK72YJU`](https://stellar.expert/explorer/testnet/contract/CCVGIX73UG2O2J7CUC2P3CLM544DFRQ3IMVMHLQZKGN3EUNUMGK72YJU). The app shows it as [an example](https://lionmouth.vercel.app/v/CCVGIX73UG2O2J7CUC2P3CLM544DFRQ3IMVMHLQZKGN3EUNUMGK72YJU).

| Request | What they wrote | Result | Transactions |
|---|---|---|---|
| Invoice 1042 | All three the same | **Paid at once** | Asked [51b54e9d](https://stellar.expert/explorer/testnet/tx/51b54e9d23e83ca68883df334cc77e68114654b9a610f6c17617966670d69c96), sealed [393d3cff](https://stellar.expert/explorer/testnet/tx/393d3cff7eb8b5d5747655d03a237e339d2590b2cb10b473bec11e8dfa00165c) [b6573166](https://stellar.expert/explorer/testnet/tx/b6573166cefebf97b89237d2766ebf524aaaba6f701c4526b56ffba7f3c89fc7) [1dc70d32](https://stellar.expert/explorer/testnet/tx/1dc70d3228e3c9f3c4929342679d63334a64de77ca0c2aff26332c957ae7274a), paid [be06d06a](https://stellar.expert/explorer/testnet/tx/be06d06a8fd61056d8b2ee80b1614c4dca02536ee7fea33d28ffbfdc25d53c14) |
| December rent | Esi differs | Waited, nobody stopped it, **paid** | Asked [5e09dcf4](https://stellar.expert/explorer/testnet/tx/5e09dcf43664e71aab5dd5e2430dbd3f10bd47d6f901a02d42ddb65f54467690), sealed [820922cb](https://stellar.expert/explorer/testnet/tx/820922cb75481813a04f19a221dfeb5f424abf871b61817d66a8ff1a8dd33fef) [a44da9f9](https://stellar.expert/explorer/testnet/tx/a44da9f9b701f2be1a442527daf5d7a81693e59a434427c419afa7ad3208f416) [d019e210](https://stellar.expert/explorer/testnet/tx/d019e2108c94456007e660e30348b5c79849148b70ebb4d8564ada7f4a880377), waiting [9429e476](https://stellar.expert/explorer/testnet/tx/9429e47620fc38ab83733ad814153ff89e01776e25a4622266fd301936d27b20), paid [18775a67](https://stellar.expert/explorer/testnet/tx/18775a67c74dbc0e3cb00d4b05166f513feeed03fc3ca2c66c0f3a0090884442) |
| New printer | Esi differs | Waited, Esi stopped it, **nothing paid** | Asked [80f37f40](https://stellar.expert/explorer/testnet/tx/80f37f4013b50b66e403e46ec2212a0556ace6dec45c3ca8e1a54cc0f66039a1), sealed [48906fa0](https://stellar.expert/explorer/testnet/tx/48906fa0435077806e8a4f57e5fe45e6cb60a4052e57c8e8cfc7dbba0345c872) [4e806461](https://stellar.expert/explorer/testnet/tx/4e806461a8a7dc469fed8617c203e6679ce59f29b20b7f6b7cb683628f145d1c) [403bc2f1](https://stellar.expert/explorer/testnet/tx/403bc2f1cd8849b4da15d8d15957c7ff7eade07a6c6b9ba3f520d4f04cf37559), waiting [c89b5a13](https://stellar.expert/explorer/testnet/tx/c89b5a1349e59e227bc4f689d7a83bbec0072b6aa3e70b0ac8b750da6aac4087), stopped [96153aa0](https://stellar.expert/explorer/testnet/tx/96153aa0280b660f5ebdc5a67e9b0be96709b152a182084076ebb9689b1f1789) |
| The fee for January | All three the same | **Called at once** | Asked [1a8dfc7d](https://stellar.expert/explorer/testnet/tx/1a8dfc7d18c3fb13085a5da0b38409664e4e0fa6a263c201872f0a28c8533d61), sealed [a51722b0](https://stellar.expert/explorer/testnet/tx/a51722b05c21f6dedfd536778b0926fc0d249b7889925f59e01d015b5f649921) [0046a1d9](https://stellar.expert/explorer/testnet/tx/0046a1d9cb03fe876f628e9ca1564efc5f52091ee404362950a3a18381ffa832) [32ad196b](https://stellar.expert/explorer/testnet/tx/32ad196be18e7c96d59c3a7961318aeeafe7d7955e2d9345f5c5edacad82597b), called [d51d6d84](https://stellar.expert/explorer/testnet/tx/d51d6d841705c4b3e9f8c217722769de311981e990b1de85a6d11bfa6137b15c) |
| Put savings to work | All three the same | **Called at once** | Asked [51fc202c](https://stellar.expert/explorer/testnet/tx/51fc202cf6c088fc517edbb0583dc0063d8a2fe448709039e1006d717573fa72), sealed [b35a9b26](https://stellar.expert/explorer/testnet/tx/b35a9b260459fedd7bf55b167fa9854fca806125831fe2f9c7df83a1e7236ce9) [42d3b037](https://stellar.expert/explorer/testnet/tx/42d3b0376d7e775797d887518220f1c43d63332c72182591058ca1eade2d6e79) [8be09094](https://stellar.expert/explorer/testnet/tx/8be09094c6102cde1e901bf7bd25924409b8eb59044fd8631c14627a994d43c5), called [469806b0](https://stellar.expert/explorer/testnet/tx/469806b06877762ca352b78cb22d96f27aad1711f2e5befbf75616bbf88d2145) |

The vault ended with exactly 250 XLM, and none of the three browsers showed an error. The run took five and a half minutes.

## What it cost

Network fees in XLM, read from the transactions of runs 1 and 2. Most of a fee is the price of storage. That price changes with how full the network is, and mainnet keeps data for longer. So we also worked out what the same calls would cost on mainnet, from its own prices on 24 December 2026. We haven't run them there.

| Call | Testnet, measured | Mainnet, calculated |
|---|---|---|
| Upload the code, once for everyone | 3.55 | about 60. Mainnet's own simulation asks to set 70 aside |
| Create a vault | 0.02 | about 0.25 |
| Ask | under 0.01 | about 0.06 |
| Seal an answer | under 0.01 | under 0.01 |
| Seal an answer with a quantum-safe key | 0.01 | 0.01 |
| Open three answers and pay | 0.01 | about 0.15 |
| Open three answers and call the pool | 0.02 (`set_fee`) and 0.03 (`deposit`) | about 0.26 and 0.55 |
| Stop what waits | under 0.01 | 0.01 |
| **One payment with three signers** | **0.02** | **about 0.22** |

## What was simulated

One script plays all three signers. In runs 1 to 3 and 6 it makes their keys and signs with Stellar's own library, and makes the quantum-safe ones from their signatures, as the app does. In runs 4, 7, 8, 9 and 10 the app's test wallets sign. In run 5 the backend does, with keys it keeps in memory. No wallet extension has been tested yet.
