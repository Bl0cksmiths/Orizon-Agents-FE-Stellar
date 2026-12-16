# Week 0 funding (Stellar TESTNET)

The Sprint 2 team keys, created by the team on 2026-12-16 (UTC) with `stellar keys generate <id> --network testnet --fund`. Friendbot funded each one with 10,000 XLM. Every address is in the team register (`lib/team-wallets.json`, mirrored from the backend), so no agent or payment of these accounts counts as an outside operator's. Public keys only; the secrets stay in the owner's stellar-cli config.

| Identity | Address | Created (UTC) | Friendbot tx |
|---|---|---|---|
| `orizon-arbiter` | `GBBON62B6ZGBV5WFA3GGCNL3CNVJNWASQD5YSUWWUAGUBC7LBX5UVOUG` | 2026-12-16T18:01:14Z | [0e36393b10…](https://stellar.expert/explorer/testnet/tx/0e36393b10f9b3fbe45dcbb15ca9e80dc1f4bbab0f460cb1cd4351515bd92dba) |
| `orizon-chan-1` | `GARJWESXVTP24AWYDMDJBHWF2JSSHIG735BUN3ELLVVRKIFUQ6Y2GOPL` | 2026-12-16T18:01:19Z | [b743b93404…](https://stellar.expert/explorer/testnet/tx/b743b93404af26ed44877f9531e47a27c1b9cc7be31078df7d15a1da42404eb8) |
| `orizon-chan-2` | `GCCBU3NV4XJC3JBKDHIZNJ7BFPSBJJQE65WWDEF3TGBQNNAM363NVG6E` | 2026-12-16T18:01:24Z | [b78c650784…](https://stellar.expert/explorer/testnet/tx/b78c650784f6c6c8bcc3648668816e428123019402d12e157eefec6b58a5633e) |
| `orizon-chan-3` | `GDCUAMBSILK3RON33UUND7DHZX7ISS5VTPKYBRRIUK6EZAKYPO6UFV6P` | 2026-12-16T18:01:29Z | [fcc6aacdb9…](https://stellar.expert/explorer/testnet/tx/fcc6aacdb9f1ccad47b48bf8454aefb7a18302f2e4981f8b431e972db8fa5533) |
| `orizon-chan-4` | `GCZIZADDWT6H6KFY4OWGFE6UJXIV2TAYGPY4AFEGDXFNKUQLNVJLHT5O` | 2026-12-16T18:01:34Z | [26e217f942…](https://stellar.expert/explorer/testnet/tx/26e217f942e5baa7868402a45707ef72d09bcfbeeaec7774cce4f26a1e1c2fc0) |
| `orizon-usdc-payer` | `GBFRZU5L333ZFGBVK72ZADK7N533PGBKNNOPR2HG4LYHZ4JPKRVAYZPP` | 2026-12-16T18:01:39Z | [370bd80ceb…](https://stellar.expert/explorer/testnet/tx/370bd80ceb333fff1dd2c30b2eb613cb6aa06debbd03c37fd15a7bdbf79246d5) |
| `orizon-v3-agent-owner` | `GCGG6VPIV5DH45EG7ZCJMGF3UHCNYOXP4KSDRVDA7PGJYXQOVXPILUFK` | 2026-12-16T18:01:44Z | [c8307439f6…](https://stellar.expert/explorer/testnet/tx/c8307439f69b01e4ca77a52cbeba5b36dfc472a88d227549ec4755e51cd5f855) |
| `orizon-load-sink` | `GBOT2LN27KKL7LEB7LQQ47HEL437HRAXUSIVD3N6OCAVURJKVO22EXL7` | 2026-12-16T18:01:49Z | [11b3b5e0fc…](https://stellar.expert/explorer/testnet/tx/11b3b5e0fc833b3da36cbb639bca4f617e721e39e88935f99c7a5398f74af6b3) |

## USDC trustlines

Circle testnet USDC, issuer `GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5` (SAC `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`).

| Account | Opened (UTC) | change_trust tx |
|---|---|---|
| `orizon-usdc-payer` | 2026-12-16T18:01:54Z | [d2078ff379…](https://stellar.expert/explorer/testnet/tx/d2078ff3798712760f09946f5f6771eb56af497a6758edce48a37e79d452d430) |
| `orizon-v3-agent-owner` | 2026-12-16T18:01:59Z | [f4308f2120…](https://stellar.expert/explorer/testnet/tx/f4308f2120acf5b688f0aed2fc380affcc08a26051e5b9f5b2de3d4d5db515c0) |

## Circle faucet

Pending: 20 USDC to `orizon-usdc-payer` from https://faucet.circle.com (Stellar testnet). The balance is read through the SAC's `balance` and recorded here, with the faucet screenshot.
