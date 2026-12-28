/**
 * An escrow v2 authorization the plan card's guard can check (S2-31,
 * OD-S31-E): the build answers with REAL XDR — `authorize(payer, label, max,
 * expires_at)` on the pinned v2 escrow with its one custody transfer, built
 * from the request the card sent — and the submit confirms it.
 *
 * Kept apart from e2e/plan-fixtures.ts because it puts the Stellar SDK in the
 * spec process. Pair it with `mockWallet(page, { echoXdr: true })`: the card
 * holds the signed envelope to the hash it checked.
 */
import type { Page } from "@playwright/test";

import escrowV2Pins from "../lib/escrow-address.json";
import { authorizeV2Xdr } from "./fixtures/xdr";

/** The authorization id the confirmed submit returns (16 bytes, hex). */
export const mockAuthIdHex = "0123456789abcdef0123456789abcdef";

export async function mockAuthorizeV2Confirmed(page: Page): Promise<void> {
  const escrow = escrowV2Pins.testnet;
  await page.route("**/api/stellar/build/authorize", (route) => {
    const body = route.request().postDataJSON() as {
      payer: string;
      agent_id: string;
      max_amount_usdc: number;
      max_amount_stroops?: number;
      ttl_seconds?: number;
    };
    const nowS = Math.floor(Date.now() / 1000);
    const expiresAt = nowS + (body.ttl_seconds ?? 600);
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        xdr: authorizeV2Xdr({
          contract: escrow,
          payer: body.payer,
          label: body.agent_id,
          max: BigInt(
            body.max_amount_stroops ?? Math.round(body.max_amount_usdc * 1e7),
          ),
          expiresAt,
          nowS,
        }),
        expires_at: expiresAt,
      }),
    });
  });
  await page.route("**/api/stellar/submit", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        status: "SUCCESS",
        hash: "e2e0a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e",
        return_value: mockAuthIdHex,
      }),
    }),
  );
}
