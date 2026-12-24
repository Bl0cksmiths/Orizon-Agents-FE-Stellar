#!/usr/bin/env node
/**
 * Post-deploy smoke test against a *deployed* origin.
 *
 * This exists because of a real outage: a stale `NEXT_PUBLIC_API_BASE` made the
 * Next.js rewrite target `//api/...`, so every backend call from the production
 * console 404'd. Nothing caught it — unit tests pass, the build is green, the
 * marketing pages render fine, and the backend answered its own health check
 * happily when probed directly. The only way to see it is to call the API
 * *through the deployed frontend*, which is exactly what this does.
 *
 * It also checks that production is on the contracts it should be: every
 * contract id `/api/stellar/network` reports is compared with the contract
 * repo's address book for the network it reports (see checkContractParity).
 * That needs a checkout of Bl0cksmiths/Orizon-Agents-Smart-Contract-Stellar —
 * smoke.yml makes one in .canonical-contracts/ — and a run without one FAILS,
 * because a parity check that skips itself is a parity check nobody has.
 *
 * Usage:
 *   node scripts/smoke-deploy.mjs [origin]
 *   SMOKE_ORIGIN=https://orizons.xyz npm run smoke
 *   ORIZON_CONTRACTS_DIR=/path/to/contract-repo npm run smoke   # local clone
 *   SMOKE_HOME_BUDGET_MS=5000 npm run smoke   # a looser home page budget
 *   SMOKE_BROWSER=1 npm run smoke             # also open each page in Chromium
 *
 * The backend sleeps on Render's free tier, so the first request may take up to
 * a minute; the warmup below absorbs that before any assertion runs.
 *
 * Then it opens every public page and console route the way a visitor's first
 * request does, and fails when one does not answer 200 or answers with the
 * error boundary in place of the page (see PAGES). A reviewer was shown the
 * boundary's "SYSTEM FAULT" on the live site; the site still answered 200, so
 * only the page's own words give it away. The home page is also held to a
 * time budget (HOME_BUDGET_MS), because the same reviewer found it slow.
 */
import { pathToFileURL } from "node:url";
import {
  canonicalNetwork,
  compareEscrowPin,
  compareLiveContracts,
  loadAddressBook,
  loadEscrowPins,
  resolveContractsDir,
} from "./live-contract-parity.mjs";

const ORIGIN = (
  process.argv[2] ||
  process.env.SMOKE_ORIGIN ||
  "https://orizons.xyz"
).replace(/\/+$/, "");

const WARMUP_TIMEOUT_MS = 90_000;
const CHECK_TIMEOUT_MS = 30_000;

/**
 * How long the home page may take to arrive in full: the request, the
 * response and its body. It is served from Vercel's cache, measured at about
 * 0.15 s on 2026-10-06, so a run over the budget means a visitor waited on
 * something that should have been cached. SMOKE_HOME_BUDGET_MS overrides it.
 */
const HOME_BUDGET_MS = Number(process.env.SMOKE_HOME_BUDGET_MS) || 3000;

/**
 * The browser pass, SMOKE_BROWSER=1: every page again, in headless Chromium,
 * each in a fresh context as a first visit. A page can arrive healthy and
 * then fault once its own code runs (a failed chunk, a client fetch it does
 * not survive); only a browser sees that. It needs Playwright, so it is
 * opt-in, and asking for it without Playwright installed is a failure, never
 * a silent skip. SMOKE_PLAYWRIGHT_MODULES lists the modules tried for it.
 */
const BROWSER = process.env.SMOKE_BROWSER === "1";
const PLAYWRIGHT_MODULES = (
  process.env.SMOKE_PLAYWRIGHT_MODULES || "playwright,@playwright/test"
)
  .split(",")
  .map((name) => name.trim())
  .filter(Boolean);

/**
 * How long each page is watched after its load event for a boundary to
 * appear: long enough for the console's first API calls to come back or
 * fail. A page that faults sooner is reported as soon as it does.
 */
const SETTLE_MS = Number(process.env.SMOKE_SETTLE_MS) || 5000;

/**
 * How long the home page may take, in the browser, to fire its load event:
 * the HTML, its scripts, styles, fonts and images. SMOKE_HOME_LOAD_BUDGET_MS
 * overrides it.
 */
const HOME_LOAD_BUDGET_MS =
  Number(process.env.SMOKE_HOME_LOAD_BUDGET_MS) || 6000;

/** Reports the live network and its contract ids; see checkContractParity. */
const NETWORK_PATH = "/api/stellar/network";

/**
 * Every public page and every console route, as a visitor opens them. The
 * console routes are client-rendered shells, so a route that fails to build
 * or crashes on the server shows here; app/sitemap.ts lists the public ones.
 */
export const PAGES = Object.freeze([
  "/",
  "/evidence",
  "/demo",
  "/guide",
  "/guide/list-your-agent",
  "/litepaper",
  "/app",
  "/app/agents",
  "/app/bind",
  "/app/ecosystem",
  "/app/events",
  "/app/flow",
  "/app/operator",
  "/app/orchestrator",
  "/app/pdax",
  "/app/register",
  "/app/reputation",
  "/app/send",
  "/app/trace",
  "/app/wallet",
]);

/**
 * An error boundary, rendered. A boundary that carries `data-error-boundary`
 * on its root is found whatever its copy says. Until every boundary does, the
 * eyebrow line of today's boundaries is matched too: "// system fault" in
 * app/error.tsx and app/global-error.tsx, "// subsystem fault" in
 * app/app/error.tsx. The "// " keeps prose that merely mentions a system
 * fault, such as a note on the evidence page, from tripping it.
 */
export const ERROR_BOUNDARY =
  /\bdata-error-boundary\b|\/\/ (?:sub)?system fault\b/i;

/**
 * The marker that shows `html` is an error boundary, or null when none does.
 * @param {string} html
 */
export function errorBoundaryIn(html) {
  const found = ERROR_BOUNDARY.exec(html);
  return found ? found[0] : null;
}

/** @type {{path: string, expect: (body: unknown) => string | null}[]} */
const CHECKS = [
  {
    // Cheapest possible proof that the proxy reaches a live backend. If this
    // 404s while the origin serves HTML fine, the rewrite target is wrong.
    path: "/api/health",
    expect: (body) =>
      body?.status === "ok"
        ? null
        : `expected status "ok", got ${body?.status}`,
  },
  {
    path: "/api/agents",
    expect: (body) => {
      if (!Array.isArray(body)) return "expected an array";
      if (body.length === 0) return "expected at least one agent";
      const bad = body.find(
        (a) => typeof a?.id !== "string" || typeof a?.price !== "number",
      );
      return bad ? `agent missing id/price: ${JSON.stringify(bad)}` : null;
    },
  },
  {
    path: "/api/flow/default",
    expect: (body) =>
      Array.isArray(body?.nodes) && body.nodes.length > 0
        ? null
        : "expected a non-empty nodes array",
  },
  {
    // Either shape the backend serves: the measured overview, or the legacy
    // one a backend deployed before the measured one still answers with. The
    // frontend reads both, so a deploy order where the frontend leads must
    // not fail the smoke.
    path: "/api/metrics/overview",
    expect: (body) =>
      typeof body?.agents?.registered === "number" ||
      (typeof body?.agents_online === "number" &&
        Array.isArray(body?.throughput))
        ? null
        : "expected agents.registered (or the legacy agents_online + throughput)",
  },
  {
    path: NETWORK_PATH,
    expect: (body) => {
      if (typeof body?.network_passphrase !== "string")
        return "expected network_passphrase";
      const want = process.env.SMOKE_EXPECT_NETWORK;
      if (want && body.network !== want)
        return `expected network ${want}, got ${body.network}`;
      return null;
    },
  },
  {
    path: "/api/tasks",
    expect: (body) => (Array.isArray(body) ? null : "expected an array"),
  },
];

/**
 * @param {string} path
 * @param {number} timeoutMs
 */
async function fetchJson(path, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const started = Date.now();
  try {
    const res = await fetch(`${ORIGIN}${path}`, {
      signal: controller.signal,
      headers: { accept: "application/json" },
    });
    const text = await res.text();
    let body;
    try {
      body = JSON.parse(text);
    } catch {
      body = undefined;
    }
    return { res, body, text, ms: Date.now() - started };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * GETs a page as a browser's first request does, following redirects.
 * @param {string} path
 * @param {number} timeoutMs
 */
async function fetchPage(path, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const started = Date.now();
  try {
    const res = await fetch(`${ORIGIN}${path}`, {
      signal: controller.signal,
      headers: { accept: "text/html" },
    });
    const text = await res.text();
    return { res, text, ms: Date.now() - started };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The home page's time against a budget, printed as a row. Returns the
 * failure line when it is over, or when there was no page to time.
 *
 * @param {string} name  the row's name, e.g. "home page budget"
 * @param {number | null} homeMs  null when the home page never answered 2xx
 * @param {number} budgetMs
 * @returns {string[]}
 */
function checkHomeBudget(name, homeMs, budgetMs) {
  let verdict = "no page to time";
  if (homeMs !== null) {
    const side = homeMs > budgetMs ? "over" : "within";
    verdict = `${homeMs}ms, ${side} the ${budgetMs}ms budget`;
  }
  const budget = `${name} → ${verdict}`;
  if (homeMs === null || homeMs > budgetMs) {
    console.log(`  ✗ ${budget}`);
    return [budget];
  }
  console.log(`  ✓ ${budget}`);
  return [];
}

/**
 * Every route in CHECKS, through the deployed proxy: why each one failed, as
 * failure lines, and the parsed body of each that answered 2xx. Prints a row
 * per check as it goes.
 *
 * @returns {Promise<{ failures: string[], bodies: Map<string, unknown> }>}
 */
async function checkApi() {
  const failures = [];
  /** Parsed bodies of the checks that answered 2xx, for the parity step. */
  const bodies = new Map();
  for (const check of CHECKS) {
    try {
      const { res, body, text, ms } = await fetchJson(
        check.path,
        CHECK_TIMEOUT_MS,
      );
      if (!res.ok) {
        failures.push(
          `${check.path} → HTTP ${res.status}: ${text.slice(0, 200)}`,
        );
        console.log(`  ✗ ${check.path} → ${res.status} (${ms}ms)`);
        continue;
      }
      bodies.set(check.path, body);
      const problem = check.expect(body);
      if (problem) {
        failures.push(`${check.path} → ${problem}`);
        console.log(`  ✗ ${check.path} → ${problem} (${ms}ms)`);
        continue;
      }
      console.log(`  ✓ ${check.path} → ${res.status} (${ms}ms)`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      failures.push(`${check.path} → ${msg}`);
      console.log(`  ✗ ${check.path} → ${msg}`);
    }
  }
  return { failures, bodies };
}

/**
 * Every page in PAGES, then the home page's time against HOME_BUDGET_MS: why
 * each one failed, as failure lines. Prints a row per check as it goes.
 */
async function checkPages() {
  const failures = [];
  /** How long "/" took to arrive, when it answered 2xx. */
  let homeMs = null;
  for (const path of PAGES) {
    const name = `page ${path}`;
    try {
      const { res, text, ms } = await fetchPage(path, CHECK_TIMEOUT_MS);
      if (path === "/" && res.ok) homeMs = ms;
      if (!res.ok) {
        failures.push(`${name} → HTTP ${res.status}`);
        console.log(`  ✗ ${name} → HTTP ${res.status} (${ms}ms)`);
        continue;
      }
      const marker = errorBoundaryIn(text);
      if (marker) {
        failures.push(`${name} → renders the error boundary ("${marker}")`);
        console.log(
          `  ✗ ${name} → renders the error boundary ("${marker}") (${ms}ms)`,
        );
        continue;
      }
      console.log(`  ✓ ${name} → ${res.status} (${ms}ms)`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      failures.push(`${name} → ${msg}`);
      console.log(`  ✗ ${name} → ${msg}`);
    }
  }

  // A home page that never arrived has no time to judge, and that is not a
  // pass: the budget fails beside the page's own failure.
  failures.push(...checkHomeBudget("home page budget", homeMs, HOME_BUDGET_MS));
  return failures;
}

/** Playwright's Chromium from the first of PLAYWRIGHT_MODULES that loads. */
async function loadChromium() {
  for (const name of PLAYWRIGHT_MODULES) {
    try {
      const { chromium } = await import(name);
      if (chromium) return chromium;
    } catch {
      // Not installed under this name; try the next.
    }
  }
  return null;
}

/**
 * Runs in the page: the boundary marker on screen, or null. The attribute is
 * looked up on the element; the copy is read as the visitor reads it.
 * @param {string} source  ERROR_BOUNDARY's source
 */
function boundaryOnScreen(source) {
  if (document.querySelector("[data-error-boundary]")) {
    return "data-error-boundary";
  }
  const found = new RegExp(source, "i").exec(document.body?.innerText ?? "");
  return found ? found[0] : null;
}

/**
 * The browser pass over PAGES, then the home page's load time against
 * HOME_LOAD_BUDGET_MS: why each one failed, as failure lines.
 */
async function checkPagesInBrowser() {
  const chromium = await loadChromium();
  if (!chromium) {
    const why = `browser pass → Playwright could not be loaded (tried ${PLAYWRIGHT_MODULES.join(", ")})`;
    console.log(`  ✗ ${why}`);
    return [why];
  }
  const failures = [];
  /** How long "/" took to fire its load event, when it answered 2xx. */
  let homeMs = null;
  const browser = await chromium.launch();
  try {
    for (const path of PAGES) {
      const name = `browser ${path}`;
      const context = await browser.newContext();
      try {
        const page = await context.newPage();
        const started = Date.now();
        const res = await page.goto(`${ORIGIN}${path}`, {
          waitUntil: "load",
          timeout: CHECK_TIMEOUT_MS,
        });
        const ms = Date.now() - started;
        const status = res?.status() ?? 0;
        if (status < 200 || status > 299) {
          failures.push(`${name} → HTTP ${status}`);
          console.log(`  ✗ ${name} → HTTP ${status} (${ms}ms)`);
          continue;
        }
        if (path === "/") homeMs = ms;
        const marker = await page
          .waitForFunction(boundaryOnScreen, ERROR_BOUNDARY.source, {
            timeout: SETTLE_MS,
          })
          .then((handle) => handle.jsonValue())
          .catch(() => null);
        if (marker) {
          failures.push(`${name} → renders the error boundary ("${marker}")`);
          console.log(
            `  ✗ ${name} → renders the error boundary ("${marker}") (${ms}ms)`,
          );
          continue;
        }
        console.log(`  ✓ ${name} → ${status} (${ms}ms)`);
      } catch (err) {
        const msg = err instanceof Error ? err.message.split("\n")[0] : err;
        failures.push(`${name} → ${msg}`);
        console.log(`  ✗ ${name} → ${msg}`);
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }

  failures.push(
    ...checkHomeBudget("home page load budget", homeMs, HOME_LOAD_BUDGET_MS),
  );
  return failures;
}

/**
 * Every contract id the deployed backend reports, against the contract repo's
 * address book for the network it reports (live-contract-parity.mjs has the
 * rules). The backend's network and ids live in the Render dashboard, not in
 * any repository, so this is the only check that reads what production
 * actually uses.
 *
 * Takes the body the network check already fetched instead of fetching its
 * own: the backend is asked once, and both verdicts describe one response.
 * Throws when the address book cannot be read — the caller reports that as a
 * failure, never as a pass.
 *
 * `compared` is false when no comparison ran, so a failure caused by a missing
 * response or checkout is not dressed up as the two sides disagreeing.
 *
 * @param {unknown} live  the NETWORK_PATH body; undefined if none arrived
 * @returns {{ compared: boolean, summary: string, rows: import("./live-contract-parity.mjs").ParityRow[], problems: string[] }}
 */
function checkContractParity(live) {
  if (live === undefined) {
    return {
      compared: false,
      summary: "nothing to compare",
      rows: [],
      problems: [`${NETWORK_PATH} returned no JSON body; see its check above`],
    };
  }

  // An unknown network has no address book to load. It is still handed to the
  // comparison, which turns it into a failure like any other mismatch.
  const network = canonicalNetwork(/** @type {any} */ (live)?.network);
  const source =
    network === null
      ? undefined
      : loadAddressBook(network, resolveContractsDir());
  const { rows, problems } = compareLiveContracts(live, source?.book);

  const against = source?.path ?? "no address book";
  // A pending row (a rollout contract the backend does not report yet) passes
  // but was not compared, so it is counted apart and never as a match.
  const pending = rows.filter((row) => row.pending).length;
  const summary =
    problems.length === 0
      ? `${rows.length - pending} live contract ids match ${against}` +
        (pending > 0
          ? `, ${pending} pending until the backend reports them`
          : "")
      : `${problems.length} ${problems.length === 1 ? "problem" : "problems"} against ${against}`;
  return { compared: true, summary, rows, problems };
}

/**
 * checkContractParity on the network body, printed as a row with each
 * matching id, each pending id and each problem under it. An address book
 * that cannot be read is a failure, never a pass.
 *
 * @param {unknown} live  the NETWORK_PATH body; undefined if none arrived
 * @returns {ReturnType<typeof checkContractParity>}
 */
function reportContractParity(live) {
  let parity;
  try {
    parity = checkContractParity(live);
  } catch (err) {
    parity = {
      compared: false,
      summary: "address book unavailable",
      rows: [],
      problems: [err instanceof Error ? err.message : String(err)],
    };
  }
  const parityOk = parity.problems.length === 0;
  console.log(`  ${parityOk ? "✓" : "✗"} contract parity → ${parity.summary}`);
  for (const row of parity.rows) {
    if (row.pending) {
      console.log(
        `    pend  ${row.name}  ${row.canonical} (not reported by the backend yet)`,
      );
    } else if (row.ok) {
      console.log(`      ok  ${row.name}  ${row.canonical}`);
    }
  }
  for (const problem of parity.problems) {
    console.log(`    FAIL  ${problem.split("\n")[0]}`);
  }
  return parity;
}

/**
 * The live escrow against the frontend's escrow v2 pin, printed as a row.
 * Returns the failure line, if any; an unset pin is pending, not a failure.
 *
 * @param {unknown} live  the NETWORK_PATH body; undefined if none arrived
 * @returns {string[]}
 */
function checkEscrowPinOf(live) {
  let pin;
  try {
    pin =
      live === undefined
        ? {
            pinned: null,
            problems: [
              `${NETWORK_PATH} returned no JSON body; see its check above`,
            ],
          }
        : compareEscrowPin(live, loadEscrowPins());
  } catch (err) {
    pin = {
      pinned: null,
      problems: [err instanceof Error ? err.message : String(err)],
    };
  }
  if (pin.problems.length === 0) {
    console.log(
      pin.pinned === null
        ? "  ✓ escrow v2 pin → not pinned for this network yet (pending)"
        : `  ✓ escrow v2 pin → live escrow is ${pin.pinned}`,
    );
    return [];
  }
  console.log("  ✗ escrow v2 pin");
  for (const problem of pin.problems) console.log(`    FAIL  ${problem}`);
  return [`escrow v2 pin → ${pin.problems.join("; ")}`];
}

/**
 * One health request with a long timeout, to wake a sleeping backend.
 * Returns false, having said why, when the origin does not answer at all.
 *
 * @returns {Promise<boolean>}
 */
async function warmup() {
  try {
    const { res, ms } = await fetchJson("/api/health", WARMUP_TIMEOUT_MS);
    console.log(`  warmup /api/health → ${res.status} in ${ms}ms`);
    return true;
  } catch (err) {
    console.error(
      `  warmup failed: ${err instanceof Error ? err.message : err}`,
    );
    return false;
  }
}

async function main() {
  console.log(`smoke: ${ORIGIN}`);

  // Absorb a cold start before timing anything, and fail fast if the origin
  // itself is unreachable.
  if (!(await warmup())) {
    process.exitCode = 1;
    return;
  }

  const { failures, bodies } = await checkApi();

  // Counted before parity adds its own, so the proxy hint below is only
  // printed when a proxied request actually failed.
  const requestFailures = failures.length;

  // Runs after the loop rather than as one of CHECKS: it fetches nothing of
  // its own, and still runs when the network check failed on an unexpected
  // network, so a mismatch is reported against the book for the network the
  // backend is actually on.
  const parity = reportContractParity(bodies.get(NETWORK_PATH));
  const parityOk = parity.problems.length === 0;
  if (!parityOk) {
    failures.push(
      `contract parity → ${parity.summary}:\n` +
        parity.problems
          .map((problem) => problem.replace(/^(?=.)/gm, "      "))
          .join("\n"),
    );
  }

  // The frontend's escrow v2 pin against the escrow production settles
  // through: the console's payment copy describes the pinned one.
  failures.push(...checkEscrowPinOf(bodies.get(NETWORK_PATH)));

  failures.push(...(await checkPages()));
  if (BROWSER) {
    failures.push(...(await checkPagesInBrowser()));
  } else {
    console.log("  · browser pass → not requested (SMOKE_BROWSER=1 runs it)");
  }

  const total = CHECKS.length + 2 + (PAGES.length + 1) * (BROWSER ? 2 : 1);
  if (failures.length > 0) {
    console.error(
      `\n${failures.length}/${total} checks failed against ${ORIGIN}:`,
    );
    for (const f of failures) console.error(`  - ${f}`);
    if (requestFailures > 0) {
      console.error(
        "\nIf every /api/* check failed with 404, the proxy target is wrong:" +
          "\ncheck NEXT_PUBLIC_API_BASE — it must be a bare origin with no trailing" +
          "\nslash and no /api suffix (see lib/api-base.mjs).",
      );
    }
    if (!parityOk && parity.compared) {
      console.error(
        "\nA contract parity failure means production and the deploy scripts" +
          "\ndisagree. The live ids come from the backend's environment in the" +
          "\nRender dashboard (which overrides its render.yaml); the canonical ones" +
          "\nfrom addresses*.json in Bl0cksmiths/Orizon-Agents-Smart-Contract-Stellar." +
          "\nFix whichever side is stale — never the check.",
      );
    }
    process.exitCode = 1;
    return;
  }

  console.log(`\nall ${total} checks passed against ${ORIGIN}`);
}

// Run when invoked (`node scripts/smoke-deploy.mjs`), not when the tests
// import PAGES and errorBoundaryIn from it.
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  await main();
}
