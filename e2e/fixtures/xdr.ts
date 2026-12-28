/**
 * Decodable contract-call transactions, built offline with the real SDK, for
 * the decode-before-sign guard (lib/xdr-guard.ts): its unit tests under
 * vitest, and the Playwright mocks that answer the build routes. Both run in
 * Node, so `Buffer` is the real one.
 *
 * Every builder makes the transaction a backend would prepare — one
 * `invokeHostFunction`, the payer as the source, source-account credentials
 * on the auth tree — and takes the tampering a hostile build might try as an
 * option, so a test names the attack it is refusing rather than hand-writing
 * XDR. Deterministic: the time bounds come from `nowS`, never the clock.
 */

import {
  Account,
  Address,
  Asset,
  FeeBumpTransaction,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
  nativeToScVal,
  xdr,
} from "@stellar/stellar-sdk";

/** The passphrase every fixture is built for — the build's default network. */
export const FIXTURE_PASSPHRASE = Networks.TESTNET;

/** The native XLM SAC on testnet (`Asset.native().contractId`). */
export const NATIVE_SAC = Asset.native().contractId(FIXTURE_PASSPHRASE);

/** One contract call, as an auth tree names it. */
export type FixtureCall = {
  contract: string;
  fn: string;
  args: xdr.ScVal[];
  /** The calls this one makes that need the same authorization. */
  subs?: FixtureCall[];
};

function invocation(call: FixtureCall): xdr.SorobanAuthorizedInvocation {
  return new xdr.SorobanAuthorizedInvocation({
    function:
      xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
        new xdr.InvokeContractArgs({
          contractAddress: new Address(call.contract).toScAddress(),
          functionName: call.fn,
          args: call.args,
        }),
      ),
    subInvocations: (call.subs ?? []).map(invocation),
  });
}

/** An auth entry signed by the transaction itself: what a prepared call
 *  whose `require_auth` names the source account carries. */
export function sourceAccountAuth(
  call: FixtureCall,
): xdr.SorobanAuthorizationEntry {
  return new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
    rootInvocation: invocation(call),
  });
}

/** An auth entry for ANOTHER address — one the wallet would be asked to sign
 *  separately, which no flow here ever does. */
export function addressAuth(
  signer: string,
  call: FixtureCall,
): xdr.SorobanAuthorizationEntry {
  return new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
      new xdr.SorobanAddressCredentials({
        address: new Address(signer).toScAddress(),
        nonce: xdr.Int64.fromString("1"),
        signatureExpirationLedger: 100,
        signature: xdr.ScVal.scvVoid(),
      }),
    ),
    rootInvocation: invocation(call),
  });
}

/** What a hostile or broken build may change about a contract call. */
export type Tamper = {
  /** The transaction's source, when not the payer. */
  source?: string;
  /** The operation's own source account. */
  opSource?: string;
  /** Another function on the same contract. */
  fn?: string;
  /** Another contract. */
  contract?: string;
  /** A second operation after the call. */
  extraOp?: boolean;
  /** The total fee, in stroops. Default 100,000. */
  fee?: number;
  /** Seconds the transaction stays valid from `nowS`; 0 for no bound. */
  lifetimeS?: number;
  /** The auth entries, replacing the honest ones. */
  auth?: xdr.SorobanAuthorizationEntry[];
};

/** A one-call transaction as a backend would prepare it. */
export function contractCallXdr(
  call: FixtureCall & { source: string; nowS: number },
  tamper: Tamper = {},
): string {
  const contract = tamper.contract ?? call.contract;
  const fn = tamper.fn ?? call.fn;
  const auth = tamper.auth ?? [
    sourceAccountAuth({ contract, fn, args: call.args, subs: call.subs }),
  ];
  const lifetime = tamper.lifetimeS ?? 300;
  const builder = new TransactionBuilder(
    new Account(tamper.source ?? call.source, "1"),
    {
      fee: String(tamper.fee ?? 100_000),
      networkPassphrase: FIXTURE_PASSPHRASE,
      timebounds: {
        minTime: 0,
        maxTime: lifetime === 0 ? 0 : call.nowS + lifetime,
      },
    },
  ).addOperation(
    Operation.invokeContractFunction({
      contract,
      function: fn,
      args: call.args,
      auth,
      ...(tamper.opSource ? { source: tamper.opSource } : {}),
    }),
  );
  if (tamper.extraOp)
    builder.addOperation(Operation.bumpSequence({ bumpTo: "2" }));
  return builder.build().toXDR();
}

const bytes = (hex: string) => xdr.ScVal.scvBytes(Buffer.from(hex, "hex"));

/** The args of escrow v3's `open_dispute(payer, hold_id, reason_hash)`. */
export function openDisputeArgs(o: {
  payer: string;
  holdHex: string;
  reasonHashHex: string;
}): xdr.ScVal[] {
  return [
    new Address(o.payer).toScVal(),
    bytes(o.holdHex),
    bytes(o.reasonHashHex),
  ];
}

/** Escrow v3's `open_dispute`, as the backend builds it for the buyer. */
export function openDisputeXdr(
  o: {
    contract: string;
    payer: string;
    holdHex: string;
    reasonHashHex: string;
    nowS: number;
  },
  tamper: Tamper = {},
): string {
  return contractCallXdr(
    {
      contract: o.contract,
      fn: "open_dispute",
      args: openDisputeArgs(o),
      source: o.payer,
      nowS: o.nowS,
    },
    tamper,
  );
}

/** The SAC `transfer(payer, escrow, max)` that `authorize` makes on the
 *  payer's authority: the one sub-call its auth tree carries. */
export function custodyTransfer(o: {
  sac: string;
  payer: string;
  escrow: string;
  max: bigint;
}): FixtureCall {
  return {
    contract: o.sac,
    fn: "transfer",
    args: [
      new Address(o.payer).toScVal(),
      new Address(o.escrow).toScVal(),
      nativeToScVal(o.max, { type: "i128" }),
    ],
  };
}

/** Escrow v3's `authorize(payer, client_nonce, label, max, expires_at)`,
 *  with the custody transfer under it. */
export function authorizeV3Xdr(
  o: {
    contract: string;
    payer: string;
    nonceHex: string;
    label: string;
    max: bigint;
    expiresAt: number;
    sac?: string;
    nowS: number;
  },
  tamper: Tamper & { subs?: FixtureCall[] } = {},
): string {
  return contractCallXdr(
    {
      contract: o.contract,
      fn: "authorize",
      args: [
        new Address(o.payer).toScVal(),
        bytes(o.nonceHex),
        xdr.ScVal.scvSymbol(o.label),
        nativeToScVal(o.max, { type: "i128" }),
        nativeToScVal(o.expiresAt, { type: "u64" }),
      ],
      subs: tamper.subs ?? [
        custodyTransfer({
          sac: o.sac ?? NATIVE_SAC,
          payer: o.payer,
          escrow: o.contract,
          max: o.max,
        }),
      ],
      source: o.payer,
      nowS: o.nowS,
    },
    tamper,
  );
}

/** Escrow v2's `authorize(payer, agent_id, max, expires_at)`, with the same
 *  custody transfer under it. */
export function authorizeV2Xdr(
  o: {
    contract: string;
    payer: string;
    label: string;
    max: bigint;
    expiresAt: number;
    sac?: string;
    nowS: number;
  },
  tamper: Tamper & { subs?: FixtureCall[] } = {},
): string {
  return contractCallXdr(
    {
      contract: o.contract,
      fn: "authorize",
      args: [
        new Address(o.payer).toScVal(),
        xdr.ScVal.scvSymbol(o.label),
        nativeToScVal(o.max, { type: "i128" }),
        nativeToScVal(o.expiresAt, { type: "u64" }),
      ],
      subs: tamper.subs ?? [
        custodyTransfer({
          sac: o.sac ?? NATIVE_SAC,
          payer: o.payer,
          escrow: o.contract,
          max: o.max,
        }),
      ],
      source: o.payer,
      nowS: o.nowS,
    },
    tamper,
  );
}

/** The same transaction wrapped in a fee bump paid by `feeSource`. */
export function feeBumpXdr(innerXdr: string, feeSource: Keypair): string {
  const inner = TransactionBuilder.fromXDR(innerXdr, FIXTURE_PASSPHRASE);
  if (inner instanceof FeeBumpTransaction) {
    throw new Error("feeBumpXdr wraps a plain transaction");
  }
  const bump = TransactionBuilder.buildFeeBumpTransaction(
    feeSource,
    "200000",
    inner,
    FIXTURE_PASSPHRASE,
  );
  return bump.toXDR();
}

/** The transaction signed by `signer`: a wallet's answer. Signing adds a
 *  signature and leaves the hash alone. */
export function signedXdr(unsignedXdr: string, signer: Keypair): string {
  const tx = TransactionBuilder.fromXDR(unsignedXdr, FIXTURE_PASSPHRASE);
  tx.sign(signer);
  return tx.toXDR();
}

/** ReputationLedger v3's `rate(payer, escrow, hold_id, rating)` arguments. */
export function rateArgs(o: {
  payer: string;
  escrow: string;
  holdHex: string;
  rating: number;
}): xdr.ScVal[] {
  return [
    new Address(o.payer).toScVal(),
    new Address(o.escrow).toScVal(),
    bytes(o.holdHex),
    xdr.ScVal.scvU32(o.rating),
  ];
}

/** Ledger v3's `rate`, as the backend builds it for the buyer (S2-33): the
 *  payer is the source and the only signer, and the call makes no sub-call
 *  on that authority (its `receipt` read needs none). */
export function rateXdr(
  o: {
    ledger: string;
    payer: string;
    escrow: string;
    holdHex: string;
    rating: number;
    nowS: number;
  },
  tamper: Tamper = {},
): string {
  return contractCallXdr(
    {
      contract: o.ledger,
      fn: "rate",
      args: rateArgs(o),
      source: o.payer,
      nowS: o.nowS,
    },
    tamper,
  );
}
