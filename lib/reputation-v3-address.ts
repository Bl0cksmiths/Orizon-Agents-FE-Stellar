/**
 * The ReputationLedger v3 contract this build is written for, per network.
 *
 * Ledger v3 takes a rating only against an allow-listed escrow v3 receipt:
 * the buyer signs `rate(payer, escrow, hold_id, rating)` on it from the
 * receipt, and the backend's automatic ratings go through
 * `submit_for_receipt`. Before the buyer's wallet opens, the rate transaction
 * the backend built is decoded and held to this pin, so a build aimed at any
 * other contract never reaches the wallet.
 *
 * The contracts repo's deploy records it in the address book as
 * `reputation_ledger_v3`, and the backend reports it under that same name
 * once it is configured for it, so a pin here is held to its book key by
 * `scripts/check-contract-addresses.mjs` (CI, and daily in drift.yml).
 *
 * `null` means "not deployed on this network yet". It is the only honest
 * value until it is: an id is NEVER guessed here, the check cannot pass a
 * guessed one, and while it is null the rating prompt is not offered.
 *
 * Kept apart from `contract-addresses.json`, whose ReputationLedger entry is
 * the legacy ledger (history, read-only once ratings move to v3) and which
 * mirrors ids that must exist on BOTH networks.
 */

import pins from "./reputation-v3-address.json";
import type { ExplorerNetwork } from "./contract-addresses";

const CONTRACT_ID = /^C[A-Z2-7]{55}$/;

/** The pinned ledger v3 id for this build's network, or null when none is. */
export function pinnedLedgerV3Id(network: ExplorerNetwork): string | null {
  const pin: unknown = (pins as Record<string, unknown>)[network];
  return typeof pin === "string" && CONTRACT_ID.test(pin) ? pin : null;
}
