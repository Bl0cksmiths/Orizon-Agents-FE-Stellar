# Sprint 2 evidence

The evidence for Orizon Agents' Sprint 2, one folder per week: `week-0`, `week-1`, `week-2`, `week-3` and `week-4`. Each ticket's "Evidence" table names the file it writes and the week it goes in.

- **`week-0`** is the "before" baseline, taken before Day 1 by `capture-baseline.sh`. It also holds the team-register freeze (`freeze.txt`), the Week 0 merges and the testnet funding transaction hashes (Friendbot, trustlines, Circle USDC).
- **`week-1` to `week-4`** hold what that week's tickets capture: deploys, transaction hashes, CI run links and counts. For example, the escrow v3 deploy and the channel accounts go in `week-2`.

Rules for everything in this folder:

- **Counts, not identities.** Evidence about outside operators holds counts only. Their wallet addresses and agent ids are never written here. Only the team's own wallets (the register in `lib/team-wallets.json`) may appear.
- **Every capture has a `SHA256SUMS`.** Each captured folder carries a `SHA256SUMS` over its files, written when it is captured. Files are kept exactly as captured, which is why this folder is outside Prettier and the type check.
- **Stellar testnet only.** Every address, transaction and figure here is on Stellar TESTNET. Nothing here is mainnet.
