# Week 0 merges

The pre-sprint pull requests S2-00 lands before Day 1, in the order they merged.

| Repo | PR | Merged (UTC) | Merge commit |
|---|---|---|---|
| contracts | [#8 Fix the SonarQube findings in extend_ttl.py](https://github.com/Bl0cksmiths/Orizon-Agents-Smart-Contract-Stellar/pull/8) | 2026-12-16T17:59:02Z | `b1e79701` |
| backend | [#128 Answer database outages with 503 and let Neon idle](https://github.com/Bl0cksmiths/Orizon-Agents-BE-Stellar/pull/128) | 2026-12-16T17:59:05Z | `273b43da` |
| frontend | [#139 Show store outages in words and retry them](https://github.com/Bl0cksmiths/Orizon-Agents-FE-Stellar/pull/139) | 2026-12-16T17:59:08Z | `f0afbc6b` |
| frontend | [#142 Sprint 2 week 0: team register gate and evidence folder](https://github.com/Bl0cksmiths/Orizon-Agents-FE-Stellar/pull/142) | 2026-12-16T17:59:13Z | `e31fcba5` |

Backend #128 also needs a manual Render deploy. Once it is live, `/readiness` shows `keep_warm`, and the deploy proof is captured in the baseline's `readiness.json`.
