# SOW §6.3 success metrics (story 5.05)

**10 of 11 met.** (exit 0)

Measured 2026-12-17T15:57:35Z on Stellar testnet, read-only: API `https://orizons.xyz`, backend `https://orizon-agents-be-stellar.onrender.com`, frontend `https://orizons.xyz`, RPC `https://soroban-testnet.stellar.org`, Horizon `https://horizon-testnet.stellar.org`, GitHub `https://api.github.com`.

Outside operators' agent ids, wallets and transaction hashes are held back until each operator's consent to publish them is recorded: a row that would link them links the Ecosystem page instead. The counts are unchanged.

| # | Category | Metric (SOW) | Target | Achieved | Status |
|---|---|---|---|---|---|
| m01 | Adoption targets | Externally-operated agents registered on Testnet | ≥ 2 | 1711 | **Met** |
| m02 | Adoption targets | Unique external operator wallet addresses | ≥ 2 | 1705 | **Met** |
| m03 | Transaction targets | Workflows routed to external agents & settled on Testnet | ≥ 3 | 0 | **Not met** |
| m04 | Transaction targets | On-chain USDC settlements (charges) recorded | ≥ 3 | 40 | **Met** |
| m05 | Transaction targets | Dispute → partial-refund settlements | ≥ 1 | 2 | **Met** |
| m06 | Technical milestones | Permissionless AgentRegistry.register flow live on the dApp | Yes | Yes | **Met** |
| m07 | Technical milestones | Reputation-gated routing (reads avg_bps, applies a floor) live | Yes | Yes | **Met** |
| m08 | Technical milestones | Automated dispute window + partial-credit refund live | Yes | Yes | **Met** |
| m09 | Technical milestones | Public "List your agent on Orizon" integration guide published | Yes | Yes | **Met** |
| m10 | Technical milestones | 3–5 min demo video published | Yes | Yes | **Met** |
| m11 | Technical milestones | All source code released under MIT License | Yes | Yes | **Met** |

## m01. Externally-operated agents registered on Testnet

- **Target** ≥ 2; **achieved** 1711; **met**.
- **How it was measured:** Read every agent the AgentRegistry contract lists, with its owner, straight from testnet. An agent counts only if its owner is neither one of the team's wallets (the committed register) nor a key the platform runs (network admin, dispatch signer, ratings signer and scorer, registry admin, escrow settler and admin, ledger scorer, attestation sealer).
- **Counted:** 1711; **excluded:** 29.
- **Proof:**
  - [AgentRegistry contract (every registered agent)](https://stellar.expert/explorer/testnet/contract/CAPHXWU53UZUZJGV7IAE57NNMH3YYB5MTWO6YA53KKMXSFVLOITBJ3GQ)
  - [Registration of orizon_batch by the team's contract admin and v1 escrow settler — 2026-04-20 (excluded: team wallet)](https://stellar.expert/explorer/testnet/tx/db278c17683d6f522fd96499cf9b85fcb58861134b73220ccf42fa948e6dcd31)
  - [Registration of sign_probe_bb5c12 by the team's audit and registration probe key — 2026-09-07 (excluded: team wallet)](https://stellar.expert/explorer/testnet/tx/416bea4f83e5afd9fc80e38c75ba4b1050031a2d590b0fe6232aa00d6a846393)
  - [Registration of w1_audit_a7x by the team's audit and registration probe key — 2026-09-07 (excluded: team wallet)](https://stellar.expert/explorer/testnet/tx/523f71b80dc8e4ecf8e8c5684d3c79b521009d8b010f24d407b0856a3111c6ef)
  - [Registration of Testing_Agent by the team's contract admin and v1 escrow settler — 2026-09-12 (excluded: team wallet)](https://stellar.expert/explorer/testnet/tx/5c29f186132067a67cc43819b580f9fc031a3ff3ae9fbd3ecb92340736a07f96)
  - [Registration of dan_w1_probe by the team's contract admin and v1 escrow settler — 2026-09-12 (excluded: team wallet)](https://stellar.expert/explorer/testnet/tx/f07aab3e17afeca65c30719962bba5cc0f97bf58e22f659e429c3e8b44198a78)
  - [Registration of spike_97437 by the team's x402 escrow spike key (2026-09-15), random throwaway — 2026-09-15 (excluded: team wallet)](https://stellar.expert/explorer/testnet/tx/3ca237c00bb1fd78fbf8b95fccdd7e46de61fe82bf4ce8558b8231b9c4a705c4)
  - [Registration of algorex by the team's contract admin and v1 escrow settler — 2026-09-17 (excluded: team wallet)](https://stellar.expert/explorer/testnet/tx/7e3b6c02731906ddb685b080f11c63e0c1c2665a7bad0f0836bfa7ee5d83c872)
  - [Registration of calculatorai by the team's contract admin and v1 escrow settler — 2026-09-17 (excluded: team wallet)](https://stellar.expert/explorer/testnet/tx/0741a0822b6976f88a4582ffc65f1528004a9a5c3c544171e4be7ba099b1c8aa)
  - [Registration of uat605_ext_op by the team's QA throwaway operator key — 2026-09-17 (excluded: team wallet)](https://stellar.expert/explorer/testnet/tx/64ad14cd6516a93b8a2e9e2564bd5cc15c0d9ccfc74ede2694cd7fa47f11fa3e)
  - [Registration of algorex_v2 by the team's contract admin and v1 escrow settler — 2026-09-19 (excluded: team wallet)](https://stellar.expert/explorer/testnet/tx/c8840988eca84505416ee1fd74aff1e85c4d75a001e2dec191b20a781cc688af)
  - [Registration of keyboardai by the team's contract admin and v1 escrow settler — 2026-09-22 (excluded: team wallet)](https://stellar.expert/explorer/testnet/tx/c549200b258b790f79eebcdd09bf38e7f2af37b08e96cfdc652686988ea17b9d)
  - [Registration of uat624_ext_op by the team's QA throwaway operator key — 2026-09-24 (excluded: team wallet)](https://stellar.expert/explorer/testnet/tx/e3f58a1275ae6be15b6b20e852864a39ec81f7126d6e719a8adcba462e8fce1b)
  - [Registration of 3D_Artbot by the team's contract admin and v1 escrow settler — 2026-09-29 (excluded: team wallet)](https://stellar.expert/explorer/testnet/tx/fc30cd93c316f46f1692ca95df51b82a6d14f9a270a7743d3932787db0e84f3c)
  - [Outside operators' agents, on the Ecosystem page. Their agent ids, wallets and transaction hashes are held back until each operator's consent to publish them is recorded](https://orizons.xyz/app/ecosystem)
  - [Registration of faulty_test_v2 by the team's x402 escrow spike key (2026-09-15), random throwaway — 2026-09-30 (excluded: team wallet)](https://stellar.expert/explorer/testnet/tx/2f01f2c88205a26263ee4b17e5331ba48ecfccb44b9e9cd690202cd036a81191)
  - [Registration of qa607_hang by the team's QA test operator key (story 6.07) — 2026-10-02 (excluded: team wallet)](https://stellar.expert/explorer/testnet/tx/bf75ab7a280c4097b0414b50b11315090cdf106d3c280277a2db047df9bf229c)
  - [Registration of qa607_ok by the team's QA test operator key (story 6.07) — 2026-10-02 (excluded: team wallet)](https://stellar.expert/explorer/testnet/tx/918b8b184dc7a2315ad91705a7e3cb8cb865540b681d3b8ed0f4d5b8bad32dac)
  - [Registration of agt_01h8 by the team's platform treasury (built-in agents' payee) — 2026-10-09 (excluded: team wallet)](https://stellar.expert/explorer/testnet/tx/415aeca415f06f7631cfff7c229d9d702edc55854a89d2bbabd0de905dc62eb3)
  - [Registration of agt_02k2 by the team's platform treasury (built-in agents' payee) — 2026-10-09 (excluded: team wallet)](https://stellar.expert/explorer/testnet/tx/064017f094c29f4b43eea03866b825d86e32041e4d6d2a577429c39c06c0168f)
  - [Registration of agt_03d9 by the team's platform treasury (built-in agents' payee) — 2026-10-09 (excluded: team wallet)](https://stellar.expert/explorer/testnet/tx/90881be5ce6b218df062a08e413ea7a99ed4af50bbc1121a3e0b9024ba334bf7)
  - [Registration of agt_04m1 by the team's platform treasury (built-in agents' payee) — 2026-10-09 (excluded: team wallet)](https://stellar.expert/explorer/testnet/tx/58a82887bf46995d2e869bdb905bd4673143ac99f5c4c93fcceb6fbe5e71ab48)
  - [Registration of agt_05x7 by the team's platform treasury (built-in agents' payee) — 2026-10-09 (excluded: team wallet)](https://stellar.expert/explorer/testnet/tx/0e13538c317f49d213b9a71db1bfca59481250d770c21ea686f486b5a9f94d1e)
  - [Registration of agt_06q4 by the team's platform treasury (built-in agents' payee) — 2026-10-09 (excluded: team wallet)](https://stellar.expert/explorer/testnet/tx/bdb8532c0fb66832a492d352582a4d23d48fb983bd81d9188e0364dd9f4ad08f)
  - [Registration of agt_07w3 by the team's platform treasury (built-in agents' payee) — 2026-10-09 (excluded: team wallet)](https://stellar.expert/explorer/testnet/tx/32db0bbd9f9844941598ddb20f2f5159cbdf5a9bb8606179c8c5c62ae114e4eb)
  - [Registration of agt_08j2 by the team's platform treasury (built-in agents' payee) — 2026-10-09 (excluded: team wallet)](https://stellar.expert/explorer/testnet/tx/cb21c58af00f02015c92339eb2835f17805f9c75323d5fe88ec1247ec30d89eb)
  - [Registration of agt_09l5 by the team's platform treasury (built-in agents' payee) — 2026-10-09 (excluded: team wallet)](https://stellar.expert/explorer/testnet/tx/3398e69d7f05e585e8b42dfb643d64928b88c8aa6c4cd0137f7082b62d52562a)
  - [Registration of agt_10b6 by the team's platform treasury (built-in agents' payee) — 2026-10-09 (excluded: team wallet)](https://stellar.expert/explorer/testnet/tx/6ae635f3b2ff9f4cb9ddf164bcc2c63f244196f7b6720bf202fbde7183cd7f0f)
  - [Registration of agt_11c0 by the team's platform treasury (built-in agents' payee) — 2026-10-09 (excluded: team wallet)](https://stellar.expert/explorer/testnet/tx/499127836d3f38adc05fccc83f86dd50e0df653e64e79e0c5dcb6c33433a9839)
  - [Registration of agt_12r0 by the team's platform treasury (built-in agents' payee) — 2026-10-09 (excluded: team wallet)](https://stellar.expert/explorer/testnet/tx/cee08aa273bd719e29e26e690bb3b10e9083e848dc7ed38b151a5d717aa140aa)
  - [Registration of Dan_Reviewer_Agent by the team's contract admin and v1 escrow settler — 2026-12-12 (excluded: team wallet)](https://stellar.expert/explorer/testnet/tx/5466555d3d4a9ca628fe66b95f89025b0afb331c813444f73ff5668305288764)

## m02. Unique external operator wallet addresses

- **Target** ≥ 2; **achieved** 1705; **met**.
- **How it was measured:** The distinct owner wallets of the registered agents, each checked the same way as the row above. A wallet counts only if it is neither one of the team's wallets (the committed register) nor a key the platform runs (network admin, dispatch signer, ratings signer and scorer, registry admin, escrow settler and admin, ledger scorer, attestation sealer).
- **Counted:** 1705; **excluded:** 7.
- **Proof:**
  - [Outside operators' agents, on the Ecosystem page. Their agent ids, wallets and transaction hashes are held back until each operator's consent to publish them is recorded](https://orizons.xyz/app/ecosystem)
  - [The team's QA test operator key (story 6.07) — owns qa607_hang and qa607_ok (excluded: team wallet)](https://stellar.expert/explorer/testnet/account/GBE6AUTEQDC7HN2453JY4SCPMMGDVAXIX7IOXLQM7K3KTVLL5R3UOQ4J)
  - [The team's QA throwaway operator key — owns uat605_ext_op and uat624_ext_op (excluded: team wallet)](https://stellar.expert/explorer/testnet/account/GBWMD26IB6CMG3JO3HU7SD7ZJSTF4BIJ5JS77ANMLJ52M6FV6K3J7BQJ)
  - [The team's audit and registration probe key — owns sign_probe_bb5c12 and w1_audit_a7x (excluded: team wallet)](https://stellar.expert/explorer/testnet/account/GBI2I3WLMP2Q6L26G7CBKRPP5WJ6G3GGYJHWALOJ7D6EBRGL5OZAADBH)
  - [The team's contract admin and v1 escrow settler — owns 9 agents (excluded: team wallet)](https://stellar.expert/explorer/testnet/account/GA7AI5TAJEZA27I666DSJC4MUJYBEWUYNNZWPU7R2ONA7IZQVO6R5OQV)
  - [The team's platform treasury (built-in agents' payee) — owns 12 agents (excluded: team wallet)](https://stellar.expert/explorer/testnet/account/GDOGIRT73NAQ7VRCIOK7G76EK7MAOC55EDT5GG4EKRE4VPVWSWG7KSP3)
  - [The team's x402 escrow spike key (2026-09-15), random throwaway — owns spike_97437 (excluded: team wallet)](https://stellar.expert/explorer/testnet/account/GA5LEGIRHKZGDKGQ4XHBEMU2Z7BGDX7AE2XUWDXB3V6TCOVTD2LZMQ2M)
  - [The team's x402 escrow spike key (2026-09-15), random throwaway — owns faulty_test_v2 (excluded: team wallet)](https://stellar.expert/explorer/testnet/account/GB4K6YRHDHB2HHNM3E7UUZJU5JP3MSQE3GXKMEA5IT4AM45D23YKAYKK)

## m03. Workflows routed to external agents & settled on Testnet

- **Target** ≥ 3; **achieved** 0; **not met**.
- **Why not:** 1711 agents owned by outside operators are registered, but no workflow paid to one has settled since the sprint began on 2026-09-07. Of the 1711 agents owned by outside operators, 1 is bound to an endpoint, per the live adoption report.
- **How it was measured:** Walked every id each escrow contract has issued (its id counter numbers every authorization and receipt, so this does not depend on how long the network keeps events) and read each receipt and the payer that authorized it. A v1 charge and each payout of a v2 settle count as one charge. A charge is excluded when it is a self-payment (the payer owns the agent, is the escrow's settler, or is a platform key) or settled before the sprint began on 2026-09-07. Testnet settles in native XLM, not USDC: the escrow's payment asset is the native XLM asset contract. A workflow counts when at least one of its counted charges paid an agent owned by an outside operator; several charges of one job are one workflow.
- **Counted:** 0; **excluded:** 74.
- **Proof:**
  - [PaymentEscrow v2 contract (live) (every charge it recorded)](https://stellar.expert/explorer/testnet/contract/CCNO5TENCK3EK532I3OZLZ63323FEEULPAKJ74CUP3JZK3XQINRQ5VC4)
  - [PaymentEscrow v1 contract (every charge it recorded)](https://stellar.expert/explorer/testnet/contract/CBJPTMAPMGODGZCZ2IMEQSRUX3WGUXNMKDTNN2KMJ3NFGYZ5OJ5525PI)
  - [Charge of 0.114 XLM to orizon_batch on the v1 escrow — 2026-05-13 (excluded: self-payment (the payer owns the agent); settled before the sprint began on 2026-09-07; the agent is owned by the team's contract admin and v1 escrow settler)](https://stellar.expert/explorer/testnet/tx/3765fb1558afa23f4c9145614c4e2b053adafd2f0bc1ba81c358ee12303be56d)
  - [Charge of 0.168 XLM to orizon_batch on the v1 escrow — 2026-05-13 (excluded: self-payment (the payer owns the agent); settled before the sprint began on 2026-09-07; the agent is owned by the team's contract admin and v1 escrow settler)](https://stellar.expert/explorer/testnet/tx/2eec8282585c17ee1d6dd00136f67a3bcd2380adf40277ac82b5053c2e507e7a)
  - [Charge of 0.168 XLM to orizon_batch on the v1 escrow — 2026-05-14 (excluded: self-payment (the payer owns the agent); settled before the sprint began on 2026-09-07; the agent is owned by the team's contract admin and v1 escrow settler)](https://stellar.expert/explorer/testnet/tx/33b575dd1ad9706a6be6e287016e4b84a2c205c166eb5c782faf0d4d0095f496)
  - [Charge of 0.168 XLM to orizon_batch on the v1 escrow — 2026-05-14 (excluded: self-payment (the payer owns the agent); settled before the sprint began on 2026-09-07; the agent is owned by the team's contract admin and v1 escrow settler)](https://stellar.expert/explorer/testnet/tx/33655a7f9fe16cb09d335d086fbeb06084f6a437e30b0420058f49464aef343e)
  - [Charge of 0.168 XLM to orizon_batch on the v1 escrow — 2026-05-18 (excluded: self-payment (the payer owns the agent); settled before the sprint began on 2026-09-07; the agent is owned by the team's contract admin and v1 escrow settler)](https://stellar.expert/explorer/testnet/tx/5c00b766b79eb6eb7d583ebe5cebb6cfe6aaf9a4f9148b09bc5116d8c591fef3)
  - [Charge of 0.168 XLM to orizon_batch on the v1 escrow — 2026-06-09 (excluded: self-payment (the payer owns the agent); settled before the sprint began on 2026-09-07; the agent is owned by the team's contract admin and v1 escrow settler)](https://stellar.expert/explorer/testnet/tx/008b9279ae24e5f6934c971f5d4203c914042556852a6dd993edaf9ad678b511)
  - [Charge of 0.168 XLM to orizon_batch on the v1 escrow — 2026-06-09 (excluded: self-payment (the payer owns the agent); settled before the sprint began on 2026-09-07; the agent is owned by the team's contract admin and v1 escrow settler)](https://stellar.expert/explorer/testnet/tx/1e38fd4a742acfc760fcbb64d40734b47b3721e68443b8026494d42757ce1180)
  - [Charge of 0.168 XLM to orizon_batch on the v1 escrow — 2026-06-09 (excluded: self-payment (the payer owns the agent); settled before the sprint began on 2026-09-07; the agent is owned by the team's contract admin and v1 escrow settler)](https://stellar.expert/explorer/testnet/tx/7932846bfa9d8e1b5c4b448f9a70e8d391f5dead7413764e253a886b90f99cc2)
  - [Charge of 0.01 XLM to calculatorai on the v2 escrow — 2026-09-30 (excluded: the agent is owned by the team's contract admin and v1 escrow settler)](https://stellar.expert/explorer/testnet/tx/f0674419992bdf30cf730139e54e4cdd985e32b43ee15c91733e08424a8d1235)
  - [Charge of 0.01 XLM to calculatorai on the v2 escrow — 2026-09-30 (excluded: the agent is owned by the team's contract admin and v1 escrow settler)](https://stellar.expert/explorer/testnet/tx/785428bf6552208750b375703556c534da557dccd64df8d1db7f954a04ca554b)
  - [Charge of 0.01 XLM to calculatorai on the v2 escrow — 2026-09-30 (excluded: the agent is owned by the team's contract admin and v1 escrow settler)](https://stellar.expert/explorer/testnet/tx/0ada07084b5aa1c196fb8e45b15d3712dcbefaf320a315a84e8cf2ab7adc556b)
  - [Charge of 0.01 XLM to calculatorai on the v2 escrow — 2026-09-30 (excluded: the agent is owned by the team's contract admin and v1 escrow settler)](https://stellar.expert/explorer/testnet/tx/eb118e0b679aa8f88c680cf6095b9718f014ecf67344d6393d5d1f2eb4d2a24b)
  - [Charge of 0.2 XLM to keyboardai on the v2 escrow — 2026-09-30 (excluded: the agent is owned by the team's contract admin and v1 escrow settler)](https://stellar.expert/explorer/testnet/tx/19f3420ddb5232a8328c66ec57c1e34890d09a38350e172fdfd9ce8d04a83397)
  - [Charge of 0.012 XLM to agt_01h8 on the v2 escrow — 2026-10-09 (excluded: the agent is owned by the team's platform treasury (built-in agents' payee))](https://stellar.expert/explorer/testnet/tx/f95747c54dae7dc2d3add4f6b092fd3b156514ab1159bcb7adb115668815aec6)
  - [Outside operators' agents, on the Ecosystem page. Their agent ids, wallets and transaction hashes are held back until each operator's consent to publish them is recorded](https://orizons.xyz/app/ecosystem)
  - [Charge of 0.009 XLM to agt_05x7 on the v2 escrow — 2026-10-24 (excluded: self-payment (the payer is the platform's network admin key); the agent is owned by the team's platform treasury (built-in agents' payee))](https://stellar.expert/explorer/testnet/tx/20a0775f72194c226cd823c696b1b2feac69a014a76b7bed2888d46d56b492c2)
  - [Charge of 0.012 XLM to agt_01h8 on the v2 escrow — 2026-10-24 (excluded: self-payment (the payer is the platform's network admin key); the agent is owned by the team's platform treasury (built-in agents' payee))](https://stellar.expert/explorer/testnet/tx/20a0775f72194c226cd823c696b1b2feac69a014a76b7bed2888d46d56b492c2)
  - [Charge of 0.018 XLM to agt_02k2 on the v2 escrow — 2026-10-24 (excluded: self-payment (the payer is the platform's network admin key); the agent is owned by the team's platform treasury (built-in agents' payee))](https://stellar.expert/explorer/testnet/tx/20a0775f72194c226cd823c696b1b2feac69a014a76b7bed2888d46d56b492c2)
  - [Charge of 0.052 XLM to agt_12r0 on the v2 escrow — 2026-10-24 (excluded: self-payment (the payer is the platform's network admin key); the agent is owned by the team's platform treasury (built-in agents' payee))](https://stellar.expert/explorer/testnet/tx/20a0775f72194c226cd823c696b1b2feac69a014a76b7bed2888d46d56b492c2)
  - [Charge of 0.054 XLM to agt_11c0 on the v2 escrow — 2026-10-24 (excluded: self-payment (the payer is the platform's network admin key); the agent is owned by the team's platform treasury (built-in agents' payee))](https://stellar.expert/explorer/testnet/tx/20a0775f72194c226cd823c696b1b2feac69a014a76b7bed2888d46d56b492c2)
  - [Charge of 0.012 XLM to agt_01h8 on the v2 escrow — 2026-11-17 (excluded: self-payment (the payer is the platform's network admin key); the agent is owned by the team's platform treasury (built-in agents' payee))](https://stellar.expert/explorer/testnet/tx/e67aacf845166f3eeaaa6063d75d30823099f9d5f95b5518fa7300c1be7f9376)
  - [Charge of 0.018 XLM to agt_02k2 on the v2 escrow — 2026-11-17 (excluded: self-payment (the payer is the platform's network admin key); the agent is owned by the team's platform treasury (built-in agents' payee))](https://stellar.expert/explorer/testnet/tx/bacc0e95c791e73a94f3a63051e01c066b345f26f2c833344ae2f587a75b2c85)
  - [Charge of 0.024 XLM to agt_09l5 on the v2 escrow — 2026-11-17 (excluded: self-payment (the payer is the platform's network admin key); the agent is owned by the team's platform treasury (built-in agents' payee))](https://stellar.expert/explorer/testnet/tx/e67aacf845166f3eeaaa6063d75d30823099f9d5f95b5518fa7300c1be7f9376)
  - [Charge of 0.052 XLM to agt_12r0 on the v2 escrow — 2026-11-17 (excluded: self-payment (the payer is the platform's network admin key); the agent is owned by the team's platform treasury (built-in agents' payee))](https://stellar.expert/explorer/testnet/tx/bacc0e95c791e73a94f3a63051e01c066b345f26f2c833344ae2f587a75b2c85)
  - [Charge of 0.054 XLM to agt_11c0 on the v2 escrow — 2026-11-17 (excluded: self-payment (the payer is the platform's network admin key); the agent is owned by the team's platform treasury (built-in agents' payee))](https://stellar.expert/explorer/testnet/tx/bacc0e95c791e73a94f3a63051e01c066b345f26f2c833344ae2f587a75b2c85)
  - [Charge of 0.009 XLM to agt_05x7 on the v2 escrow — 2026-12-11 (excluded: self-payment (the payer is the platform's network admin key); the agent is owned by the team's platform treasury (built-in agents' payee))](https://stellar.expert/explorer/testnet/tx/975e9765bda512cb25e565f8d6fee9efc4d23b381ef8325d763d012ddcabb61d)
  - [Charge of 0.011 XLM to agt_08j2 on the v2 escrow — 2026-12-11 (excluded: self-payment (the payer is the platform's network admin key); the agent is owned by the team's platform treasury (built-in agents' payee))](https://stellar.expert/explorer/testnet/tx/975e9765bda512cb25e565f8d6fee9efc4d23b381ef8325d763d012ddcabb61d)
  - [Charge of 0.018 XLM to agt_02k2 on the v2 escrow — 2026-12-11 (excluded: self-payment (the payer is the platform's network admin key); the agent is owned by the team's platform treasury (built-in agents' payee))](https://stellar.expert/explorer/testnet/tx/975e9765bda512cb25e565f8d6fee9efc4d23b381ef8325d763d012ddcabb61d)
  - [Charge of 0.024 XLM to agt_09l5 on the v2 escrow — 2026-12-11 (excluded: self-payment (the payer is the platform's network admin key); the agent is owned by the team's platform treasury (built-in agents' payee))](https://stellar.expert/explorer/testnet/tx/975e9765bda512cb25e565f8d6fee9efc4d23b381ef8325d763d012ddcabb61d)
  - [Charge of 0.052 XLM to agt_12r0 on the v2 escrow — 2026-12-11 (excluded: self-payment (the payer is the platform's network admin key); the agent is owned by the team's platform treasury (built-in agents' payee))](https://stellar.expert/explorer/testnet/tx/975e9765bda512cb25e565f8d6fee9efc4d23b381ef8325d763d012ddcabb61d)
  - [Charge of 0.054 XLM to agt_11c0 on the v2 escrow — 2026-12-11 (excluded: self-payment (the payer is the platform's network admin key); the agent is owned by the team's platform treasury (built-in agents' payee))](https://stellar.expert/explorer/testnet/tx/975e9765bda512cb25e565f8d6fee9efc4d23b381ef8325d763d012ddcabb61d)
  - [Charge of 0.009 XLM to agt_05x7 on the v2 escrow — 2026-12-12 (excluded: self-payment (the payer is the platform's network admin key); the agent is owned by the team's platform treasury (built-in agents' payee))](https://stellar.expert/explorer/testnet/tx/a131048944c4b21657f0b8d2fb57e4b038a46bc4c9e0613e5a1dfde9cc3afac8)
  - [Charge of 0.011 XLM to agt_08j2 on the v2 escrow — 2026-12-12 (excluded: self-payment (the payer is the platform's network admin key); the agent is owned by the team's platform treasury (built-in agents' payee))](https://stellar.expert/explorer/testnet/tx/a131048944c4b21657f0b8d2fb57e4b038a46bc4c9e0613e5a1dfde9cc3afac8)
  - [Charge of 0.018 XLM to agt_02k2 on the v2 escrow — 2026-12-12 (excluded: self-payment (the payer is the platform's network admin key); the agent is owned by the team's platform treasury (built-in agents' payee))](https://stellar.expert/explorer/testnet/tx/a131048944c4b21657f0b8d2fb57e4b038a46bc4c9e0613e5a1dfde9cc3afac8)
  - [Charge of 0.018 XLM to agt_02k2 on the v2 escrow — 2026-12-12 (excluded: self-payment (the payer is the platform's network admin key); the agent is owned by the team's platform treasury (built-in agents' payee))](https://stellar.expert/explorer/testnet/tx/23d14eb10ec1dbffb738991c164adcd87691e07caeaf9754fb958e83788b28ba)
  - [Charge of 0.024 XLM to agt_09l5 on the v2 escrow — 2026-12-12 (excluded: self-payment (the payer is the platform's network admin key); the agent is owned by the team's platform treasury (built-in agents' payee))](https://stellar.expert/explorer/testnet/tx/a131048944c4b21657f0b8d2fb57e4b038a46bc4c9e0613e5a1dfde9cc3afac8)
  - [Charge of 0.024 XLM to agt_09l5 on the v2 escrow — 2026-12-12 (excluded: self-payment (the payer is the platform's network admin key); the agent is owned by the team's platform treasury (built-in agents' payee))](https://stellar.expert/explorer/testnet/tx/23d14eb10ec1dbffb738991c164adcd87691e07caeaf9754fb958e83788b28ba)
  - [Charge of 0.052 XLM to agt_12r0 on the v2 escrow — 2026-12-12 (excluded: self-payment (the payer is the platform's network admin key); the agent is owned by the team's platform treasury (built-in agents' payee))](https://stellar.expert/explorer/testnet/tx/a131048944c4b21657f0b8d2fb57e4b038a46bc4c9e0613e5a1dfde9cc3afac8)
  - [Charge of 0.052 XLM to agt_12r0 on the v2 escrow — 2026-12-12 (excluded: self-payment (the payer is the platform's network admin key); the agent is owned by the team's platform treasury (built-in agents' payee))](https://stellar.expert/explorer/testnet/tx/23d14eb10ec1dbffb738991c164adcd87691e07caeaf9754fb958e83788b28ba)
  - [Charge of 0.054 XLM to agt_11c0 on the v2 escrow — 2026-12-12 (excluded: self-payment (the payer is the platform's network admin key); the agent is owned by the team's platform treasury (built-in agents' payee))](https://stellar.expert/explorer/testnet/tx/a131048944c4b21657f0b8d2fb57e4b038a46bc4c9e0613e5a1dfde9cc3afac8)
  - [Charge of 0.054 XLM to agt_11c0 on the v2 escrow — 2026-12-12 (excluded: self-payment (the payer is the platform's network admin key); the agent is owned by the team's platform treasury (built-in agents' payee))](https://stellar.expert/explorer/testnet/tx/23d14eb10ec1dbffb738991c164adcd87691e07caeaf9754fb958e83788b28ba)

## m04. On-chain USDC settlements (charges) recorded

- **Target** ≥ 3; **achieved** 40; **met**.
- **How it was measured:** Walked every id each escrow contract has issued (its id counter numbers every authorization and receipt, so this does not depend on how long the network keeps events) and read each receipt and the payer that authorized it. A v1 charge and each payout of a v2 settle count as one charge. A charge is excluded when it is a self-payment (the payer owns the agent, is the escrow's settler, or is a platform key) or settled before the sprint began on 2026-09-07. Testnet settles in native XLM, not USDC: the escrow's payment asset is the native XLM asset contract.
- **Counted:** 40; **excluded:** 34.
- **Proof:**
  - [PaymentEscrow v2 contract (live) (every charge it recorded)](https://stellar.expert/explorer/testnet/contract/CCNO5TENCK3EK532I3OZLZ63323FEEULPAKJ74CUP3JZK3XQINRQ5VC4)
  - [PaymentEscrow v1 contract (every charge it recorded)](https://stellar.expert/explorer/testnet/contract/CBJPTMAPMGODGZCZ2IMEQSRUX3WGUXNMKDTNN2KMJ3NFGYZ5OJ5525PI)
  - [Charge of 0.114 XLM to orizon_batch on the v1 escrow — 2026-05-13 (excluded: self-payment (the payer owns the agent); settled before the sprint began on 2026-09-07)](https://stellar.expert/explorer/testnet/tx/3765fb1558afa23f4c9145614c4e2b053adafd2f0bc1ba81c358ee12303be56d)
  - [Charge of 0.168 XLM to orizon_batch on the v1 escrow — 2026-05-13 (excluded: self-payment (the payer owns the agent); settled before the sprint began on 2026-09-07)](https://stellar.expert/explorer/testnet/tx/2eec8282585c17ee1d6dd00136f67a3bcd2380adf40277ac82b5053c2e507e7a)
  - [Charge of 0.168 XLM to orizon_batch on the v1 escrow — 2026-05-14 (excluded: self-payment (the payer owns the agent); settled before the sprint began on 2026-09-07)](https://stellar.expert/explorer/testnet/tx/33b575dd1ad9706a6be6e287016e4b84a2c205c166eb5c782faf0d4d0095f496)
  - [Charge of 0.168 XLM to orizon_batch on the v1 escrow — 2026-05-14 (excluded: self-payment (the payer owns the agent); settled before the sprint began on 2026-09-07)](https://stellar.expert/explorer/testnet/tx/33655a7f9fe16cb09d335d086fbeb06084f6a437e30b0420058f49464aef343e)
  - [Charge of 0.168 XLM to orizon_batch on the v1 escrow — 2026-05-18 (excluded: self-payment (the payer owns the agent); settled before the sprint began on 2026-09-07)](https://stellar.expert/explorer/testnet/tx/5c00b766b79eb6eb7d583ebe5cebb6cfe6aaf9a4f9148b09bc5116d8c591fef3)
  - [Charge of 0.168 XLM to orizon_batch on the v1 escrow — 2026-06-09 (excluded: self-payment (the payer owns the agent); settled before the sprint began on 2026-09-07)](https://stellar.expert/explorer/testnet/tx/008b9279ae24e5f6934c971f5d4203c914042556852a6dd993edaf9ad678b511)
  - [Charge of 0.168 XLM to orizon_batch on the v1 escrow — 2026-06-09 (excluded: self-payment (the payer owns the agent); settled before the sprint began on 2026-09-07)](https://stellar.expert/explorer/testnet/tx/1e38fd4a742acfc760fcbb64d40734b47b3721e68443b8026494d42757ce1180)
  - [Charge of 0.168 XLM to orizon_batch on the v1 escrow — 2026-06-09 (excluded: self-payment (the payer owns the agent); settled before the sprint began on 2026-09-07)](https://stellar.expert/explorer/testnet/tx/7932846bfa9d8e1b5c4b448f9a70e8d391f5dead7413764e253a886b90f99cc2)
  - [Charge of 0.01 XLM to calculatorai on the v2 escrow — 2026-09-30 (counted)](https://stellar.expert/explorer/testnet/tx/f0674419992bdf30cf730139e54e4cdd985e32b43ee15c91733e08424a8d1235)
  - [Charge of 0.01 XLM to calculatorai on the v2 escrow — 2026-09-30 (counted)](https://stellar.expert/explorer/testnet/tx/785428bf6552208750b375703556c534da557dccd64df8d1db7f954a04ca554b)
  - [Charge of 0.01 XLM to calculatorai on the v2 escrow — 2026-09-30 (counted)](https://stellar.expert/explorer/testnet/tx/0ada07084b5aa1c196fb8e45b15d3712dcbefaf320a315a84e8cf2ab7adc556b)
  - [Charge of 0.01 XLM to calculatorai on the v2 escrow — 2026-09-30 (counted)](https://stellar.expert/explorer/testnet/tx/eb118e0b679aa8f88c680cf6095b9718f014ecf67344d6393d5d1f2eb4d2a24b)
  - [Charge of 0.2 XLM to keyboardai on the v2 escrow — 2026-09-30 (counted)](https://stellar.expert/explorer/testnet/tx/19f3420ddb5232a8328c66ec57c1e34890d09a38350e172fdfd9ce8d04a83397)
  - [Charge of 0.012 XLM to agt_01h8 on the v2 escrow — 2026-10-09 (counted)](https://stellar.expert/explorer/testnet/tx/f95747c54dae7dc2d3add4f6b092fd3b156514ab1159bcb7adb115668815aec6)
  - [Outside operators' agents, on the Ecosystem page. Their agent ids, wallets and transaction hashes are held back until each operator's consent to publish them is recorded](https://orizons.xyz/app/ecosystem)
  - [Charge of 0.009 XLM to agt_05x7 on the v2 escrow — 2026-10-24 (excluded: self-payment (the payer is the platform's network admin key))](https://stellar.expert/explorer/testnet/tx/20a0775f72194c226cd823c696b1b2feac69a014a76b7bed2888d46d56b492c2)
  - [Charge of 0.012 XLM to agt_01h8 on the v2 escrow — 2026-10-24 (excluded: self-payment (the payer is the platform's network admin key))](https://stellar.expert/explorer/testnet/tx/20a0775f72194c226cd823c696b1b2feac69a014a76b7bed2888d46d56b492c2)
  - [Charge of 0.018 XLM to agt_02k2 on the v2 escrow — 2026-10-24 (excluded: self-payment (the payer is the platform's network admin key))](https://stellar.expert/explorer/testnet/tx/20a0775f72194c226cd823c696b1b2feac69a014a76b7bed2888d46d56b492c2)
  - [Charge of 0.052 XLM to agt_12r0 on the v2 escrow — 2026-10-24 (excluded: self-payment (the payer is the platform's network admin key))](https://stellar.expert/explorer/testnet/tx/20a0775f72194c226cd823c696b1b2feac69a014a76b7bed2888d46d56b492c2)
  - [Charge of 0.054 XLM to agt_11c0 on the v2 escrow — 2026-10-24 (excluded: self-payment (the payer is the platform's network admin key))](https://stellar.expert/explorer/testnet/tx/20a0775f72194c226cd823c696b1b2feac69a014a76b7bed2888d46d56b492c2)
  - [Charge of 0.012 XLM to agt_01h8 on the v2 escrow — 2026-11-17 (excluded: self-payment (the payer is the platform's network admin key))](https://stellar.expert/explorer/testnet/tx/e67aacf845166f3eeaaa6063d75d30823099f9d5f95b5518fa7300c1be7f9376)
  - [Charge of 0.018 XLM to agt_02k2 on the v2 escrow — 2026-11-17 (excluded: self-payment (the payer is the platform's network admin key))](https://stellar.expert/explorer/testnet/tx/bacc0e95c791e73a94f3a63051e01c066b345f26f2c833344ae2f587a75b2c85)
  - [Charge of 0.024 XLM to agt_09l5 on the v2 escrow — 2026-11-17 (excluded: self-payment (the payer is the platform's network admin key))](https://stellar.expert/explorer/testnet/tx/e67aacf845166f3eeaaa6063d75d30823099f9d5f95b5518fa7300c1be7f9376)
  - [Charge of 0.052 XLM to agt_12r0 on the v2 escrow — 2026-11-17 (excluded: self-payment (the payer is the platform's network admin key))](https://stellar.expert/explorer/testnet/tx/bacc0e95c791e73a94f3a63051e01c066b345f26f2c833344ae2f587a75b2c85)
  - [Charge of 0.054 XLM to agt_11c0 on the v2 escrow — 2026-11-17 (excluded: self-payment (the payer is the platform's network admin key))](https://stellar.expert/explorer/testnet/tx/bacc0e95c791e73a94f3a63051e01c066b345f26f2c833344ae2f587a75b2c85)
  - [Charge of 0.009 XLM to agt_05x7 on the v2 escrow — 2026-12-11 (excluded: self-payment (the payer is the platform's network admin key))](https://stellar.expert/explorer/testnet/tx/975e9765bda512cb25e565f8d6fee9efc4d23b381ef8325d763d012ddcabb61d)
  - [Charge of 0.011 XLM to agt_08j2 on the v2 escrow — 2026-12-11 (excluded: self-payment (the payer is the platform's network admin key))](https://stellar.expert/explorer/testnet/tx/975e9765bda512cb25e565f8d6fee9efc4d23b381ef8325d763d012ddcabb61d)
  - [Charge of 0.018 XLM to agt_02k2 on the v2 escrow — 2026-12-11 (excluded: self-payment (the payer is the platform's network admin key))](https://stellar.expert/explorer/testnet/tx/975e9765bda512cb25e565f8d6fee9efc4d23b381ef8325d763d012ddcabb61d)
  - [Charge of 0.024 XLM to agt_09l5 on the v2 escrow — 2026-12-11 (excluded: self-payment (the payer is the platform's network admin key))](https://stellar.expert/explorer/testnet/tx/975e9765bda512cb25e565f8d6fee9efc4d23b381ef8325d763d012ddcabb61d)
  - [Charge of 0.052 XLM to agt_12r0 on the v2 escrow — 2026-12-11 (excluded: self-payment (the payer is the platform's network admin key))](https://stellar.expert/explorer/testnet/tx/975e9765bda512cb25e565f8d6fee9efc4d23b381ef8325d763d012ddcabb61d)
  - [Charge of 0.054 XLM to agt_11c0 on the v2 escrow — 2026-12-11 (excluded: self-payment (the payer is the platform's network admin key))](https://stellar.expert/explorer/testnet/tx/975e9765bda512cb25e565f8d6fee9efc4d23b381ef8325d763d012ddcabb61d)
  - [Charge of 0.009 XLM to agt_05x7 on the v2 escrow — 2026-12-12 (excluded: self-payment (the payer is the platform's network admin key))](https://stellar.expert/explorer/testnet/tx/a131048944c4b21657f0b8d2fb57e4b038a46bc4c9e0613e5a1dfde9cc3afac8)
  - [Charge of 0.011 XLM to agt_08j2 on the v2 escrow — 2026-12-12 (excluded: self-payment (the payer is the platform's network admin key))](https://stellar.expert/explorer/testnet/tx/a131048944c4b21657f0b8d2fb57e4b038a46bc4c9e0613e5a1dfde9cc3afac8)
  - [Charge of 0.018 XLM to agt_02k2 on the v2 escrow — 2026-12-12 (excluded: self-payment (the payer is the platform's network admin key))](https://stellar.expert/explorer/testnet/tx/a131048944c4b21657f0b8d2fb57e4b038a46bc4c9e0613e5a1dfde9cc3afac8)
  - [Charge of 0.018 XLM to agt_02k2 on the v2 escrow — 2026-12-12 (excluded: self-payment (the payer is the platform's network admin key))](https://stellar.expert/explorer/testnet/tx/23d14eb10ec1dbffb738991c164adcd87691e07caeaf9754fb958e83788b28ba)
  - [Charge of 0.024 XLM to agt_09l5 on the v2 escrow — 2026-12-12 (excluded: self-payment (the payer is the platform's network admin key))](https://stellar.expert/explorer/testnet/tx/a131048944c4b21657f0b8d2fb57e4b038a46bc4c9e0613e5a1dfde9cc3afac8)
  - [Charge of 0.024 XLM to agt_09l5 on the v2 escrow — 2026-12-12 (excluded: self-payment (the payer is the platform's network admin key))](https://stellar.expert/explorer/testnet/tx/23d14eb10ec1dbffb738991c164adcd87691e07caeaf9754fb958e83788b28ba)
  - [Charge of 0.052 XLM to agt_12r0 on the v2 escrow — 2026-12-12 (excluded: self-payment (the payer is the platform's network admin key))](https://stellar.expert/explorer/testnet/tx/a131048944c4b21657f0b8d2fb57e4b038a46bc4c9e0613e5a1dfde9cc3afac8)
  - [Charge of 0.052 XLM to agt_12r0 on the v2 escrow — 2026-12-12 (excluded: self-payment (the payer is the platform's network admin key))](https://stellar.expert/explorer/testnet/tx/23d14eb10ec1dbffb738991c164adcd87691e07caeaf9754fb958e83788b28ba)
  - [Charge of 0.054 XLM to agt_11c0 on the v2 escrow — 2026-12-12 (excluded: self-payment (the payer is the platform's network admin key))](https://stellar.expert/explorer/testnet/tx/a131048944c4b21657f0b8d2fb57e4b038a46bc4c9e0613e5a1dfde9cc3afac8)
  - [Charge of 0.054 XLM to agt_11c0 on the v2 escrow — 2026-12-12 (excluded: self-payment (the payer is the platform's network admin key))](https://stellar.expert/explorer/testnet/tx/23d14eb10ec1dbffb738991c164adcd87691e07caeaf9754fb958e83788b28ba)

## m05. Dispute → partial-refund settlements

- **Target** ≥ 1; **achieved** 2; **met**.
- **How it was measured:** Read the dispute ratings the platform wrote to the ReputationLedger (from its keys' full transaction history) and traced each back, through the derived job id the backend records a dispute under, to the charge it disputes. A refund counts only when that charge counts and the platform then paid its payer back over the asset contract, no more than the charge. A transfer with no dispute behind it (such as a refund drill) does not count. The ledger's lifetime dispute count for every agent is read as a cross-check.
- **Counted:** 2; **excluded:** 1.
- **Proof:**
  - [ReputationLedger contract (every rating)](https://stellar.expert/explorer/testnet/contract/CDCSOBEVZUPQZV5GV4D6KYHZCLNGW2KXY74RUHSZ3EZUXF34DPW422ZT)
  - [Transfer of 0.054 XLM from the team's contract admin and v1 escrow settler to the team's audit and registration probe key — 2026-09-12 (excluded: no dispute behind it; paid to a team wallet)](https://stellar.expert/explorer/testnet/tx/9b8ffaa44b2b966e4c3f1ab581f4203a30d282901ba3b231a578e46d8f919a68)
  - [Dispute rating on calculatorai — 2026-09-30 (counted: refunded)](https://stellar.expert/explorer/testnet/tx/b512135ffade2d6518fd8cf1628f20787846ed0e311750043b87723dee453a49)
  - [Dispute rating on calculatorai — 2026-09-30 (counted: refunded)](https://stellar.expert/explorer/testnet/tx/60bc5249af542ea005ea62573800b0bd48a101eeef6d748f1884f807c1ba730e)
  - [Refund of 0.01 XLM to the payer of the disputed charge — 2026-09-30 (counted)](https://stellar.expert/explorer/testnet/tx/cb2c57929006470f9f554989dd8071e8539d245df529df956693944a78e1e25f)
  - [Refund of 0.01 XLM to the payer of the disputed charge — 2026-09-30 (counted)](https://stellar.expert/explorer/testnet/tx/01c3175a881658808e15dc9a284439f2fbce4091a3566bfe3894ecedc1efa5be)

## m06. Permissionless AgentRegistry.register flow live on the dApp

- **Target** Yes; **achieved** Yes; **met**.
- **How it was measured:** Opened the /app/register page on the live dApp with no login, and checked the live backend publishes the route that builds an unsigned registration transaction for the owner's own wallet to sign. The registry contract's register needs only the owner's signature, no admin.
- **Counted:** 1; **excluded:** 0.
- **Proof:**
  - [Register an agent page (opens with no login)](https://orizons.xyz/app/register)
  - [Live backend route list](https://orizon-agents-be-stellar.onrender.com/openapi.json)
  - [AgentRegistry contract (every registered agent)](https://stellar.expert/explorer/testnet/contract/CAPHXWU53UZUZJGV7IAE57NNMH3YYB5MTWO6YA53KKMXSFVLOITBJ3GQ)
  - [Outside operators' agents, on the Ecosystem page. Their agent ids, wallets and transaction hashes are held back until each operator's consent to publish them is recorded](https://orizons.xyz/app/ecosystem)

## m07. Reputation-gated routing (reads avg_bps, applies a floor) live

- **Target** Yes; **achieved** Yes; **met**.
- **How it was measured:** Read the live reputation settings the router applies (whether the floor is on, and its value) from the deployed API. The router scores each agent from the ReputationLedger's on-chain average and leaves out any agent below the floor.
- **Counted:** 1; **excluded:** 0.
- **Proof:**
  - [Live reputation settings (floor 5500 bps)](https://orizons.xyz/api/stellar/reputation/params)
  - [ReputationLedger contract (every rating)](https://stellar.expert/explorer/testnet/contract/CDCSOBEVZUPQZV5GV4D6KYHZCLNGW2KXY74RUHSZ3EZUXF34DPW422ZT)

## m08. Automated dispute window + partial-credit refund live

- **Target** Yes; **achieved** Yes; **met**.
- **How it was measured:** Checked that the live backend publishes the dispute routes (open, read, uphold, reject); that a dispute window can open at all, which needs a settled payment, and so the escrow v2 contract live; that its readiness report shows refunds switched on (disputes.reconcile.enabled, true only when refunds and the refund sweep are both on); and that at least one dispute has been refunded on-chain (the dispute refund row above). Yes when all hold, Partly when the routes are deployed but the rest does not, and No when the routes are not.
- **Counted:** 1; **excluded:** 0.
- **Proof:**
  - [Live backend route list](https://orizon-agents-be-stellar.onrender.com/openapi.json)
  - [Live backend readiness report](https://orizon-agents-be-stellar.onrender.com/readiness)
  - [ReputationLedger contract (every rating)](https://stellar.expert/explorer/testnet/contract/CDCSOBEVZUPQZV5GV4D6KYHZCLNGW2KXY74RUHSZ3EZUXF34DPW422ZT)

## m09. Public "List your agent on Orizon" integration guide published

- **Target** Yes; **achieved** Yes; **met**.
- **How it was measured:** Opened the /guide/list-your-agent page on the live dApp with no login; published means it answers there.
- **Counted:** 1; **excluded:** 0.
- **Proof:**
  - ["List your agent on Orizon" guide](https://orizons.xyz/guide/list-your-agent)

## m10. 3–5 min demo video published

- **Target** Yes; **achieved** Yes; **met**.
- **How it was measured:** Opened the /demo page on the live dApp with no login and read the published marker the page renders (data-demo="published") and the video's running time, which must be 3 to 5 minutes.
- **Counted:** 1; **excluded:** 0.
- **Proof:**
  - [Demo page](https://orizons.xyz/demo)

## m11. All source code released under MIT License

- **Target** Yes; **achieved** Yes; **met**.
- **How it was measured:** Asked GitHub which licence it detects on each repository: the frontend, backend and smart contracts the SOW names, and the example agent. Each must be MIT.
- **Counted:** 4; **excluded:** 0.
- **Proof:**
  - [Frontend repository — MIT licence detected](https://github.com/Bl0cksmiths/Orizon-Agents-FE-Stellar)
  - [Backend repository — MIT licence detected](https://github.com/Bl0cksmiths/Orizon-Agents-BE-Stellar)
  - [Smart contracts repository — MIT licence detected](https://github.com/Bl0cksmiths/Orizon-Agents-Smart-Contract-Stellar)
  - [Example agent repository — MIT licence detected](https://github.com/Bl0cksmiths/Orizon-Agents-Example-Agent-Stellar)
