/**
 * The PaymentEscrow v3 contracts this build is written for, per network and
 * per asset.
 *
 * Escrow v3 is deployed twice on the same wasm (contracts repo
 * `make deploy-escrow-v3`): one instance on the native XLM SAC and one on
 * Circle's testnet USDC SAC. The address book records them as
 * `payment_escrow_v3_xlm` and `payment_escrow_v3_usdc`, and the backend
 * reports them under those same names once it is configured for them, so a
 * pin here is held to its book key by `scripts/check-contract-addresses.mjs`
 * (CI, and daily in drift.yml) and the live ids by `scripts/smoke-deploy.mjs`.
 *
 * `null` means "not deployed there yet" — for a whole network, or for one
 * asset's instance. It is the only honest value until one is: an id is NEVER
 * guessed here, and the checks cannot pass a guessed one.
 *
 * Kept apart from `escrow-address.json` (the v2 pin) because a network holds
 * two v3 instances, and from `contract-addresses.json` because that file
 * mirrors ids that must exist on BOTH networks.
 */

import pins from "./escrow-v3-address.json";
import type { ExplorerNetwork } from "./contract-addresses";

/** The token an escrow v3 instance holds. */
export type EscrowV3Asset = "xlm" | "usdc";

const CONTRACT_ID = /^C[A-Z2-7]{55}$/;

/**
 * The pinned escrow v3 id for this build's network and asset, or null when
 * none is. The asset defaults to XLM, the one this deployment settles in.
 */
export function pinnedEscrowV3Id(
  network: ExplorerNetwork,
  asset: EscrowV3Asset = "xlm",
): string | null {
  const segment: unknown = (pins as Record<string, unknown>)[network];
  if (segment === null || typeof segment !== "object") return null;
  const pin: unknown = (segment as Record<string, unknown>)[asset];
  return typeof pin === "string" && CONTRACT_ID.test(pin) ? pin : null;
}
