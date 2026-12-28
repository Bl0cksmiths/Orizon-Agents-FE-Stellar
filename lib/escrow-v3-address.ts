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
import { defaultExplorerNetwork } from "@/components/ui/stellar-link";
import type { ExplorerNetwork } from "./contract-addresses";
import type { StellarNetworkInfo } from "./types";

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

/**
 * The issuer of the USDC that escrow v3's USDC instance holds, per network:
 * Circle's testnet USDC on testnet. A build constant beside the pins, so the
 * decode-before-sign guard derives that instance's token contract itself
 * (`Asset("USDC", issuer).contractId`) and never takes it from the backend.
 * The SAC it derives is the address book's `usdc_sac`
 * (lib/escrow-v3-address.test.ts holds the two together).
 */
export const USDC_ISSUER: Readonly<Record<ExplorerNetwork, string | null>> = {
  public: null,
  testnet: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
};

/**
 * Which pinned escrow v3 instance `contractId` is on this network, or null
 * when it is neither. A settlement names the instance it settled on, and
 * either is this build's to vouch for — but only as a pin: the id must equal
 * one, and the pin, not the id, is then the expectation.
 */
export function pinnedEscrowV3Asset(
  network: ExplorerNetwork,
  contractId: string | null | undefined,
): EscrowV3Asset | null {
  if (!contractId) return null;
  if (pinnedEscrowV3Id(network, "xlm") === contractId) return "xlm";
  if (pinnedEscrowV3Id(network, "usdc") === contractId) return "usdc";
  return null;
}

/**
 * The classic asset an escrow v3 instance holds — null for native XLM — for
 * deriving its token contract; undefined when this build knows no issuer for
 * that instance on this network, which the guard must refuse rather than
 * guess.
 */
export function escrowV3TokenAsset(
  network: ExplorerNetwork,
  asset: EscrowV3Asset,
): { code: string; issuer: string } | null | undefined {
  if (asset === "xlm") return null;
  const issuer = USDC_ISSUER[network];
  return issuer === null ? undefined : { code: "USDC", issuer };
}

/**
 * Whether NEW runs pay into escrow v3's 24-hour holds (S2-30): the backend
 * reports `escrow_version_for_new_runs === 3` AND the v3 instance it settles
 * on is this build's own pin. Only then may the plan card say each step's
 * share is held for a day before its operator is paid; any doubt keeps v2's
 * story, which stays true of the custody itself.
 *
 * Deliberately not a third `EscrowGeneration` (OD-S31-D): the generation is
 * the deployment's, and twelve surfaces read it, while a receipt keys on its
 * own run's `settlement.escrow_version`. `contracts.payment_escrow` stays the
 * v2 escrow after the flip, so lib/escrow-generation's `escrowGeneration` keeps answering `v2`.
 */
export function holdsBackNewRuns(
  network: StellarNetworkInfo | null | undefined,
  pinnedV3: string | null,
): boolean {
  return (
    network?.escrow_version_for_new_runs === 3 &&
    pinnedV3 !== null &&
    network.contracts.payment_escrow_v3_xlm === pinnedV3
  );
}

/** `holdsBackNewRuns` for this build's own network and its XLM v3 pin, the
 *  instance new runs settle on. */
export function newRunsHoldBack(
  network: StellarNetworkInfo | null | undefined,
): boolean {
  return holdsBackNewRuns(network, pinnedEscrowV3Id(defaultExplorerNetwork));
}
