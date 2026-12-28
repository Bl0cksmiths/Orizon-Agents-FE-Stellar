/**
 * Decode before sign: the browser reads a backend-built Soroban transaction
 * and holds it to what the buyer asked for BEFORE any wallet sees it (S2-31,
 * OD-E8 as amended).
 *
 * Every contract call the console asks a wallet to sign is built by the
 * backend, and wallets show Soroban calls poorly — xBull as raw XDR. A
 * compromised backend or proxy could swap the contract, the function, an
 * argument or the auth tree, and the buyer would sign it blind. So the
 * envelope is decoded here and refused unless it is exactly:
 *
 * - one `invokeHostFunction` operation, from the buyer's own account;
 * - on the contract this BUILD pins — never one the response names;
 * - calling the expected function with exactly the expected arguments,
 *   compared as ScVals (bytes by their own bytes, numbers by their type);
 * - with an auth tree of source-account credentials only — signed by the
 *   transaction itself, never a separate `signAuthEntry` — whose root is that
 *   same call and whose sub-calls are exactly the listed ones: `authorize`'s
 *   one SAC `transfer(payer, escrow, max)` into custody, and nothing for any
 *   other function;
 * - for a fee under the function's cap (`FEE_CAPS`), valid for minutes, not
 *   for ever.
 *
 * Then, after the wallet signs, `assertSameTransaction` requires the signed
 * envelope to hash exactly as the checked one did: the wallet signed the body
 * that was checked — the same fee, sequence and auth — and not another.
 *
 * The envelope carries no network, so a wrong-network wallet is not visible
 * here; the hash comparison catches a wallet that signed for another
 * passphrase only insofar as it re-serialised the body, and the network
 * refuses the rest (`tx_bad_auth`). `@stellar/stellar-sdk` is imported only
 * when a check runs, so no page pays for it until a buyer clicks.
 */

import type { xdr } from "@stellar/stellar-sdk";
import { NETWORK_PASSPHRASE } from "./env";

/** One argument as the buyer's request fixes it. */
export type ArgCheck =
  /** A G- or C-address, exactly. */
  | { kind: "address"; value: string }
  /** Bytes, exactly (hex, either case). */
  | { kind: "bytes"; hex: string }
  /** Any bytes of this width: `authorize`'s client nonce, which the backend
   *  picks and the auth id is then derived from. */
  | { kind: "bytesLen"; len: number }
  | { kind: "u32"; value: number }
  /** A u64 no greater than `max`: `authorize`'s expiry, bounded. */
  | { kind: "u64Max"; max: bigint }
  | { kind: "symbol"; value: string }
  | { kind: "i128"; value: bigint };

/** A call the auth tree must hold, with the calls it makes on the same
 *  authority. Each listed sub-call must itself have none. */
export type ExpectedSubCall = {
  contract: string;
  fn: string;
  args: readonly ArgCheck[];
};

export type ExpectedCall = {
  /** From a BUILD-TIME pin, never from the response being checked. */
  contract: string;
  fn: string;
  /** The connected wallet: the transaction's source and the call's signer. */
  source: string;
  args: readonly ArgCheck[];
  /** Exactly the sub-calls the root's authorization may cover, in order.
   *  None when absent. */
  subCalls?: readonly ExpectedSubCall[];
  /** Overrides `FEE_CAPS` for this call. */
  maxFeeStroops?: number;
};

export type XdrMismatchCode =
  | "undecodable"
  | "fee_bump"
  | "wrong_source"
  | "op_count"
  | "not_contract_call"
  | "wrong_contract"
  | "wrong_function"
  | "arg_count"
  | "wrong_arg"
  | "foreign_auth"
  | "fee_too_high"
  | "too_long_lived"
  | "signed_mismatch";

/** A built or signed transaction that is not what the buyer asked for. Its
 *  message is fit to show; nothing was signed when it is thrown before the
 *  wallet, and nothing is submitted when it is thrown after. */
export class XdrMismatch extends Error {
  readonly code: XdrMismatchCode;

  constructor(code: XdrMismatchCode, message: string) {
    super(message);
    this.name = "XdrMismatch";
    this.code = code;
  }
}

/**
 * The most each function may cost in network fee, in stroops (OD-S31-A).
 *
 * Escrow v3's `authorize` pays TTL rent on its fresh entries: 0.13–0.86 XLM
 * was measured on testnet (Dec 2026), against v2's 0.03. Its cap is 2 XLM,
 * about 2.3× the worst seen. Every other call is capped at 1 XLM until a live
 * run measures it. The fee is also SHOWN before the wallet opens; the cap is
 * the line past which a build is refused outright. Keyed by function name, so
 * a new guarded call adds its own line here.
 */
export const FEE_CAPS: Readonly<Record<string, number>> = {
  authorize: 20_000_000,
  open_dispute: 10_000_000,
  rate: 10_000_000,
};

/** The cap for a function `FEE_CAPS` does not list: 1 XLM. */
export const DEFAULT_FEE_CAP_STROOPS = 10_000_000;

/** The backend builds with a 300 s timeout; twice that is the most a checked
 *  transaction may stay valid, so a signed one cannot be held and replayed
 *  later. */
export const MAX_LIFETIME_S = 600;

/** What a passed check vouches for. */
export type CheckedTransaction = {
  /** The transaction's whole fee, in stroops: inclusion plus resources. */
  feeStroops: bigint;
  /** The hash of what was checked, for `assertSameTransaction`. */
  hashHex: string;
  /** Each bytes argument, as hex, by its position in the call. */
  bytesArgs: ReadonlyMap<number, string>;
};

type Sdk = typeof import("@stellar/stellar-sdk");

const loadSdk = (): Promise<Sdk> => import("@stellar/stellar-sdk");

const hexOf = (b: Uint8Array): string =>
  Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");

/** Whether one ScVal is what `check` allows, judged by the ScVal's own type
 *  and bytes rather than a native conversion. */
function argMatches(sdk: Sdk, v: xdr.ScVal, check: ArgCheck): boolean {
  const t = sdk.xdr.ScValType;
  switch (check.kind) {
    case "address":
      return (
        v.switch() === t.scvAddress() &&
        sdk.Address.fromScVal(v).toString() === check.value
      );
    case "bytes":
      return (
        v.switch() === t.scvBytes() &&
        hexOf(v.bytes()) === check.hex.toLowerCase()
      );
    case "bytesLen":
      return v.switch() === t.scvBytes() && v.bytes().length === check.len;
    case "u32":
      return v.switch() === t.scvU32() && v.u32() === check.value;
    case "u64Max":
      return v.switch() === t.scvU64() && sdk.scValToBigInt(v) <= check.max;
    case "symbol":
      return v.switch() === t.scvSymbol() && v.sym().toString() === check.value;
    case "i128":
      return v.switch() === t.scvI128() && sdk.scValToBigInt(v) === check.value;
  }
}

const argsMatch = (
  sdk: Sdk,
  args: xdr.ScVal[],
  checks: readonly ArgCheck[],
): boolean =>
  args.length === checks.length &&
  args.every((v, i) => argMatches(sdk, v, checks[i]));

/** The contract call an authorized invocation names, or null for any other
 *  kind (a contract creation). */
function contractFnOf(
  sdk: Sdk,
  inv: xdr.SorobanAuthorizedInvocation,
): { contract: string; fn: string; args: xdr.ScVal[] } | null {
  const f = inv.function();
  if (
    f.switch() !==
    sdk.xdr.SorobanAuthorizedFunctionType.sorobanAuthorizedFunctionTypeContractFn()
  ) {
    return null;
  }
  const call = f.contractFn();
  return {
    contract: sdk.Address.fromScAddress(call.contractAddress()).toString(),
    fn: call.functionName().toString(),
    args: call.args(),
  };
}

const FOREIGN_AUTH =
  "The transaction asks your wallet to authorize something else.";

/** One auth entry: signed by the transaction, rooted on this very call, and
 *  covering exactly the listed sub-calls and nothing beneath them. */
function assertAuthEntry(
  sdk: Sdk,
  entry: xdr.SorobanAuthorizationEntry,
  callArgs: xdr.ScVal[],
  expect: ExpectedCall,
): void {
  if (
    entry.credentials().switch() !==
    sdk.xdr.SorobanCredentialsType.sorobanCredentialsSourceAccount()
  ) {
    throw new XdrMismatch("foreign_auth", FOREIGN_AUTH);
  }
  const root = entry.rootInvocation();
  const rootCall = contractFnOf(sdk, root);
  const sameArgs =
    rootCall !== null &&
    rootCall.args.length === callArgs.length &&
    rootCall.args.every((a, i) => a.toXDR("hex") === callArgs[i].toXDR("hex"));
  if (
    rootCall === null ||
    rootCall.contract !== expect.contract ||
    rootCall.fn !== expect.fn ||
    !sameArgs
  ) {
    throw new XdrMismatch("foreign_auth", FOREIGN_AUTH);
  }
  const subs = root.subInvocations();
  const wanted = expect.subCalls ?? [];
  if (subs.length !== wanted.length) {
    throw new XdrMismatch("foreign_auth", FOREIGN_AUTH);
  }
  subs.forEach((sub, i) => {
    const call = contractFnOf(sdk, sub);
    const want = wanted[i];
    if (
      call === null ||
      call.contract !== want.contract ||
      call.fn !== want.fn ||
      !argsMatch(sdk, call.args, want.args) ||
      sub.subInvocations().length !== 0
    ) {
      throw new XdrMismatch("foreign_auth", FOREIGN_AUTH);
    }
  });
}

/**
 * Refuses `txXdr` unless it is exactly `expect` (see the module comment),
 * with an `XdrMismatch` whose code says what differed. Resolves to what the
 * check vouches for: the fee to show, the hash to hold the signed envelope
 * to, and the bytes arguments (the client nonce an auth id derives from).
 *
 * `nowS` is this browser's clock: the lifetime bound is a ceiling, so a fast
 * or slow clock moves it by its own error and no more.
 */
export async function assertInvocation(
  txXdr: string,
  expect: ExpectedCall,
  nowS: number = Date.now() / 1000,
): Promise<CheckedTransaction> {
  const sdk = await loadSdk();
  let tx: ReturnType<typeof sdk.TransactionBuilder.fromXDR>;
  try {
    tx = sdk.TransactionBuilder.fromXDR(txXdr, NETWORK_PASSPHRASE);
  } catch {
    throw new XdrMismatch("undecodable", "The transaction could not be read.");
  }
  if (tx instanceof sdk.FeeBumpTransaction) {
    throw new XdrMismatch("fee_bump", "Unexpected fee-bump envelope.");
  }
  if (tx.source !== expect.source) {
    throw new XdrMismatch(
      "wrong_source",
      "The transaction is not from your wallet.",
    );
  }
  if (tx.operations.length !== 1) {
    throw new XdrMismatch(
      "op_count",
      "The transaction does more than one thing.",
    );
  }
  const op = tx.operations[0];
  if (op.source !== undefined && op.source !== expect.source) {
    throw new XdrMismatch(
      "wrong_source",
      "The transaction acts for an account other than your wallet.",
    );
  }
  if (
    op.type !== "invokeHostFunction" ||
    op.func.switch() !==
      sdk.xdr.HostFunctionType.hostFunctionTypeInvokeContract()
  ) {
    throw new XdrMismatch(
      "not_contract_call",
      "The transaction is not a contract call.",
    );
  }
  const call = op.func.invokeContract();
  if (
    sdk.Address.fromScAddress(call.contractAddress()).toString() !==
    expect.contract
  ) {
    throw new XdrMismatch(
      "wrong_contract",
      "The transaction targets a different contract.",
    );
  }
  if (call.functionName().toString() !== expect.fn) {
    throw new XdrMismatch(
      "wrong_function",
      `The transaction calls something other than ${expect.fn}.`,
    );
  }
  const args = call.args();
  if (args.length !== expect.args.length) {
    throw new XdrMismatch("arg_count", "Unexpected arguments.");
  }
  const bytesArgs = new Map<number, string>();
  expect.args.forEach((check, i) => {
    if (!argMatches(sdk, args[i], check)) {
      throw new XdrMismatch(
        "wrong_arg",
        `Argument ${i + 1} is not what you asked for.`,
      );
    }
    if (args[i].switch() === sdk.xdr.ScValType.scvBytes()) {
      bytesArgs.set(i, hexOf(args[i].bytes()));
    }
  });
  // At most one entry, and it must be this call's own: a prepared call whose
  // only `require_auth` is the source account carries exactly one.
  const auth = op.auth ?? [];
  if (auth.length > 1) throw new XdrMismatch("foreign_auth", FOREIGN_AUTH);
  for (const entry of auth) assertAuthEntry(sdk, entry, args, expect);

  const feeStroops = BigInt(tx.fee);
  const cap =
    expect.maxFeeStroops ?? FEE_CAPS[expect.fn] ?? DEFAULT_FEE_CAP_STROOPS;
  if (feeStroops > BigInt(cap)) {
    throw new XdrMismatch(
      "fee_too_high",
      "The network fee is higher than expected.",
    );
  }
  const maxTime = Number(tx.timeBounds?.maxTime ?? 0);
  if (maxTime === 0 || maxTime - nowS > MAX_LIFETIME_S) {
    throw new XdrMismatch(
      "too_long_lived",
      "The transaction stays valid for too long.",
    );
  }
  return {
    feeStroops,
    hashHex: hexOf(tx.hash()),
    bytesArgs,
  };
}

/**
 * Refuses a signed envelope unless it hashes exactly as the checked one did
 * (`CheckedTransaction.hashHex`): the wallet signed the body that was checked
 * — the same call, fee, sequence and auth — and nothing it substituted. Run
 * on the wallet's answer before it is submitted.
 */
export async function assertSameTransaction(
  signedXdr: string,
  checkedHashHex: string,
): Promise<void> {
  const sdk = await loadSdk();
  let tx: ReturnType<typeof sdk.TransactionBuilder.fromXDR>;
  try {
    tx = sdk.TransactionBuilder.fromXDR(signedXdr, NETWORK_PASSPHRASE);
  } catch {
    throw new XdrMismatch(
      "undecodable",
      "The wallet's signed transaction could not be read.",
    );
  }
  if (tx instanceof sdk.FeeBumpTransaction) {
    throw new XdrMismatch("fee_bump", "Unexpected fee-bump envelope.");
  }
  if (hexOf(tx.hash()) !== checkedHashHex) {
    throw new XdrMismatch(
      "signed_mismatch",
      "The wallet signed a different transaction from the one that was checked.",
    );
  }
}

const NONCE_HEX = /^[0-9a-f]{32}$/i;

/**
 * The id escrow v3's `authorize` gives `(payer, client_nonce)`:
 * `sha256(ScVal::Address(payer) XDR ‖ client_nonce)`, the contract's own
 * derivation (44 bytes of payer XDR for a G-address). Computed here from the
 * decoded call, so the id this browser remembers for reclaim is neither the
 * backend's word nor a proxy's, and must still equal both the build's
 * `auth_id_hex` and what the chain returned.
 */
export async function authIdFor(
  payer: string,
  clientNonceHex: string,
): Promise<string> {
  if (!NONCE_HEX.test(clientNonceHex)) {
    throw new Error("client nonce must be 16 bytes of hex");
  }
  const sdk = await loadSdk();
  const payerXdr = new sdk.Address(payer).toScVal().toXDR();
  const nonce = Uint8Array.from(clientNonceHex.match(/../g) ?? [], (pair) =>
    parseInt(pair, 16),
  );
  const pre = new Uint8Array(payerXdr.length + nonce.length);
  pre.set(payerXdr, 0);
  pre.set(nonce, payerXdr.length);
  return sha256Hex(pre);
}

/**
 * SHA-256 of `data` as hex, through Web Crypto: the reason hash a buyer's
 * `open_dispute` carries is taken over the UTF-8 of the words on screen, and
 * the auth id over its preimage. Needs a secure context — HTTPS or
 * localhost — as every page that signs already is.
 */
export async function sha256Hex(
  data: string | Uint8Array<ArrayBuffer>,
): Promise<string> {
  const bytes =
    typeof data === "string"
      ? Uint8Array.from(new TextEncoder().encode(data))
      : data;
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return hexOf(new Uint8Array(digest));
}

/** A classic asset an escrow's token wraps: `null` for native XLM. */
export type SacAsset = { code: string; issuer: string } | null;

/**
 * The Stellar Asset Contract that wraps `asset` on this build's network,
 * derived locally (`Asset.contractId`) — never taken from the backend's
 * `asset_sac`, which is the word the guard exists not to trust.
 */
export async function sacContractId(asset: SacAsset): Promise<string> {
  const sdk = await loadSdk();
  const classic =
    asset === null
      ? sdk.Asset.native()
      : new sdk.Asset(asset.code, asset.issuer);
  return classic.contractId(NETWORK_PASSPHRASE);
}
