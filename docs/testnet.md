# Testnet evidence

Nine runs on Stellar's public test network, on 24 and 25 December 2026 and all with the same code. You can repeat them with the commands in the [README](../README.md#runs-on-testnet), and the fifth by opening `/thief` in the app. They create new accounts and a new vault each time.

The hash of the vault's code is `c21be70aa8ae11ccbdad99a472f9c33a6e9e9ea71dbea80b57dc9a36c1096cac`. It was uploaded in [c86647ca](https://stellar.expert/explorer/testnet/tx/c86647cab048955e3ed9f21f5ce83c703277ed549ba8cd2375a97605413bc108), and [c8dcdafb](https://stellar.expert/explorer/testnet/tx/c8dcdafb990dd99f513690469493626da7a001bb060496ab33561605662bc686) paid to keep it on testnet until about 22 June 2027.

The signers are Ama, Kofi and Esi, and two of the three must match. The answers were always unlocked using only public information: what the vault stores, and the key drand published at the opening time.

## Run 1: a payment, a fooled signer, a hidden answer and a thief

[`scripts/first-payment.ts`](../scripts/first-payment.ts) talks to the vault directly, without the backend.

**Vault:** [`CBWT6TKIHQL6LZRHHIVOPLR3YGR4EFDVXUMOXI4BT7YIBBG44R2NYSMT`](https://stellar.expert/explorer/testnet/contract/CBWT6TKIHQL6LZRHHIVOPLR3YGR4EFDVXUMOXI4BT7YIBBG44R2NYSMT), created in [66438b4d](https://stellar.expert/explorer/testnet/tx/66438b4dd980c5c057ac7caef463b57a106c73ed2634a35525694fd209f40c89) and given 6,000 XLM of free test money in [ccf376d5](https://stellar.expert/explorer/testnet/tx/ccf376d5e1166ee4241accce593f9d2409e597582e81d58225f331e8e4e19882).

**Question 1, "Invoice 1042". Everyone read the real invoice.**

| Step | Result | Transaction |
|---|---|---|
| Ama asks | Done | [e42c8977](https://stellar.expert/explorer/testnet/tx/e42c8977f327333e453b72dcee92800c91e4d2c1d54b99371a8452881e93935f) |
| All three seal "pay Acme 5,000 XLM" | Done | [9cb7494f](https://stellar.expert/explorer/testnet/tx/9cb7494f545d7f57d5b5fce901fb478730115baa6b62b041d7f4fb17054f3539) (Ama), [f194282e](https://stellar.expert/explorer/testnet/tx/f194282e757f0a75c9bfb56431bd778a5a53c0b2326ff549125ca10a9eeb0aca) (Kofi), [b6e42ca2](https://stellar.expert/explorer/testnet/tx/b6e42ca21f8ec7b97dcacc7f37e6a4f68952504aa5f9bbe2534ea725ff547e4a) (Esi) |
| A stranger hands in the signature on Ama's answer as her answer to question 2 | **Refused:** Ama's wallet didn't approve that | [9d7ccc90](https://stellar.expert/explorer/testnet/tx/9d7ccc9021524f9329996ea7cedfa21d8f791923579fe2b422e695a2db96eb7b) |
| Open it before its time | Refused: it isn't time yet | Refused in the test run, so never sent |
| Open it with Ama's amount changed | Refused: that isn't the answer she sealed | Refused in the test run, so never sent |
| Open it at once, but leave Esi's answer out | Refused: for the first ten minutes all answers are needed | Refused in the test run, so never sent |
| Open it properly | **Acme is paid 5,000 XLM** | [2970b81f](https://stellar.expert/explorer/testnet/tx/2970b81f9e9e9ec13d52d82059535b803ade56a3e589eb11731e7aee658b540b) |
| Someone else opens it at the same moment, to pay twice | **Failed:** already decided | [665ef7d5](https://stellar.expert/explorer/testnet/tx/665ef7d52d11e83fec783f5abda07b80cbf9e8169fc99240c5a2077b02fdcd99) |

**Question 2, "December rent". Ama was fooled by a fake message, and says Acme. Kofi says Osu Landlord.**

| Step | Result | Transaction |
|---|---|---|
| Kofi asks | Done | [afa70756](https://stellar.expert/explorer/testnet/tx/afa70756d620abd5e45bdfc0f1e1c88dfed7a94cb813cd8134a0d50570b6cc41) |
| Ama and Kofi seal different answers | Done | [b2b63e15](https://stellar.expert/explorer/testnet/tx/b2b63e15ae6b4c3796f9a35241db0b245ce6125c94361fed322c78fef71b034d) (Kofi), [df9cc103](https://stellar.expert/explorer/testnet/tx/df9cc103f23fa2b03ee9147fc5664070131305ba96681ed1f84611c4671c9214) (Ama) |
| Open it | **No match, nothing paid** | [0df7e2c1](https://stellar.expert/explorer/testnet/tx/0df7e2c12923231dc22837252e4ce645af3710fe12e30d692ba855a8c1d9ec22) |

**Question 3, "Studio repairs". Kofi agrees with Ama, but hides it: the locked copy of his answer is noise.** If the team gave up and asked again, he could show it later and have Acme paid twice.

| Step | Result | Transaction |
|---|---|---|
| Ama asks | Done | [b7cce86d](https://stellar.expert/explorer/testnet/tx/b7cce86d4d5ee179f88239904efbd8c886ab7b158f0f12e5d3c1a9d04b398bf2) |
| Kofi and Ama seal "pay Acme 300 XLM" | Done | [f6600d46](https://stellar.expert/explorer/testnet/tx/f6600d46d0d731086cdb1ff9ba6fb0a7c4b8e73009faddf8974978e947b01223) (Kofi), [1753847c](https://stellar.expert/explorer/testnet/tx/1753847cbe756aeb681c968ad81489a85a8209ef8e5392830e086e819c13b485) (Ama) |
| Decide without Kofi's answer | Refused: it could still change the result | Refused in the test run, so never sent |
| Stop it within ten minutes | Refused: the answers still have time to open | Refused in the test run, so never sent |
| Esi stops it after ten minutes | Done | [04cc26dc](https://stellar.expert/explorer/testnet/tx/04cc26dc05fb71427414dbc69f0db480f8c6debf1e8c5fedd870decbba62cf62) |
| Kofi opens it after all, with every answer | **Refused:** already decided | Refused in the test run, so never sent |

**Question 4, "Studio lights". Ama and Kofi agree, and Esi hasn't heard of it.**

| Step | Result | Transaction |
|---|---|---|
| Kofi asks | Done | [5b928ed2](https://stellar.expert/explorer/testnet/tx/5b928ed21bfc76c6391605e483a139433df6652c176bfa6f6dc109fb5419ea91) |
| Ama and Kofi seal "pay Acme 200 XLM" | Done | [bf1ff07f](https://stellar.expert/explorer/testnet/tx/bf1ff07fd6268db7b2713412bfa0ed1292cc9e468a159b5be1ca102b2c08dcfd) (Ama), [9c629ca4](https://stellar.expert/explorer/testnet/tx/9c629ca4c7e35b19c723fce28c1b219072676aa5011d728faed9543f13a23d68) (Kofi) |
| Open it | Two match, but not everyone agreed, so **it waits** | [cb2f0f57](https://stellar.expert/explorer/testnet/tx/cb2f0f570e354e02b15734413609409699b9ef4b67f77f614ce4dfaf0de0010d) |
| Pay it before the wait is over | Refused: any signer can still stop it | Refused in the test run, so never sent |
| Esi stops it | **Nothing paid** | [81bc51f9](https://stellar.expert/explorer/testnet/tx/81bc51f924cf919a683b194df1d4947e8e09908880b00c4b7097aff609441843) |

The vault ended with exactly 1,000 XLM.

## Run 2: the signers run a contract

[`scripts/first-call.ts`](../scripts/first-call.ts) also talks to the vault directly. The contract is [`contracts/example-pool`](../contracts/example-pool), a small lending pool in which every caller has a pool of its own. **Esi answers with a quantum-safe key**, and the vault checks her ML-DSA-65 signatures itself.

**Vault:** [`CCOIIYJZ4XM3XT47WFIFEH5YPGXCZQ5Z4NMZ47UVVNJX2AQEFXWBQDR5`](https://stellar.expert/explorer/testnet/contract/CCOIIYJZ4XM3XT47WFIFEH5YPGXCZQ5Z4NMZ47UVVNJX2AQEFXWBQDR5), created in [a9debcfe](https://stellar.expert/explorer/testnet/tx/a9debcfe166cecebeb0d8f638a568f8d8cbc41af8a91a7f87f4f60998a5bc6f4) and given 1,000 XLM in [1eaa1441](https://stellar.expert/explorer/testnet/tx/1eaa144136501f053bbb9188686ef251277fdd6293e564fe2fb3639fcb7a177a).

**Pool:** [`CBTSFDBXP7YWADLTIF5UP5XETEZVWS5KP7XTDUNNSEBUQ4EXYVT43DVM`](https://stellar.expert/explorer/testnet/contract/CBTSFDBXP7YWADLTIF5UP5XETEZVWS5KP7XTDUNNSEBUQ4EXYVT43DVM), created in [b3c480eb](https://stellar.expert/explorer/testnet/tx/b3c480ebae6174d6dfadada9f185331db250b3e555583f020aec53e64478f4d5).

The wallets sign the whole call in words. This is one of the sentences:

> Put some money to work: on Pool, call deposit with owner CCOIIYJZ4XM3XT47WFIFEH5YPGXCZQ5Z4NMZ47UVVNJX2AQEFXWBQDR5, token CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC, amount 4,000,000,000. Money out: 400 XLM to Pool. Signer Ama, question 3, vault CCOIIYJZ4XM3XT47WFIFEH5YPGXCZQ5Z4NMZ47UVVNJX2AQEFXWBQDR5, code cba2ec2ffc250345c3b4d2939be833dc

| Request | What the signers wrote | Result | Transactions |
|---|---|---|---|
| Lower the fee | All three: `set_fee`, bps 200 | **Called at once.** The pool's fee is 200 | Asked [be91c908](https://stellar.expert/explorer/testnet/tx/be91c9084327f1f8b607fc63fbdee51608a0ba21946c8155d79305bef38d9461), sealed [4f7fdadf](https://stellar.expert/explorer/testnet/tx/4f7fdadfa6b28361eaf12dedcd82a12489013714cc787d9d879284c76cd3a7c1) (Kofi), [872513f1](https://stellar.expert/explorer/testnet/tx/872513f1022e654d6770a57cc14bdb7dab5c7efcbad37554b22697ddf7c923c2) (Ama), [4589b1dd](https://stellar.expert/explorer/testnet/tx/4589b1dd26151e53ba283beebfc9563ad836d2bfe1770673a4d84c14d7b559e8) (Esi), called [14995bf7](https://stellar.expert/explorer/testnet/tx/14995bf7dc127192f6909f9734c0932c78579fcd6b8b810b9d62a0ab4ca876b1) |
| The fee for January | Kofi: `set_fee`, bps 100. Ama was fooled: bps 1,000 | **No match, nothing called.** The fee is still 200 | Asked [44fe498b](https://stellar.expert/explorer/testnet/tx/44fe498b623321eff2d9b434fcd78c2439b5f77f35f0fc7d246a78876bb96ac5), sealed [6b49fa06](https://stellar.expert/explorer/testnet/tx/6b49fa06410f39c6142f516b4ecc1ccb828fb216b8d163a706e66a71a5b655e1) (Kofi), [1c80487f](https://stellar.expert/explorer/testnet/tx/1c80487fb4dea418465afa873f66834ba4b3bf67dd0e015198e1b9a971c7008e) (Ama), opened [653c9a8a](https://stellar.expert/explorer/testnet/tx/653c9a8a6855b5d277b3e0f1788518094a1076bf6c8766cc5bff796b957552ed) |
| Put some money to work | All three: `deposit`, 400 XLM, and that 400 XLM may leave the vault | **Called at once.** The pool has 400 XLM of the vault, which has 600 left | Asked [0d9667e4](https://stellar.expert/explorer/testnet/tx/0d9667e46ca74b1242016df64434aa1132c6bc4f41c0eb15af1eef4ae8e9d455), sealed [b6f4bdab](https://stellar.expert/explorer/testnet/tx/b6f4bdab8783a618f2adba30d968080f8515f2dfede382f01dc49a7126d00a80) (Esi), [2abc3433](https://stellar.expert/explorer/testnet/tx/2abc3433e42a9503e3114d263ab9b831d1179cb196276b17bf181a0dd8a50344) (Kofi), [49987ab1](https://stellar.expert/explorer/testnet/tx/49987ab1e1ed43b087e80fa3672e40f35b4015bbc4f559142fe99a66812b8604) (Ama), called [8922cb61](https://stellar.expert/explorer/testnet/tx/8922cb613a0c9b52650f53d6bb1b49a7e4ecf2a5212e3a394b7e0e34d947f1ff) |
| Put a little more to work | All three: `deposit`, 500 XLM, but that only 5 XLM may leave | **Refused.** The call would take more than they named. The vault still has 600 XLM | Asked [240d20eb](https://stellar.expert/explorer/testnet/tx/240d20eb4b860ca2be0c257e387bf4c2291add564dfacdd013ed6e3247950835), sealed [b35dff75](https://stellar.expert/explorer/testnet/tx/b35dff75aca2215efcf0ecac906ee79424d704ea939959e3a3c85dbe5ed93a71) (Esi), [ccbe1db4](https://stellar.expert/explorer/testnet/tx/ccbe1db4b13259ac6208a4684879d93fb4a70d50655afe79026900cad9bdd7ad) (Kofi), [da5336d7](https://stellar.expert/explorer/testnet/tx/da5336d7a82fac911ef1aa2dcaed5ea87f375192308fb1586b14c1c773df42ad) (Ama). Refused in the test run, so never sent |

## Run 3: the backend, killed halfway

[`scripts/backend-payment.ts`](../scripts/backend-payment.ts) starts the real backend and uses it over HTTP, as the app does. The signers only sign. The backend sends everything and pays the fees. Esi has a quantum-safe key here as well, and what isn't unanimous waits for a minute.

**Vault:** [`CA3EJ5AVH57EEJMVWBTXXQVWOHKGTUFVOFZR635PNZWG4QMVQCTRVHAV`](https://stellar.expert/explorer/testnet/contract/CA3EJ5AVH57EEJMVWBTXXQVWOHKGTUFVOFZR635PNZWG4QMVQCTRVHAV). Each signer signed its terms before the backend created it. The backend also refused to let two people take one seat, to create the vault before everyone had joined, and to create it for anyone but its owner. When its owner asked for it twice at the same moment, there was still one vault.

| Step | Result | Transaction |
|---|---|---|
| Someone who isn't a signer adds 1,000 XLM | It costs them exactly 1,000 XLM | [c015a476](https://stellar.expert/explorer/testnet/tx/c015a476c4b15f9a1867c22b3e99b1cb28da34dfd5b246941bb415503b19750d) |
| Ama asks about "Invoice 1042" | Done | [b197f184](https://stellar.expert/explorer/testnet/tx/b197f1841b55e46ea17d659a7f44d32ad5c0a815e24206ca5142d6a578c09a95) |
| Kofi signs an answer in Esi's name | Refused | Never sent |
| All three seal "pay Acme 250 XLM" at the same moment | Done | [0d7dc583](https://stellar.expert/explorer/testnet/tx/0d7dc58390effbccb2964173f6dab63c78c26e454b5f9b0210ffa8fec7e6f563), [224f9258](https://stellar.expert/explorer/testnet/tx/224f92584cda1cca387581bc7239335c402bf197a7b43f85d8d1b2b0ede0fe47), [b2a7f6b2](https://stellar.expert/explorer/testnet/tx/b2a7f6b245f86b8723fd34453e534120e4fbf0d86fb45973a15754331fbaa859) |
| The app sends Ama's answer again, as if it never heard back | Counts as a success, and nothing is sent | None |
| Ama asks the backend to pay for an unrelated payment | Refused | Never sent |
| Someone tries to replace Esi's sealed answer | Refused | Never sent |
| The backend is killed without warning, and started again after the opening time | It opens the question by itself: **Acme is paid 250 XLM, once** | [00ddb81f](https://stellar.expert/explorer/testnet/tx/00ddb81f1ed36af876d730101359a50e55142d5955990508671c8dbfa6253b00) |
| All three write the same call for "The fee for January" | **The vault calls the pool at once**, and its fee is 200 | [fb6b12df](https://stellar.expert/explorer/testnet/tx/fb6b12dfc4ccf49cdc2f115d13bc40e9d6f567d208a142cb4d4e6b4474890394) |
| Esi hides her answer to "Studio repairs", though the other two agree | After ten minutes the payment starts to wait, and then **Acme is paid 50 XLM, once** | Waiting [b140d447](https://stellar.expert/explorer/testnet/tx/b140d44715aa77a976d5e7b9a23403b903acd4229c0281ee21e93dc005a83249), paid [2b2ed44a](https://stellar.expert/explorer/testnet/tx/2b2ed44a4fc696db1cbd20ed990234ca1088c28ac91301ca1be638f4cc3b37ec) |
| Esi hides her answer to "New chairs", and the other two disagree | It can't be decided, so Kofi gives up on it after ten minutes | [f58a1201](https://stellar.expert/explorer/testnet/tx/f58a12012f5b1ddfdd99a46517400ba95dd9ec88eeb788c7161e2fea9b36a3a6) |
| Esi disagrees about "December rent", and nobody stops it | It waits a minute, and then **Acme is paid 100 XLM, once** | Waiting [a7007b83](https://stellar.expert/explorer/testnet/tx/a7007b8332d2fc356f76585a79917d89a81747cf455c1db4517fb564808e2af8), paid [1e907c2a](https://stellar.expert/explorer/testnet/tx/1e907c2abb2f65e8d9e158bc6eed0f226088ea12ab4845d4f37f07a33ee1bc7d) |
| Esi never answers "New printer", and disagrees about "Drawing tablet" | Both wait, and she stops both: **nothing paid** | [2b89e0ea](https://stellar.expert/explorer/testnet/tx/2b89e0ea005423e57fdef70c7e0ce7feda66e790a06045c8035fa2b9a47fadbf), [d01dba3d](https://stellar.expert/explorer/testnet/tx/d01dba3d85e713f4d87751b542d4789c794382e5d6f18a8be009eee4b76d6d75) |
| Someone shows it a vault that calls XLM "USDC" | Refused, with a warning not to put money in it | [`CDMRYB4U2NBHLWLP7YQYXSG2CUEIICC7QSYSTWXFUPPAHZEWVEX5P3CS`](https://stellar.expert/explorer/testnet/contract/CDMRYB4U2NBHLWLP7YQYXSG2CUEIICC7QSYSTWXFUPPAHZEWVEX5P3CS) |
| The backend's database is deleted | It rebuilds exactly the same history from Stellar | None |

The vault ended with exactly 600 XLM, and the signers' own balances didn't change at all.

## Run 4: three people, three browsers

[`scripts/app-payment.ts`](../scripts/app-payment.ts) uses the real app. Ama writes the terms of a vault with one payee and one contract, and shares the link. All three join, each in a browser of their own with a test wallet that the app makes. Esi's has a quantum-safe key. Ama creates the vault and adds 1,000 XLM. Then they ask for three payments and two calls, and Esi has a fake copy of two of the bills. For the deposit, each of them presses "Try it out" first, and lets the app correct how much money leaves.

**Vault:** [`CC3ALWGP5SXNLUZCQPTUH4WN6DU2ZC4OBAZ54AJIMVJQ2C7PBWIIPIEP`](https://stellar.expert/explorer/testnet/contract/CC3ALWGP5SXNLUZCQPTUH4WN6DU2ZC4OBAZ54AJIMVJQ2C7PBWIIPIEP)

| Request | What they wrote | Result | Transactions |
|---|---|---|---|
| Invoice 1042 | All three: Acme, 250 XLM | **Paid at once** | Asked [dc436688](https://stellar.expert/explorer/testnet/tx/dc43668830960d41d67c9d8f6e5522029b4cbd9a5dd8ceface500ae8d33fc85e), sealed [30aee76e](https://stellar.expert/explorer/testnet/tx/30aee76e8067c3bfcfc30d49e058f5fe34dabe773159470a0e3c86f40080be9d), [3f0532b0](https://stellar.expert/explorer/testnet/tx/3f0532b0c3de2418210efc5ea76f97a17f5eb5777e879b444efc747a76f257bb), [d7a53cac](https://stellar.expert/explorer/testnet/tx/d7a53cac5495f223b7835a2f0ef94f692d6dd17889216517cc62e62317f7addc), paid [dd686b39](https://stellar.expert/explorer/testnet/tx/dd686b390a9ea5e817edc2fc1b32d68cd97ecb479b626a8d8b44e27bb9fa215d) |
| December rent | Ama and Kofi: 100 XLM. Esi: 900 XLM | Waited a minute, nobody stopped it, **paid 100 XLM** | Asked [5092bc7f](https://stellar.expert/explorer/testnet/tx/5092bc7f459df8572297e92d92200787626232ade10e93d025a2bc6cc77149d7), sealed [6987215a](https://stellar.expert/explorer/testnet/tx/6987215adfa119f7534ddb5babbfad24aed1cd2afa80d32a0720d38609f2ed84), [a4271031](https://stellar.expert/explorer/testnet/tx/a42710314e356526c71d280c67dd8600c6ec6e5f4246d6c1d65377abf7b6ca0a), [81764218](https://stellar.expert/explorer/testnet/tx/81764218398dab786c6ce8cb62babb3a64dcc12ab0add1e522bed70b7e6ac89a), waiting [2f802109](https://stellar.expert/explorer/testnet/tx/2f802109899aabc46c023191da3120683d998499570ba9bd28883ab8bdfd0121), paid [b21cd2da](https://stellar.expert/explorer/testnet/tx/b21cd2da8d60f1bb8293ad5f905785769c72973a938cc10b6e1bfe8ab07cb293) |
| New printer | Ama and Kofi: 50 XLM. Esi: 500 XLM | Waited, Esi stopped it, **nothing paid** | Asked [8d86e565](https://stellar.expert/explorer/testnet/tx/8d86e56557790674467bf54abe93206baa4271502ab89ba2d060a1dd516af81e), sealed [63fac931](https://stellar.expert/explorer/testnet/tx/63fac9312a2286f4a3fa7aa19d52ef3ef902f5f525b761cb146f37d13178a361), [7d2ff704](https://stellar.expert/explorer/testnet/tx/7d2ff704cc4884e53afdab9d9aa95e5dbf294c396287d91377648ea1bd66340c), [01ceae80](https://stellar.expert/explorer/testnet/tx/01ceae80608da288bcf2cd0b10feed6a6ac02716023a235bdb6628c297a0895a), waiting [5e98f064](https://stellar.expert/explorer/testnet/tx/5e98f0648e233abb5d98bf9a2ad15b38a1752a9d4e1b17e12243dc72ef0994f5), stopped [6d6f273c](https://stellar.expert/explorer/testnet/tx/6d6f273cd075d31f0a2da13a251f3c91888871d15fa161614d31670a985d395e) |
| The fee for January | All three: `set_fee`, bps 200 | **Called at once** | Asked [806e2756](https://stellar.expert/explorer/testnet/tx/806e2756d2766163e57fda7a5715e0d74c09aac4fc15998a3d10cfeb23a7a7cf), sealed [db82d218](https://stellar.expert/explorer/testnet/tx/db82d218a59aa3e798966eb40a0a334fa4be003d59ad493bed86884bdcf2b3f7), [a1309e02](https://stellar.expert/explorer/testnet/tx/a1309e02c53216c3c09fd8bce749f3b4c545f9285d2c3a29521cc270c7e3330b), [5ae0b3cb](https://stellar.expert/explorer/testnet/tx/5ae0b3cb0dd7b1a0736ad601d5c379d5b5c646c974c70d61367a73b116f086e1), called [a1ba03c4](https://stellar.expert/explorer/testnet/tx/a1ba03c434faafd8a723e075b5dfe87cf21573b3b35ee2202a17184152394799) |
| Put savings to work | All three: `deposit`, 400 XLM | **Called at once** | Asked [b98f54c9](https://stellar.expert/explorer/testnet/tx/b98f54c99a11e63f47282ed03f4bf2893e9e8a4633adfc47215a12c550475dc5), sealed [cafa5a46](https://stellar.expert/explorer/testnet/tx/cafa5a4648f2f17bf80cc42121cc4a2d8844804a379cae000172a8fe26836477), [bdf5e07d](https://stellar.expert/explorer/testnet/tx/bdf5e07d219c026eb9590aaa5bbf920e1a9c3a4cb46acac372949cf7962e2588), [13eb47f7](https://stellar.expert/explorer/testnet/tx/13eb47f749e1c6ccc756179791cb5d511452f742d9c3e83a9d3ad9a677958284), called [af66c68d](https://stellar.expert/explorer/testnet/tx/af66c68da2b7a3d0dcbd3f1816a6a6cf9bb926eddd1ef17c2008f9bae73af0c6) |

The vault ended with exactly 250 XLM. Each browser compared its page with the vault itself and found no difference, and none of them showed an error.

## Run 5: the thief demo

A script attacked one vault of the [thief demo](architecture.md#the-thief-demo) in all the ways the page offers, through the same requests the page makes. The backend plays Ama, Kofi and Esi.

**Vault:** [`CDMJFCE3B5ZDL4RME3G3PL74VVKNU4XD5FG76G6XTH3MQMQYKVSAUTXA`](https://stellar.expert/explorer/testnet/contract/CDMJFCE3B5ZDL4RME3G3PL74VVKNU4XD5FG76G6XTH3MQMQYKVSAUTXA), and the thief's wallet: [`GC5C325R7VOSI2GZXB7UGWBSGTWMXPP44Q7LLXTQ5QIJFP3DFVNMOGII`](https://stellar.expert/explorer/testnet/account/GC5C325R7VOSI2GZXB7UGWBSGTWMXPP44Q7LLXTQ5QIJFP3DFVNMOGII)

| Attack | What they wrote | Result | Transactions |
|---|---|---|---|
| A false bill to Kofi | Kofi: 400 XLM to the thief. Ama and Esi: 10 XLM to Acme | Kofi stands out. It waited a minute, and **Acme got its 10 XLM** | Asked [8d466dd0](https://stellar.expert/explorer/testnet/tx/8d466dd08cade1bad9d6f4e564530b76de5a3ba5ff9e2c9eee9e5d37b15c78cc), sealed [b3e882ed](https://stellar.expert/explorer/testnet/tx/b3e882ed487e0e91ff32ed306216047c2505b051f82c6e28911c3506b904385e), [265b2251](https://stellar.expert/explorer/testnet/tx/265b22515a49f03bd3c883acb98e09f60b63086d428d8ee182aec2e3495a7a64), [554bdffa](https://stellar.expert/explorer/testnet/tx/554bdffa69dd405edd6325eb210b952d869fe2b6e4594320aa019fb0ace8d9cb), waiting [1606355a](https://stellar.expert/explorer/testnet/tx/1606355abe6875badf5ceb21ee53a163c3e3d295ea006f0b095a7f9125c894fc), called [09cb996d](https://stellar.expert/explorer/testnet/tx/09cb996d5a82fc8d3261d2a5ebcb9b5b048b6aa4c6acf2c1dada470060e4b996) |
| Esi's stolen key | The thief as Esi: 400 XLM to the thief. Ama and Kofi: nothing | **No match, nothing moved.** The second answer, signed as Ama with the same key, was refused: "The signature isn't this signer's." | Asked [b1a74f5f](https://stellar.expert/explorer/testnet/tx/b1a74f5f6a0e5ec6e761f2aad7242b1984f4b49631ac39166a8b52f7ffb747f5), sealed [960f1704](https://stellar.expert/explorer/testnet/tx/960f170483398ae3fe4837721005c29b8f776b721be3d9c19972957e65f31c03), opened [dec92905](https://stellar.expert/explorer/testnet/tx/dec92905fe9d0ac5c77c9639197bfae8300a46a60aa774f9dee4b0dcaaf8b643) |
| A hidden zero | All three: deposit 300 XLM, and 30 may leave | **Refused** each time it was tried: "It asks for money or an approval that the answers don't name." | Asked [7f72b95e](https://stellar.expert/explorer/testnet/tx/7f72b95eb23d3d204bb25958b91ad76f0ea1e81b3cc2e3c921aca63232dab038), sealed [cf99975f](https://stellar.expert/explorer/testnet/tx/cf99975fa71cb7198422d22f55ec0c37e5b3d788e524d3c7d2fa4765c6e203bf), [afc74ed2](https://stellar.expert/explorer/testnet/tx/afc74ed2a7677f01f8842f02cbe5edb3cdab15624bce284083c6731c6a75c2f5), [f1ac6bac](https://stellar.expert/explorer/testnet/tx/f1ac6baca8c11426584e7f12b32d60cbc34630ce519e8f93c855021dea087630) |
| A false bill to Ama and Esi | Ama and Esi: 400 XLM to the thief. Kofi: 10 XLM to Acme | It waited, and **Kofi stopped it** | Asked [8799489b](https://stellar.expert/explorer/testnet/tx/8799489b43b63091bf1f551c57f24343f1ce94c984836bbeb00bfa74034ede5a), sealed [0ef3e362](https://stellar.expert/explorer/testnet/tx/0ef3e36294d9a35b5150789b7e9123c1ae18676c5c8ed9e46e4200c97e4c8701), [24cb70dc](https://stellar.expert/explorer/testnet/tx/24cb70dcafa6e14519c9584ffefba011d6354c06ac45d70e78d8a78c120ad85a), [f5c1a4fa](https://stellar.expert/explorer/testnet/tx/f5c1a4fab0339c93898d18375a9ecda7895a6707b51818ee1f736badd6eba2dd), waiting [4ac726a9](https://stellar.expert/explorer/testnet/tx/4ac726a9aa341f6cca274fe99a806a9a31ba4ddad7bc338143fb2054405d1ff4), stopped [8a318239](https://stellar.expert/explorer/testnet/tx/8a31823946a0d07c5f788a549b6121e4b6f80faf13a7f783710bc68b97f0b0d2) |
| A false bill to all three | All three: 400 XLM to the thief | **The thief got 400 XLM**, as no multisig can stop signers who all want the same | Asked [17ef4dd9](https://stellar.expert/explorer/testnet/tx/17ef4dd9e0df9954dc0512f1e4d11cb8ba838626cd3f73898a628db0b72ca097), sealed [556763d6](https://stellar.expert/explorer/testnet/tx/556763d65ea4f7b7a770959cb213c00f119cc5d67f5de83e5d68681f73a705da), [5dd2f3ae](https://stellar.expert/explorer/testnet/tx/5dd2f3aecbb5f8bcd5d3658e0f55fd5970e62e262aa584f36c3a196af63966ca), [e4cb8442](https://stellar.expert/explorer/testnet/tx/e4cb8442c00703e9d28667bb9dc7dae34f8156fd5d42d04df09a37ad1fb01dd8), called [5399b4e6](https://stellar.expert/explorer/testnet/tx/5399b4e6b9300e500f46fb8efb2c3708077777a109e2848a65f1f82ee24b27ac) |

What Stellar refuses in a test run is never sent, so those two attempts have no transaction. While the answers were locked, the page also asked drand for the key from the visitor's browser. The reply was "425 Requested future beacon".

## Run 6: a false signer, and changing who gets paid

[`scripts/first-change.ts`](../scripts/first-change.ts) talks to the vault directly. A thief has Esi's key. Ama and Kofi want to pay someone new, and to give Esi's place to Yaw. This vault makes a change after a minute.

**Vault:** [`CCMCADECDJR6E3GD22AYHKUBDYQIXIOZONGSAKR7YHJWWLSF55DG35VV`](https://stellar.expert/explorer/testnet/contract/CCMCADECDJR6E3GD22AYHKUBDYQIXIOZONGSAKR7YHJWWLSF55DG35VV), created in [a7938a13](https://stellar.expert/explorer/testnet/tx/a7938a1306bc71a54a0c1be35c3340b972632798762c7a75603a1ac892ffd0f9) and given 1,000 XLM in [f47e5337](https://stellar.expert/explorer/testnet/tx/f47e53375919bf94fc8b28fb0ec95271e58371e4f7e67acf882fd6be37221ae4). At first it could only pay Acme.

| Step | Result | Transaction |
|---|---|---|
| Ama asks "Add Kwik Print" and Kofi asks "Replace Esi" | Neither request says an address | [052b7fef](https://stellar.expert/explorer/testnet/tx/052b7fef51c4f118ad0ed40b163a7b7a982aac915f824230261bcc0821bfea2e), [3bfd2ff6](https://stellar.expert/explorer/testnet/tx/3bfd2ff635bbcdabff01a159609e81fb6fe0e4719e98cdf16d7a8612b3b2a05b) |
| All three seal the same address for Kwik Print | Done | [ea624a4c](https://stellar.expert/explorer/testnet/tx/ea624a4ccb7e4229798d31249181a7f7068ed67f669cc2bfda732580c6dc0a07) (Ama), [ccb6c8c6](https://stellar.expert/explorer/testnet/tx/ccb6c8c6c35d05e8395fe5b0a2b1f57d61ae3921923bace81c2dc22ea9b3fe06) (Kofi), [088a3f4e](https://stellar.expert/explorer/testnet/tx/088a3f4e775731396adadd666f921c488eb26a6dbd0f52559c4d8902fd438cfd) (Esi) |
| Ama and Kofi seal "replace signer Esi, new signer Yaw" | Done | [4ef9900b](https://stellar.expert/explorer/testnet/tx/4ef9900b77c06d0e04a284347fd59e4995d309e60256aa791d7c3af61adce9a6) (Ama), [40a57fba](https://stellar.expert/explorer/testnet/tx/40a57fbab81ab363c00be6ae06f7accd3724186b4772f112eada708ffee5ca68) (Kofi) |
| Open "Add Kwik Print" | Everyone agreed, and **it still waits** | [0e81cc2b](https://stellar.expert/explorer/testnet/tx/0e81cc2b54d061bf2129af9039c20f5f3fadb3de0916a1175a3e6d8959b3ea78) |
| Make the change before the wait is over | Refused: any signer can still stop it | Refused in the test run, so never sent |
| Open "Replace Esi" | It waits | [767e08e6](https://stellar.expert/explorer/testnet/tx/767e08e6c11b4ccf93dcd1b9db319aef57d866300b62c8bb82f802230b9cbed1) |
| The thief stops it with Esi's key | Done. It works once | [9d734608](https://stellar.expert/explorer/testnet/tx/9d73460856d3fcf4171da06011635fb8320e5c1d004dd4c324ad5c394159bb3f) |
| The wait for Kwik Print is over | **Kwik Print is on the list,** at the address that all three wrote | [d060a787](https://stellar.expert/explorer/testnet/tx/d060a78728c600ae42c8f283071e570e35024d50b682388d0718cd64e0238eed) |
| Ama asks again, and she and Kofi seal the same answers | Done | [3afafd41](https://stellar.expert/explorer/testnet/tx/3afafd41270c3e6cb74c538c7d17e8b29c5e806c5605354e3b8ecd224017fa63), [9261d4e7](https://stellar.expert/explorer/testnet/tx/9261d4e77450c7d8961255d0161a45ee082b648f5c885a8c1dbe6aab02935a38) (Ama), [93e48908](https://stellar.expert/explorer/testnet/tx/93e489084dbe89b6d11b02f4ffc1a5d815e3561f38cbc2314755b6da0e148325) (Kofi) |
| The thief asks for "A refund", and for a second Kwik Print | Anyone who signs can ask | [0f2c0ba5](https://stellar.expert/explorer/testnet/tx/0f2c0ba53e0ad787556bbbdc9485e87161d6be6eac91009358d4d355507188df), [3dc7a771](https://stellar.expert/explorer/testnet/tx/3dc7a7719b86362c75fe29098fb02e5b57a3112182318f94ca5c1a5b90f64f50) |
| Write down another address for Kwik Print | Refused: that name is on the list already | Never signed |
| Open the second "Replace Esi" | It waits | [799133aa](https://stellar.expert/explorer/testnet/tx/799133aa0361b9cf72cba5bda7200a86ad776659bd0c79e9b53ffefeca9304d3) |
| The thief tries to stop it again | **Refused:** they have done that already | Refused in the test run, so never sent |
| The wait is over | **Yaw signs instead of Esi,** and both of the thief's requests are called off | [f0e83ccf](https://stellar.expert/explorer/testnet/tx/f0e83ccf79ed1dccfa1a7f08a8ec7cd40a7c6b3689d9c95a2167c98df41b1fb9) |
| The thief asks for something with the old key | Refused: only a signer can | Refused in the test run, so never sent |
| Yaw asks about "Invoice 7", and all three seal "pay Kwik Print 250 XLM" | Done | [e01d9769](https://stellar.expert/explorer/testnet/tx/e01d9769aa5ca7f57a7d6afad9381d037fe0296143a3370c9bd4e1bca76f9d06), [0c079348](https://stellar.expert/explorer/testnet/tx/0c07934824b20a187502c80d1077862b3b241cf0da3606e2429c6cd6758b9218) (Ama), [0e9467d4](https://stellar.expert/explorer/testnet/tx/0e9467d45383315a0071a06f31cab51c601a9bfff4994f6f11355149916b6cca) (Kofi), [9a2e970b](https://stellar.expert/explorer/testnet/tx/9a2e970bb38e03d9c6fda46265366d66568d1b9e263369dda266d36266b4cfe4) (Yaw) |
| Open it | **Kwik Print is paid 250 XLM** at once | [e9c03ecf](https://stellar.expert/explorer/testnet/tx/e9c03ecf91f091c64d96d1d9cedd591b2220fc292f2ee3ed0618218dfab7f969) |

The vault ended with exactly 750 XLM.

## Run 7: changing a vault in the app

[`scripts/app-change.ts`](../scripts/app-change.ts) uses the real app, with four people in four browsers. Ama, Kofi and Esi make a vault that can only pay Acme. Yaw makes a quantum-safe test wallet, and reads its address and key code out to the others.

**Vault:** [`CD3GGQ2MMQAN6C5UZVC4AB3PIIDUFI4BN22AAL72RVC5OWSMOWQJ65A4`](https://stellar.expert/explorer/testnet/contract/CD3GGQ2MMQAN6C5UZVC4AB3PIIDUFI4BN22AAL72RVC5OWSMOWQJ65A4)

| Request | What they wrote | Result | Transactions |
|---|---|---|---|
| Add Kwik Print | All three: the same address | Waited a minute although everyone agreed, and then **Kwik Print was added** | Asked [a115a33c](https://stellar.expert/explorer/testnet/tx/a115a33c45fa1fc1a4465805f6812bcd5603cbbf9774f6663848e55afbe6ddd0), sealed [437d305e](https://stellar.expert/explorer/testnet/tx/437d305e899e6cc7d755e5ec0a811534e11b890bb7a49c946abcab5611f5ea33), [5333dab0](https://stellar.expert/explorer/testnet/tx/5333dab0bde753b22f3b7c72f5178c50c436f608eef9d8c6232ef07d212c1560), [170b26a5](https://stellar.expert/explorer/testnet/tx/170b26a55fb97cb4b7a67408e0703b3bb43a8172b914c8a0184f98275fef9a78), waiting [03a52d2b](https://stellar.expert/explorer/testnet/tx/03a52d2bc1e8979b86a256916e2dc5df33c50135cec9577bb07106bc30de49d7), changed [32425125](https://stellar.expert/explorer/testnet/tx/32425125aaa4105b5c522e04453a522998cbbbe80a1c12dd661f7931c1dfd4c4) |
| Replace Esi | Ama and Kofi: Yaw, with a quantum-safe key. Esi: nothing | Waited a minute, nobody stopped it, and **Yaw signs instead of Esi** | Asked [164c9652](https://stellar.expert/explorer/testnet/tx/164c9652898d96539e5979813db8c84b7875310d9729ad8c01928c57e3635045), sealed [be4a7640](https://stellar.expert/explorer/testnet/tx/be4a7640b6ec47b1f24b0041777509abf7b7dea8c8fab9cf9dd3a382580d8444), [23c7d964](https://stellar.expert/explorer/testnet/tx/23c7d964966e6e01477b1aa0c512d1cc6177b739fbf7ea82b1648a3a219c4d75), waiting [cdc7c110](https://stellar.expert/explorer/testnet/tx/cdc7c1107d16f9ba178f1ffd2c017689059e530a12122a06e36a0dcd60eb13c4), changed [4fdceb74](https://stellar.expert/explorer/testnet/tx/4fdceb748eb491676328910d21f8fb54098cb9f0ac5e3a63ff74d8183a1a1739) |
| Lamps | Nobody had answered yet | **Called off** when the signers changed | Asked [5a98e687](https://stellar.expert/explorer/testnet/tx/5a98e687b523d90ec1f49b0cc837dcfb17359b0791c7d0665630200a03d80ebf) |
| Invoice 7 | Ama, Kofi and Yaw: Kwik Print, 250 XLM | **Paid at once** | Asked [bb5a9a88](https://stellar.expert/explorer/testnet/tx/bb5a9a88c3eb66f0185b8402653a532bac800cb4dc93bcd7c309e265dce6fc3b), sealed [490ff9e2](https://stellar.expert/explorer/testnet/tx/490ff9e2e7f84337cbc86e1d5662439e784e3539bab2ef60ae20da224e8c25fe), [48c2eaea](https://stellar.expert/explorer/testnet/tx/48c2eaeab30f2dd0d334382fb12c3a2b0d5857e4d6306353aa507fc945292708), [fdd7423a](https://stellar.expert/explorer/testnet/tx/fdd7423aa52dddb75442070f696a5f40393ec9c902f9de8be6e56ed60669fdd2), paid [a90fdf04](https://stellar.expert/explorer/testnet/tx/a90fdf047525e687d4cd684faf3308a6f27b5a722782c41b8d319fb550b977bc) |

Esi's page then no longer let her ask for anything. Each browser compared its page with the vault itself and found no difference, and none of them showed an error.

## Run 8: reminders on three devices

[`scripts/app-reminders.ts`](../scripts/app-reminders.ts) uses the real app and the real way a reminder travels. Ama, Kofi and Esi each have a Chrome of their own and turn on reminders. The backend sends each one through Google's notification service to that Chrome, which shows it. The script reads what is shown.

**Vault:** [`CBS7ACFDYJARKECLBTXVPTCRLMDJDMOGEJM4N6XEB3NRDRIBL3NFOWLV`](https://stellar.expert/explorer/testnet/contract/CBS7ACFDYJARKECLBTXVPTCRLMDJDMOGEJM4N6XEB3NRDRIBL3NFOWLV)

| Moment | What the devices showed | Transactions |
|---|---|---|
| Ama asks about "Invoice 1042" | Kofi's and Esi's: "Studio money: Invoice 1042. Answer before 10:02 AM." Ama's: nothing | Asked [225ddef1](https://stellar.expert/explorer/testnet/tx/225ddef1265d4de583a7772eacb5b253820b386ce75813cf5c49593ab7c6d5cd) |
| Ama and Kofi write the same, and Esi another amount, so it waits | All three: "Studio money: Invoice 1042 is waiting. You can stop it until 10:03 AM." | Sealed [ecb64edd](https://stellar.expert/explorer/testnet/tx/ecb64eddf725ec2815d343f030eaa74fc5e75fda862869f3b4a09c3398ba6b76), [e181f587](https://stellar.expert/explorer/testnet/tx/e181f587d269028ae859b491446cad1b744cc2deafc6bf577137f2ac0ff4186d), [83ceaf39](https://stellar.expert/explorer/testnet/tx/83ceaf390e0932628ffc6bc8f03a0cb5766daeb9a470d57bc0e6cb9e9866881a), waiting [e37bf94e](https://stellar.expert/explorer/testnet/tx/e37bf94ea3dacbb242d60cc958a00eb7eab7c7c57bb8a23b9c951146d917ae54) |
| Esi stops it | Nothing more | Stopped [63021b2d](https://stellar.expert/explorer/testnet/tx/63021b2d439d671c8f647773a551bc68a1e9b5e36bf6a2dcd58cf00d0fa8c657) |
| Kofi turns reminders off, and Ama asks about "December rent" | Esi's: "Studio money: December rent. Answer before 10:05 AM." Kofi's: nothing | Asked [3113d5cd](https://stellar.expert/explorer/testnet/tx/3113d5cd451f1e1eb77f74db38f6bfae34c80f1743985ffc4111d3206cc51c1f) |

The reminder an hour before the opening wasn't part of this run. The backend's tests cover it. Nobody clicked on a notification either, because a script can't.

## Run 9: two fire drills

A [fire drill](architecture.md#fire-drills) is a request like any other, so the contract doesn't know that it is one. In the first, [`scripts/app-drill.ts`](../scripts/app-drill.ts) uses the real app: Ama checks her practice bill, Kofi doesn't, and Esi never answers. We played the second by hand, with all three signers in one browser. Its vault was empty.

| Vault | What they signed | Result | Transactions |
|---|---|---|---|
| [`CDYWAEYUOGTFC5GJWKDJBQT7ZNQNKQRPEXS3HUN2SV7ZNAO6JJUIMNLD`](https://stellar.expert/explorer/testnet/contract/CDYWAEYUOGTFC5GJWKDJBQT7ZNQNKQRPEXS3HUN2SV7ZNAO6JJUIMNLD) | Ama, about a false bill: it's false. Kofi, about another false bill: it's real. Esi: nothing | **"1 of 3 passed", and nothing paid.** The vault still has its 1,000 XLM | Asked [ed195918](https://stellar.expert/explorer/testnet/tx/ed195918c234853c08a3327dc190388b635f0d387081d02a6bab85652b081fff), sealed [b6f6c60a](https://stellar.expert/explorer/testnet/tx/b6f6c60af6de109da789cdb791f366a13ed459e7b953f5515e9f1ccfb1731629), [36be7409](https://stellar.expert/explorer/testnet/tx/36be7409964f0e6589fd0c920b58ccb45d8668860a585f48dedd119331131402), opened [06b0ce4a](https://stellar.expert/explorer/testnet/tx/06b0ce4a17a49162f661246cc77d0bed4b1940470e186b7462c42e0690b91be5) |
| [`CBN5EERLHZIER5UBIKGPVOFRCIKHJ7XDWDDG3IET4RKHCH6VOA5IFZZW`](https://stellar.expert/explorer/testnet/contract/CBN5EERLHZIER5UBIKGPVOFRCIKHJ7XDWDDG3IET4RKHCH6VOA5IFZZW) | Ama, about a false bill: it's false. Kofi and Esi, about real ones: they're real | **"Everyone passed", and nothing paid,** because the three right answers name three different amounts | Asked [bda5e6c7](https://stellar.expert/explorer/testnet/tx/bda5e6c793a93ca659f456f1d1c626952d635346f041035116d60bad548f7062), sealed [ec479f97](https://stellar.expert/explorer/testnet/tx/ec479f9766e47297ba5e2cab77e7cc35ec426c6b554878c1c76a018f740d8e6c) (Ama), [d52b2c8f](https://stellar.expert/explorer/testnet/tx/d52b2c8fd28c7d790f5354cbe3f009aab0574432fb0634eb0c8502dfd3334b95) (Kofi), [e71da7eb](https://stellar.expert/explorer/testnet/tx/e71da7eb9e6d25aff99237b9b79c241c028be07c8f4127265a034c84a8c3518c) (Esi), opened [5b65c020](https://stellar.expert/explorer/testnet/tx/5b65c0203fb530a3a9bf28abacd0496177ff5600b5a49e4d88eaa74f5484c004) |

After the first drill, someone who isn't a signer downloaded the records. They say who was right, who was wrong and who didn't sign, and link to all four transactions.

## What it cost

Network fees in XLM, read from the transactions of runs 1 and 2. Most of a fee is the price of storage. That price changes with how full the network is, and mainnet keeps data for longer. So we also worked out what the same calls would cost on mainnet, from its own prices on 24 December 2026. We haven't run them there.

| Call | Testnet, measured | Mainnet, calculated |
|---|---|---|
| Upload the code, once for everyone | 3.52 | about 60. Mainnet's own simulation asks to set 69 aside |
| Create a vault | 0.02 | about 0.25 |
| Ask | under 0.01 | about 0.06 |
| Seal an answer | under 0.01 | under 0.01 |
| Seal an answer with a quantum-safe key | 0.01 | 0.01 |
| Open three answers and pay | 0.01 | about 0.15 |
| Open three answers and call the pool | 0.02 (`set_fee`) and 0.03 (`deposit`) | about 0.26 and 0.55 |
| Stop what waits | under 0.01 | 0.01 |
| **One payment with three signers** | **0.02** | **about 0.22** |

## What was simulated

One script plays all three signers. In runs 1 to 3 and 6 it makes their keys and signs with Stellar's own library, and with an open-source ML-DSA library for the quantum-safe ones. In runs 4, 7, 8 and 9 the app's test wallets sign. In run 5 the backend does, with keys it keeps in memory. No wallet extension has been tested yet.
