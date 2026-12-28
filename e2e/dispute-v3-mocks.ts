/**
 * The escrow v3 dispute surface (S2-31), mocked on the backend contract the
 * S2-30 route serves: a receipt whose steps sit in 24-hour holds, the
 * `open_dispute` build, and the submit that records the dispute off the
 * landed call.
 *
 * Kept apart from e2e/mocks.ts because the build answers with REAL XDR —
 * e2e/fixtures/xdr.ts, the builders lib/xdr-guard.test.ts checks — and that
 * puts the Stellar SDK in the spec process, which every other spec can do
 * without.
 *
 * Register it AFTER `mockApi`: Playwright tries the most recently added
 * route first, and every path this does not own falls back to `mockApi`.
 */
import { createHash } from "node:crypto";

import type { Page, Route } from "@playwright/test";

import escrowV3Pins from "../lib/escrow-v3-address.json";
import type {
  Dispute,
  OpenDisputeBuild,
  OpenDisputeBuildReq,
  SettlementStepView,
  SettlementView,
  SubmitResult,
  TaskDisputes,
} from "../lib/types";
import { openDisputeXdr } from "./fixtures/xdr";
import { mockDispute, mockSettlementView, mockWalletAddress } from "./mocks";

/** This build's two v3 pins on testnet. */
export const V3_PINS = escrowV3Pins.testnet;

/** One step's hold id: 32 bytes, distinct per step. */
export const holdIdFor = (stepIndex: number): string =>
  `9d${"4e".repeat(30)}${stepIndex.toString(16).padStart(2, "0")}`;

/** The hash the mocked submit answers with. */
export const mockOpenDisputeTx = "5b".repeat(32);

const DISPUTES_RE = /^\/api\/tasks\/([^/]+)\/disputes$/;

const sha256Hex = (text: string) =>
  createHash("sha256").update(text, "utf8").digest("hex");

/** The backend's cleaning: runs of whitespace become one space, trimmed. */
export const cleanReason = (reason: string) =>
  reason.replace(/\s+/g, " ").trim();

export type MockDisputeApiV3Options = {
  /** When the run settled, epoch seconds; its holds release a day later. */
  settledAtS: number;
  /** Which v3 instance the run settled on. */
  asset?: "xlm" | "usdc";
  /** The payer the receipt names. */
  payer?: string;
  /** Per-step overrides of the hold fields, by step index. */
  holds?: Record<number, Partial<SettlementStepView>>;
  /** Disputes already on record when the page loads. */
  disputes?: readonly Dispute[];
  /**
   * How the build answers: `ok` builds this step's call; `tampered` builds it
   * for the other v3 instance, which the page must refuse before the wallet.
   */
  build?: "ok" | "tampered";
  /** How the submit answers: `ok` lands and records; `lost` drops the
   *  connection, as a timeout would, after the call may have landed. */
  submit?: "ok" | "lost";
};

/** What the mocked backend saw, for a spec to assert against. */
export type DisputeV3Calls = { builds: number; submits: number };

/** The v3 settlement for these options: the run's steps, each delivered one
 *  in its hold, on the escrow-funded terms. */
export function mockV3Settlement(
  opts: MockDisputeApiV3Options,
): SettlementView {
  const base = mockSettlementView({
    settledAtS: opts.settledAtS,
    payer: opts.payer,
  });
  const releaseAfter = base.window_closes_at;
  return {
    ...base,
    escrow_version: 3,
    escrow_contract: V3_PINS[opts.asset ?? "xlm"],
    policy: {
      credited_fraction: null,
      funded_by: "escrow",
      adjudicated_by: "arbiter",
      max_refund_bps: 10_000,
    },
    steps: base.steps.map((step) =>
      step.delivered
        ? {
            ...step,
            hold_id_hex: holdIdFor(step.step_index),
            hold_state: "held",
            release_after: releaseAfter,
            release_tx: null,
            dispute_tx: null,
            resolve_tx: null,
            refund_bps: null,
            held: {
              stroops: String(Math.round(step.price_usdc * 1e7)),
              display: `${step.price_usdc} XLM`,
            },
            refund: null,
            paid_out: null,
            ...opts.holds?.[step.step_index],
          }
        : step,
    ),
  };
}

function json(route: Route, body: unknown, status = 200) {
  return route.fulfill({
    status,
    contentType: "application/json",
    body: JSON.stringify(body),
  });
}

/**
 * The v3 dispute surface. Stateful, as the backend is: a dispute that lands
 * is returned by every later read, and its step's hold turns `disputed`.
 */
export async function mockDisputeApiV3(
  page: Page,
  opts: MockDisputeApiV3Options,
): Promise<DisputeV3Calls> {
  const calls: DisputeV3Calls = { builds: 0, submits: 0 };
  const settlement = mockV3Settlement(opts);
  const recorded: Dispute[] = [...(opts.disputes ?? [])];
  /** What the last build was for, so its submit can record it. */
  let pending: { step: SettlementStepView; reason: string } | null = null;

  const read = (route: Route, taskId: string) => {
    const body: TaskDisputes = {
      task_id: taskId,
      window_closes_at: settlement.window_closes_at,
      now: Math.floor(Date.now() / 1000),
      settlement,
      disputes: recorded,
    };
    return json(route, body);
  };

  const build = (route: Route) => {
    calls.builds += 1;
    const body = route.request().postDataJSON() as OpenDisputeBuildReq;
    const step = settlement.steps.find((s) => s.step_index === body.step_index);
    if (!step?.hold_id_hex) return route.fallback();
    const reason = cleanReason(body.reason);
    const contract =
      opts.build === "tampered"
        ? V3_PINS[opts.asset === "usdc" ? "xlm" : "usdc"]
        : (settlement.escrow_contract as string);
    const reasonHash = sha256Hex(reason);
    pending = { step, reason };
    const answer: OpenDisputeBuild = {
      xdr: openDisputeXdr({
        contract,
        payer: body.payer,
        holdHex: step.hold_id_hex,
        reasonHashHex: reasonHash,
        nowS: Math.floor(Date.now() / 1000),
      }),
      hold_id_hex: step.hold_id_hex,
      escrow_contract: settlement.escrow_contract as string,
      reason_hash_hex: reasonHash,
      reason,
      release_after: step.release_after as number,
    };
    return json(route, answer);
  };

  const submit = (route: Route) => {
    calls.submits += 1;
    if (opts.submit === "lost") return route.abort("failed");
    if (!pending) return route.fallback();
    const { step, reason } = pending;
    const dispute: Dispute = {
      ...mockDispute(step, {
        openedAtS: Math.floor(Date.now() / 1000),
        reason,
        payer: opts.payer ?? mockWalletAddress,
      }),
      escrow_version: 3,
      hold_id_hex: step.hold_id_hex,
      open_tx: mockOpenDisputeTx,
      resolve_tx: null,
      refund_bps: null,
      refund: null,
      paid: null,
    };
    recorded.push(dispute);
    step.hold_state = "disputed";
    step.dispute_tx = mockOpenDisputeTx;
    const answer: SubmitResult = {
      hash: mockOpenDisputeTx,
      status: "SUCCESS",
      return_value: null,
      recorded: { kind: "dispute", dispute_id: dispute.id },
    };
    return json(route, answer);
  };

  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    const method = request.method();
    const disputesFor = DISPUTES_RE.exec(pathname);
    if (method === "GET" && disputesFor) {
      return read(route, decodeURIComponent(disputesFor[1]));
    }
    if (method === "POST" && pathname === "/api/stellar/build/open-dispute") {
      return build(route);
    }
    if (method === "POST" && pathname === "/api/stellar/submit") {
      return submit(route);
    }
    return route.fallback();
  });
  return calls;
}
