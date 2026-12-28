/**
 * The payment's own decode-before-sign check (S2-31, OD-S31-E): the plan
 * card's `authorize` transaction is held to what the buyer is shown before
 * the wallet opens, on escrow v2 and v3 alike, and its id is read and checked
 * after it lands.
 *
 * - The escrow is this build's pin: v3 when the build says so AND names one
 *   of the two v3 pins (XLM or USDC instance), else the v2 pin. A v3 build
 *   naming any other contract is refused outright.
 * - The arguments are the buyer's: their wallet, the plan's label, exactly
 *   the cap the card prints, and an expiry no later than the card's TTL
 *   allows (`MAX_EXPIRY_SLACK_S` over it, for a skewed clock).
 * - The auth tree may cover exactly one sub-call: the escrow's token moving
 *   the cap from the buyer into that escrow. The token is derived here from
 *   the pin's asset (`sacContractId`), never taken from the backend.
 * - On v3 the id is DERIVED here from the payer and the decoded nonce
 *   (`authIdFor`), and must equal the build's `auth_id_hex` before signing
 *   and the chain's return value after. The id the session remembers for
 *   reclaim is then neither the backend's word nor a proxy's.
 */

import type { ExplorerNetwork } from "./contract-addresses";
import { pinnedEscrowId } from "./escrow-address";
import {
  escrowV3TokenAsset,
  pinnedEscrowV3Asset,
  pinnedEscrowV3Id,
} from "./escrow-v3-address";
import type { AuthorizeBuild } from "./types";
import {
  XdrMismatch,
  assertInvocation,
  authIdFor,
  sacContractId,
  type ArgCheck,
  type CheckedTransaction,
} from "./xdr-guard";

/** Seconds an authorization's expiry may sit past `now + ttl`: room for a
 *  browser clock behind the server's, and nothing like a lasting grant. */
export const MAX_EXPIRY_SLACK_S = 3_600;

/** What the buyer asked to authorize. */
export type AuthorizeRequest = {
  /** The connected wallet. */
  payer: string;
  /** The authorization's label: the plan id. */
  label: string;
  /** Exactly the plan's total, in stroops. */
  cap: bigint;
  /** The TTL the card asked for, in seconds. */
  ttlSeconds: number;
};

/** A checked authorize build: what was vouched for, on which escrow, and —
 *  on v3 — the id the confirmed transaction must return. */
export type CheckedAuthorize = {
  checked: CheckedTransaction;
  escrowVersion: 2 | 3;
  escrowContract: string;
  /** 64 hex on v3; null on v2, whose id the contract counts up and the
   *  browser cannot derive. */
  expectedAuthIdHex: string | null;
};

/**
 * Refuses an authorize build that is not exactly the buyer's request on a
 * pinned escrow (an `XdrMismatch`), or resolves to what it vouches for.
 * Resolves to null only when this build pins no escrow it could hold the
 * transaction to — escrow v1, whose authorize moves nothing — which the card
 * already describes as unable to settle.
 */
export async function checkAuthorizeBuild(
  build: AuthorizeBuild,
  request: AuthorizeRequest,
  network: ExplorerNetwork,
  nowS: number = Date.now() / 1000,
): Promise<CheckedAuthorize | null> {
  const { payer, label, cap, ttlSeconds } = request;
  const expiry: ArgCheck = {
    kind: "u64Max",
    max: BigInt(Math.ceil(nowS) + ttlSeconds + MAX_EXPIRY_SLACK_S),
  };
  if (build.escrow_version === 3) {
    const asset = pinnedEscrowV3Asset(network, build.escrow_contract);
    const pin = asset === null ? null : pinnedEscrowV3Id(network, asset);
    const token =
      asset === null ? undefined : escrowV3TokenAsset(network, asset);
    if (asset === null || pin === null || token === undefined) {
      throw new XdrMismatch(
        "wrong_contract",
        "The payment is not addressed to an escrow this site can vouch for.",
      );
    }
    const checked = await assertInvocation(
      build.xdr,
      {
        contract: pin,
        fn: "authorize",
        source: payer,
        args: [
          { kind: "address", value: payer },
          { kind: "bytesLen", len: 16 },
          { kind: "symbol", value: label },
          { kind: "i128", value: cap },
          expiry,
        ],
        subCalls: [custody(await sacContractId(token), payer, pin, cap)],
      },
      nowS,
    );
    const nonce = checked.bytesArgs.get(1);
    const derived = nonce === undefined ? null : await authIdFor(payer, nonce);
    if (derived === null || build.auth_id_hex !== derived) {
      throw new XdrMismatch(
        "wrong_arg",
        "The payment's authorization id does not match its own transaction.",
      );
    }
    return {
      checked,
      escrowVersion: 3,
      escrowContract: pin,
      expectedAuthIdHex: derived,
    };
  }
  const pin = pinnedEscrowId(network);
  if (pin === null) return null;
  // Escrow v2's book records `asset: native` on testnet: the cap moves as
  // XLM through the native SAC.
  const checked = await assertInvocation(
    build.xdr,
    {
      contract: pin,
      fn: "authorize",
      source: payer,
      args: [
        { kind: "address", value: payer },
        { kind: "symbol", value: label },
        { kind: "i128", value: cap },
        expiry,
      ],
      subCalls: [custody(await sacContractId(null), payer, pin, cap)],
    },
    nowS,
  );
  return {
    checked,
    escrowVersion: 2,
    escrowContract: pin,
    expectedAuthIdHex: null,
  };
}

/** The one sub-call `authorize` makes on the buyer's authority. */
const custody = (sac: string, payer: string, escrow: string, cap: bigint) => ({
  contract: sac,
  fn: "transfer",
  args: [
    { kind: "address", value: payer },
    { kind: "address", value: escrow },
    { kind: "i128", value: cap },
  ] satisfies ArgCheck[],
});

const HEX_ID = /^(?:[0-9a-f]{32}|[0-9a-f]{64})$/i;

/**
 * The authorization id a confirmed `authorize` returned — 16 bytes on v2, 32
 * on v3 — normalized to lower-case hex from any shape the backend relays it
 * in (hex, the live one; base64; a byte list), or null when it is none of
 * them.
 */
export function authIdHexOf(v: unknown): string | null {
  const width = (n: number) => n === 16 || n === 32;
  if (typeof v === "string") {
    if (HEX_ID.test(v)) return v.toLowerCase();
    try {
      const bytes = Array.from(atob(v), (c) => c.charCodeAt(0));
      if (width(bytes.length)) return toHex(bytes);
    } catch {
      /* not base64 — fall through */
    }
  }
  if (
    Array.isArray(v) &&
    width(v.length) &&
    v.every((b) => Number.isInteger(b) && b >= 0 && b <= 255)
  ) {
    return toHex(v as number[]);
  }
  return null;
}

const toHex = (bytes: number[]) =>
  bytes.map((b) => b.toString(16).padStart(2, "0")).join("");

/**
 * The id the chain returned, held to what was checked: on v3 it must be the
 * one derived before signing, on v2 it must be v2's width. Throws otherwise —
 * the run is not started against an id this browser cannot vouch for.
 */
export function confirmedAuthIdHex(
  returned: unknown,
  check: CheckedAuthorize | null,
): string {
  const id = authIdHexOf(returned);
  if (id === null) throw new Error("failed to read auth_id from tx result");
  if (check?.expectedAuthIdHex != null && id !== check.expectedAuthIdHex) {
    throw new Error("authorization id mismatch");
  }
  if (check?.escrowVersion === 2 && id.length !== 32) {
    throw new Error("authorization id mismatch");
  }
  return id;
}
