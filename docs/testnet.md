# Testnet evidence

Ten runs on Stellar's public test network, on 25 December 2026 and all with the same code. You can repeat them with the commands in the [README](../README.md#runs-on-testnet), and the fifth and the tenth in the app itself. They create new accounts and a new vault each time.

The hash of the vault's code is `298d75b00bd6c5e0197ee9543eee09a464a93e4e48965fb821a1a4c229c36748`. It was uploaded in [dc61a89f](https://stellar.expert/explorer/testnet/tx/dc61a89f99ab683542cdb52c910142255f381b19aaba6b2a87673baea6167fc1), and [817ef58f](https://stellar.expert/explorer/testnet/tx/817ef58f28e0a271bd17fbb99d3a627bf1ab845d7f6018fed7908f85340f8094) paid to keep it on testnet until about 23 June 2027.

The signers are Ama, Kofi and Esi, and two of the three must match. The answers were always unlocked using only public information: what the vault stores, and the key drand published at the opening time.

## Run 1: a payment, a fooled signer, a hidden answer and a thief

The signers use the vault directly, without the backend.

**Vault:** [`CAYFPN25VANZEAPJV372ES4B2DOHM3MPU6JPKKV4U3HKKXD2VIORS3ZU`](https://stellar.expert/explorer/testnet/contract/CAYFPN25VANZEAPJV372ES4B2DOHM3MPU6JPKKV4U3HKKXD2VIORS3ZU), created in [1d5fb27e](https://stellar.expert/explorer/testnet/tx/1d5fb27ea8015c0a09df9c17ddc9c770f7ce7ce31eb0cd7ad3a3e6b6e47a7c23) and given 6,000 XLM of free test money in [96e70ea1](https://stellar.expert/explorer/testnet/tx/96e70ea18ba958b106120200c82bd3617cd7d23e2276b5cb12c016a2aeba1dc5).

**Question 1, "Invoice 1042". Everyone read the real invoice.**

| Step | Result | Transaction |
|---|---|---|
| Ama asks | Done | [a9cfd473](https://stellar.expert/explorer/testnet/tx/a9cfd47398dc2d57720ad846c0ca2fa79cb8a5a08b2cdfb3f78a2568ab141482) |
| All three seal "pay Acme 5,000 XLM" | Done | [971858c3](https://stellar.expert/explorer/testnet/tx/971858c3df2fac776720994b08019e5ff517d7eb7fc6fb184a706bf1b7837f54) (Ama), [11e3ba18](https://stellar.expert/explorer/testnet/tx/11e3ba18e0618b52deffce98425cb931bad6e821c8896686d7b7c261194931d0) (Kofi), [31e4575d](https://stellar.expert/explorer/testnet/tx/31e4575d4de0a32322a7a25c16fa3ff4b3395d59c3196b51e61f9c0250b8e74a) (Esi) |
| A stranger hands in the signature on Ama's answer as her answer to question 2 | **Refused:** Ama's wallet didn't approve that | [1c0a9695](https://stellar.expert/explorer/testnet/tx/1c0a9695113eb922e3856d7ac4d69314d58cfb425bdbbcfebcf3f49295ee80f8) |
| Open it before its time | Refused: it isn't time yet | Refused in the test run, so never sent |
| Open it with Ama's amount changed | Refused: that isn't the answer she sealed | Refused in the test run, so never sent |
| Open it at once, but leave Esi's answer out | Refused: for the first ten minutes all answers are needed | Refused in the test run, so never sent |
| Open it properly | **Acme is paid 5,000 XLM** | [b599ec7e](https://stellar.expert/explorer/testnet/tx/b599ec7eb51fc1559c7ed464ea498096360f6cc21fabdab684d2804af3b1c72c) |
| Someone else opens it at the same moment, to pay twice | **Failed:** already decided | [44974feb](https://stellar.expert/explorer/testnet/tx/44974feb8f6afa47e8ed9f01850b1470cdca806732cc0efa0e0b74928a5e8dc9) |

**Question 2, "December rent". Ama was fooled by a fake message, and says Acme. Kofi says Osu Landlord.**

| Step | Result | Transaction |
|---|---|---|
| Kofi asks | Done | [a45cd216](https://stellar.expert/explorer/testnet/tx/a45cd21696b96465672a079d86d7f6cd5fac42145c521000f6fbf4a8130a3d30) |
| Ama and Kofi seal different answers | Done | [5e45b98f](https://stellar.expert/explorer/testnet/tx/5e45b98f034b29e30cc479e29e0cd79227ad4f460024d539fd6c151508d31bec) (Kofi), [d9ee7b93](https://stellar.expert/explorer/testnet/tx/d9ee7b933592cdb5e7675c116bc7e25bb32ebfa0b5c985bfed51b48bc6a102a8) (Ama) |
| Open it | **No match, nothing paid** | [9609c11b](https://stellar.expert/explorer/testnet/tx/9609c11b5852ea8836600446f417ac0be35bcc597f1dbf56cd8fa30ae9fde109) |

**Question 3, "Studio repairs". Kofi agrees with Ama, but hides it: the locked copy of his answer is noise.** If the team gave up and asked again, he could show it later and have Acme paid twice.

| Step | Result | Transaction |
|---|---|---|
| Ama asks | Done | [0ccfff0b](https://stellar.expert/explorer/testnet/tx/0ccfff0b1b05ffe04e45aebd96d27591a32ed99cf43c8fd12268aa2be2cd545b) |
| Kofi and Ama seal "pay Acme 300 XLM" | Done | [b47b7691](https://stellar.expert/explorer/testnet/tx/b47b76917b09881877cd58ccc260c9b7aff42dc845b18391010ecb66c83a1060) (Kofi), [fdadd984](https://stellar.expert/explorer/testnet/tx/fdadd984fc5375a5d3b4ddbb663d96e8e7eed4e033078e7fa09b96271d756371) (Ama) |
| Decide without Kofi's answer | Refused: it could still change the result | Refused in the test run, so never sent |
| Stop it within ten minutes | Refused: the answers still have time to open | Refused in the test run, so never sent |
| Esi stops it after ten minutes | Done | [544d0b18](https://stellar.expert/explorer/testnet/tx/544d0b186674a035c64fca271156e283012c17b39b74856fcd33dccfc384754f) |
| Kofi opens it after all, with every answer | **Refused:** already decided | Refused in the test run, so never sent |

**Question 4, "Studio lights". Ama and Kofi agree, and Esi hasn't heard of it.**

| Step | Result | Transaction |
|---|---|---|
| Kofi asks | Done | [615f49ec](https://stellar.expert/explorer/testnet/tx/615f49ecc9aa60045d33e9c8cad5ed65fad77e878b8ade71d221545ab20abfe3) |
| Ama and Kofi seal "pay Acme 200 XLM" | Done | [832e1d50](https://stellar.expert/explorer/testnet/tx/832e1d507c74c113326a3e3f9287ac1461365f27a25e074c82d3fbd14ad3a693) (Ama), [782b41b8](https://stellar.expert/explorer/testnet/tx/782b41b82874ef5b2c00a014f9244f1206258adf85e297dfb4993f3003926613) (Kofi) |
| Open it | Two match, but not everyone agreed, so **it waits** | [47f71452](https://stellar.expert/explorer/testnet/tx/47f71452dac4054598298484ddd2a784eedbab9d8051a46a95e7beaf99b97b73) |
| Pay it before the wait is over | Refused: any signer can still stop it | Refused in the test run, so never sent |
| Esi stops it | **Nothing paid** | [676d74e3](https://stellar.expert/explorer/testnet/tx/676d74e3e453278d4179335fdf2db65dc7a726e3443f011a6f762c43c3c0e6b5) |

The vault ended with exactly 1,000 XLM.

## Run 2: the signers run a contract

The signers use the vault directly here as well. The contract is [`contracts/example-pool`](../contracts/example-pool), a small lending pool in which every caller has a pool of its own. **Esi answers with two keys**: her wallet's, and a [quantum-safe one](architecture.md#quantum-safe-signers) made from her wallet's signature. The vault checks both signatures itself.

**Vault:** [`CAMPBEF23WDT2UJB72WOPJDZBIQG7LBN3LCYQUCP3YOXWY4P2TAHSQTS`](https://stellar.expert/explorer/testnet/contract/CAMPBEF23WDT2UJB72WOPJDZBIQG7LBN3LCYQUCP3YOXWY4P2TAHSQTS), created in [19aab89e](https://stellar.expert/explorer/testnet/tx/19aab89e9984ae7e0f81f844a4ccfcc6f0368d92b7c49bb334e72887a4582328) and given 1,000 XLM in [235de0d3](https://stellar.expert/explorer/testnet/tx/235de0d3d0871a633feb7d2146b353f343f13f637cd409201a83c37ae3fbd38a).

**Pool:** [`CAMORX66NWGSRZHGQP5I5BKQU2EFCHTT27TNUTHJATXJN4KOP2TQC67O`](https://stellar.expert/explorer/testnet/contract/CAMORX66NWGSRZHGQP5I5BKQU2EFCHTT27TNUTHJATXJN4KOP2TQC67O), created in [ee0ab602](https://stellar.expert/explorer/testnet/tx/ee0ab602ed28effd6463e8c4ec6b0b522d29934a3e606f38c8bdbf30027fa29a).

The wallets sign the whole call in words. This is one of the sentences:

> Put some money to work: on Pool, call deposit with owner CAMPBEF23WDT2UJB72WOPJDZBIQG7LBN3LCYQUCP3YOXWY4P2TAHSQTS, token CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC, amount 4,000,000,000. Money out: 400 XLM to Pool. Signer Ama, question 3, vault CAMPBEF23WDT2UJB72WOPJDZBIQG7LBN3LCYQUCP3YOXWY4P2TAHSQTS, code 15a9183b3e95965d5511a3b4467fe08b

| Request | What the signers wrote | Result | Transactions |
|---|---|---|---|
| Lower the fee | All three: `set_fee`, bps 200 | **Called at once.** The pool's fee is 200 | Asked [2623f93d](https://stellar.expert/explorer/testnet/tx/2623f93d617032cd1aeb301a62cc6fb2ade95b8ea83c63c036c60e95002e1d12), sealed [2dc38ed9](https://stellar.expert/explorer/testnet/tx/2dc38ed9c26c142904e9b3f30ee169657b394499c40adff2831f824e7866e136) (Kofi), [48581d5d](https://stellar.expert/explorer/testnet/tx/48581d5d8a37b0234e719523ab27554a551a9b905f95448f89fff9bfe4147d98) (Ama), [53bf1b1c](https://stellar.expert/explorer/testnet/tx/53bf1b1ce7b82ff4a0ea0d9faa086f8302a38b807ff8d9314d4808031efd2c89) (Esi), called [b5473afc](https://stellar.expert/explorer/testnet/tx/b5473afc7f7955042c0323c32fcf61e087441ff145deea2c974cc4d0fb7b7b9e) |
| The fee for January | Kofi: `set_fee`, bps 100. Ama was fooled: bps 1,000 | **No match, nothing called.** The fee is still 200 | Asked [97982968](https://stellar.expert/explorer/testnet/tx/9798296817f34e11273682710c45ffb73a105fa20c2c617d3b21cd1e25ec4793), sealed [b5267476](https://stellar.expert/explorer/testnet/tx/b52674761fc41e37dd2f44195b60920f15c5c3a54c436025bae4a94d288eadfd) (Kofi), [7e4b24f5](https://stellar.expert/explorer/testnet/tx/7e4b24f5ba556e28a3be0afe501c045d0155eb1d3b335d87a893898625d54fc4) (Ama), opened [bfa475a6](https://stellar.expert/explorer/testnet/tx/bfa475a6897fd2db4329883938bd4fbc4453b08b1e324d090dff4c1065aeaab9) |
| Put some money to work | All three: `deposit`, 400 XLM, and that 400 XLM may leave the vault | **Called at once.** The pool has 400 XLM of the vault, which has 600 left | Asked [8c9dc578](https://stellar.expert/explorer/testnet/tx/8c9dc578ea3380608af006967b48640296785325e529fb25ce5893fbcb5bdf14), sealed [15d5942f](https://stellar.expert/explorer/testnet/tx/15d5942f3e535c6db064fbd271f2f820754e691d6184d721145f3f8714894953) (Esi), [f1766e37](https://stellar.expert/explorer/testnet/tx/f1766e37b00723324f3d391e3e7522d3d71be62b35581e901f49d71fa17bb5f9) (Kofi), [ca7934f9](https://stellar.expert/explorer/testnet/tx/ca7934f90dd5af0ef3628739b1137f3a13378bae9060cda4ff4d9b077131e4f9) (Ama), called [5d67ee7f](https://stellar.expert/explorer/testnet/tx/5d67ee7f7f372303eb7115e79e61f5de99d6e2c8a8b1149d386357220ffd7d38) |
| Put a little more to work | All three: `deposit`, 500 XLM, but that only 5 XLM may leave | **Refused.** The call would take more than they named. The vault still has 600 XLM | Asked [f2247bc2](https://stellar.expert/explorer/testnet/tx/f2247bc28e4522d56f5edf27001d95f7509c394a699363d7e2b30bbec499a24e), sealed [7ffe9e5f](https://stellar.expert/explorer/testnet/tx/7ffe9e5f06eb0037fa78ffd81de2fdd55f19cd0ab44efffd023485c9aa2c3efb) (Esi), [d1f16643](https://stellar.expert/explorer/testnet/tx/d1f16643a894c66f6d7b7aae9cb952dc91652a6a23b50b9815c0bce745ad6104) (Kofi), [42776725](https://stellar.expert/explorer/testnet/tx/4277672568ecf4e099aaf862c03434daed2ca13beb913a9a51ab662defef25cf) (Ama). Refused in the test run, so never sent |

## Run 3: the backend, killed halfway

Everything goes through the real backend over HTTP, as in the app. The signers only sign. The backend sends everything and pays the fees. Esi has a quantum-safe key here as well, and what isn't unanimous waits for a minute.

**Vault:** [`CCH4Q6HA4GNWQNSFLL5FGKYAYFAEOH5M4M4BHQS4MORCUPOR33FBHO7H`](https://stellar.expert/explorer/testnet/contract/CCH4Q6HA4GNWQNSFLL5FGKYAYFAEOH5M4M4BHQS4MORCUPOR33FBHO7H). Each signer signed its terms before the backend created it. The backend also refused to let two people take one seat, to create the vault before everyone had joined, and to create it for anyone but its owner. When its owner asked for it twice at the same moment, there was still one vault.

| Step | Result | Transaction |
|---|---|---|
| Someone who isn't a signer adds 1,000 XLM | It costs them exactly 1,000 XLM | [ddba0578](https://stellar.expert/explorer/testnet/tx/ddba05781b29521f80e79b012f6a2bf23ff270a493f618325802cd034e7f0f5b) |
| Ama asks about "Invoice 1042" | Done | [2b74a339](https://stellar.expert/explorer/testnet/tx/2b74a3397b4014c23a706245107aefe20c291a9aadc0023993f42b8243c934ab) |
| Kofi signs an answer in Esi's name | Refused | Never sent |
| All three seal "pay Acme 250 XLM" at the same moment | Done | [724e7440](https://stellar.expert/explorer/testnet/tx/724e74400862e26bd0a0d057ea91af2d932bceb1b357dac9bd8a42f7dbeaa907), [b660bc4a](https://stellar.expert/explorer/testnet/tx/b660bc4a3cb0baa335da1eb6abebede473725fa13d8afa75ae7300883abb0ab9), [0a462559](https://stellar.expert/explorer/testnet/tx/0a462559af3a9e77a070a6bd0d402e8b5e8a790fc8d8bb8a25e93b134d8453d5) |
| The app sends Ama's answer again, as if it never heard back | Counts as a success, and nothing is sent | None |
| Ama asks the backend to pay for an unrelated payment | Refused | Never sent |
| Someone tries to replace Esi's sealed answer | Refused | Never sent |
| The backend is killed without warning, and started again after the opening time | It opens the question by itself: **Acme is paid 250 XLM, once** | [81e7a39c](https://stellar.expert/explorer/testnet/tx/81e7a39c3adf5d8d8ecdebe8db6486c17ec04bbc0fcadaa60512beea6a638d83) |
| All three write the same call for "The fee for January" | **The vault calls the pool at once**, and its fee is 200 | [609814cd](https://stellar.expert/explorer/testnet/tx/609814cd8949d4b91f0941e70faf0dccfacef98f5fceafd464e957623255e934) |
| Esi hides her answer to "Studio repairs", though the other two agree | After ten minutes the payment starts to wait, and then **Acme is paid 50 XLM, once** | Waiting [2d8daf28](https://stellar.expert/explorer/testnet/tx/2d8daf28d32819043106286d1780f97cc64a9c394d8b89df59e8a7e9fc6f11fc), paid [de340ede](https://stellar.expert/explorer/testnet/tx/de340ede1909d86c36b3f80c8b949f228682982f7638055a112c677c215893a0) |
| Esi hides her answer to "New chairs", and the other two disagree | It can't be decided, so Kofi gives up on it after ten minutes | [16bbceac](https://stellar.expert/explorer/testnet/tx/16bbceace04fe744fe81e5611135f2d60d9b93b44d9827dbcee6dcf94f1faabd) |
| Esi disagrees about "December rent", and nobody stops it | It waits a minute, and then **Acme is paid 100 XLM, once** | Waiting [4c084703](https://stellar.expert/explorer/testnet/tx/4c0847039c87a4181a5ee5a2388d618e038e7844003bc08b7877b1fa5401a30b), paid [e7c75cbb](https://stellar.expert/explorer/testnet/tx/e7c75cbb40a2c04fb413c98e0777c34866a1488ad8f6d593a6ca0ecf8e877cdd) |
| Esi never answers "New printer", and disagrees about "Drawing tablet" | Both wait, and she stops both: **nothing paid** | [3ec98f58](https://stellar.expert/explorer/testnet/tx/3ec98f589d25c6f89229d8ec942ef0612f65700e188a8d3896b7e792d584e243), [3af0fa6a](https://stellar.expert/explorer/testnet/tx/3af0fa6a8388b55dc24c72ac7c73aaa4d4a3f93a976fd982a2086d2346d864af) |
| Someone shows it a vault that calls XLM "USDC" | Refused, with a warning not to put money in it | [`CDDSVAI5OPX2BKVO37C3S2QZURWJIVZ4SIGM4JPBMS73IER72RDPLGS7`](https://stellar.expert/explorer/testnet/contract/CDDSVAI5OPX2BKVO37C3S2QZURWJIVZ4SIGM4JPBMS73IER72RDPLGS7) |
| The backend's database is deleted | It rebuilds exactly the same history from Stellar | None |

The vault ended with exactly 600 XLM, and the signers' own balances didn't change at all.

## Run 4: three signers, three browsers

This run uses the real app. Ama writes the terms of a vault with one payee and one contract, and shares the link. All three join, each in a browser of their own with a test wallet that the app makes. Esi's wallet makes a quantum-safe key as she joins, and signs every answer together with it. Ama creates the vault and adds 1,000 XLM. Then they ask for three payments and two calls, and Esi has a fake copy of two of the bills. For the deposit, each of them presses "Try it out" first, and lets the app correct how much money leaves.

**Vault:** [`CAHBTSM2TGUPNMTH4LVXYJCPZYG7KGAMKMHMXE6HDDVT2GGRVUTN4GP2`](https://stellar.expert/explorer/testnet/contract/CAHBTSM2TGUPNMTH4LVXYJCPZYG7KGAMKMHMXE6HDDVT2GGRVUTN4GP2). The app shows it as [an example](https://lionmouth.vercel.app/v/CAHBTSM2TGUPNMTH4LVXYJCPZYG7KGAMKMHMXE6HDDVT2GGRVUTN4GP2).

| Request | What they wrote | Result | Transactions |
|---|---|---|---|
| Invoice 1042 | All three: Acme, 250 XLM | **Paid at once** | Asked [98bb95d1](https://stellar.expert/explorer/testnet/tx/98bb95d1fc501c9154eab9bfea58142c48deb55f7344143497b7f38812f274fc), sealed [f0d08b4d](https://stellar.expert/explorer/testnet/tx/f0d08b4d2b2e24a7f0337190d832cda4f967b771e826ef22979ac2b1dc6e48c0), [b67e8347](https://stellar.expert/explorer/testnet/tx/b67e83477182006149b587788dbfca2e73cfeb9fe256306dc0c9d21e558c2ede), [41077bd8](https://stellar.expert/explorer/testnet/tx/41077bd89722acb3b8dcd9bf7bbd7f7ec2795557bef9966d40361c42492ad612), paid [3e16a5d9](https://stellar.expert/explorer/testnet/tx/3e16a5d912844ab800faaddf6b8b8dacb15c2b8e6e11332b54e5432da8595099) |
| December rent | Ama and Kofi: 100 XLM. Esi: 900 XLM | Waited a minute, nobody stopped it, **paid 100 XLM** | Asked [2886093b](https://stellar.expert/explorer/testnet/tx/2886093b591fb17e98a27b9ca89285e13085bc3e12da6d3607e4617dd9199140), sealed [7f7d486f](https://stellar.expert/explorer/testnet/tx/7f7d486f4a5253c0dea2a0fffc0b1e9ddf2ec1d7082fc85570979329cd4f4e9c), [b852147b](https://stellar.expert/explorer/testnet/tx/b852147be7dc57866210a11d0aac652d2e8102f8d1edc099687dbcacc720dce6), [73377c9b](https://stellar.expert/explorer/testnet/tx/73377c9b41c1c1e3aa29008ec21956fc7cfb95c7480112953e60512305ff4ab1), waiting [49e64dff](https://stellar.expert/explorer/testnet/tx/49e64dffd4dcbfba4d78514f0f9315148f88b6c46a33f56ad1fd2703dc8f28f9), paid [046ba7f5](https://stellar.expert/explorer/testnet/tx/046ba7f5e301e02f53568efb6f9a002397060e15026df63d8c17668762b0af41) |
| New printer | Ama and Kofi: 50 XLM. Esi: 500 XLM | Waited, Esi stopped it, **nothing paid** | Asked [d0898741](https://stellar.expert/explorer/testnet/tx/d0898741eaeb9f3216dff3c1b7bb0a58b11f83b36418e444cf10f3c575159cdb), sealed [b9f45c18](https://stellar.expert/explorer/testnet/tx/b9f45c18c6b51e265884521cb0190cd21f375ff24194211f79082f1e73d19196), [b20b9dde](https://stellar.expert/explorer/testnet/tx/b20b9dded83147b1fc339f2cd1df48c2c75676077ac96989037f990d52e2cffc), [3650ace3](https://stellar.expert/explorer/testnet/tx/3650ace339a5d6525fed02da3f12600898f765298e3a0ba70655fe9eb216c2f3), waiting [731cbbb6](https://stellar.expert/explorer/testnet/tx/731cbbb695e60a7f3b149fb0fed9216fd4a48bfd665e5204d16d24c0e9aed6ba), stopped [a5f206a4](https://stellar.expert/explorer/testnet/tx/a5f206a44bc88bd37b8d18c96263314dc702c45095cb61a462a47a199b0c5c95) |
| The fee for January | All three: `set_fee`, bps 200 | **Called at once** | Asked [3c949c17](https://stellar.expert/explorer/testnet/tx/3c949c1735a1f7363931b50bf3c12df620fa7bdf48cc2c19fd19c8e0b5c3e4be), sealed [083a628f](https://stellar.expert/explorer/testnet/tx/083a628f214b92222ae48b49d337e4cdc935de07bf790d0083b8a282a169454c), [78bf650d](https://stellar.expert/explorer/testnet/tx/78bf650dc8cf7d282bb38c688c197794a84d48a3cd2d01e758c476bf057294fa), [4ee56fc8](https://stellar.expert/explorer/testnet/tx/4ee56fc8425ccfae91a52912d5472ca9df3a2bc46d7f57a740e4c510d2ef34e8), called [6b1cb50a](https://stellar.expert/explorer/testnet/tx/6b1cb50a38349ef19b75588f728797b5c200351b964cc877e94084f3b5b1ec98) |
| Put savings to work | All three: `deposit`, 400 XLM | **Called at once** | Asked [9b4f2197](https://stellar.expert/explorer/testnet/tx/9b4f21973f832715ec3ed91224401ec31f03d99018e70ef7c35571785b0d33d8), sealed [345c487b](https://stellar.expert/explorer/testnet/tx/345c487b92351bf472f9199302a1410766b94244cb0088962179e8442835a6ae), [265b70b2](https://stellar.expert/explorer/testnet/tx/265b70b2575a9e351ca0864052fa1cac476c06e2062f3ed903be0296002db69c), [0cee7920](https://stellar.expert/explorer/testnet/tx/0cee79204ecd02abda4b7404278e04865ce445cf24588070b1c615a94f993f79), called [36e846bb](https://stellar.expert/explorer/testnet/tx/36e846bb02b6bfa7df8b1c256eea89476389346c1a5d62a4be077835642eac88) |

The vault ended with exactly 250 XLM. Each browser compared its page with the vault itself and found no difference, and none of them showed an error.

## Run 5: the thief demo

One vault of the [thief demo](architecture.md#the-thief-demo) was attacked in all the ways the page offers, through the same requests the page makes. The backend plays Ama, Kofi and Esi.

**Vault:** [`CAQIX6DGF6Q4QSVE7HRN5ZZCGR3DBSFHTDQNEY4IQJ47TSIV5VVFCCAG`](https://stellar.expert/explorer/testnet/contract/CAQIX6DGF6Q4QSVE7HRN5ZZCGR3DBSFHTDQNEY4IQJ47TSIV5VVFCCAG), and the thief's wallet: [`GAJJRI7WLCRGBHRTJ7XKJAFC4CLOE2VYZITUSS27W25MVPJCB7PIFJNP`](https://stellar.expert/explorer/testnet/account/GAJJRI7WLCRGBHRTJ7XKJAFC4CLOE2VYZITUSS27W25MVPJCB7PIFJNP)

| Attack | What they wrote | Result | Transactions |
|---|---|---|---|
| A false bill to Kofi | Kofi: 400 XLM to the thief. Ama and Esi: 10 XLM to Acme | Kofi stands out. It waited a minute, and **Acme got its 10 XLM** | Asked [b788b74c](https://stellar.expert/explorer/testnet/tx/b788b74c7b4cbf6906547d4bd19210d352604624142ad66c46c20704064e79c8), sealed [16977b6b](https://stellar.expert/explorer/testnet/tx/16977b6b402a4a1a8ea9e4fba263c60444bec227fa6a84659cb3714665dd5436), [a08acda8](https://stellar.expert/explorer/testnet/tx/a08acda80e51089c411f51e1b88f0e5ac7785abe5a475ac6e71f49685ea52b0a), [c8ff60b8](https://stellar.expert/explorer/testnet/tx/c8ff60b81f9a25b4c768e043bc1065300191b1f61e5a72dcbf99c5a8fa427784), waiting [ca9de807](https://stellar.expert/explorer/testnet/tx/ca9de80771ff4f533211dc3ca674f94b5eb3db7b6cda54354d23a7f10df129a6), called [26464672](https://stellar.expert/explorer/testnet/tx/2646467293213a9ecca4725764cfa20b8d2a1aeeaa2db35b732ec8bb4733d186) |
| Esi's stolen key | The thief as Esi: 400 XLM to the thief. Ama and Kofi: nothing | **No match, nothing moved.** The second answer, signed as Ama with the same key, was refused: "The signature isn't this signer's." | Asked [fa018bf8](https://stellar.expert/explorer/testnet/tx/fa018bf8add9af9877aca711c797e54a07b986cf52f72e0db2da5911ef3dc056), sealed [07a83d2b](https://stellar.expert/explorer/testnet/tx/07a83d2b2fbad8ddaff5ee5a0afb5572143d5ea4887dbec404141b1804b35e26), opened [2c95299c](https://stellar.expert/explorer/testnet/tx/2c95299c11686b48ebf42fc66bb6175ec573037aab3078e03671bd0cccb20aae) |
| A hidden zero | All three: deposit 300 XLM, and 30 may leave | **Refused** each time it was tried: "It asks for money or an approval that the answers don't name." | Asked [82827fb4](https://stellar.expert/explorer/testnet/tx/82827fb431f110b1848a514e2f9a2604a57a847208dc6631319a1651d01458dd), sealed [ff9b956f](https://stellar.expert/explorer/testnet/tx/ff9b956febbfdce5e8d09594252abce894ce576020fafe218bccee9ef9d539cc), [e823994c](https://stellar.expert/explorer/testnet/tx/e823994c708b1d70b569840c0e114eb6ae9bd267809c547d73d25432fe8b7a5f), [d31c41a5](https://stellar.expert/explorer/testnet/tx/d31c41a5ad38116bd503f6390013da4f8e07fab56031c0a5c63d12b4f1c5c45f) |
| A false bill to Ama and Esi | Ama and Esi: 400 XLM to the thief. Kofi: 10 XLM to Acme | It waited, and **Kofi stopped it** | Asked [60fc2c5b](https://stellar.expert/explorer/testnet/tx/60fc2c5bff0f6d71dcd8c075d4583b45df28b648239a2c6477ef8e03dd65663f), sealed [cfa38e35](https://stellar.expert/explorer/testnet/tx/cfa38e358860734525ef818a97986096721f76d7c8b08777e0d05ea6a09cded1), [86349a2d](https://stellar.expert/explorer/testnet/tx/86349a2da0ed133b83f150755571209c2777f6e405140c2b608f0693ee2f2157), [5a2a31d4](https://stellar.expert/explorer/testnet/tx/5a2a31d46c98da23923758eb9c18328eb9170c55b279a1ad3958e7679fc9713f), waiting [26ff48ba](https://stellar.expert/explorer/testnet/tx/26ff48ba8639ad972611bbf2657361663a6d7327a5d2cb7e8934828f8177daed), stopped [bbbf0574](https://stellar.expert/explorer/testnet/tx/bbbf0574c9d329d37c76d2c17c7e34022142ebcac7818166d7cc48a0ba002273) |
| A false bill to all three | All three: 400 XLM to the thief | **The thief got 400 XLM**, as no multisig can stop signers who all want the same | Asked [52217603](https://stellar.expert/explorer/testnet/tx/522176034dbefe08cd88577332bd2d0b2bfcbd9fe401641eb5110a0a7d3a5bd8), sealed [f177aa93](https://stellar.expert/explorer/testnet/tx/f177aa93c265f4409aa48cb853589f539c2a44d99f4dcb2cd4f912576509af39), [b242e22a](https://stellar.expert/explorer/testnet/tx/b242e22ad5081a7f42131059735219b3fe061d75ac9b558530b888f653e2015c), [3f395cfb](https://stellar.expert/explorer/testnet/tx/3f395cfb207f0913da01be70f7b003c5de5546bced64d15ba7a8ba4e7a96a0fa), called [b8de9623](https://stellar.expert/explorer/testnet/tx/b8de9623bf302149f1e1aabcd64702d75191097c1cea97c505f3fabd84d81682) |

What Stellar refuses in a test run is never sent, so those two attempts have no transaction. While answers are locked, the page also asks drand for the key from the visitor's browser. The reply is "425 Requested future beacon".

## Run 6: a false signer, and changing who gets paid

The signers use the vault directly. A thief has Esi's key. Ama and Kofi want to pay someone new, and to give Esi's place to Yaw. This vault makes a change after a minute.

**Vault:** [`CDAHSDGBPFISKBPQS753GP72KXMA67N4MVSX4ORTJIFNNNWPMKB3WVCW`](https://stellar.expert/explorer/testnet/contract/CDAHSDGBPFISKBPQS753GP72KXMA67N4MVSX4ORTJIFNNNWPMKB3WVCW), created in [3c82c886](https://stellar.expert/explorer/testnet/tx/3c82c886353225e81edec57157e4876345770ae816d91e35560fd19bb742284f) and given 1,000 XLM in [fc88b946](https://stellar.expert/explorer/testnet/tx/fc88b94627a5b15b624f6974b57d21cb6012b405ba12ba8f07434752c9a10af9). At first it could only pay Acme.

| Step | Result | Transaction |
|---|---|---|
| Ama asks "Add Kwik Print" and Kofi asks "Replace Esi" | Neither request says an address | [11e21525](https://stellar.expert/explorer/testnet/tx/11e215251c6505b5f7ae442033616edc30ba93abacee2c3f551076e4f47a3d7a), [f1db5213](https://stellar.expert/explorer/testnet/tx/f1db52137e41f685ec3b6cdbeca0ae527a2c8920fd931ef4d077aacd1d19c40d) |
| All three seal the same address for Kwik Print | Done | [2bc79261](https://stellar.expert/explorer/testnet/tx/2bc792615009baf671fcc3846d0e805341ee320de3d261581c0fcf89f72c6f56) (Ama), [e6cb6367](https://stellar.expert/explorer/testnet/tx/e6cb636794254bc279057feadb54327dd1c2d388f2bd63e3d926712237ef8d7c) (Kofi), [a154800f](https://stellar.expert/explorer/testnet/tx/a154800f8e22fdc66654407aec68776e3baa570951975375d6601a12d4111d62) (Esi) |
| Ama and Kofi seal "replace signer Esi, new signer Yaw" | Done | [98ea24a4](https://stellar.expert/explorer/testnet/tx/98ea24a4b684c10464b1c99bf55a3cacd7460a9578fadb18329a8848eb9750e0) (Ama), [ae772a7f](https://stellar.expert/explorer/testnet/tx/ae772a7f7161334de2f90bf525523c692a75be8e00289bb5c3e8c89295d87eed) (Kofi) |
| Open "Add Kwik Print" | Everyone agreed, and **it still waits** | [7756f2b2](https://stellar.expert/explorer/testnet/tx/7756f2b2666b2c731755a0c460b5d35272bc54953044e5e2bd66d0a6e6166fe9) |
| Make the change before the wait is over | Refused: any signer can still stop it | Refused in the test run, so never sent |
| Open "Replace Esi" | It waits | [9c9641d0](https://stellar.expert/explorer/testnet/tx/9c9641d0c55fbc0884b235ae98d63e5563ad35d1e766b0122c1e1407e9c89855) |
| The thief stops it with Esi's key | Done. It works once | [ef44d3a9](https://stellar.expert/explorer/testnet/tx/ef44d3a9e614bc6e5dacc09cd517ae30c934866b99a58e2c3cd9637f173887a9) |
| The wait for Kwik Print is over | **Kwik Print is on the list,** at the address that all three wrote | [87222441](https://stellar.expert/explorer/testnet/tx/87222441dd9e46eb4c858662fe349dd556d2bd851a4e551481fb9c451cec443e) |
| Ama asks again, and she and Kofi seal the same answers | Done | [c89e0a05](https://stellar.expert/explorer/testnet/tx/c89e0a05ecf0e1355357dc537ea0c8982533f0fe963839e211f12fd61307d7e9), [b0bb7b34](https://stellar.expert/explorer/testnet/tx/b0bb7b3424588c9435d744a1ead1a73252ec6b46c6b9760d65399558ef0258fe) (Ama), [3ccc57b0](https://stellar.expert/explorer/testnet/tx/3ccc57b087862f85bc7d6787054956fce629d592e61c03a55daf2b7b72852d21) (Kofi) |
| The thief asks for "A refund", and for a second Kwik Print | Anyone who signs can ask | [e6ccb91f](https://stellar.expert/explorer/testnet/tx/e6ccb91fd0c1dd16a5e54afb88987b3a8ed66436370a45486e24ceb1530f9d4d), [e029e916](https://stellar.expert/explorer/testnet/tx/e029e916dd5a33c31194589294eb04e981d41f39e4f48c92534328d3a36c6d0a) |
| Write down another address for Kwik Print | Refused: that name is on the list already | Never signed |
| Open the second "Replace Esi" | It waits | [db59260b](https://stellar.expert/explorer/testnet/tx/db59260be717a283763d7ad196eb2fe68d50f150d86edcf77b2d43d9475a58cd) |
| The thief tries to stop it again | **Refused:** they have done that already | Refused in the test run, so never sent |
| The wait is over | **Yaw signs instead of Esi,** and both of the thief's requests are called off | [cfd06582](https://stellar.expert/explorer/testnet/tx/cfd065823867ed826b4b3cda689d65c9f90895d306be74729eaa18b62d448756) |
| The thief asks for something with the old key | Refused: only a signer can | Refused in the test run, so never sent |
| Yaw asks about "Invoice 7", and all three seal "pay Kwik Print 250 XLM" | Done | [ce1d9c8f](https://stellar.expert/explorer/testnet/tx/ce1d9c8f102eeff9b66c6217b9683e70a7c736c8665562e9fc91b82c3a1084a7), [997a7ce6](https://stellar.expert/explorer/testnet/tx/997a7ce69ae9787af09d1cb7c372c6c0d294f76401e800978080b2e12e983113) (Ama), [7c7de308](https://stellar.expert/explorer/testnet/tx/7c7de3089d224a3e8657ad8fd0d416f25c4cb3e4c81e34b205bf53801a8142be) (Kofi), [df1f9c93](https://stellar.expert/explorer/testnet/tx/df1f9c93db6b98a133dc46c88ade9b1627c7cb174506bcbdc9d52c947298f51c) (Yaw) |
| Open it | **Kwik Print is paid 250 XLM** at once | [4652de02](https://stellar.expert/explorer/testnet/tx/4652de02efdfad2f66177a0e9e813575460475780eb39037edb8b2d609495345) |

The vault ended with exactly 750 XLM.

## Run 7: changing a vault in the app

This run uses the real app, with four test wallets in four browsers. Ama, Kofi and Esi make a vault without a payee or a contract, so at first it can't pay anyone. Yaw makes a test wallet and a quantum-safe key with it, and tells the others both codes. At the end Kofi asks for such a key with one button, and keeps the same wallet. Kofi's own answer is filled in, and the others type the key themselves.

**Vault:** [`CD5OXC34GM6U5BA53YZW7FQIZNVJEG7C2S2BBGRABNBGKTTBVRBWUZTI`](https://stellar.expert/explorer/testnet/contract/CD5OXC34GM6U5BA53YZW7FQIZNVJEG7C2S2BBGRABNBGKTTBVRBWUZTI)

| Request | What they wrote | Result | Transactions |
|---|---|---|---|
| Add Kwik Print | All three: the same address | Waited a minute although everyone agreed, and then **Kwik Print was its first payee** | Asked [a930dd05](https://stellar.expert/explorer/testnet/tx/a930dd051150de3e9aa4f16000fe9db59ac7305f072ce799e6825436183668c6), sealed [743accdb](https://stellar.expert/explorer/testnet/tx/743accdb117130d73a221e72cc3fa27480ccb37385cc8335d036eaee7364a060), [30b4b8d8](https://stellar.expert/explorer/testnet/tx/30b4b8d8ed78937385f125b7a787a24cdb298d50f3d966930c4ccdefe5708c0b), [0d74caa0](https://stellar.expert/explorer/testnet/tx/0d74caa0e4522e0b56c51e7d9088cd43f8515fc3a8c7819aa9e99d44571a2f68), waiting [3d91c61a](https://stellar.expert/explorer/testnet/tx/3d91c61a8472ba6ab728efaf81d663c02eda1e0b2987ffbb7720c37d2fce05ef), changed [fb0e42cf](https://stellar.expert/explorer/testnet/tx/fb0e42cf693051809a2b75afb650bb5c95434d33798fc7d7ff09b10dee276f26) |
| Replace Esi | Ama and Kofi: Yaw, with a quantum-safe key. Esi: nothing | Waited a minute, nobody stopped it, and **Yaw signs instead of Esi** | Asked [92853ccc](https://stellar.expert/explorer/testnet/tx/92853cccaf950012cff98c8b3a18e8ead8e405a82a29c3da04ddb06cd8b6fc83), sealed [70b81bcf](https://stellar.expert/explorer/testnet/tx/70b81bcfc0a63d7890cf2011dbf964d4ca8ba57bae9bf61f3da64f80ef3229ad), [ac33ac8a](https://stellar.expert/explorer/testnet/tx/ac33ac8a37fb05ad2fdb08185dd6e6327789fc787de2b618e2afa6f436d10da6), waiting [06675601](https://stellar.expert/explorer/testnet/tx/0667560145bb5e83b888e16f6371c2bd9a51ef35fa727db6c4600713cd0515f8), changed [6e23632d](https://stellar.expert/explorer/testnet/tx/6e23632d1e969afb428f9da5c846901d8d21c6682a6bb740242bbd2ea8b5e385) |
| Lamps | Nobody had answered yet | **Called off** when the signers changed | Asked [6e5d436b](https://stellar.expert/explorer/testnet/tx/6e5d436b26f7e76d0135da4ad86b7eb4edf08086a88ec607b22642a9e52087c2) |
| Invoice 7 | Ama, Kofi and Yaw: Kwik Print, 250 XLM | **Paid at once** | Asked [03bc9c80](https://stellar.expert/explorer/testnet/tx/03bc9c80a83d966033f4d72935007ef0bd9a5b419af91c8bf7c4a680b303616b), sealed [f02ac8fa](https://stellar.expert/explorer/testnet/tx/f02ac8fa4cc386e4accc7fe4df0487a300e7cc561928549f9311de15db7a91e0), [93f54828](https://stellar.expert/explorer/testnet/tx/93f548286dfa6cb2967413b3f422a561e7b87c7f589bfe71de9f0bc83fbc03e9), [4406052e](https://stellar.expert/explorer/testnet/tx/4406052e4307c6c92017e702c1b3d5e5182f18dd40c61f9a3e503656bb33f09c), paid [c2311d13](https://stellar.expert/explorer/testnet/tx/c2311d136d0a805be1a938217e3abedf90bc6f945065a2b3752297fd16e02365) |
| Quantum-safe key for Kofi | All three: Kofi's own address, and the new key | Waited a minute, and **Kofi's answers need both signatures from now on** | Asked [75f173af](https://stellar.expert/explorer/testnet/tx/75f173afb38800a446c0cab4112f9935e9082b7196e367f2c5b84e51a5e9ccf0), sealed [d5de2506](https://stellar.expert/explorer/testnet/tx/d5de250673799e737933323a464f2c763660050e572524a5ef4957c0454aa20b), [4bc1144b](https://stellar.expert/explorer/testnet/tx/4bc1144b1e7a58299f8c9dec90da2b73307b4b9f084133137003053318c75be7), [95f9ef5b](https://stellar.expert/explorer/testnet/tx/95f9ef5be96712aef50871b79eefa3ae63682e87ca63c49da8c606e65f8caadd), waiting [a2851a79](https://stellar.expert/explorer/testnet/tx/a2851a796e94635b8c4ebbfa022d4a8879e95e2c6be8f60fdac48d80c78d9eaa), changed [ceeab58e](https://stellar.expert/explorer/testnet/tx/ceeab58efe86d583b6e25fefbbb807d09c7e77b74b842f4aaa8c1e627729253f) |
| Invoice 8 | All three: Kwik Print, 50 XLM. Kofi and Yaw sign with both keys | **Paid at once** | Asked [29a8bc3d](https://stellar.expert/explorer/testnet/tx/29a8bc3d4cd47bcffb82d24f248dd4ddd83070cd1860c5ca31d3d229eeb03872), sealed [35b82960](https://stellar.expert/explorer/testnet/tx/35b82960872895e9aff6e7a4f5d1acfdc5e76da54b6b98d52df8cd314f7e1b66), [5975cb29](https://stellar.expert/explorer/testnet/tx/5975cb298fc3156f7c5b785fe911820dd3189a36dabcb361d80917da4760b538), [b171ae9c](https://stellar.expert/explorer/testnet/tx/b171ae9c4a8ea4fea5c025f2998f75c9cf8f86e0bfab5b96aa601a51b8467790), paid [925e16a4](https://stellar.expert/explorer/testnet/tx/925e16a42071dbc8bca01de59809ff90ce1e77024ae6a27a57f39ab8f66dc26e) |

After the signers changed, Esi's page no longer let her ask for anything. The page of Invoice 8 names Kofi and Yaw as the ones who signed with both keys. The page of Invoice 7, from before Kofi had one, still names only Yaw. A backend that first sees this vault today says nothing there, because it can't know who had which key at the time. Each browser compared its page with the vault itself and found no difference, and none of them showed an error.

## Run 8: reminders on three devices

This run uses the real app and the real way a reminder travels. Ama, Kofi and Esi each have a Chrome of their own and turn on reminders. The backend sends each one through Google's notification service to that Chrome, which shows it.

**Vault:** [`CDRSNPWM6WE6JJINIJ2ORTZZFJ2S5BQTHYP4FRXSLSSKBZRFJ4HYOUOM`](https://stellar.expert/explorer/testnet/contract/CDRSNPWM6WE6JJINIJ2ORTZZFJ2S5BQTHYP4FRXSLSSKBZRFJ4HYOUOM)

| Moment | What the devices showed | Transactions |
|---|---|---|
| Ama asks about "Invoice 1042" | Kofi's and Esi's: "Studio money: Invoice 1042. Answer before 6:25 PM." Ama's: nothing | Asked [38a7094f](https://stellar.expert/explorer/testnet/tx/38a7094f09799361d3cf32747e721073ad773fc35ca34a81ffb14e120cb09c6e) |
| Ama and Kofi write the same, and Esi another amount, so it waits | All three: "Studio money: Invoice 1042 is waiting. You can stop it until 6:26 PM." | Sealed [19481911](https://stellar.expert/explorer/testnet/tx/19481911c22a8a6f42437ace575a10fd6646acbbc1d679fa4379c510498e44ea), [c65011c8](https://stellar.expert/explorer/testnet/tx/c65011c8a7febabe251e88282416bbccfd4eb60495efe4df4aaba90dfe733438), [5a1620ca](https://stellar.expert/explorer/testnet/tx/5a1620ca7857ba3b3f15eac8ada357b8d6fa8ce0fea20ed414a8b3d776628637), waiting [701b6316](https://stellar.expert/explorer/testnet/tx/701b6316fa66d52db8b149be68aa18789cf5b0220a1959ed0246f7ad80d4c7f6) |
| Esi stops it | Nothing more | Stopped [6203fadc](https://stellar.expert/explorer/testnet/tx/6203fadc2ab735edc6e7154cf547957aa2a5b6e1adb9005f9ac9efbe4b7109d2) |
| Kofi turns reminders off, and Ama asks about "December rent" | Esi's: "Studio money: December rent. Answer before 6:28 PM." Kofi's: nothing | Asked [ff0945fb](https://stellar.expert/explorer/testnet/tx/ff0945fbdf062a23c3d61fe9cacaa21bff20400ce4f02bafb92277d33586a581) |

## Run 9: two fire drills

A [fire drill](architecture.md#fire-drills) is a request like any other, so the contract doesn't know that it is one. The first uses the real app: Ama checks her practice bill, Kofi doesn't, and Esi never answers. In the second everyone answers correctly, and Esi signs with both keys.

| Vault | What they signed | Result | Transactions |
|---|---|---|---|
| [`CB7S7PA76REO4UVUQ4UU7L63XFVIZLGMA4CBDCPGS7IYAWG5KHDV7ZBC`](https://stellar.expert/explorer/testnet/contract/CB7S7PA76REO4UVUQ4UU7L63XFVIZLGMA4CBDCPGS7IYAWG5KHDV7ZBC) | Ama, about a real bill: it's real. Kofi, about another real bill: it's false. Esi: nothing | **"1 of 3 passed", and nothing paid.** The vault still has its 1,000 XLM | Asked [5bf2705e](https://stellar.expert/explorer/testnet/tx/5bf2705ef746d5d9c86dcbdf41ff5903f28f49881b47bc727c1715e1e8e20219), sealed [fc66fd2d](https://stellar.expert/explorer/testnet/tx/fc66fd2d70625d747351b81c9535fd9537a44ae933e920de0928256520afe471), [5b569f82](https://stellar.expert/explorer/testnet/tx/5b569f8238ea6ce335ec034c6791ff55f983abbef90aff58473111286b036ce3), opened [070820a9](https://stellar.expert/explorer/testnet/tx/070820a99aa020a186c36ca9f34c101cc6d9be6307262ebc6ddb04688b166895) |
| [`CCVK2BX4PRREU2WFYJT7Q2RDLYH46WUSHP6KKKLWYZCSC5USHGJYQ42C`](https://stellar.expert/explorer/testnet/contract/CCVK2BX4PRREU2WFYJT7Q2RDLYH46WUSHP6KKKLWYZCSC5USHGJYQ42C) | Ama and Esi, about false bills: they're false. Kofi, about a real one: it's real | **"Everyone passed", and nothing paid,** because the three right answers name three different amounts. This vault still has its 1,000 XLM too | Asked [4ea02b7c](https://stellar.expert/explorer/testnet/tx/4ea02b7c8f102791d02147cc06f150b31b6f60ceffbb0e7939c0edd821433cfc), sealed [85fef6ac](https://stellar.expert/explorer/testnet/tx/85fef6ac34c55687f5f7f88a58f2ace8ecba33a3f9475910e8cc724e7ea6cad9) (Ama), [f2516195](https://stellar.expert/explorer/testnet/tx/f2516195877d5cfb2a70ca5ef7a2d8ed5ed8bb978a3e34e1a395169c720be3f1) (Kofi), [de1d23eb](https://stellar.expert/explorer/testnet/tx/de1d23eb14891b5cc100ae9d0ec9ecc6eaa60af7e66887475e033511ff40577b) (Esi), opened [2c9516e5](https://stellar.expert/explorer/testnet/tx/2c9516e539e176a726d037a75c9e3c901f40e631ded9441036b344a3a29353ca) |

After the first drill, someone who isn't a signer downloaded the records. They say who was right, who was wrong and who didn't sign, and link to all four transactions.

## Run 10: the app online

Three signers with test wallets made a multisig in the app that anyone can open, https://lionmouth.vercel.app. Esi's wallet also made a quantum-safe key, so Esi signs with both.

**Vault:** [`CCBWK65CMKB6MNNQ2STAN3F3VRYCAZXACOVXA3VBBAEULYJ66ULUQPQX`](https://stellar.expert/explorer/testnet/contract/CCBWK65CMKB6MNNQ2STAN3F3VRYCAZXACOVXA3VBBAEULYJ66ULUQPQX). It is open to [read in the app](https://lionmouth.vercel.app/v/CCBWK65CMKB6MNNQ2STAN3F3VRYCAZXACOVXA3VBBAEULYJ66ULUQPQX).

| Request | What they wrote | Result | Transactions |
|---|---|---|---|
| Invoice 1042 | All three: pay Acme 250 XLM | **Paid at once** | Asked [863985cf](https://stellar.expert/explorer/testnet/tx/863985cf1069f582242fb7c84e2c64392f24ed74c3433fc983392aafc0e1153d), sealed [e5f067cb](https://stellar.expert/explorer/testnet/tx/e5f067cba4c0015dfcd04f746ed3202a65cb02709dbdc61dcf6b9e5c94ed66b0), [cbb4a889](https://stellar.expert/explorer/testnet/tx/cbb4a8892b84c5cf4242141e23a7c7278a2f582664320dd7109dda4cdece2c6f), [915cc4c0](https://stellar.expert/explorer/testnet/tx/915cc4c0c30b50fc7b953a643abfaa3acf6628c73f5e4567e4edeafd9348c743), opened [9dbb239c](https://stellar.expert/explorer/testnet/tx/9dbb239ce1297956a60032cc9ecfa656c821218245e4d5e021c8749c39f8a7e1) |
| Put savings to work | All three: deposit 400 XLM in the pool | **Called at once** | Asked [2a7468e7](https://stellar.expert/explorer/testnet/tx/2a7468e7cd1fd90b17a3573e82423bbb20d7c233586899b72df33d80a1aa9eb8), sealed [ee58c525](https://stellar.expert/explorer/testnet/tx/ee58c525d2f5246fc4ec6cbe7c06709a4faca02de1644216feef0bd26d02a24c), [3b7d315d](https://stellar.expert/explorer/testnet/tx/3b7d315d8461ddf22883f6e0747339873813b6255216f60f054d9090abe5becf), [546a31f0](https://stellar.expert/explorer/testnet/tx/546a31f08c013513d0b0ac40f27108c13dbc589387655e1a58b585e6839dccf4), opened [f50812a2](https://stellar.expert/explorer/testnet/tx/f50812a2bb822bfc41f6851a2744474abed67fda86d4536dad2d8f430337153d) |
| Fire drill | Ama knew that a bill was real, and Kofi that one was false. Esi took a real one for a false one | **"2 of 3 passed", and nothing paid** | Asked [08f2ea83](https://stellar.expert/explorer/testnet/tx/08f2ea83c2f8accb9fc78cf7347b2a54d822759dee9a3ad047723c380fb27529), sealed [524d4d21](https://stellar.expert/explorer/testnet/tx/524d4d21b187e8481c1110abae924051b4bf5881c548ee55204bdf404bb28d45), [2d0a51c9](https://stellar.expert/explorer/testnet/tx/2d0a51c9e7284989a0d68708c0cd280492033917c24771e1ec40630f8e5c121e), [b3d9101d](https://stellar.expert/explorer/testnet/tx/b3d9101d7153667de0f14561ed76d3a90eb3299c89a57de705e60f59d13021a6), opened [83b7ba9e](https://stellar.expert/explorer/testnet/tx/83b7ba9e04f2a8e3b95fd66305db733d887a64b863de1d12a16d93794dac2528) |
| Suspicious deposits | All three: `set_paused`, paused yes, and that no money may leave | **Called at once.** The pool takes no more deposits | Asked [1998d58a](https://stellar.expert/explorer/testnet/tx/1998d58a9be2ecafc4541471bc86a0ecd3314f0f5d9c44266d8b7a0da3e6f427), sealed [4cf63c4a](https://stellar.expert/explorer/testnet/tx/4cf63c4a32dbff3245824ffed7cb66c91d64e1da85529c14c675a7cfd12c61a3), [6b4ba8b2](https://stellar.expert/explorer/testnet/tx/6b4ba8b22caf5df6751f6a999ffeacf9d539be28e22210d6d263fac024db9ea3), [b49ffe04](https://stellar.expert/explorer/testnet/tx/b49ffe047c0cb0274c0bfe1d30ec1992ae7a512c4a4396fdbcba7da720a48044), opened [286c1cdb](https://stellar.expert/explorer/testnet/tx/286c1cdb2c086df5671ddf15457ce359fcd0bcd9951dbeb3f111fa36cecac383) |
| Add Yaw | All three: the same address, and that 3 of the 4 must match from then on | Waited a minute although everyone agreed, and then **Yaw was the fourth signer** | Asked [cdd13b81](https://stellar.expert/explorer/testnet/tx/cdd13b817614eab960a0f5dd1404ce859b0b467aba5842108c2713a2a6c579da), sealed [ad154e19](https://stellar.expert/explorer/testnet/tx/ad154e19f77e1c92b4ab184a21650af808f211be8605844813563705fb06f47d), [0277eb77](https://stellar.expert/explorer/testnet/tx/0277eb7791f1655e6967b1aa2e5bf02ab60fe3caa89f3cfff0dda843ece74f22), [58a161b1](https://stellar.expert/explorer/testnet/tx/58a161b16211fe00b8a13b11d762b44d5ed1188b98adcb830f8b88a1e28c6f3b), opened [edc244d9](https://stellar.expert/explorer/testnet/tx/edc244d95b392843ce7e7116f4b510e01e2da3314426fcdadd4afe3397e233a8), changed [59f0b703](https://stellar.expert/explorer/testnet/tx/59f0b7039faf2a405989577d931fc10882bc82ba6352172493ce3bad7c035f73) |

The vault ended with exactly 350 XLM.

Then someone tried to rob a multisig on the same site, by sending Kofi a false bill for 400 XLM. Ama and Esi wrote what Acme had really asked for, so Kofi stood out. It waited a minute, and **Acme got its 10 XLM**. The thief got nothing.

**Vault:** [`CAIXZQ52TLJHN2J4AFYXMBGQCRUAIGRLKIQNDVEFGMBWXUDKMYPANGBI`](https://stellar.expert/explorer/testnet/contract/CAIXZQ52TLJHN2J4AFYXMBGQCRUAIGRLKIQNDVEFGMBWXUDKMYPANGBI). Asked [71589e39](https://stellar.expert/explorer/testnet/tx/71589e39a1de0f87145b1f4d9a968f82e5e71f69c72c39582658a7bc20521dab), sealed [152dca76](https://stellar.expert/explorer/testnet/tx/152dca76041e988731665d026d7498e38192cf03a1b351f4cd44d759b7e8fc3d), [e4921448](https://stellar.expert/explorer/testnet/tx/e492144835d9d5049efc786439687facd3b99cf19e626bb2436eefda59ea2bb5), [dc5482ea](https://stellar.expert/explorer/testnet/tx/dc5482ea651ce6e1d5228cc3f7c73a04b3167e4e319723adab7aa1235000ad2c), opened [dd72c8cf](https://stellar.expert/explorer/testnet/tx/dd72c8cf7911de9251cc9bf2fb2d50c513336a6dc092efd6fc13132ab81ce7de), paid [41f5d0c6](https://stellar.expert/explorer/testnet/tx/41f5d0c62ac8b28ca8c4cba046e61f8a088af4c989804244d2eac80c6b552912).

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
