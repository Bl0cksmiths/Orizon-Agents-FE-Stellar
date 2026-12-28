/**
 * The rules of the live contract-id parity check (live-contract-parity.mjs).
 *
 * node:test rather than vitest: smoke.yml runs with no `npm ci` so that a
 * broken lockfile can never mask a production outage, and these run in that
 * same job, before the smoke trusts the comparison's verdict. The ids below are
 * synthetic — shaped like contract strkeys so they pass the same filter real
 * ids do, and obviously not deployed contracts.
 *
 * Run: npm run test:parity
 */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import {
  CHECKOUT_DIR,
  ROLLOUT_KEYS,
  canonicalNetwork,
  compareEscrowPin,
  compareLiveContracts,
  loadAddressBook,
  loadEscrowPins,
  resolveContractsDir,
} from "./live-contract-parity.mjs";

/** @param {string} char  one base32 character, repeated into a strkey shape */
const id = (char) => `C${char.repeat(55)}`;

const TESTNET_BOOK = Object.freeze({
  network: "testnet",
  admin: `G${"A".repeat(55)}`,
  asset: "native",
  asset_sac: id("S"),
  agent_registry: id("R"),
  payment_escrow: id("E"),
});

/** A GET /api/stellar/network body serving exactly TESTNET_BOOK's ids. */
function liveBody(overrides = {}) {
  return {
    network: "testnet",
    network_passphrase: "Test SDF Network ; September 2015",
    asset: "native",
    asset_sac: id("S"),
    contracts: { agent_registry: id("R"), payment_escrow: id("E") },
    ...overrides,
  };
}

test("passes when every live contract id matches the address book", () => {
  const { network, rows, problems } = compareLiveContracts(
    liveBody(),
    TESTNET_BOOK,
  );
  assert.equal(network, "testnet");
  assert.deepEqual(problems, []);
  // The admin account and asset code are metadata, not contracts: only the
  // three contract ids are compared, and every one of them is.
  assert.deepEqual(
    rows.map((row) => [row.name, row.ok]),
    [
      ["agent_registry", true],
      ["asset_sac", true],
      ["payment_escrow", true],
    ],
  );
});

test("names the contract, the live id and the canonical id on a mismatch", () => {
  const { problems } = compareLiveContracts(
    liveBody({
      contracts: { agent_registry: id("R"), payment_escrow: id("X") },
    }),
    TESTNET_BOOK,
  );
  assert.deepEqual(problems, [
    `payment_escrow: live ${id("X")} != canonical ${id("E")}`,
  ]);
});

test("maps each reported network to the address book it means", () => {
  assert.equal(canonicalNetwork("testnet"), "testnet");
  assert.equal(canonicalNetwork("mainnet"), "mainnet");
  // The backend's own alias for mainnet.
  assert.equal(canonicalNetwork("public"), "mainnet");
});

test("recognises no other network value", () => {
  for (const reported of [
    "futurenet",
    "Mainnet",
    "",
    "constructor",
    undefined,
    null,
    1,
  ]) {
    assert.equal(canonicalNetwork(reported), null, JSON.stringify(reported));
  }
});

test("fails on a network with no address book instead of skipping it", () => {
  for (const network of ["futurenet", undefined]) {
    const { rows, problems } = compareLiveContracts(
      liveBody({ network }),
      TESTNET_BOOK,
    );
    assert.deepEqual(rows, []);
    assert.equal(problems.length, 1);
    assert.match(problems[0], /has no canonical address book/);
  }
});

test("compares a backend reporting `public` against the mainnet book", () => {
  const { network, problems } = compareLiveContracts(
    liveBody({ network: "public" }),
    { ...TESTNET_BOOK, network: "mainnet" },
  );
  assert.equal(network, "mainnet");
  assert.deepEqual(problems, []);
});

test("fails when the address book declares a different network", () => {
  const { rows, problems } = compareLiveContracts(liveBody(), {
    ...TESTNET_BOOK,
    network: "mainnet",
  });
  assert.deepEqual(rows, []);
  assert.deepEqual(problems, [
    'addresses.json declares network "mainnet", expected "testnet"',
  ]);
});

test("fails when the backend omits a contract the address book lists", () => {
  const { problems } = compareLiveContracts(
    liveBody({ contracts: { payment_escrow: id("E") } }),
    TESTNET_BOOK,
  );
  assert.deepEqual(problems, [
    `agent_registry: live (missing) != canonical ${id("R")}`,
  ]);
});

test("fails when the backend omits the asset SAC", () => {
  const live = liveBody();
  delete live.asset_sac;
  const { problems } = compareLiveContracts(live, TESTNET_BOOK);
  assert.deepEqual(problems, [
    `asset_sac: live (missing) != canonical ${id("S")}`,
  ]);
});

test("fails on an empty id, the backend's unset default", () => {
  const { problems } = compareLiveContracts(
    liveBody({ contracts: { agent_registry: "", payment_escrow: id("E") } }),
    TESTNET_BOOK,
  );
  assert.deepEqual(problems, [
    `agent_registry: live (empty) != canonical ${id("R")}`,
  ]);
});

test("fails when the backend reports a contract the address book lacks", () => {
  const { problems } = compareLiveContracts(
    liveBody({
      contracts: {
        agent_registry: id("R"),
        payment_escrow: id("E"),
        constructor: id("Z"),
      },
    }),
    TESTNET_BOOK,
  );
  assert.deepEqual(problems, [
    `constructor: live ${id("Z")} != canonical (missing)`,
  ]);
});

test("fails when the live response has no contracts map", () => {
  for (const contracts of [undefined, null, [], "none"]) {
    const { problems } = compareLiveContracts(
      liveBody({ contracts }),
      TESTNET_BOOK,
    );
    assert.deepEqual(
      problems,
      ["the live response has no contracts map to compare"],
      JSON.stringify(contracts),
    );
  }
});

test("fails when there is nothing to compare at all", () => {
  const live = liveBody({ contracts: {} });
  delete live.asset_sac;
  const { rows, problems } = compareLiveContracts(live, {
    network: "testnet",
    admin: TESTNET_BOOK.admin,
    asset: "native",
  });
  assert.deepEqual(rows, []);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /nothing was compared/);
});

/** A throwaway directory, removed when the calling test ends. */
function tempDir(t) {
  const dir = mkdtempSync(join(tmpdir(), "live-parity-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test("resolves $ORIZON_CONTRACTS_DIR ahead of the CI checkout", (t) => {
  const clone = tempDir(t);
  const root = tempDir(t);
  mkdirSync(join(root, CHECKOUT_DIR));
  assert.equal(
    resolveContractsDir({ ORIZON_CONTRACTS_DIR: clone }, root),
    clone,
  );
});

test("falls back to the CI checkout in the repo root", (t) => {
  const root = tempDir(t);
  mkdirSync(join(root, CHECKOUT_DIR));
  assert.equal(resolveContractsDir({}, root), join(root, CHECKOUT_DIR));
});

test("throws when $ORIZON_CONTRACTS_DIR points nowhere", (t) => {
  const missing = join(tempDir(t), "absent");
  assert.throws(
    () => resolveContractsDir({ ORIZON_CONTRACTS_DIR: missing }, tempDir(t)),
    /which does not exist/,
  );
});

test("throws when no address book is checked out, rather than skipping", (t) => {
  assert.throws(
    () => resolveContractsDir({}, tempDir(t)),
    /Canonical address book not found/,
  );
});

test("reads the address book for the requested network", (t) => {
  const dir = tempDir(t);
  writeFileSync(join(dir, "addresses.json"), JSON.stringify(TESTNET_BOOK));
  const { path, book } = loadAddressBook("testnet", dir);
  assert.equal(path, join(dir, "addresses.json"));
  assert.deepEqual(book, TESTNET_BOOK);
  assert.throws(
    () => loadAddressBook("mainnet", dir),
    /mainnet address book is not at/,
  );
});

test("throws on an address book that is not JSON", (t) => {
  const dir = tempDir(t);
  writeFileSync(join(dir, "addresses.json"), "{ not json");
  assert.throws(() => loadAddressBook("testnet", dir), /is not valid JSON/);
});

test("throws on a network that keeps no address book", (t) => {
  assert.throws(
    () => loadAddressBook("constructor", tempDir(t)),
    /No address book is kept for network constructor/,
  );
});

// ── escrow v2 ─────────────────────────────────────────────────

/** The book once `make deploy-escrow-v2` has run: v1 kept as history. */
const V2_BOOK = Object.freeze({ ...TESTNET_BOOK, payment_escrow_v2: id("V") });

test("expects production on the book's v2 escrow once one is recorded", () => {
  const { problems, rows } = compareLiveContracts(
    liveBody({
      contracts: { agent_registry: id("R"), payment_escrow: id("V") },
    }),
    V2_BOOK,
  );
  assert.deepEqual(problems, []);
  // v1's id is history, and the v2 key is not a contract the backend wires.
  assert.deepEqual(
    rows.map((row) => row.name),
    ["agent_registry", "asset_sac", "payment_escrow"],
  );
});

test("fails production still on v1 after the book recorded v2", () => {
  const { problems } = compareLiveContracts(liveBody(), V2_BOOK);
  assert.deepEqual(problems, [
    `payment_escrow: live ${id("E")} != canonical ${id("V")}`,
  ]);
});

test("passes an unset pin as pending, with nothing compared", () => {
  assert.deepEqual(
    compareEscrowPin(liveBody(), { public: null, testnet: null }),
    {
      pinned: null,
      problems: [],
    },
  );
});

test("passes a pin the live escrow matches, on the pin for its own network", () => {
  const live = liveBody({ contracts: { payment_escrow: id("V") } });
  assert.deepEqual(
    compareEscrowPin(live, { public: id("M"), testnet: id("V") }),
    {
      pinned: id("V"),
      problems: [],
    },
  );
});

test("fails a live escrow that is not the pin", () => {
  const { problems } = compareEscrowPin(liveBody(), {
    public: null,
    testnet: id("V"),
  });
  assert.deepEqual(problems, [
    `payment_escrow: live ${id("E")} != escrow v2 pin ${id("V")} (lib/escrow-address.json)`,
  ]);
});

test("fails a pin file missing the live network's entry, and an unknown network", () => {
  assert.equal(
    compareEscrowPin(liveBody(), { public: null }).problems.length,
    1,
  );
  assert.equal(
    compareEscrowPin(liveBody({ network: "futurenet" }), {
      public: null,
      testnet: null,
    }).problems.length,
    1,
  );
});

test("reads the repository's pin, or the file ORIZON_ESCROW_PINS names", () => {
  const repo = loadEscrowPins({});
  assert.deepEqual(Object.keys(repo).sort(), ["public", "testnet"]);
  const dir = mkdtempSync(join(tmpdir(), "escrow-pins-"));
  try {
    const file = join(dir, "pins.json");
    writeFileSync(file, JSON.stringify({ public: null, testnet: id("V") }));
    assert.equal(loadEscrowPins({ ORIZON_ESCROW_PINS: file }).testnet, id("V"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ── escrow v3 rollout ─────────────────────────────────────────

/** The book once both escrow v3 instances and the USDC SAC are recorded. */
const V3_BOOK = Object.freeze({
  ...TESTNET_BOOK,
  payment_escrow_v3_xlm: id("X"),
  payment_escrow_v3_usdc: id("U"),
  usdc_sac: id("D"),
});

/** A live body serving V3_BOOK's ids: v3 under `contracts`, the SAC on top. */
function liveV3Body() {
  return liveBody({
    usdc_sac: id("D"),
    contracts: {
      agent_registry: id("R"),
      payment_escrow: id("E"),
      payment_escrow_v3_xlm: id("X"),
      payment_escrow_v3_usdc: id("U"),
    },
  });
}

test("names the contracts the backend reports only once configured", () => {
  assert.deepEqual(ROLLOUT_KEYS, [
    "payment_escrow_v3_xlm",
    "payment_escrow_v3_usdc",
    "usdc_sac",
    "reputation_ledger_v3",
  ]);
  assert.ok(Object.isFrozen(ROLLOUT_KEYS));
});

test("rollout key absent from live is pending, not a failure", () => {
  // Today's backend: no v3 keys in `contracts`, and `usdc_sac: null`.
  const { rows, problems } = compareLiveContracts(
    liveBody({ usdc_sac: null }),
    V3_BOOK,
  );
  assert.deepEqual(problems, []);
  assert.deepEqual(
    rows.map((row) => [row.name, row.ok, row.pending]),
    [
      ["agent_registry", true, false],
      ["asset_sac", true, false],
      ["payment_escrow", true, false],
      ["payment_escrow_v3_usdc", true, true],
      ["payment_escrow_v3_xlm", true, true],
      ["usdc_sac", true, true],
    ],
  );
});

test("rollout key present but different fails", () => {
  const live = liveV3Body();
  live.contracts.payment_escrow_v3_xlm = id("Y");
  const { rows, problems } = compareLiveContracts(live, V3_BOOK);
  assert.deepEqual(problems, [
    `payment_escrow_v3_xlm: live ${id("Y")} != canonical ${id("X")}`,
  ]);
  assert.equal(
    rows.find((row) => row.name === "payment_escrow_v3_xlm").pending,
    false,
  );
});

test("rollout key present but empty fails", () => {
  const live = liveV3Body();
  live.contracts.payment_escrow_v3_usdc = "";
  const { problems } = compareLiveContracts(live, V3_BOOK);
  assert.deepEqual(problems, [
    `payment_escrow_v3_usdc: live (empty) != canonical ${id("U")}`,
  ]);
});

test("rollout key present and equal passes", () => {
  const { rows, problems } = compareLiveContracts(liveV3Body(), V3_BOOK);
  assert.deepEqual(problems, []);
  assert.ok(rows.every((row) => row.ok && !row.pending));
  assert.equal(rows.length, 6);
});

test("rollout key the book does not record yet still fails when live reports it", () => {
  // The backend configured before the book was merged: a deployment nobody
  // recorded, exactly as for any other contract.
  const { problems } = compareLiveContracts(liveV3Body(), TESTNET_BOOK);
  assert.deepEqual(problems, [
    `payment_escrow_v3_usdc: live ${id("U")} != canonical (missing)`,
    `payment_escrow_v3_xlm: live ${id("X")} != canonical (missing)`,
    `usdc_sac: live ${id("D")} != canonical (missing)`,
  ]);
});

test("non-rollout key absent from live still fails", () => {
  const { problems } = compareLiveContracts(
    liveBody({ contracts: { payment_escrow: id("E") } }),
    V3_BOOK,
  );
  assert.deepEqual(problems, [
    `agent_registry: live (missing) != canonical ${id("R")}`,
  ]);
});

test("usdc_sac read from the top level", () => {
  const live = liveV3Body();
  live.usdc_sac = id("Q");
  const { problems } = compareLiveContracts(live, V3_BOOK);
  assert.deepEqual(problems, [
    `usdc_sac: live ${id("Q")} != canonical ${id("D")}`,
  ]);
});
