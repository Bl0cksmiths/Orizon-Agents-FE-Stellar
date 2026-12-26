# Sprint 2 Week 2: user acceptance check

Checked on 26 Dec 2026 against what is live on Stellar **testnet**. All checks are read-only: GET requests to the backend, Horizon and RPC reads, and contract simulations from a public-key source. The testnet runs in the "Testnet runs" section were sent from team wallets only. Raw captures are in [`2026-12-26T1247Z/`](2026-12-26T1247Z/), with a `SHA256SUMS`.

The acceptance criteria come from each ticket's "Acceptance" section, as corrected by the Week 2 reviews.

**Summary:** no code, test, CI or contract failures in S2-20 to S2-25. Every change is merged with CI green. Escrow v3 is live on testnet and verified. The held USDC settle is done; its release and the steps that need outside operators are listed under "Not yet", each with the step that unblocks it.

Status key: **PASS** · **NOT YET** (needs a live step that hasn't happened) · **NOT CHECKABLE** (needs database access).

## Global

| Check | Status | Evidence |
|---|---|---|
| Registered agents never shrink (floor 1,739) | PASS | `agent-counts.json`: 1,740 registered, 1,728 on chain (+1 is the team's smoke agent) |
| Escrow v3 XLM on chain, correct | PASS | `escrow-v3-deploy-transcript.txt`: version 3, admin, settler, arbiter, native SAC, 24 h window |
| Escrow v3 USDC on chain, correct | PASS | Same file: Circle testnet USDC SAC `CBIELTK6…DAMA` |
| Deployed code = CI build | PASS | On-chain wasm sha256 `4a67b43e…a008` for both = CI artifact (run 50809352344) = local build |
| Frontend production = `main` | PASS | Vercel production deploy of `6f81b0cf` (includes FE #147, #148, #149) |

## S2-20 PaymentEscrow v3 ([SC #10](https://github.com/Bl0cksmiths/Orizon-Agents-Smart-Contract-Stellar/pull/10))

| Criterion | Status | Evidence |
|---|---|---|
| `cargo test --locked --all` and `--features wasm-budget` green in CI | PASS | 109 passed, 0 failed; wasm-budget 51 passed; no snapshot drift |
| One test per refusal code 1–14 | PASS | Every code has at least one test; no `mock_all_auths` |
| SEP-41 token; tested on a SAC whose issuer can freeze | PASS | Issuer-flag setup plus 5 freeze tests |
| Holds stay live through the window plus a day | PASS | `ttl_keeps_holds_live_through_the_window_plus_a_day` |
| Auth checks on dispute, resolve, release | PASS (indirect) | 9 `env.auths()` assertions |
| Live on testnet on the XLM and USDC SACs | PASS | See Global |

## S2-21 Escrow v3 deploy and address books ([SC #11](https://github.com/Bl0cksmiths/Orizon-Agents-Smart-Contract-Stellar/pull/11), [FE #149](https://github.com/Bl0cksmiths/Orizon-Agents-FE-Stellar/pull/149), [BE #139](https://github.com/Bl0cksmiths/Orizon-Agents-BE-Stellar/pull/139))

| Criterion | Status | Evidence |
|---|---|---|
| Both ids, settler, arbiter, admin, window and hash in the address book | PASS | `addresses.json` on SC `main` |
| Deploy transcript and contract pages | PASS | `escrow-v3-deploy-transcript.txt`, with Stellar Expert links for the upload and both creates |
| Held settle on USDC: 0.8 held, 0.2 back to the payer | PASS | `escrow-v3-smoke.jsonl`: authorize, then settle; the contract reads the hold back as `Held` until 27 Dec 12:02 UTC |
| Same on XLM (QA pass) | PASS | Same file |
| Release of the held USDC to the agent owner | NOT YET | Release opens after the 24 h window (27 Dec 12:02 UTC) |
| Backend drift gate green | PASS | BE CI on `cbdf778d`: 8 testnet and 5 mainnet ids, verdict PASS; daily drift green |
| Frontend address checks and parity green | PASS | FE CI: all 7 fallback ids and 28 README ids match |
| Live parity shows v3 as `pend` until the backend reports it, then `ok` | PASS (`pend`) / NOT YET (`ok`) | `network.json` lacks the v3 ids until the BE #139 deploy |
| Chain ingester sees v3 events | PASS | `readiness.json`: `escrow_v3` and `escrow_v3_usdc` watched, 0 ledgers behind, events recorded |

## S2-22 Channel accounts and fee bumps ([BE #135](https://github.com/Bl0cksmiths/Orizon-Agents-BE-Stellar/pull/135))

| Criterion | Status | Evidence |
|---|---|---|
| Spike: one fee-bumped transfer lands | PASS | `load-spike.json`: 1/1 |
| "Before": concurrent sends from one account collide | PASS | `load-before.json`: 1/8 landed (sequence collisions) |
| Stage A: 24 concurrent fee-bumped transfers through 4 channels | PASS | `load-stage-a.json`: 24/24, 0 bad-sequence errors reached a caller |
| Stage B: 16 concurrent escrow v3 settles | PASS | `load-stage-b.json`: 16/16; 16 holds to release after the window |
| Stage C: two processes on the same channels never fail a caller | NOT YET | `load-stage-c.json`: 15/16. The one "failure" was a duplicate: both processes built the identical transaction, which landed once (ledger 6452616). The channel-switch path was not exercised; a fix and a rerun are pending |
| Every production server-key call goes through the channel path | PASS | Code check: all 9 call sites use the leased path |
| Backend CI green, coverage ≥ 82% | PASS | 96.68% |
| Live in single mode | PASS | `readiness.json`: `channels.mode = single`, 1 account, as planned until the pool secrets are set |
| A live settle, rating and refund show fee-bump envelopes | NOT YET | After the channel secrets go on Render (pool mode) |

## S2-23 Planner on merit ([BE #136](https://github.com/Bl0cksmiths/Orizon-Agents-BE-Stellar/pull/136))

| Criterion | Status | Evidence |
|---|---|---|
| Planner instructions name no agent; the shortlist block is pinned | PASS | `test_claude_planner_prompt`, `test_selection_block` |
| Picks off the shortlist, under the wrong role, or with a blank reason are dropped | PASS | `test_selection_clamp` |
| Operator cards reach the planner only in the user turn | PASS | `test_operator_cards` |
| SEP-53-signed manifests verify; manifest route works | PASS | `test_agent_manifest.py` (SEP-53 parametrized), `test_manifest_route.py`; live OpenAPI has `GET/PUT /api/agents/{id}/manifest` |
| A real Freighter-signed manifest upload | NOT YET | Needs an operator's wallet |
| An outside agent selected on merit | NOT YET | See S2-25 run 4 |

## S2-24 Selection record and routing switch ([BE #137](https://github.com/Bl0cksmiths/Orizon-Agents-BE-Stellar/pull/137), [FE #147](https://github.com/Bl0cksmiths/Orizon-Agents-FE-Stellar/pull/147))

| Criterion | Status | Evidence |
|---|---|---|
| "Why this agent" panel and dashboard view tested | PASS | FE CI: `why-this-agent.test.tsx`, `selection-panel.test.tsx`; 3,936 tests passed |
| Every plan step (planner, kit, fallback, legacy) gets a selection row | PASS | `test_selection_record.py` |
| Routing to outside agents only with admission on | PASS | `test_config_routing_mode.py`, `test_routing_mode.py` |
| Selection routes give counts only, no plan reasons or owners | PASS | Test, plus the live `GET /api/agents/{id}/selection` shape |
| `/readiness` reports `routing_mode` | PASS | `readiness.json`: `"off"` |
| Live: a selection record for every plan step since the deploy | NOT YET / NOT CHECKABLE | No paid plan since the deploy; the count needs the database |
| Live: `ROUTING_MODE=admitted` with an admitted outside agent in a plan | NOT YET | No outside agent admitted yet |
| Screenshots of the card and panel on testnet | NOT YET | Taken after the first live plan |

## S2-25 Selection evals and end-to-end run ([BE #138](https://github.com/Bl0cksmiths/Orizon-Agents-BE-Stellar/pull/138))

| Criterion | Status | Evidence |
|---|---|---|
| Selection evals (oracle, null control, fake app) run in CI | PASS | `test_evals_orchestrator_selection_cli.py` |
| Routing-off never offers an outside agent | PASS | `test_routing_two_externals.py`, `test_routing_policy.py` |
| New suites green in CI | PASS | BE CI green, 96.68% coverage |
| E2E run 4: an outside agent chosen on merit and paid | NOT YET | Needs two outside operators and an outside buyer |
| Weekly report `reports/selection/2027-W02/REPORT.md` with both rates | NOT YET | Runs once outside agents are in the shortlists (cap $8) |

## Not yet, and what unblocks each

1. **USDC release.** Opens after 27 Dec 12:02 UTC. Release is permissionless and signed by a team wallet, and it pays 0.8 USDC to the agent owner.
2. **Backend deploy of BE #139.** After it, `network.json` lists the v3 ids, and the frontend's live parity turns from `pend` to `ok`.
3. **Stage C rerun.** Each process gets its own payload, and the backend treats a duplicate answer as already submitted.
4. **Channel pool mode.** The channel secrets go on Render after the stage B holds are released. Then a live settle shows a fee-bump envelope.
5. **One paid run on orizons.xyz.** This is the post-deploy sanity check, and it writes the first selection records.
6. **Outside operators and buyer.** Two operators sign manifests and pass admission, then `ROUTING_MODE=admitted` and E2E runs 1–4.
7. **Weekly live selection eval** and its report.
