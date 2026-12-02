var __defProp = Object.defineProperty;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __esm = (fn, res, err) => function __init() {
  if (err) throw err[0];
  try {
    return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
  } catch (e) {
    throw err = [e], e;
  }
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// src/attest.ts
var attest_exports = {};
__export(attest_exports, {
  SCHEMA_UID: () => SCHEMA_UID,
  anchorDecision: () => anchorDecision
});
import { readFileSync as readFileSync2 } from "node:fs";
import { fileURLToPath as fileURLToPath2 } from "node:url";
import {
  createPublicClient,
  createWalletClient,
  http,
  keccak256,
  encodePacked,
  encodeAbiParameters,
  parseAbiParameters,
  decodeEventLog,
  zeroAddress
} from "viem";
import { sepolia } from "viem/chains";
import { privateKeyToAccount as privateKeyToAccount2 } from "viem/accounts";
function loadKey2() {
  let k = process.env.EVM_PRIVATE_KEY;
  if (!k) {
    const m = readFileSync2(fileURLToPath2(new URL("../.env", import.meta.url)), "utf8").match(/^EVM_PRIVATE_KEY=(.+)$/m);
    if (!m) throw new Error("EVM_PRIVATE_KEY not set");
    k = m[1].trim().replace(/^["']|["']$/g, "");
  }
  return k.startsWith("0x") ? k : `0x${k}`;
}
async function ensureSchema() {
  const s = await pub.readContract({ address: REGISTRY, abi: REGISTRY_ABI, functionName: "getSchema", args: [SCHEMA_UID] });
  if (s?.schema && s.schema.length > 0) return;
  const hash = await wallet.writeContract({ address: REGISTRY, abi: REGISTRY_ABI, functionName: "register", args: [SCHEMA, RESOLVER, REVOCABLE] });
  await pub.waitForTransactionReceipt({ hash });
}
async function anchorDecision(input) {
  await ensureSchema();
  const data = encodeAbiParameters(
    parseAbiParameters("string subject,string decision,string receipts,uint64 timestamp"),
    [input.subject, input.decision, (input.receipts ?? []).join(","), BigInt(Math.floor(Date.now() / 1e3))]
  );
  const txHash = await wallet.writeContract({
    address: EAS,
    abi: EAS_ABI,
    functionName: "attest",
    args: [{ schema: SCHEMA_UID, data: { recipient: zeroAddress, expirationTime: 0n, revocable: REVOCABLE, refUID: ZERO32, data, value: 0n } }]
  });
  const receipt = await pub.waitForTransactionReceipt({ hash: txHash });
  let uid = ZERO32;
  for (const log of receipt.logs) {
    try {
      const d = decodeEventLog({ abi: EAS_ABI, data: log.data, topics: log.topics });
      if (d.eventName === "Attested") {
        uid = d.args.uid;
        break;
      }
    } catch {
    }
  }
  return { uid, url: `https://sepolia.easscan.org/attestation/view/${uid}`, txHash, schemaUID: SCHEMA_UID };
}
var EAS, REGISTRY, SCHEMA, RESOLVER, REVOCABLE, ZERO32, REGISTRY_ABI, EAS_ABI, account, pub, wallet, SCHEMA_UID;
var init_attest = __esm({
  async "src/attest.ts"() {
    EAS = "0xC2679fBD37d54388Ce493F1DB75320D236e1815e";
    REGISTRY = "0x0a7E2Ff54e76B8E6659aedc9103FB21c038050D0";
    SCHEMA = "string subject,string decision,string receipts,uint64 timestamp";
    RESOLVER = zeroAddress;
    REVOCABLE = true;
    ZERO32 = "0x0000000000000000000000000000000000000000000000000000000000000000";
    REGISTRY_ABI = [
      { type: "function", name: "getSchema", stateMutability: "view", inputs: [{ name: "uid", type: "bytes32" }], outputs: [{ type: "tuple", components: [{ name: "uid", type: "bytes32" }, { name: "resolver", type: "address" }, { name: "revocable", type: "bool" }, { name: "schema", type: "string" }] }] },
      { type: "function", name: "register", stateMutability: "nonpayable", inputs: [{ name: "schema", type: "string" }, { name: "resolver", type: "address" }, { name: "revocable", type: "bool" }], outputs: [{ type: "bytes32" }] }
    ];
    EAS_ABI = [
      { type: "function", name: "attest", stateMutability: "payable", inputs: [{ name: "request", type: "tuple", components: [{ name: "schema", type: "bytes32" }, { name: "data", type: "tuple", components: [{ name: "recipient", type: "address" }, { name: "expirationTime", type: "uint64" }, { name: "revocable", type: "bool" }, { name: "refUID", type: "bytes32" }, { name: "data", type: "bytes" }, { name: "value", type: "uint256" }] }] }], outputs: [{ type: "bytes32" }] },
      { type: "event", name: "Attested", inputs: [{ name: "recipient", type: "address", indexed: true }, { name: "attester", type: "address", indexed: true }, { name: "uid", type: "bytes32", indexed: false }, { name: "schemaUID", type: "bytes32", indexed: true }] }
    ];
    account = privateKeyToAccount2(loadKey2());
    pub = createPublicClient({ chain: sepolia, transport: http() });
    wallet = createWalletClient({ account, chain: sepolia, transport: http() });
    SCHEMA_UID = keccak256(encodePacked(["string", "address", "bool"], [SCHEMA, RESOLVER, REVOCABLE]));
    if (import.meta.url === `file://${process.argv[1]}`) {
      const [subject = "Siemens AG", decision = "GO", receiptsCsv = ""] = process.argv.slice(2);
      const a = await anchorDecision({ subject, decision, receipts: receiptsCsv ? receiptsCsv.split(",") : [] });
      console.log(JSON.stringify(a, null, 2));
    }
  }
});

// src/agent.ts
import { readFileSync as readFileSync3 } from "node:fs";
import { fileURLToPath as fileURLToPath3 } from "node:url";

// src/telegraph.ts
var BASE_SEPOLIA = "eip155:84532";
var ETHEREUM_SEPOLIA = "eip155:11155111";
var TEST_NETWORKS = [ETHEREUM_SEPOLIA, BASE_SEPOLIA];
var TEST_USDC = {
  [ETHEREUM_SEPOLIA]: "0xcc194e1a843B658526D0D5C431f670028582Ae17",
  [BASE_SEPOLIA]: "0x036CbD53842c5426634e7929541eC2318f3dCF7e"
};
var isTestUsdc = (network, asset) => !!asset && TEST_USDC[network]?.toLowerCase() === asset.toLowerCase();
var DEFAULT_NODE = "https://devnode.telegraphprotocol.com";
var TelegraphError = class extends Error {
  code;
  details;
  constructor(code, message, details) {
    super(message);
    this.code = code;
    this.details = details;
  }
};
var MemorySpendStore = class {
  day = "";
  total = 0;
  roll(day) {
    if (day !== this.day) {
      this.day = day;
      this.total = 0;
    }
  }
  async reserve(day, amount, cap) {
    this.roll(day);
    if (this.total + amount > cap) return false;
    this.total += amount;
    return true;
  }
  async spent(day) {
    this.roll(day);
    return this.total;
  }
};
var SpendLimiter = class {
  perCall;
  daily;
  now;
  store;
  constructor(options) {
    this.perCall = options.perCallUusdc;
    this.daily = options.dailyUusdc;
    this.now = options.now ?? (() => /* @__PURE__ */ new Date());
    this.store = options.store ?? new MemorySpendStore();
  }
  today() {
    return this.now().toISOString().slice(0, 10);
  }
  validate(amount) {
    if (!isAmount(amount)) throw new TelegraphError("BAD_AMOUNT", `refusing to pay a non-numeric or negative amount (${String(amount)})`);
    if (amount > this.perCall) throw new TelegraphError("OVER_PER_CALL_CAP", `quoted ${amount} uUSDC is over the per-call cap of ${this.perCall}`);
  }
  async fromStore(read) {
    try {
      return await read();
    } catch (error) {
      throw new TelegraphError("SPEND_RECORD_UNAVAILABLE", `the spending record could not be reached, so nothing is paid (${error.message})`);
    }
  }
  // Before asking to pay: refuses early, but binds nothing. Only reserve() counts money.
  async check(amount) {
    this.validate(amount);
    const spent = await this.fromStore(() => this.store.spent(this.today()));
    if (spent + amount > this.daily) throw new TelegraphError("OVER_DAILY_CAP", `quoted ${amount} uUSDC would pass the daily cap of ${this.daily} (spent ${spent})`);
  }
  // Counts the amount against today's cap, or refuses. Called just before a payment is signed.
  async reserve(amount) {
    this.validate(amount);
    const reserved = await this.fromStore(() => this.store.reserve(this.today(), amount, this.daily));
    if (!reserved) throw new TelegraphError("OVER_DAILY_CAP", `quoted ${amount} uUSDC would pass the daily cap of ${this.daily}`);
  }
  async spent() {
    return this.fromStore(() => this.store.spent(this.today()));
  }
};
var isAmount = (value) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
var PaymentGuard = class {
  limiter;
  expected = null;
  constructor(limiter) {
    this.limiter = limiter;
  }
  expect(quote) {
    this.expected = quote;
  }
  clear() {
    this.expected = null;
  }
  // Returns why the payment must not be signed, or null after counting it against the caps.
  async authorize(terms) {
    const quote = this.expected;
    if (!quote) return "no purchase is in progress";
    if (terms.scheme !== "exact" || !TEST_NETWORKS.includes(terms.network)) return `only exact payments on ${TEST_NETWORKS.join(" or ")} are allowed`;
    if (terms.network !== quote.network) return "network differs from the quote";
    if (!/^\d+$/.test(terms.amount) || Number(terms.amount) !== quote.amountUusdc) return `amount ${terms.amount} differs from the quoted ${quote.amountUusdc}`;
    if (terms.payTo.toLowerCase() !== quote.payTo.toLowerCase()) return "pay-to address differs from the quote";
    if (terms.asset.toLowerCase() !== quote.asset.toLowerCase()) return "asset differs from the quote";
    try {
      await this.limiter.reserve(quote.amountUusdc);
    } catch (error) {
      return error.message;
    }
    return null;
  }
};
function decodeBase64Json(header) {
  if (!header) return null;
  try {
    return JSON.parse(Buffer.from(header, "base64").toString("utf8"));
  } catch {
    return null;
  }
}
function quoteFromChallenge(header) {
  const option = decodeBase64Json(header)?.accepts?.find((a) => a.scheme === "exact" && isTestUsdc(a.network, a.asset));
  if (!option || !/^\d+$/.test(String(option.amount)) || !option.asset) return null;
  return { amountUusdc: Number(option.amount), payTo: option.payTo, network: option.network, asset: option.asset };
}
var PAID_TIMEOUT_MS = 45e3;
var PAYMENT_RETRIES = 4;
var TelegraphClient = class {
  node;
  fetchFn;
  payingFetch;
  limiter;
  guard;
  sleep;
  // One payment at a time from this wallet: concurrent x402 payments collide on the nonce.
  queue = Promise.resolve();
  // A paying fetch must come with the PaymentGuard its signer consults (see wallet.ts), or nothing binds what it signs.
  constructor(options) {
    if (options.payingFetch && !options.guard) throw new TelegraphError("NO_GUARD", "a paying fetch needs the PaymentGuard its signer was built with");
    this.guard = options.guard ?? null;
    this.node = (options.nodeUrl ?? DEFAULT_NODE).replace(/\/+$/, "");
    this.fetchFn = options.fetchFn ?? fetch;
    this.payingFetch = options.payingFetch ?? null;
    this.limiter = options.limiter;
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  }
  async getJson(path) {
    const response = await this.fetchFn(`${this.node}${path}`, { signal: AbortSignal.timeout(15e3) });
    if (!response.ok) throw new TelegraphError(`HTTP_${response.status}`, `Telegraph ${path}: HTTP ${response.status}`);
    return await response.json();
  }
  async miners(intent, limit = 50) {
    const body = await this.getJson(`/api/miners?intent=${encodeURIComponent(intent)}&limit=${limit}`);
    return Array.isArray(body) ? body : body.miners;
  }
  async intents() {
    return (await this.getJson("/engine/v1/intents")).intents;
  }
  // The unpaid request costs nothing and returns the price.
  async quote(path, body) {
    const response = await this.fetchFn(`${this.node}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15e3)
    });
    if (response.status !== 402) throw new TelegraphError("NO_CHALLENGE", `expected a 402 price quote from ${path}, got HTTP ${response.status}`);
    const quote = quoteFromChallenge(response.headers.get("payment-required"));
    if (!quote) throw new TelegraphError("NO_TEST_NETWORK_OPTION", `the challenge from ${path} offers no exact test-USDC payment on a supported test network (${TEST_NETWORKS.join(", ")})`);
    return quote;
  }
  ask(query, context) {
    return this.buy("/engine/v1/ask", context ? { query, context } : { query });
  }
  // Names the intent instead of describing it in words, so the node cannot route the request to another intent family.
  askIntent(intent, params) {
    return this.buy("/engine/v1/ask", { intent, params });
  }
  askMiner(minerId, method, endpoint, payload) {
    return this.buy(`/engine/v1/ask/${encodeURIComponent(minerId)}`, { method, endpoint, payload });
  }
  buy(path, body) {
    const run2 = this.queue.then(() => this.buyNow(path, body));
    this.queue = run2.catch(() => void 0);
    return run2;
  }
  async buyNow(path, body) {
    if (!this.payingFetch) throw new TelegraphError("NO_WALLET", "no paying wallet is configured (set the burner wallet key)");
    const quote = await this.quote(path, body);
    await this.limiter.check(quote.amountUusdc);
    const started = Date.now();
    const deadline = AbortSignal.timeout(PAID_TIMEOUT_MS);
    let response = null;
    this.guard.expect(quote);
    try {
      for (let attempt = 0; attempt <= PAYMENT_RETRIES; attempt++) {
        response = await this.payingFetch(`${this.node}${path}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
          signal: deadline
        });
        if (response.status !== 402 || attempt === PAYMENT_RETRIES) break;
        await this.sleep(Math.floor(Math.min(4e3, 400 * 2 ** attempt) * (0.5 + Math.random() * 0.5)));
      }
    } catch (error) {
      if (error instanceof TelegraphError) throw error;
      throw new TelegraphError("PAYMENT_FAILED", `payment not completed: ${error.message}`);
    } finally {
      this.guard.clear();
    }
    const data = await response.json().catch(() => null);
    if (response.status === 402) throw new TelegraphError("PAYMENT_NOT_ACCEPTED", "payment was not accepted after retries");
    if (response.status === 422) throw new TelegraphError("PREDICTED_TO_FAIL", data?.error ?? "request is predicted to fail", data);
    if (!response.ok || !data) throw new TelegraphError(`HTTP_${response.status}`, data?.error ?? `Telegraph answered HTTP ${response.status}`, data);
    const receipt = decodeBase64Json(response.headers.get("x-telegraph-receipt"));
    const signalHash = data.signal_hash ?? null;
    return {
      minerId: data.miner_id ?? "",
      minerName: data.miner_name ?? "",
      intent: data.intent ?? null,
      endpoint: data.endpoint ?? null,
      reasoning: data.reasoning ?? null,
      result: (signalHash ? await this.recordedAnswer(signalHash) : void 0) ?? data.result ?? null,
      costUsd: data.cost_usd ?? quote.amountUusdc / 1e6,
      durationMs: data.duration_ms ?? Date.now() - started,
      signalHash,
      receipt
    };
  }
  // The answer in the paid reply is a shortened copy (some fields only, an empty list sent as null). The full answer
  // the miner returned is what the node records under the signal hash, and what checkPurchase compares a pack against,
  // so that is the one kept. The lookup is free; if the record is not there yet, the reply's copy is kept instead.
  async recordedAnswer(signalHash) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const record = await this.signal(signalHash).catch(() => null);
      if (record?.signal_hash === signalHash && record.payload && "response" in record.payload) return record.payload.response;
      if (attempt === 0) await this.sleep(1e3);
    }
    return void 0;
  }
  async signal(hash) {
    const response = await this.fetchFn(`${this.node}/engine/v1/signal/${encodeURIComponent(hash)}`, { signal: AbortSignal.timeout(15e3) });
    if (response.status === 404) return null;
    if (!response.ok) throw new TelegraphError(`HTTP_${response.status}`, `signal lookup: HTTP ${response.status}`);
    return await response.json();
  }
};
function sameJson(a, b) {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== "object") return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k) => sameJson(a[k], b[k]));
}
async function checkPurchase(client, purchase) {
  if (!purchase.signalHash) throw new TelegraphError("NO_SIGNAL", "this purchase has no signal hash to check");
  const record = await client.signal(purchase.signalHash);
  if (!record) return { signalHash: purchase.signalHash, published: false, nodeVerified: null, sameAnswer: null, sameMiner: null, record: null };
  return {
    signalHash: purchase.signalHash,
    published: record.signal_hash === purchase.signalHash,
    nodeVerified: record.verification?.verified ?? null,
    sameAnswer: "response" in record.payload ? sameJson(record.payload.response, purchase.result) : null,
    sameMiner: record.payload.subnet_id ? record.payload.subnet_id === purchase.minerId : null,
    record
  };
}

// src/wallet.ts
import { x402Client } from "@x402/core/client";
import { ExactEvmScheme } from "@x402/evm";
import { wrapFetchWithPayment } from "@x402/fetch";
import { privateKeyToAccount } from "viem/accounts";
function payingFetchFromKey(privateKey, guard) {
  if (!privateKey) throw new TelegraphError("NO_WALLET", "EVM_PRIVATE_KEY is not set");
  if (!/^0x[0-9a-fA-F]{64}$/.test(privateKey)) throw new TelegraphError("BAD_WALLET_KEY", "EVM_PRIVATE_KEY must be 0x followed by 64 hex characters");
  const account2 = privateKeyToAccount(privateKey);
  const client = new x402Client();
  for (const network of TEST_NETWORKS) client.register(network, new ExactEvmScheme(account2));
  client.setSpendControls({ allowedAssets: [{ network: ETHEREUM_SEPOLIA, asset: TEST_USDC[ETHEREUM_SEPOLIA] }] });
  client.onBeforePaymentCreation(async ({ selectedRequirements: terms }) => {
    const reason = await guard.authorize(terms);
    return reason ? { abort: true, reason } : void 0;
  });
  return { fetch: wrapFetchWithPayment(fetch, client), address: account2.address };
}

// src/settle.ts
import { execFile } from "node:child_process";

// src/paysh.ts
function parseWwwAuthenticate(header) {
  const out = {};
  const body = header.replace(/^Payment\s+/i, "");
  for (const m of body.matchAll(/(\w+)="([^"]*)"/g)) out[m[1]] = m[2];
  return out;
}
function decodeB64Json(b64) {
  try {
    return JSON.parse(Buffer.from(b64, "base64").toString("utf8"));
  } catch {
    return null;
  }
}
function parseCharge(headers, acceptsBody) {
  const wa = headers.get("www-authenticate");
  if (!wa || !/^Payment\b/i.test(wa)) return null;
  const fields = parseWwwAuthenticate(wa);
  if (fields.method !== "solana") return null;
  const accepts = acceptsBody?.accepts?.find((a) => a?.protocol === "mpp" || a?.scheme === "charge");
  if (!accepts) return null;
  const req = fields.request ? decodeB64Json(fields.request) : null;
  const md = req?.methodDetails ?? {};
  const decimals = typeof md.decimals === "number" ? md.decimals : 6;
  const amount = String(accepts.amount ?? req?.amount ?? "0");
  return {
    realm: fields.realm ?? accepts.realm ?? "",
    method: fields.method,
    intent: fields.intent ?? "charge",
    protocol: accepts.protocol ?? "mpp",
    scheme: accepts.scheme ?? "charge",
    caip2Network: accepts.network ?? "",
    amountBaseUnits: amount,
    amountUsd: Number(amount) / 10 ** decimals,
    tokenMint: req?.currency ?? "",
    currencyLabel: accepts.currency ?? "USDC",
    payTo: accepts.payTo ?? req?.recipient ?? "",
    description: fields.description,
    expires: fields.expires,
    challengeId: fields.id,
    methodDetails: {
      decimals,
      feePayer: Boolean(md.feePayer),
      feePayerKey: md.feePayerKey,
      network: md.network ?? "",
      recentBlockhash: md.recentBlockhash,
      tokenProgram: md.tokenProgram
    },
    rawRequestB64: fields.request ?? ""
  };
}
async function quoteCharge(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(2e4) });
  if (r.status !== 402) throw new Error(`expected 402 from ${url}, got ${r.status}`);
  const body = await r.json().catch(() => ({}));
  const spec = parseCharge(r.headers, body);
  if (!spec) throw new Error(`no Pay.sh Solana charge in the 402 from ${url}`);
  return spec;
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const url = process.argv[2] || "https://debugger.pay.sh/mpp/quote/AAPL";
  const spec = await quoteCharge(url);
  console.log(JSON.stringify(spec, null, 2));
}

// src/settle.ts
var DEFAULT_PAYSH_URL = process.env.PAYSH_URL || "https://debugger.pay.sh/mpp/quote/AAPL";
function configuredMode() {
  const m = (process.env.PAYSH_MODE || "quote").toLowerCase();
  return m === "sandbox" || m === "devnet" ? m : "quote";
}
var payToolPath;
function findPayTool() {
  if (payToolPath !== void 0) return Promise.resolve(payToolPath);
  return new Promise((resolve) => {
    execFile("sh", ["-lc", "command -v pay || true"], { timeout: 5e3 }, (_e, stdout) => {
      payToolPath = stdout.trim() || null;
      resolve(payToolPath);
    });
  });
}
function run(cmd, args, timeoutMs) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: timeoutMs, maxBuffer: 1 << 20 }, (err, stdout, stderr) => {
      resolve({ ok: !err, out: `${stdout}
${stderr}` });
    });
  });
}
async function accountNetwork(account2) {
  const { out } = await run("pay", ["account", "list"], 1e4);
  const plain = out.replace(/\x1b\[[0-9;]*m/g, "");
  let net = null;
  for (const raw of plain.split("\n")) {
    const header = raw.match(/^([a-z]+):\s*$/i);
    if (header) {
      net = header[1].toLowerCase();
      continue;
    }
    if (net && new RegExp(`\\b${account2.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(raw)) return net;
  }
  return null;
}
var SAFE_NETWORKS = /* @__PURE__ */ new Set(["localnet", "devnet", "testnet"]);
function captureSignature(out) {
  const sig = out.replace(/\x1b\[[0-9;]*m/g, "").match(/\b[1-9A-HJ-NP-Za-km-z]{80,90}\b/);
  return sig ? sig[0] : null;
}
function captureContent(out) {
  const m = out.match(/\{[\s\S]*\}/g);
  if (!m) return null;
  try {
    return JSON.parse(m[m.length - 1]);
  } catch {
    return null;
  }
}
function settlementError(content) {
  if (content && typeof content === "object" && "error" in content) {
    const e = content.error;
    if (e && typeof e === "object" && "message" in e) return String(e.message);
    return typeof e === "string" ? e : "payment rejected";
  }
  return null;
}
async function settleSpend(opts) {
  const url = opts.url || DEFAULT_PAYSH_URL;
  const mode = configuredMode();
  const base = { rail: "Pay.sh (Solana)", settled: false, mode, chargeUrl: url, amountUsd: opts.amountUsd, memo: opts.memo };
  try {
    const charge = await quoteCharge(url);
    base.network = charge.caip2Network;
    base.tokenMint = charge.tokenMint;
    base.payTo = charge.payTo;
    base.feePayer = charge.methodDetails.feePayer;
  } catch (e) {
    base.note = `could not read Pay.sh charge: ${e.message}`;
    return base;
  }
  if (mode === "quote") {
    base.note = "charge terms read; settlement execution off (set PAYSH_MODE=sandbox|devnet to execute test-token settlement)";
    return base;
  }
  const tool = await findPayTool();
  if (!tool) {
    base.note = "charge terms read; `pay` tool not installed, settlement not executed";
    return base;
  }
  if (mode === "sandbox") {
    const { ok: ok2, out: out2 } = await run("pay", ["--sandbox", "fetch", url], 3e4);
    const content2 = captureContent(out2);
    const rejected2 = settlementError(content2);
    if (rejected2) {
      base.note = `sandbox settlement rejected: ${rejected2}`;
      return base;
    }
    if (!ok2 && content2 == null) {
      base.note = `sandbox settlement unavailable (${out2.trim().slice(0, 160)})`;
      return base;
    }
    return { ...base, settled: true, gatedContent: content2, txSignature: captureSignature(out2) };
  }
  const account2 = process.env.PAYSH_ACCOUNT;
  if (!account2) {
    base.note = "devnet mode needs PAYSH_ACCOUNT=<devnet account name>; settlement not executed";
    return base;
  }
  const net = await accountNetwork(account2);
  if (!net) {
    base.note = `account "${account2}" not found in pay account list; settlement not executed`;
    return base;
  }
  if (!SAFE_NETWORKS.has(net)) {
    base.account = account2;
    base.note = `REFUSED: account "${account2}" is on ${net}, not a test network; no real-money settlement is ever executed`;
    return base;
  }
  const { ok, out } = await run("pay", ["fetch", "--from", account2, url], 4e4);
  base.account = account2;
  const content = captureContent(out);
  const rejected = settlementError(content);
  if (rejected) {
    base.note = `devnet settlement rejected: ${rejected}`;
    return base;
  }
  if (!ok && content == null) {
    base.note = `devnet settlement unavailable (${out.trim().slice(0, 160)})`;
    return base;
  }
  return { ...base, settled: true, gatedContent: content, txSignature: captureSignature(out) };
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const amount = Number(process.argv[2] ?? "0.01");
  const s = await settleSpend({ amountUsd: amount, memo: "manual settle test" });
  console.log(JSON.stringify(s, null, 2));
}

// src/multilingual.ts
var CYRILLIC = {
  \u0430: "a",
  \u0431: "b",
  \u0432: "v",
  \u0433: "g",
  \u0434: "d",
  \u0435: "e",
  \u0451: "e",
  \u0436: "zh",
  \u0437: "z",
  \u0438: "i",
  \u0439: "y",
  \u043A: "k",
  \u043B: "l",
  \u043C: "m",
  \u043D: "n",
  \u043E: "o",
  \u043F: "p",
  \u0440: "r",
  \u0441: "s",
  \u0442: "t",
  \u0443: "u",
  \u0444: "f",
  \u0445: "kh",
  \u0446: "ts",
  \u0447: "ch",
  \u0448: "sh",
  \u0449: "shch",
  \u044A: "",
  \u044B: "y",
  \u044C: "",
  \u044D: "e",
  \u044E: "yu",
  \u044F: "ya"
};
var ARABIC = {
  \u0627: "a",
  \u0628: "b",
  \u062A: "t",
  \u062B: "th",
  \u062C: "j",
  \u062D: "h",
  \u062E: "kh",
  \u062F: "d",
  \u0630: "dh",
  \u0631: "r",
  \u0632: "z",
  \u0633: "s",
  \u0634: "sh",
  \u0635: "s",
  \u0636: "d",
  \u0637: "t",
  \u0638: "z",
  \u0639: "a",
  \u063A: "gh",
  \u0641: "f",
  \u0642: "q",
  \u0643: "k",
  \u0644: "l",
  \u0645: "m",
  \u0646: "n",
  \u0647: "h",
  \u0648: "w",
  \u064A: "y",
  \u0621: "",
  \u0629: "a",
  \u0649: "a",
  "\u0622": "a",
  \u0623: "a",
  \u0625: "i",
  \u0624: "w",
  \u0626: "y"
};
var GREEK = {
  \u03B1: "a",
  \u03B2: "v",
  \u03B3: "g",
  \u03B4: "d",
  \u03B5: "e",
  \u03B6: "z",
  \u03B7: "i",
  \u03B8: "th",
  \u03B9: "i",
  \u03BA: "k",
  \u03BB: "l",
  \u03BC: "m",
  \u03BD: "n",
  \u03BE: "x",
  \u03BF: "o",
  \u03C0: "p",
  \u03C1: "r",
  \u03C3: "s",
  \u03C2: "s",
  \u03C4: "t",
  \u03C5: "y",
  \u03C6: "f",
  \u03C7: "ch",
  \u03C8: "ps",
  \u03C9: "o"
};
var HEBREW = {
  \u05D0: "a",
  \u05D1: "b",
  \u05D2: "g",
  \u05D3: "d",
  \u05D4: "h",
  \u05D5: "v",
  \u05D6: "z",
  \u05D7: "ch",
  \u05D8: "t",
  \u05D9: "y",
  \u05DB: "k",
  \u05DA: "k",
  \u05DC: "l",
  \u05DE: "m",
  \u05DD: "m",
  \u05E0: "n",
  \u05DF: "n",
  \u05E1: "s",
  \u05E2: "a",
  \u05E4: "p",
  \u05E3: "f",
  \u05E6: "ts",
  \u05E5: "ts",
  \u05E7: "k",
  \u05E8: "r",
  \u05E9: "sh",
  \u05EA: "t"
};
var ENTITY_MAP = {
  \u676D\u5DDE\u6D77\u5EB7\u5A01\u89C6: "Hangzhou Hikvision",
  \u676D\u5DDE\u6D77\u5EB7\u5A01\u89C6\u6570\u5B57\u6280\u672F: "Hangzhou Hikvision Digital Technology",
  \u6D77\u5EB7\u5A01\u89C6: "Hikvision",
  \u534E\u4E3A: "Huawei",
  \u534E\u4E3A\u6280\u672F: "Huawei Technologies",
  \u4E2D\u5174: "ZTE",
  \u4E2D\u82AF\u56FD\u9645: "SMIC",
  // Russian majors in Cyrillic (romanization is close, but the map pins the exact listed spelling):
  \u043B\u0443\u043A\u043E\u0439\u043B: "Lukoil",
  \u0440\u043E\u0441\u043D\u0435\u0444\u0442\u044C: "Rosneft",
  \u0441\u043E\u0432\u043A\u043E\u043C\u0444\u043B\u043E\u0442: "Sovcomflot",
  \u0433\u0430\u0437\u043F\u0440\u043E\u043C: "Gazprom",
  \u0441\u0431\u0435\u0440\u0431\u0430\u043D\u043A: "Sberbank",
  \u0440\u043E\u0441\u043E\u0431\u043E\u0440\u043E\u043D\u044D\u043A\u0441\u043F\u043E\u0440\u0442: "Rosoboronexport",
  \u0433\u0430\u0440\u0430\u043D\u0442\u0435\u043A\u0441: "Garantex",
  \u0432\u044D\u0431: "VEB"
};
function detectScript(s) {
  if (/[Ѐ-ӿ]/.test(s)) return "cyrillic";
  if (/[؀-ۿ]/.test(s)) return "arabic";
  if (/[Ͱ-Ͽ]/.test(s)) return "greek";
  if (/[֐-׿]/.test(s)) return "hebrew";
  if (/[一-鿿぀-ヿ가-힯]/.test(s)) return "cjk";
  if (/[^\u0000-ɏ]/.test(s)) return "other";
  return "latin";
}
function translateEntity(name) {
  const key = name.toLowerCase().replace(/[\s.,'"-]+/g, "");
  let best = null;
  for (const [native, english] of Object.entries(ENTITY_MAP)) {
    const nk = native.toLowerCase().replace(/[\s.,'"-]+/g, "");
    if ((key === nk || key.includes(nk)) && (!best || nk.length > best.len)) best = { english, len: nk.length };
  }
  return best?.english ?? null;
}
function romanize(name) {
  const script = detectScript(name);
  const table = script === "cyrillic" ? CYRILLIC : script === "arabic" ? ARABIC : script === "greek" ? GREEK : script === "hebrew" ? HEBREW : null;
  if (!table) return null;
  const out = [...name.toLowerCase()].map((ch) => ch in table ? table[ch] : /[a-z0-9\s'.,&-]/i.test(ch) ? ch : " ").join("");
  const cleaned = out.replace(/\s+/g, " ").trim();
  return cleaned && cleaned !== name.toLowerCase() ? cleaned : null;
}
function bestScreeningName(name) {
  const translated = translateEntity(name);
  if (translated) return translated;
  const r = romanize(name);
  if (!r) return name;
  return /ks/.test(r) ? r.replace(/ks/g, "x") : r;
}
var RANK = { GO: 0, REVIEW: 1, STOP: 2 };
async function screenMultilingual(name) {
  const script = detectScript(name);
  const romanized = romanize(name);
  const agent = new ClearanceAgent({ settle: false });
  const variant = romanized && /ks/.test(romanized) ? romanized.replace(/ks/g, "x") : null;
  const translated = translateEntity(name);
  const forms = [.../* @__PURE__ */ new Set([name, ...romanized ? [romanized] : [], ...variant ? [variant] : [], ...translated ? [translated] : []])];
  const results = await Promise.all(forms.map(async (form) => ({ form, pack: await agent.clear({ counterparty: form }) })));
  let best = results[0];
  for (const r of results) if (RANK[r.pack.decision] > RANK[best.pack.decision]) best = r;
  const caughtVia = best.pack.decision === "GO" ? null : best.form === name ? "original" : best.form === translated ? "translated" : "romanized";
  const note = translated ? `Resolved "${name}" \u2192 "${translated}" (known entity) and screened every form; kept the more restrictive result.` : romanized ? `Romanized "${name}" \u2192 "${romanized}" and screened every form; kept the more restrictive result.` : script === "cjk" ? "CJK name with no entity-map match: character transliteration does not yield an entity\u2019s English name; screened as-is \u2014 resolve via the registered Latin name / LEI for full coverage." : "Latin input; screened directly.";
  return { input: name, script, romanized, decision: best.pack.decision, caughtVia, packs: results.map((r) => ({ form: r.form, decision: r.pack.decision })), note };
}
function renderMultilingual(m) {
  const mark = m.decision === "GO" ? "CLEAR \u2705" : m.decision === "STOP" ? "BLOCK \u26D4" : "REVIEW \u26A0\uFE0F";
  const L = [`Multilingual screen \u2014 "${m.input}" [${m.script}]`, `  ${mark}${m.caughtVia ? ` (caught via ${m.caughtVia} form)` : ""}`];
  if (m.romanized) L.push(`  romanized: "${m.romanized}"`);
  L.push(`  forms screened: ${m.packs.map((p) => `${p.form}=${p.decision}`).join(" \xB7 ")}`);
  L.push(`  ${m.note}`);
  return L.join("\n");
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const arg = process.argv.slice(2).join(" ").trim();
  const names = arg ? [arg] : ["\u0420\u043E\u0441\u043E\u0431\u043E\u0440\u043E\u043D\u044D\u043A\u0441\u043F\u043E\u0440\u0442", "\u0413\u0430\u0440\u0430\u043D\u0442\u0435\u043A\u0441", "\u041B\u0443\u043A\u043E\u0439\u043B", "\u676D\u5DDE\u6D77\u5EB7\u5A01\u89C6\u6570\u5B57\u6280\u672F", "\u534E\u4E3A\u6280\u672F", "Siemens AG"];
  for (const n of names) {
    console.log("\n" + "=".repeat(60));
    console.log(renderMultilingual(await screenMultilingual(n)));
  }
}

// src/direct.ts
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
var SPECIALISTS = {
  // endpoint + param are each miner's CANONICAL intent_mapping values (not the public alias), so the node's
  // direct-by-id buy matches what the miner serves.
  // Registration IDs (the node retired the old YAML IDs 731002/731005/731006 on 3 Dec — direct-by-id now needs these).
  SANCTIONS_SCREENING_MATCH_GENERAL: { minerId: "5298", method: "GET", endpoint: "/screen", param: "name", label: "Sanctions screen" },
  B2B_IDENTITY_ENRICHMENT_GENERAL: { minerId: "5300", method: "GET", endpoint: "/enrich", param: "name", label: "B2B identity" },
  URL_SAFE_GENERAL: { minerId: "5297", method: "GET", endpoint: "/url-scan", param: "url", label: "URL/TLS safety" }
};
function classify(task) {
  const t = task.toLowerCase();
  if (/\b(sanction|ofac|sdn|watch\s?list|blocklist|embargo)/.test(t)) return "SANCTIONS_SCREENING_MATCH_GENERAL";
  if (/\bhttps?:\/\/|\b(tls|ssl|certificate|domain safe|url safe|is .* safe)\b/.test(t)) return "URL_SAFE_GENERAL";
  if (/\b(company|entity|lei|legal name|jurisdiction|incorporat|who is .*(ltd|inc|corp|pty)|enrich)\b/.test(t)) return "B2B_IDENTITY_ENRICHMENT_GENERAL";
  return null;
}
var SUBJECT_STOP = new Set(
  "ofac sdn ofsi un eu uk us usa lei tls ssl url ssn vat iban swift bic treasury sanction sanctions sanctioned watchlist watch blocklist blacklist embargo listed company companies entity entities business firm legal jurisdiction incorporated registered exact government a an the is are was were be been do does did can could would should it on in of to for by with from against per and or not any all please check screen screened scan lookup look resolve enrich verify about who what which whose when where why how tell me give show list lists name named".split(
    /\s+/
  )
);
var stripEdges = (w) => w.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, "");
function subjectOf(task, intent) {
  if (intent === "URL_SAFE_GENERAL") {
    const u = task.match(/\bhttps?:\/\/\S+/i);
    if (u) return u[0].replace(/[).,?!"'”’]+$/, "");
    const d = task.match(/\b([a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/\S*)?)/i);
    if (d) return `https://${d[1].replace(/[).,?!"'”’]+$/, "")}`;
  }
  const quoted = task.match(/["'“‘]([^"'”’]{2,})["'”’]/);
  if (quoted) return quoted[1].trim();
  const tokens = task.replace(/[?.!,;:]+/g, " ").split(/\s+/).filter(Boolean);
  const isEntity = (w) => {
    const bare = stripEdges(w);
    if (!bare || SUBJECT_STOP.has(bare.toLowerCase())) return false;
    return /^[A-Z]/.test(bare) || /\d/.test(bare);
  };
  let best = [];
  let cur = [];
  for (const w of tokens) {
    if (isEntity(w)) {
      cur.push(stripEdges(w));
      if (cur.length > best.length) best = cur.slice();
    } else cur = [];
  }
  if (best.length) return best.join(" ");
  return task.replace(/^[^A-Za-z0-9]*/, "").replace(
    /\b(please|is|are|was|does|do|did|check|screen|scan|look\s*up|resolve|enrich|verify|tell me about|who\s+is|what\s+is|the\s+company|the\s+entity|company|entity|the|on|in|of|to|for|against|per|any|a|an|exact|lei|ofac|sdn|ofsi|sanctions?|sanctioned|watch\s*list|blocklist|embargo|government|list|name)\b/gi,
    " "
  ).replace(/[?.]+\s*$/, "").replace(/["'“”‘’]/g, "").replace(/\s+/g, " ").trim() || task.trim();
}
function loadKey() {
  if (process.env.EVM_PRIVATE_KEY) return process.env.EVM_PRIVATE_KEY;
  const envPath = fileURLToPath(new URL("../.env", import.meta.url));
  const m = readFileSync(envPath, "utf8").match(/^EVM_PRIVATE_KEY=(.+)$/m);
  if (!m) throw new Error("EVM_PRIVATE_KEY not found in .env (copy .env.example to .env and set it)");
  return m[1].trim();
}
async function runDirect(task, forcedIntent) {
  const t0 = Date.now();
  const mapped = forcedIntent || classify(task);
  const spec = mapped && SPECIALISTS[mapped] ? SPECIALISTS[mapped] : null;
  const route = spec ? "specialist" : "ranked";
  const base = {
    task,
    intent: spec ? mapped : forcedIntent ?? null,
    specialist: spec ? spec.label : "ranked routing",
    route,
    minerId: spec ? spec.minerId : null,
    answer: null,
    costUsd: null,
    receiptHash: null,
    signalHash: null,
    verified: null,
    ms: 0
  };
  const limiter = new SpendLimiter({ perCallUusdc: 5e4, dailyUusdc: 5e5, store: new MemorySpendStore() });
  const guard = new PaymentGuard(limiter);
  const wallet2 = payingFetchFromKey(loadKey(), guard);
  const client = new TelegraphClient({ payingFetch: wallet2.fetch, guard, limiter });
  try {
    const buy = spec ? await client.askMiner(spec.minerId, spec.method, spec.endpoint, { [spec.param]: subjectOf(task, mapped) }) : await client.ask(task);
    let verified = null;
    if (buy.signalHash) {
      const chk = await checkPurchase(client, buy).catch(() => null);
      verified = chk ? chk.published && (chk.nodeVerified ?? false) && (chk.sameAnswer ?? false) : null;
    }
    return {
      task,
      intent: buy.intent ?? base.intent,
      specialist: spec ? spec.label : buy.minerName || "ranked routing",
      route,
      minerId: buy.minerId || base.minerId,
      answer: buy.result,
      costUsd: buy.costUsd,
      receiptHash: buy.receipt?.receipt_hash ?? null,
      signalHash: buy.signalHash,
      verified,
      ms: Date.now() - t0
    };
  } catch (err) {
    return { ...base, ms: Date.now() - t0, error: err.message };
  }
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  let forced;
  const ix = args.indexOf("--intent");
  if (ix >= 0) {
    forced = args[ix + 1];
    args.splice(ix, 2);
  }
  const task = args.join(" ").trim();
  if (!task) {
    console.error('usage: node direct.ts [--intent INTENT] "<task>"');
    process.exit(1);
  }
  const out = await runDirect(task, forced);
  console.log(JSON.stringify(out, null, 2));
}

// src/answer_check.ts
var NON_ANSWER = /\b(found nothing|no answer|not available|cannot provide|could not|unable to|no data|n\/?a)\b/i;
var MARKUP = /<\/?(html|body|head|div|span|table|p|a|script|!doctype)[\s>]/i;
var STOP = new Set("is are was the a an on in of to for and or not it its be do does did can could with from this that what which who whose when where why how list name on-chain are you your please check screen scan sanctions sanctioned list lists safe right now exact".split(/\s+/));
function answerText(r) {
  const a = r.answer;
  if (a == null) return "";
  if (typeof a === "string") return a;
  return String(a.answer ?? a.summary ?? a.text ?? JSON.stringify(a));
}
function addressesTask(task, text) {
  const lc = text.toLowerCase();
  const toks = task.toLowerCase().replace(/[^\p{L}\p{N}.\-\s]/gu, " ").split(/\s+/).filter((t) => t.length > 3 && !STOP.has(t));
  if (toks.length === 0) return true;
  return toks.some((t) => lc.includes(t));
}
function checkAnswer(r, task) {
  const flags = [];
  const reasons = [];
  const text = answerText(r);
  const receipted = !!(r.signalHash || r.receiptHash);
  if (r.error) {
    flags.push("ERROR");
    reasons.push(`the call errored: ${r.error}`);
  }
  if (!receipted) {
    flags.push("UNRECEIPTED");
    reasons.push("no receipt or signal hash \u2014 the answer cannot be re-checked on the node");
  }
  if (MARKUP.test(text)) {
    flags.push("NOT_DATA");
    reasons.push("the answer is markup (an HTML page), not structured data");
  }
  if (!text.trim()) {
    flags.push("EMPTY");
    reasons.push("the answer is empty");
  } else if (NON_ANSWER.test(text) && text.length < 160) {
    flags.push("NON_ANSWER");
    reasons.push("the answer declines or says it found nothing");
  }
  if (text.trim() && !MARKUP.test(text) && !addressesTask(task, text)) {
    flags.push("OFF_TOPIC");
    reasons.push("the answer does not restate or address what was asked");
  }
  const hard = flags.some((f) => ["ERROR", "EMPTY", "NOT_DATA", "NON_ANSWER"].includes(f));
  const soft = flags.some((f) => ["UNRECEIPTED", "OFF_TOPIC"].includes(f));
  const verdict = hard ? "REJECT" : soft ? "FLAG" : "PASS";
  return { verdict, flags, reasons, receipted };
}
async function askChecked(task) {
  const r = await runDirect(task);
  return { ...r, check: checkAnswer(r, task) };
}
function renderChecked(r) {
  const mark = r.check.verdict === "PASS" ? "PASS \u2705" : r.check.verdict === "REJECT" ? "REJECT \u26D4" : "FLAG \u26A0\uFE0F";
  const a = typeof r.answer === "string" ? r.answer : JSON.stringify(r.answer?.answer ?? r.answer);
  const L = [`Answer check \u2014 ${mark}`, `  answer: ${String(a).slice(0, 120)}`, `  miner: ${r.minerId ?? "ranked"} \xB7 receipt: ${r.receiptHash ? "yes" : "no"} \xB7 signal: ${r.signalHash ? "yes" : "no"}`];
  for (const reason of r.check.reasons) L.push(`  \u2022 ${reason}`);
  return L.join("\n");
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const task = process.argv.slice(2).join(" ").trim() || "Is binance.com safe right now?";
  console.log(renderChecked(await askChecked(task)));
}

// src/ofac_addresses.ts
var EVM = /* @__PURE__ */ new Set([
  "0x0330070fd38ec3bb94f58fa55d40368271e9e54a",
  "0x038989cbb1710c72b9920dc4fa529158f463e72c",
  "0x04dba1194ee10112fe6c3207c0687def0e78bacf",
  "0x08723392ed15743cc38513c4925f5e6be5c17243",
  "0x08b2efdcdb8822efe5ad0eae55517cf5dc544251",
  "0x0931ca4d13bb4ba75d9b7132ab690265d749a5e7",
  "0x098b716b8aaf21512996dc57eb0615e2383e2f96",
  "0x0ee5067b06776a89ccc7dc8ee369984ad7db5e06",
  "0x12de548f79a50d2bd05481c8515c1ef5183666a9",
  "0x12ea80238c7d805d003ce793594e92d84a6f4e8d",
  "0x14779cec0b117d5194c750c55ea1f42086631964",
  "0x1967d8af5bd86a497fb3dd7899a020e47560daaf",
  "0x1999ef52700c34de7ec2b68a28aafb37db0c5ade",
  "0x19aa5fe80d33a56d56c78e82ea5e50e5d80b4dff",
  "0x19f8f2b0915daa12a3f5c9cf01df9e24d53794f7",
  "0x1b8579cf6ab12ea6b74ac5fa41f3829a3cb61e6e",
  "0x1cab8177ace78b1b6b1c393371f4f2dcae40cbeb",
  "0x1d19b52b54e7ef5ea1a4b40b616165e798eac9f8",
  "0x1da5821544e25c636c1417ba96ade4cf6d2f9b5a",
  "0x21b8d56bda776bbe68655a16895afd96f5534fed",
  "0x252a8bd2319d8a555b872990601221b3a2053bce",
  "0x2711d73d559f62f4f855ee21f38378f528e07985",
  "0x2c7dcd774b33e10367f7d6385479e04f97d179dc",
  "0x2f389ce8bd8ff92de3402ffce4691d17fc4f6535",
  "0x308ed4b7b49797e1a98d3818bff6fe5385410370",
  "0x32da24ca413f3e7b53145d4737e172c3bdf81e3e",
  "0x35fb6f6db4fb05e6a4ce86f2c93691425626d4b1",
  "0x39d908dac893cbcb53cc86e0ecc369aa4def1a29",
  "0x3ad9db589d201a710ed237c829c7860ba86510fc",
  "0x3cbded43efdaf0fc77b9c55f6fc9988fcc9b757d",
  "0x3cffd56b47b7b41c56258d9c7731abadc360e073",
  "0x3e37627deaa754090fbfbb8bd226c1ce66d255e9",
  "0x4060cbf80734193f521a3cc6fd4e985df2825279",
  "0x43fa21d92141ba9db43052492e0deee5aa5f0a93",
  "0x48549a34ae37b12f6a30566245176994e17c6b4a",
  "0x4f428c11dc82388fa5136d636e613ad923eb700b",
  "0x4f47bc496083c727c5fbe3ce9cdf2b0f6496270c",
  "0x502371699497d08d5339c870851898d6d72521dd",
  "0x530a64c0ce595026a4a556b703644228179e2d57",
  "0x532b77b33a040587e9fd1800088225f99b8b0e8a",
  "0x53b6936513e738f44fb50d2b9476730c0ab3bfc1",
  "0x5512d943ed1f7c8a43f3435c85f7ab68b30121b0",
  "0x56de1527136f76a809e5b14ded6103eecd072ba7",
  "0x57ec89a0c056163a0314e413320f9b3abe761259",
  "0x5a14e72060c11313e38738009254a90968f58f51",
  "0x5a7a51bfb49f190e5a6060a5bc6052ac14a3b59f",
  "0x5d5b5dafecbf31bdb08bfd3edad4f2694372d0ef",
  "0x5f48c2a71b2cc96e3f0ccae4e39318ff0dc375b2",
  "0x67d40ee1a85bf4a4bb7ffae16de985e8427b6b45",
  "0x6b0736fed0634e15e19cc57fba19cd179c13abca",
  "0x6b69e2a7545c166417a80c61a77562052bffa9c5",
  "0x6be0ae71e6c41f2f9d0d1a3b8d0f75e6f6a0b46e",
  "0x6f1ca141a28907f78ebaa64fb83a9088b02a8352",
  "0x6fac4d18c912343bf86fa7049364dd4e424ab9c0",
  "0x72a5843cc08275c8171e582972aa4fda8c397b2a",
  "0x747afb5c7a7fc34b547cd0fdebf9b91759c5a52b",
  "0x761edd5e4546229a0bd35ae99b4d3d01cf4a3510",
  "0x76ea76ca4eb727f18956ab93445a94c5280412b9",
  "0x797d7ae72ebddcdea2a346c1834e04d1f8df102b",
  "0x7ced75026204ac29c34bea98905d4c949f27361e",
  "0x7db418b5d567a4e0e8c59ad71be1fce48f3e6107",
  "0x7f03679b56d8772530efa516b58bb83d4829e881",
  "0x7f19720a857f834887fc9a7bc0a0fbe7fc7f8102",
  "0x7f367cc41522ce07553e823bf3be79a889debe1b",
  "0x7ff9cfad3877f21d41da833e2f775db0569ee3d9",
  "0x83e5bc4ffa856bb84bb88581f5dd62a433a25e0d",
  "0x8576acc5c05d6ce88f4e49bf65bdf0c62f91353c",
  "0x8694ed130432be2cd3efff2e4d9dc52351dc7423",
  "0x8ac5381fcd9e7395d14e02986c344aada84b4bc6",
  "0x8d79c73daae8630c88de372ba8f57592fa987607",
  "0x8dce2aac0de82bdcaf6b4373b79f94331b8e4995",
  "0x901bb9583b24d97e995513c6778dc6888ab6870e",
  "0x931546d9e66836abf687d2bc64b30407bac8c568",
  "0x95584c303fcd48af5c6b9873015f2ad0ca84eae3",
  "0x961c5be54a2ffc17cf4cb021d863c42dacd47fc1",
  "0x9697749a9e8d6c119d8eeb0d6268a1b99c40684c",
  "0x97b1043abd9e6fc31681635166d430a458d14f9c",
  "0x983a81ca6fb1e441266d2fbcb7d8e530ac2e05a2",
  "0x9be599d7867f5e1a2d7ec6db9710df2b98a15573",
  "0x9c2bc757b66f24d60f016b6237f8cdd414a879fa",
  "0x9dd7fa4b4950154f7e75bdd8a77266b99b94ec08",
  "0x9f4cda013e354b8fc285bf4b9a60460cee7f7ea9",
  "0xa0e1c89ef1a489c9c7de96311ed5ce5d32c20e4b",
  "0xa40cfbfc8534ffc84e20a7d8bbc3729b26a35f6f",
  "0xa7e5d5a720f06526557c513402f2e6b5fa20b008",
  "0xac4cc4b68ea24bbfaac8fd127b67ed445accce22",
  "0xb338962b92cd818d6aef0a32a9ecd01212a71f33",
  "0xb5a69da691670f62510793f79a9b36c7db1a7b7c",
  "0xb637f84b66876ebf609c2a4208905f9ddac9d075",
  "0xb6f5ec1a0a9cd1526536d3f0426c429529471f40",
  "0xbb69e01921b17cd22080968bcc96ba6115da6062",
  "0xbd3276f265b83b5e828c05f46cde9d10a1521a24",
  "0xc103b7dc095c904b92081eef0c1640081ec01c10",
  "0xc2a3829f459b3edd87791c74cd45402ba0a20be3",
  "0xc455f7fd3e0e12afd51fba5c106909934d8a0e4a",
  "0xcb74874f1e06fcf80a306e06e5379a44b488ba2d",
  "0xd04e33461fea8302c5e1e13895b60cee8aefda7f",
  "0xd0975b32cea532eadddfc9c60481976e39db3472",
  "0xd5ed34b52ac4ab84d8fa8a231a3218bbf01ed510",
  "0xd81414abc631c6cadae1c6198b0c2b15a9b4fde5",
  "0xd8500c631dc32fa18645b7436344a99e4825e10e",
  "0xd882cfc20f52f2599d84b8e8d58c7fb62cfe344b",
  "0xdb2720ebad55399117ddb4c4a4afd9a4ccada8fe",
  "0xdcbeffbecce100cce9e4b153c4e15cb885643193",
  "0xe05f529f5284d75624eba386cb716928c3b54a2a",
  "0xe1d865c3d669dcc8c57c8d023140cb204e672ee4",
  "0xe1e4c5e5ed8f03ae61b581e2def126025f2b9401",
  "0xe3d35f68383732649669aa990832e017340dbca5",
  "0xe4c9a7f68b1eba4508f54f07f7378847318dd1a3",
  "0xe7aa314c77f4233c18c6cc84384a9247c0cf367b",
  "0xe950dc316b836e4eefb8308bf32bf7c72a1358ff",
  "0xeb507efa9ee692a4c774ad1de9f3cb26fc459da3",
  "0xed6e0a7e4ac94d976eebfb82ccf777a3c6bad921",
  "0xef85a6fafa5942a964dc618e94e230881d29ce2a",
  "0xefe301d259f525ca1ba74a7977b80d5b060b3cca",
  "0xf1c4c44d2dcbcfa704349e3b57628dbd8404e597",
  "0xf2235d55b2950a0b1317469d72d07ae65b2e27cb",
  "0xf3701f445b6bdafedbca97d1e477357839e4120d",
  "0xf4377eda661e04b6dda78969796ed31658d602d4",
  "0xf45ecc3a59c7911181c659ce9115854c6175be91",
  "0xf7b31119c2682c88d88d455dbb9d5932c65cf1be",
  "0xfb3eff152ea55d1bfa04dbdd509a80fd7b72cdeb",
  "0xfda1ec4a6178d4916b001a065422d31ebe5f62ff"
]);
var SOL = /* @__PURE__ */ new Set([
  "42RLPACwZPx3vYYmxSueqsogfynBDqXK298EDsNoyoHi",
  "6wjqWWra8ombzaw6VHrG5xpQ972jCYF6bbHiFCbWmr4U",
  "Fc1EwQUZyTEagaDvA1utHXCcZNyG1x2PLt2DfNu1cJdH",
  "FuCC7GoYwt5TsNTjWL23Xx9UKCvC18chjMEFPL3vJDCC"
]);
var BTC = /* @__PURE__ */ new Set([
  "123WBUDmSJv4GctdVEz6Qq6z8nXSKrJ4KX",
  "125W5ek3DT6Zqy5S2iPt4FHQdNMCbZA3FU",
  "1295rkVyNfFpqZpXvKGhDqwhP1jZcNNDMV",
  "129zKFLoVad9JtxSmDKeJoLCsjhGR7b3vr",
  "12HQDsicffSBaYdJ6BhnE22sfjTESmmzKx",
  "12NpCkhddSNiDkD9rRYUCHsTT9ReMNiJjG",
  "12QtD5BFwRsdNsAZY76UVE1xyCGNTojH9h",
  "12VrYZgS1nmf9KHHped24xBb1aLLRpV2cT",
  "12YCfVAEzkEZXBYhUTyJJaRkgMXiFxJgcu",
  "12YyR9EpvHxBjjKjTWqfKqeyoWnvcraxpW",
  "12aNKp2iDKuhEde2YfPdd4DFGenRUTKupL",
  "12jVCWW1ZhTLA5yVnroEJswqKwsfiZKsax",
  "12mNKr2YP4M3CEQvCvVqZsvxuCG47LHMu1",
  "12udabs2TkX7NXCSj6KpqXfakjE52ZPLhz",
  "12w6v1qAaBc4W8h8C2Cu5SKFaKDSv3erUW",
  "134r8iHv69xdT6p5qVKTsHrcUEuBVZAYak",
  "13JtX4h7G5ZuNK5mFudKGq9DHLvvMFuNuz",
  "13LQJQ1oJ9K7PsqsGfjNhoVv6UeU6hgzQz",
  "13RH4JaFhaCxDGPyYE9emjp2aDxdX18uBA",
  "13ViCDZyJxxv5cZzpDDsE7aDQ3Y552zpAH",
  "13YBQr2Cp1YY3xqq2qngaPb7ca1o4ugeq6",
  "13f59kUM5FU8MfTG7DCEugYarDhSD7XCoC",
  "13fhnkmpBBWXUQucJd6efWvXdEj78DKavk",
  "13hfsQm6oCaDZehfYBSMFiJVAi1jsL6sQd",
  "13mnk8SvDGqsQTHbiGiHBXqtaQCUKfcsnP",
  "148LKmyZT3FGE4x1GjsFN6RsAwcjzk5iuE",
  "149w62rY42aZBox8fGcmqNsXUzSStKeq8C",
  "14gM1HuLVDELNHaFU22qpabjtiWek4HhV1",
  "14kqryJUxM3a7aEi117KX9hoLUw592WsMR",
  "14rjAD8ZP5xaL571cMRE98qgxxbg1S8mAN",
  "158treVZBGMBThoaympxccPdZPtqUfYrT9",
  "15PggTG7YhJKiE6B16vkKzA1YDTZipXEX4",
  "15Pt4NwZaUmMUwS2bQbyyncc7mzgWShtv8",
  "15UdZbmGPa2LatD3abtGpphgkHLFWftV4R",
  "15YK647qtoZQDzNrvY6HJL6QwXduLHfT28",
  "15Zt2mKuQ5Qy6DEXfDcbtsEVneoGQQXrS4",
  "15cRqR3TXS1JehBGWERuxFE8NhWZzfoeeU",
  "15kZobLkD6HZgEECtz4oS2Vz21XHTnNfSg",
  "15qyVrZvvVGvB7GWiAZ82TNcZ6QWMKu3kx",
  "15uqdxqNXQwVf5H7yZPz4TmEGeSccCwdor",
  "15yqWQ4sqr7jzCwDtZ3U1KaCa8WMEy7Mm2",
  "16EKTes8ahD8xvwisqjc2xSNLiG3fDHatW",
  "16PhXY3hNNMTo8kpuJx2emh713KbWpkqci",
  "16SPDQFFzgsoNSPiFFTfS8Dw8LLXqia4oc",
  "16ZSAEfYpPCj3D94fsNt2okYj9Ue8mxy6T",
  "16p2UWTZwXRyK5bTHNVjdDyy1D3EQGsZf2",
  "16tByCYzxuWiN8kF9FrK9jJy6eQYLVkQ1i",
  "16ti2EXaae5izfkUZ1Zc59HMcsdnHpP5QJ",
  "175BUqf8JCU1uoG1iTRKTacDa4uvJDUCw2",
  "17UVSMegvrzfobKC82dHXpZLtLcqzW9stF",
  "17V7THwHMiDJmDwZK4unhE5HgKFJKx7VCe",
  "17ezuJoT3XBbdcwFZbkTnrXbup11F4uhiy",
  "17mhyeBX617ABZ1ffThhUTJkHUcMvCkfd5",
  "182NGZbPJXwg2WDrhrPpR7tpiGQkNPF844",
  "18Ke1QWE9nQfXuhJijHggZuPJ5ZYxapoBK",
  "18Qj1THHuETfYhuRDZycXJbWwDMGw73Poa",
  "18aqbRhHupgvC9K8qEqD78phmTQQWs7B5d",
  "18cFGAdYcvNHkuhXLBE7izQKCyUW8TzCJE",
  "18dLDAWi8LmrHbEq3QzDJb9SLxCf4uimXB",
  "18gaXypKj9M23S2zT9qZfL9iPbLFM372Q5",
  "18uKfaUjgG52rVeXEi3wxnveww7zZuECtE",
  "18yWCu6agTxYqAerMxiz9sgHrK3ViezzGa",
  "194xmrZA53UBsZau2PnJLdmVVW9m5feeS",
  "1986rYHckYbJpGQJy6ornuMyD2N5MTqwDt",
  "19D1iGzDr7FyAdiy3ZZdxMd6ttHj1kj6WW",
  "19D8PHBjZH29uS1uPZ4m3sVyqqfF8UFG9o",
  "19FQzHibWDhSP8pKmJS3uagFYoisXtehzw",
  "19GrL5jnUkGmHXVcraB1Etv5rXCANeLWpq",
  "19pPbUDvoSBZafkUCYkD2Z9AkuqqV6sWm7",
  "1A3iYY4c3dkgNYGewzYzr7EsqfBuWXibGo",
  "1A7SKE2dQtezLktCY8peLsdAtkqxV9r1dC",
  "1ANpca7g93BwptUJg1zV116v49zn9gjDi3",
  "1AXUTu9y3H8w4wYx4BjyFWgRhZKDhmcMrn",
  "1AeSq93WDNdLoEJ92sex7T8xQZoYYm8BtS",
  "1AjZPMsnmpdK2Rv9KQNfMurTXinscVro9V",
  "1AoxtfiBQ22DvbhqAN9Ctb8sULMRhrdwTr",
  "1B11Ezqg3AXjFhMdRq5UpPDpNyriYNVtkn",
  "1B3u21itzjgKtm7QsNQNCBpSkwzzeDHqrW",
  "1B64QRxfaa35MVkf7sDjuGUYAP5izQt7Qi",
  "1BCWMwpR4M1nYUuuYe2bmzrNuwGoF9ZAbA",
  "1BUXxhcwzFukm9CUxnhag85sSXDkMRbXse",
  "1BiUFjzH6wsT73U3tfy4aXHCQsYQHzjk5h",
  "1BvJRBRp9ZZ6zLyuZaZsV7g3xP6JokdZQW",
  "1C7RpJNE19HgefzWVCSaUqRTHAwGAFkbYV",
  "1CF46Rfbp97absrs7zb7dFfZS6qBXUm9EP",
  "1CG1aSCxUnbmv9G34ofxTQoHtuVnMLJtQV",
  "1CNbhgxGRZvsWnEHotfXge7k2E1UPzBDC7",
  "1CPJak9ZyddbawMGJPyEhCiJLXXb4sYv8N",
  "1CddRqw7oSPrT4tt5oXKyx2LiHJDPszy7y",
  "1D1ej7zQzywWBDNXKNYpmH7Hso2U9koDG4",
  "1D3GuaS9eqKw8dWj9JFQtNufdRtysjSLxZ",
  "1D6gG9iKEhPitTcWRJiniuj1jYM2hNeAfJ",
  "1DDA93oZPn7wte2eR1ABwcFoxUFxkKMwCf",
  "1DGsY4ww3BJnWXTsnmTgWa6UWdoRXgA1pX",
  "1DH2xDH7TngrDU6LXciprKCBKNcPA1xX8A",
  "1DJoEMvp95yJYWyxAZy8DDBzuvjnrTVrsN",
  "1DJoVLgn1foJHHngduRPJvRbwpaFEKxvxd",
  "1DKGRGJXGNLAtTeFb9SNPNHtrkZ87q7qKi",
  "1DT3tenf14cxz9WFNxmYrXFbB6TFiVWA9U",
  "1DYFJ6CuBvrxyoQSuBzVsNcetY9tvdsrag",
  "1DbShx4r8i2XesthoDBf5EkYWz5dsKEusV",
  "1DbvK8P6imBuLcwh2Vruis4xsUb8YAwJQF",
  "1Df883c96LVauVsx9FEgnsourD8DELwCUQ",
  "1DfyWkiXVVqWfcSduj23qTDis9kb2qvRDa",
  "1Dpddb1TMjvmNQeYDqgyd1ww6cmwPJRdSk",
  "1DtGgdCi9VPKz2Bpq8GQhUQEPnQ5HwaT9n",
  "1E9uUnLbyfToazo95vmM3ysYnzgkrL7GeC",
  "1ECeZBxCVJ8Wm2JSN3Cyc6rge2gnvD3W5K",
  "1EYitrwBYNWuTBcjZFbEUdqHppe2raLpaF",
  "1Edue8XZCWNoDBNZgnQkCCivDyr9GEo4x6",
  "1EfMVkxQQuZfBdocpJu6RUsCJvenQWbQyE",
  "1EpMiZkQVekM5ij12nMiEwttFPcDK9XhX6",
  "1EtMuBPQnPCa3cecerdSH1SzydxnhbTmw",
  "1EuUMPBCZtSd5pVVFEqmRqUSfU1qy6ASuL",
  "1EvhBad5wCZYhBoAsGaciV6AvmZ1osLpeJ",
  "1F2Gdug9ib9NQMhKMGGJczzMk5SuENoqrp",
  "1F317n2eJEMaEMGiwCqtd5XCU3wF7jzPEW",
  "1F7UL41qYm6TvnExZzPHBCyeENvX3XDEMS",
  "1FCNgfZWpYMeYhy9t18AAkTBu8AsdoAc1Z",
  "1FE2cuvkq8n5VGwj5hi8YYQxskwJpovPyV",
  "1FFS6pX1TCKTNy668Mbk2Lyoem1qB48kYX",
  "1FRyL9gmFGbzfYDAB4iY9836DJe3KSnjP9",
  "1FjubFHV4mpYjBmvjsEhZssyiiA4TNmnm2",
  "1Fz29BQp82pE3vXXcsZoMNQ3KSHfMzfMe3",
  "1G1V1b9s9uPsFCNL15ibZk44xsVygKsP2u",
  "1G64TFMFVJTjhJXra6x74BBhsfSyiWaFtT",
  "1G6DuwDKNHiUWqks2Lgu44cesu7ffFbLK7",
  "1G9A8WRjGXdnYY4TNEVRrcaHsMtana4ncF",
  "1G9CKRHA3mx22DoT1QyNYrh85VSQ19Y1em",
  "1GXeCkFQq7SYo6B7wdLAPkkri6NFTFB7No",
  "1GYuu9d5HPikafbys3k5Q3DRJq6debGsoB",
  "1GcKLUUXodTQcLcPD7VLMgvCc4hs5Q775",
  "1Ge8JodC2HiBiEuT7D3MoH6Fak6XrcT9Kf",
  "1Gekw8ACSs37oXcc5XQHvoux3iKoVFtpF4",
  "1GkLN7DbA9mAtHNzQWNPANcdWbefaz4Gzm",
  "1GnFTy5F9qi5MfaRZfgdg2jkyT5xtAHvd8",
  "1GqChmWqGtsaLrGbHfgdrV5Nkvahtjjuxr",
  "1H8sDTTgJPBKw83EBZDLhXvetCbxZUMMZM",
  "1H939dom7i4WDLCKyGbXUp3fs9CSTNRzgL",
  "1HH8eiuaTMucTNyvGCUmAvmCZCtdMi8SqK",
  "1Hhe61Bwxs8Hd2WxzWY9FQyZicBiZGeSNW",
  "1HmqvgSXUVES1jn4TQPzk9dxo1NE8wim2T",
  "1Hn9ErTCPRP6j5UDBeuXPGuq5RtRjFJxJQ",
  "1Hpj6qm9i7nMF3VkKfBFtjhEDpEjxHWvgv",
  "1HuYfoEwsfHgZiRhbhJrCd5ST3iksa8KEx",
  "1J378PbmTKn2sEw6NBrSWVfjZLBZW3DZem",
  "1J6cgUVEZRKyJhpXJgHWX7YmzkdnHRaLhF",
  "1J9oGoAiHeRfeMZeUnJ9W7RpV55CdKtgYE",
  "1J9wJH2bamZVxscXAvoDH4jvtGKb7sYFDm",
  "1JGPiQGK78xTxAVoxA1MjK3Z15M84Rj6BL",
  "1JHdQHkBZiim1cb4hyUh2PbzEbbg6z2TrF",
  "1JPfVv5cWRLx1js9NWxg46dG2CGbeRz4th",
  "1JPqJ8sxLBvdHBqMqSFBmUkoh2vAuCUNvs",
  "1JREJdZupiFhE7ZzQPtASuMCvvpXC7wRsC",
  "1Js6goCey2NaqPQptiLANLQGuk4d6mowjP",
  "1Juv2Ks3jJFUes8jEGxwgt6T6csBRQmmRw",
  "1K2fmE9hfhbRNSZoBvCBWZAvsS5idTUxBG",
  "1KSAbh5trMCTZwhiNsuUQvfTtSSTT8zqRk",
  "1KUUJPkyDhamZXgpsyXqNGc3x1QPXtdhgz",
  "1Kc6egXevyLEaeTxLFA1Zyw7GuhCN8jQtt",
  "1KctQENEX5QkQMpnMC3Zh9yRAzkMBLpPcr",
  "1KgudqxMfYaGzqAA7MS4DcsqejtMteqhix",
  "1KkaKujnqwJf7Cbm7JKAZGF3X9d4685m8n",
  "1Kuf2Rd8mDyAViwBozGTNYnvWL8uYFrkVo",
  "1Kys8fqDen8NGFUJ6AFcXfFW5qquuTH4eh",
  "1L4ncif9hh9TnUveqWq77HfWWt6CJWtrnb",
  "1LAh7PQwpd1uGiLHae5C5Xz9QXse3y2phq",
  "1LBQd4ZxtQYYsDWrCzK4uMxHBJVxmyzs3M",
  "1LKE3XA9bf5JFqtGtCHzWj5QGxKGwMfXZw",
  "1LQV6yUBcfTjAWvFu3XPhdTgjqihss7i1z",
  "1LiNmTUPSJEd92ZgVJjAV3RT9BzUjvUCkx",
  "1Licqjca74n8pmNaoARXLLqcTUTHFpxbXH",
  "1Ljk8RNNabkZ9bfDYQBn98XfFozJhTjqcZ",
  "1LpYKb3SXZPve9hsH2QEJZFX279wJVGowi",
  "1LrxsRd7zNuxPJcL5rttnoeJFy1y4AffYY",
  "1LuDiMd95Df4i2bcvrfw47t2GKpLLXAQMZ",
  "1M5N4sJ1NHb4fviLVZA5MZLKhLZqU4CPZz",
  "1MLPqwaFFUBZePTjpR3nxRoK19Cv9mPCc7",
  "1MQBDeRWsiJBf7K1VGjJ7PWEL6GJXMfmLg",
  "1MTndG4K51RRMvkzyvguaHnQpiMLnxFGzM",
  "1MbtT2ZsTtLp7EKZUV9r74cTyqvsMtTP2M",
  "1MiQRekg4BatJ12qbiSGnNakLLd8xbLMCG",
  "1MkCnCa9agS5t6V1B15bzusBgYECB4LfWp",
  "1MnbhWe5wr7Ut45ReyQsm96PwnM9jD7KaH",
  "1MtsQsw6n2jvJCWhpCw7jifTfD9Q3rBBVg",
  "1N6XqSf3ULpNjko9LrJmHudRoLitjwkETN",
  "1NE2NiGhhbkFPSEyNWwj7hKGhGDedBtSrQ",
  "1NaRX1GZgtZ7E8iXo8YUdTtnb8rAK5QFJa",
  "1NayLEVF3bEEbDtdF2Cwso1VdEtvVNh2qX",
  "1NbGwQwt4uEhg2srAKppLf8QaF6fbp3PZG",
  "1NpHuti9NSM9fVTXLkvSDU4AnhqGQ5N53d",
  "1NuBZQXJPyYQGfoBib8wWBDpZmbtkJa5Ba",
  "1NvJm3jfZxENNyqws5BKQvhkLxg9chLJdo",
  "1P3ZfGFLezzYGg9k5SVzQmnjyh7nrUmF2y",
  "1PJp8diNa89cVHpiT1VPu7EQ8LxYM5HX6v",
  "1PWRKxkR5AU7Tc9zPqjdhtu1eGW1QZzs4y",
  "1PXxwPVtYxZiCRp9LKq7aKMDFrhAQztvUE",
  "1PYtgFS2t6i57WdDvbRa7kPcsagGMBxzfg",
  "1PfwHNxUnkpfkK9MKjMqzR3Xq3KCtq9u17",
  "1PhqQpaGCrqSxQ6QDXcv14QCd1U98Zp34E",
  "1Pu1nAW7kCoSMThMs8QcpM8JxuByQDZgH",
  "1Q4tJjH2aBr3AJrzxqa4Z3jPpf5SDgF4jK",
  "1Q6saNmqKkyFB9mFR68Ck8F7Dp7dTopF2W",
  "1Q9UAQbcDezmyouFrzt94t4dSMxgsUfW1X",
  "1QHxyuLGRMHfbNPJikV4Dwhfx45HWfUMWB",
  "1QJUiNsNfji6mR1FjAwf6Eg9NxxHPoxpWL",
  "1Sf6e4xQv8muMZqYPTdRFf3e5o5eWcg9F",
  "1r6S9vpUZPS5rb6gSdwV2bvSFcN3uSq4q",
  "31nadacWrgPeAQxKRMabhn3fPhnhi3hjKa",
  "31p6woV4e55HUfC2aGynFhzQnGoJFW26cD",
  "31t4nEpcwyQJT1VuXdAoQZTT5givRDPsNP",
  "32DaxSzUhLBHY2WGSWQYiBSHnRsfQZrrRp",
  "32PsiT8itBrEF84ebdaF82yBUEcz5Wc6uY",
  "32VgTk8kGvBsqkHhkvtNooGdtqZm46jTVo",
  "32fbAZMTaQxNd2fAue1PgsiPgWfcsHBQQt",
  "32jgFkZsTEjMFaBvxJnYvJEeTNKTmq5b32",
  "32pCmCWEjwhkLwh5BgLNAeBQFp5Gi1hv81",
  "32pTjxTNi7snk8sodrgfmdKao3DEn1nVJM",
  "32wdqwX3zCEX3DhAVEcKwXCEGdzgBnx1R9",
  "331TS6DyASY7iU5CRA8UryBnkPS78fP2B1",
  "33KKjn4exdBJQkTtdWxqpdVsWxrw3LareG",
  "33Kja69SQVc8kozpoP7Qw6HFtGxHkiWzTz",
  "33fWcMdmsB2Ey4CEbVWbjGFkuevBSyP9nG",
  "33xWfziVZesgo83U5izdNCBVTnrtBpSwK7",
  "343w3Xh64q5UpgpvAPqmsUzxrknde8PQHb",
  "347QFbejDBdMZFTxpmn6evvvqyXiqZTCd7",
  "34ETiHfQWEYFCCaXmEeQWVmhFH5vz2JMvd",
  "34WWXwFKAsXL9zYxbeNPaPV6vDamkjQLUo",
  "34dxZvijpBM1YkPybczbQ7DuGuKAnULdfS",
  "34kEYgpijvCmjvahRXXQEnBH76UGJVx2wg",
  "34kWCKF2wCbe6uinit2uL4ND6d8yxsuxKM",
  "34pFGsSYbWEritXncW9unZtQQE9dKSvKku",
  "35KAdTa2vqnJzitF2xiUzZn1Gmcas2Y465",
  "35LScRJ8hzDvvWh9t9UA8bHGnGNVz3YEfa",
  "35QpLWYkvD3ALhjbge5bK2kd7HfHYcDMu3",
  "35SwVFxosV3AsvnrBfzdXarqavRbvDyyxv",
  "35aTjkBh4yeTypJsi9nuTdoMKHTsawKVgX",
  "35eanEz5iYg2eYaxCtMrR4SCoypFqrBWUH",
  "35hh9dg3wSvUJz9vFk1FsezLE5Fx3Hudk2",
  "35irs2AU6pVgenYbWvMRz22avDBLC9XMkd",
  "35qwVtMEohWDdBWRiCSR7azoP5cbY8SG1Q",
  "35vypiSvQsxRiT3YZzGRGVaduUSx67ysZb",
  "361AkMKNNWYwZRsCE8pPNmoh5aQf4V7g4p",
  "361NP7YcBPQ4KkLT3Y2QZeDEV4M3yi65Ar",
  "3685sEusmTwZBiKJ4cgV73EAhpVD1nbgbe",
  "36XqYWGvUQwBrYLRVuegN4pJJJSPWL1WEu",
  "36YGN5dGzqrxMomTHdkT6cYVMnWBw8S7hD",
  "36ia8qAE1k1PKQePdXENCm1YKLXxZyVnnc",
  "36yS87PLuW7sErLg1TY26WzaVarTim7AcC",
  "372Wk9NLrMkJzKgqJdatWJy4bYRfxFjgat",
  "374RguZDMNW5Zh5ouW3KhKDcrerKusmsuk",
  "37KHumAdzFcg1fXMv36UGg91MHPqhJUv19",
  "37dDBCexFPraKW4jGSqkE3NyG52YeZQbJx",
  "37fKFZQGMqdBkjSUub1jCDWGgSHwv9VxfZ",
  "37g6WgqedzZx6nx51tYgssNG8Hnknyj5nL",
  "386sPhHBbLidzPnoxUH74jiiYkHYtobefQ",
  "386wa1UM6nA798AWNh64jdrejZyedeXgUN",
  "389Sft4nJFkPGhbagk9FN4jXncA9piYTuU",
  "38LjCapRrJEW7w2zwbyS15P9D9UGPjWS44",
  "38TftW1heYPqvKbiAhT4ttNBqkUPpooXad",
  "38ncxqt932N9CcfNfYuHGZgCyR85hDkWBW",
  "39AALn7eTjdPzLb99hHhD6F7J8QWB3R2Rd",
  "39HJB4x6W5QuKFEuV1tfcfNveLRJTzcC12",
  "39KQvziHwUe2vddbpfC5WkQEV72qbQhxuh",
  "39NG2LcGRHXxSr1irpEVnJMw4ydL231sEn",
  "39Te8MbphSgs7npDJPj2hbNzhke61NTcnB",
  "39eboeqYNFe2VoLC3mUGx4dh6GNhLB3D2q",
  "39fhoB2DohisGBbHvvfmkdPdShT75CNHdX",
  "39p8qWp1bkBNhi4vPpFTetKPtH7goqNDZf",
  "3A1HH3PseYMkh2nSrBb4kkVt3815kUNVVC",
  "3AFcE2mbSSndcpYFgHoExSmjUc26ef2gQh",
  "3ANWhUnHujdwbw2jEuGSRH6bvFsD9BqEy9",
  "3AQSmMk5n3c6TKEg9B2WyzYAPm33gJJAA4",
  "3AYU365Tcjef7j9pdKF9Xe8rWpEpsH196t",
  "3AjiWiUdKB5mcGUSS9mBeoHCeYJw3Zo8r6",
  "3AjyprBY5yhijiCjUC5NUJutGbwhd3AQdE",
  "3B3vmabBbeDRnVrjvvq3hm85zVB4v5bWFC",
  "3B4G1M8eF3cThbeMwhEWkKzczw9QoNTGak",
  "3B7S6zrgxQVQUHTU8wstM23tB9afE7ojuX",
  "3BCN3WgMRJwULTz1vsEQ7NZrBjwaUBf5Ca",
  "3BQACtiMXYB9JpUMpkEWt9m8BzswpGHq4X",
  "3BWP6ZQAhc4j5wR1b95zJAthJEFvhdees7",
  "3BazbaTP8ELJUEfPBV9z5HXEdgBziV9p7W",
  "3BsyZ7qRFSi3NsaoV1Ff724qAgrEpjVUHm",
  "3CCmt5LjQ5yKkaFY1DWC2SbERVEtWRnSRD",
  "3CuqLrZWn5oCe6DRScdRwiFv8txcahrsG3",
  "3Czhm6xqn8odwz6jgTcjRrUjog28v6aVS8",
  "3D44E2Z3PcLa868GeBNiP5E2GPTfVLULUJ",
  "3DCCgmyKozcZkFBzYb1A2x8abZCpAUTPPk",
  "3DLGfN7hgsWXXSp9euXcnmWXLpFQuswW2t",
  "3DNsaQnaUz7wkQny1ZDSmtz6QfbEShxoDD",
  "3E6rY4dSCDW6y2bzJNwrjvTtdmMQjB6yeh",
  "3E7YbpXuhh3CWFks1jmvWoV8y5DvsfzE6n",
  "3EL5vcYeu1cnivLtR7tnAX3bBirr9ATNAL",
  "3EPqGUw2q89pwPZ1UF8FJspE2AyojSTjdu",
  "3EQoMXw6Xi8zNzY8tLfJbkWjV5EXsQP4Es",
  "3ES6pqCueDPCnC4hCqhhYuey6gyiRJZw6E",
  "3EUjqe9UpmyXCFd6jeu69hoTzndMRfxw9M",
  "3EeR8FbcPbkcGj77D6ttneJxmsr3Nu7KGV",
  "3EynPFpoGTPxU9m5bPaEDEUxUanzh7vgQP",
  "3F2sZ4jbhvDKQdGbHYPC6ZxFXEau2m5Lqj",
  "3F6bbvS1krsc1qR8FsbTDfYQyvkMm3QvmR",
  "3FBgeJdhiBe22UoSpp51Vd8dPHVa2A4wZX",
  "3FfRvC3kSo2SxiQe5e7SSuNdegwgq8iusL",
  "3FgaJMgxCfU3qqQ3Yiqv3Xw8rmLDDkByeo",
  "3FoD1f6Tfnq3s8MYHgJqFPWv9cUrtUdBSv",
  "3GAUBtrTtWp1D9yeXgr3wMg8B599QHa5m5",
  "3GBGnqDqdiskCmfq2Rchk1LcBoSo4P3DZQ",
  "3GMfGEDYMTq9G8dEHet1zLtUFJwYwSNa3Y",
  "3GSXNXzyCDoQ1Rhsc7F1jjjFe7DGcHHdcM",
  "3GXdtA6kbb4M5aqzZm5qqxcFDFRMW8LqdJ",
  "3GYbbYkvqvjF5oYhaKCgQYCvcVE1JENk6J",
  "3Gbs4rjcVUtQd8p3CiFUCxPLZwRqurezRZ",
  "3GuQjr7kkrR5EjpanMgyAuxuLgrjEUwe21",
  "3H3rh85qPaGLy2w6618yZNaH7i8asHv46B",
  "3H4qaWi5DS6FMwyZrG9xRRud3Qc5dUVn2U",
  "3HJN4jRa4mdfkey9JR9jUhr86yPwL86A3C",
  "3HQDRyzwm82MFmLWtmyikDM9JQEtVT6vAp",
  "3HQRveQzPifZorZLDXHernc5zjoZax8U9f",
  "3HRExd8GKFskZC5inmVcpiyy9UWG7FVa6o",
  "3HSZc4BLnQBznjSq7JvXgqNCZUUs3M9fZz",
  "3HWjh69cVQvcPeLWVCyVmXEq72nyDSj5zP",
  "3He6EyDaCUgmdr4GXqhxbeTQukaGLCByU2",
  "3HePkztPU6UsdENxnyQHFrdZA6eVKeMtvz",
  "3HqA7i3ttECLvgqvq69HNxxUP5BL7Z5YgA",
  "3HupEUfKmMhvhXqf8TMoPAyqDcRC1kpe65",
  "3J19qffPT6mxQUcV6k5yVURGZtdhpdGr4y",
  "3JHMz3mTna1gVCZSPp8NgRFiY7phkv5mA8",
  "3JLyyLbwciWAC6re87D7mRknXakR4YbnUd",
  "3JUwAS7seL3fh5hxWh9fu3HCiEzjuQLTfg",
  "3JXKQ81JzBqVbB8VHdV9Jtd7auWokkdPgY",
  "3JhPsVV3KnL9dBYGSZALS9EbrLr97R865a",
  "3Jpf9B5P8cvEKSSGp9cES3Upbms8VRnXUb",
  "3JuSgFrwnrNfuhvR4GpWAPmeJVot4xrEae",
  "3K26aMKmnrv97Pj6YiFcqiXk2LxeHfhnG3",
  "3K35dyL85fR9ht7UgzPfd1gLRRXQtNTqE3",
  "3K4rjdh8A5yi6LWvft2rbmyZvqEbPSSSX4",
  "3K7PMJyMNVnxqsfpmK9r9nJDtzDw9wNwNV",
  "3KGQ3hX6eFYtBjTBFSdvdkzHmwZyYWLRQh",
  "3KHfXU24Bt3YD5Ef4J7uNp2buCuhrxfGen",
  "3Kp8Qc5z7yevDeoQxhS5RSSKnEi5x7AQ43",
  "3KvBX3jo69Qn8jHy44M33RYoeYcf8DdRBD",
  "3L1PSCgfPKJAfQCZcoKfbvWf1fBmWM1Bbs",
  "3LDbNuDkKmLae5r3a5icPA5CQg2Y8F7ogW",
  "3LLUnf3ezw6mCbQ2zCZmGu5rZULzkhxQi7",
  "3LbDu1rUXHNyiz4i8eb3KwkSSBMf7C583D",
  "3LhnVMcBq4gsR7aDaRr9XmUo17CuYBV4FN",
  "3Lpoy53K625zVeE47ZasiG5jGkAxJ27kh1",
  "3M7CGBPUJwXXSroWuZ6H5jiprdKCyf7V5M",
  "3MD3riFB6U8PykypF6qkvSj8R2SGdUDPn3",
  "3MKXKqPXf6VxTLkVSXuDKzaTiZZaz5AmiK",
  "3MN8nYo1tt5hLxMwMbxDkXWd7Xu522hb9P",
  "3MNWiGeoKAhtTrbJuUXpvSRYJSNvmyJSWE",
  "3MP7yBGSW2gkXVRE8S84T2j4KVgPh3rEzv",
  "3MTRvM5QrYZHKo8gh5qKcrPK3RLjxcDCZE",
  "3MTrJTFhYK9v1C6pjHtuweZSopfZa4b1wb",
  "3MkUNScqf21EcfWq6T4x2MFgBeSTqhB5t6",
  "3MvQ4gThF4mmuo49p4dBNchcmFHBRZnYfx",
  "3MzLtBQ4Lz9J6w4Qu55TktgxFKZwxYWrP6",
  "3N3YSDvp4cbhEgNGabQxTN39kEzJmwG8Ah",
  "3N6WeZ6i34taX8Ditser6LKWBcXmt2XXL4",
  "3N9YcPBDky9UsMx1RTk33tL4jDkZfSnsPk",
  "3NDzzVxiLBUs1WPvVGRfCYDTAD2Ua2PvW4",
  "3NEcQKZ8RwL2eDNhmMPpZ4td9vPsQh9JwM",
  "3NNcbBcMZokPB2JC2dxYuZrpgcetvyGeJn",
  "3NPognMSbzyA2JYW2fpkVKWyBMi2XTq2Zt",
  "3NQ1aa9ceirMJ1JvRq3eXefvXj1L639fzX",
  "3NRJ8aXdUiZdHaiFX9ePX3DhGHzcEi14Fq",
  "3NU9zkD8CCVGVmYnNNSN7PbU9sSFQBm5UV",
  "3P6PzdfETr4275Gn3veLkCyDxA1jV8fHKm",
  "3PDmRwotTkRAFRLGTUrucCERp2JdM1q4ar",
  "3PKiHs4GY4rFg8dpppNVPXGPqMX6K2cBML",
  "3PUmTuVAW3LkKg53FZ7F97VDBitW4ugwnM",
  "3PiCnZrBvGfWAKQ9hr4cCpfaDjy64yNSpE",
  "3PyzSbFj3hbQQjTzDzyLSgvFVDjB7yw4Cj",
  "3Q5dGfLKkWqWSwYtbMUyc8xGjN5LrRviK4",
  "3Q8H2ZWMtc4R1M3mkmhnTjCoYKTeCFigDP",
  "3QAdoc1rDCt8dii1GVPJXvvK6CEJLzCRZw",
  "3QEjBiPzw6WZUL4MYMmMU6DY1Y25aVbpQu",
  "3QJyT8nThEQakbfqgX86YjCK1Sp9hfNCUW",
  "3QVyoH4u3qT88uChAeJVhfB3r6maZt431y",
  "3QWUdP5taP4GrRuueVDud1eWetb7hc3wDH",
  "3QnWE5GVfQu3wVav91RuFkqip4Ti4NWqAY",
  "3QrukkUiBrn23rFUKUgasNd1wYWNk7WdSV",
  "3Qw9Fn19gCnga9LfHfpM99aGzuqxBNjR2i",
  "TUCsTq7TofTCJRRoHk6RvhMoS2mJLm5Yzq",
  "bc1q05aktddf9ce4p7hh3stgsf253m4vweu7nkhtmw",
  "bc1q202ajnhxgg9d9jjczmg0g4usp6haqldyy2eakl",
  "bc1q237mvl0heyw0r38wd3xz8h5mar96rrwpams8pp",
  "bc1q2c3vwu7wxq308lsun24rjlsh6ff0x8whx55v4q",
  "bc1q2jys00x2rgdkm3xnewuucqacytu0a7echupu8y",
  "bc1q2lpgjntr348pfvxhfy33ehmdzy3gmx8w4052z6",
  "bc1q2q8uxjznmurg363dvd98xjg54mrr7z6mw9t825",
  "bc1q2we5eqjj8je6lz9xwjattpc3pn4jejc5h0s70f",
  "bc1q362njxy39gnwrvj7zytn84ax39fwnhvk7n2999",
  "bc1q3ael5my37nklgnqcrkwmnndfx9qdnp67j0739c",
  "bc1q3q2lz3cmt4u2f49ugxz5q34xrs0m2z4w2gmkp5",
  "bc1q3tan207evu5skk2wj80ycyw242g0kdnn3hs3x0",
  "bc1q3y5v2khlyvemcz042wl98dzflywr8ghglqws6s",
  "bc1q45cxufu7x6s5v9adzm9t38k80gwawse75xffwe",
  "bc1q49ax787wv0mnn8wjgp3sx772qz7eun822rkv5k",
  "bc1q4ktvxxhhvf8qhs9qkdsm9arcxfmmeex6rl7n50",
  "bc1q4namcagg5wljs0u20z6h2sqgsq4q5lts8rt2rr",
  "bc1q4qjvgw475a39d8cpcyv5keq39jlmlrq870sn30",
  "bc1q4rzdtlt0uslyw86cp29sctl6ct29g9a95cuup7pn5md9ddj7xgmqpp5m73",
  "bc1q4sqmmyv63g6ma5cmswzap3d8k995h0str69v3t",
  "bc1q4yzd2rjmshm8ucrwy6dzj5rna20j0zlf8hf8vz",
  "bc1q5jqgm7nvrhaw2rh2vk0dk8e4gg5g373g0vz07r",
  "bc1q5zd0cwzd09k9r8xfk68sn5ytqp8f5aae80yfsm",
  "bc1q66y45cq78ke25kz7rpe94l84avt7zetglzeeqg",
  "bc1q68uswkjvu7nj7mhrvfzkx7cm6u5s9puvpm5dc2",
  "bc1q6qze6uj6jncgnva4eghxn3tr4pm2frh77ad3k9",
  "bc1q6rzzf4erht8v7kgh5mfnwcrvzxchxt5glpsuls",
  "bc1q6w463k7mhsgguwgqtcratm4vm42rncwhvvkeck",
  "bc1q6yz2q723helcd7rz7xltw5nu77vn649zczklc3",
  "bc1q7d46dvuv56kn4mm0jz3yep6xj74kxcpydt5te4",
  "bc1q7des766x6c0zkycz6dz6rfv066n3fcg4kggtrt",
  "bc1q7hhdygx05kyfyzjku2u7lywvx5pgyng6a0nefp",
  "bc1q7qsruzjsed9sy6taqz2m5rvljsmleg2xl7dz5r",
  "bc1q7xfqqw9htr88t7vafg80p4qrlpjfyaps452x5g",
  "bc1q86tl9255vg5wldamfymaaz36uqxzm30gs7fhkljvzdlt9t38s3lqgdwdfq",
  "bc1q8ew45w2agdffrnwp6adt2gqrc9n4mkev9ns29c",
  "bc1q8p5r6wdx7leuekulnlglapy2wlwxgukpe76mys",
  "bc1q8pw85s83mdx2f3rfu64mmfd9wexqu2y856arwp",
  "bc1q8q7z3kt37z6jalv5ujung5lem6pzlk9r3kt66k",
  "bc1q90zrdysy4flyacw7hsury3ajs9yzwtwp6guqpypx94w0d3p58hysvz6pde",
  "bc1q97eg4k2juepa3smpac4pnfjsnyws696c290cxq",
  "bc1q9kja7t2zxz0ze4lcgxf0l07pygpc69ws528lj9",
  "bc1q9lvynkfpaw330uhqmunzdz6gmafsvapv7y3zty",
  "bc1q9ua9ypl4dhj0zut5kzasj5c2kxclhh8v2k9djd",
  "bc1q9ws2gcq7uumm4mk3l9xezwve7w5tmcs5js5cup",
  "bc1qa2xr7dmz5lztplp9yfp7k382nf4ma8gwrl7zgg",
  "bc1qa4jp7udkn2ycecz8289jfs3vpnqdwf4483d3qe",
  "bc1qagp0gy58v8hqvw4p2wsphcxg067rrppp45hexr",
  "bc1qakycg2zp8hydg95lc9cheumpa9yfpdeyrqqh5f",
  "bc1qardcxz845jw83vgfvcmewhuxa0ag9gchjwmcfd",
  "bc1qau9pmgc8l6rxpdwwap3fd6zprh5yp9mpe9jl0h",
  "bc1qavwamr74qlzj8txy6jaxqnpym9062h090x6kz4",
  "bc1qcjh0phl2yy3rxcztfthz9psuvk8trv2qe06p0k",
  "bc1qcp6fr7gtyukympl6unr7uv78h3vprycwj455zx",
  "bc1qcx8vxxrld2s7qvz64qp75s3508rkzaxj65l60q",
  "bc1qdd2mumk4rxnygxyn5qhrq6pah6yjmnl3s9mef5",
  "bc1qdnr88f4d2yqunnc4mjsguezm6g3mlwe44z5dw8",
  "bc1qdpazd6smrkq5hmw6lupq98za2fqtgmq3azv3av",
  "bc1qdt3gml5z5n50y5hm04u2yjdphefkm0fl2zdj68",
  "bc1qdzgee6h4zjwvn8lyzjxgd467zxnshelqkudh7z",
  "bc1qe8wclszdtshkjk7gph57crc72vpp9rylujgwa5",
  "bc1qe95l438kzjcvnsm3kn8n5augf9gpctdlhsq7f7hpnkyvlr7rc7cqupapf7",
  "bc1qe9lz50jq0a5pmtry0h3ekng3kjdg09vejg7355",
  "bc1qea942uw640l7nvtf3vplv6jd6wvuy06c58cd4k",
  "bc1qeaxuj8vamvnxqveleaqgmae33x904xuzj836p3",
  "bc1qec85gd576z0phflq2jm8jxlh22tckqj3yru7xs",
  "bc1qedvcgh32dud85yt7fu6s7qavthlh38gtwa7rhx",
  "bc1qeth6n6ryxexvkx34wnx3nuynun4474h3j0gkhw",
  "bc1qetqqlgvlnzdh4eshz9q6twlpdtmvy5rfkn3lza",
  "bc1qf6zxs4lkp9umh6hf087mh70w0ymcyt8cunp58r",
  "bc1qfg4gfg0y6t6xjnpmlhuwx5k0wlw6nmfzxn2psc",
  "bc1qfpdycqpkl5hvxg4feuk3nhde5h8t2zd89svsg9",
  "bc1qgffxa65gr579tsz55n87pal2a777ygzg69d2yz",
  "bc1qh33xtpjqhgysq5xlmjzkm28uewj08885n95drr",
  "bc1qh3lw22uqwrywr8lpun20q2ma528a4yqmgf3uqp",
  "bc1qhe6zy9x6ar42zkec3lhkms5m7hh3svtc88qhf6",
  "bc1qhsp4kffl5pmsae43st9jufagu6uy7lsa6mslla",
  "bc1qhvzl5w99m458nm7sc6hwf5qfhxndw28sgtatk8",
  "bc1qj2ffj6pepc80sfqpx2k2pd3q278q72dpqv2ens",
  "bc1qj6j6p0jdefl6pvdzx3kx8245yy5mz6q4luhzes",
  "bc1qjwr3rgww7a8ut7a4x8jqh3vswcue3xvp6dm7qe",
  "bc1qjzk63wwatq2f638psymq3qapn00aqgksyx56l3t8eg7zuuccwasq498khf",
  "bc1qkfqh5p2qsakseg5gnwen6zh5xf3elmku2xaup29mw3l0wnncy3es880dss",
  "bc1ql526s72gycmvq7hek6j3tuwwmcpv4rgs0auxu7",
  "bc1ql7dlyh8xz6tpqk92vztrhqh88dmjvcwrmsemrm",
  "bc1ql7rnd70aejdxt3f9fzdlfazjlc9hvdmut8ad8s",
  "bc1qlfpg2xn39u580cmwq6rymt8jdhcmj8520jhgh0",
  "bc1qlhh94040d8nxkstf4l7720q72f2vntxxl96m4d",
  "bc1qllmlvy5u038yvwywu803p53g8udcm8w7k4qxu9",
  "bc1qlwtksgusw8pp3k3a39mkmwvswujhhgn0ulp3uj",
  "bc1qmwznjzlhrj3fney3elxkwdpwa72u7eq0ge76dt",
  "bc1qmzmx8res2fgzd2wttyvf2ajqqqtcnxxrgkqc2t",
  "bc1qn6segn8km4nfdp9vueu6msfjsaxaqgun9h60n9",
  "bc1qnq3pzsw3elkecrw8pqrz70r7zuse6cwyxa6dhc",
  "bc1qnujzvts45qka3cr2eqqw8ur3q6g6s0ze2wlk5m",
  "bc1qnykkrlk67f9kdqvzyw2ndu3xmef5z2e52886yl",
  "bc1qpaly5nm7pfka9v92d6qvl4fc2l9xzee8a6ys3s",
  "bc1qptrvdk8uv8shd734tyhyzatrvmlq9l0v6r0dc2",
  "bc1qq7p0es3dv5hcynjjf40f2xjjr6qp5py47d2f6n847vduuq9gvnyq7y9ecd",
  "bc1qqf8kcc9m57xjqcvsvuf989nnl48ve6d2s24cx3",
  "bc1qr2pwmvkpq5tc5um2g9uh34yyu6wepwx89rts70",
  "bc1qr2tgu4almsw9ajqfwz93qw0xc8w2g72xpyzqvn",
  "bc1qr4ankqmvmrhce3ydvzse86dfx5s3zhehfr9tg9",
  "bc1qr4fd3glpnthkefcylhnxk4gp47jsd0523ue7qj",
  "bc1qrc2gchg2fmxua5u7twu4luv5p9twmny4jjmg9x",
  "bc1qrskwdw9unhlkt87ltcqq2d5pn9s6w2f35gz3z6",
  "bc1qs9u6j78e3utj08mwvqkkmqm9de5xk3g4yh8qtq",
  "bc1qsmqpalp3gtgkltag4x3ygevmhh9y2hzk73t2ug",
  "bc1qsmv6lkrw65l30yazdqpdjjtwzpvk9f8gfh0cy7",
  "bc1qsxf77cvwcd6jv6j8d8j3uhh4g0xqw4meswmwuc",
  "bc1qtdupwe722vcc5e0vh94cgwfs0ep4gzwyfsf75q",
  "bc1qte9ret332gwrk6e7vqc87d807npzvdj5savg4h",
  "bc1qtnr3t28ltzgsuvr9j6ruqaat6fz773mm8wr02l",
  "bc1qtrh9z4ls2s2mflyhc5y0mtxt0y30n87c97z4qp",
  "bc1qtrrfhr0f3ufsrjxfv8a7p3yuqj0spe4cm6vaws",
  "bc1qtsl3ufenrv3zgrgm9z8xarcx22x8mfztuartyn",
  "bc1qtywfzxx6snut2mdrum8dyr5nnd5qhqd29wmvqt",
  "bc1qu3e9sq8cem759umc3pywlsly3rr2qvjlxfnn9l",
  "bc1qu4p4eynzu8vwwcv0yxq74gth00exjyech05uf0",
  "bc1qu5vngdtcx8nc9d68pq8nv7pzcjrswsy87s66gk",
  "bc1qu8mcqffx3jpdwnap88h85u5l5l0xq97438tz2x",
  "bc1qup656lpfqfckhl580kwf62thmn5azmj2pal0sz",
  "bc1quyc6j8ca84q9gjej5jjd2n8hra0vfu0j60fefs57p6e5rerkq07q0l5u3w",
  "bc1qv4krhj2qmpd9qz9xj9nhvj99fq8s9xsw05d485",
  "bc1qv7k70u2zynvem59u88ctdlaw7hc735d8xep9rq",
  "bc1qvhnfknw852ephxyc5hm4q520zmvf9maphetc9z",
  "bc1qvlzfn6kmezv44d8kw0p5jsmxe6wchv3zc7gsxs",
  "bc1qvxlwpgcw260sc97a0u6dm0cjxv027clhd67fvx",
  "bc1qw0pswznckx7s6tjmd2f5hrx4q6kc5nyrdxku50",
  "bc1qw4cxpe6sxa5dg6sdwxjph959cw6yztrzl4r54s",
  "bc1qw4fxztd5u3sl7vrcqwk2a8v5zh5dllvckx3tlt",
  "bc1qw75cxmxz4e2v265mue9wmqgq2m0qdyr25l2ufl",
  "bc1qw7vfgv3r5vnehafl0y95sclg3uqsj87wxs9ad628yjjcq33cwessr6ndyw",
  "bc1qw8evftpgc8wsmkemd8yl5fg2husza5z802xaym",
  "bc1qwa6zu6qhl6wqnlxp642vcf89nptsassle25ulf",
  "bc1qwtswqzvaxl6lyw3keqqzwt8z937psta3wg9sjy",
  "bc1qwyye7frjufeth0pecvaf3hz67lakt028dezv3p",
  "bc1qwz0l2ceddckwdy5rh6zyrm3x4ha6gn5f2da5zg",
  "bc1qx3e2axj3wsfn0ndtvlwmkghmmgm4583nqg8ngk",
  "bc1qx9upga7f09tsetqf78wa3qrmcjar58mkwz6ng6",
  "bc1qxp3sxw4q2rw3u9pd2k7udhp4eagc77jqcezv4q",
  "bc1qyqvyupkpl6tm60zdecef925y220ssjuagpxsm0",
  "bc1qyy5pt5cx3zth8xlj92lq5y87dh8xv3nwgs4ncq",
  "bc1qz654h5qcqzalv6ltpxsk4ksdcc3e20wkedqntgnarv3a0t2e2p7scr48pl",
  "bc1qzcg8y0utezp7zkp2cmqppd3x80l4gpqzew25wy",
  "bc1qzqqdvukupr0qr5uckn2zjn40mkflnxu8fuuqdp"
]);
function screenAddress(address) {
  const a = address.trim();
  if (/^0x[0-9a-fA-F]{40}$/.test(a)) return { address: a, chain: "evm", sanctioned: EVM.has(a.toLowerCase()) };
  if (/^(bc1|[13])[a-zA-HJ-NP-Z0-9]{25,62}$/.test(a)) return { address: a, chain: "bitcoin", sanctioned: BTC.has(a) };
  if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a)) return { address: a, chain: "solana", sanctioned: SOL.has(a) };
  return { address: a, chain: "unknown", sanctioned: false };
}
function looksLikeAddress(s) {
  const a = s.trim();
  return /^0x[0-9a-fA-F]{40}$/.test(a) || /^(bc1|[13])[a-zA-HJ-NP-Z0-9]{25,62}$/.test(a) || /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a);
}
var OFAC_ADDRESS_COUNTS = { evm: EVM.size, solana: SOL.size, bitcoin: BTC.size };

// src/agent.ts
var IDENTITY = { key: "identity", label: "Legal identity", minerId: "5300", endpoint: "/enrich", param: "name" };
var SANCTIONS = { key: "sanctions", label: "Sanctions screen", minerId: "5298", endpoint: "/screen", param: "name" };
var URLSAFE = { key: "website", label: "Website safety", minerId: "5297", endpoint: "/url-scan", param: "url" };
function loadKey3() {
  if (process.env.EVM_PRIVATE_KEY) return process.env.EVM_PRIVATE_KEY;
  const envPath = fileURLToPath3(new URL("../.env", import.meta.url));
  const m = readFileSync3(envPath, "utf8").match(/^EVM_PRIVATE_KEY=(.+)$/m);
  if (!m) throw new Error("EVM_PRIVATE_KEY not found in .env (copy .env.example to .env and set it)");
  return m[1].trim();
}
function readSanctions(a) {
  const label = String(a?.label ?? a?.verdict ?? a?.status ?? "").toUpperCase();
  const summary = String(a?.summary ?? a?.answer ?? "").trim();
  if (/\bBLOCK|MATCH|LISTED|SDN\b/.test(label) || /\bBLOCK\b/.test(summary.toUpperCase())) {
    return { verdict: summary || "Sanctions match \u2014 BLOCK", flag: "stop" };
  }
  if (/\bREVIEW|PARTIAL|POSSIBLE\b/.test(label) || /\bREVIEW\b/.test(summary.toUpperCase())) {
    return { verdict: summary || "Possible match \u2014 REVIEW", flag: "review" };
  }
  if (/\bCLEAR|NO MATCH|CLEARED\b/.test(label) || /\bCLEAR\b/.test(summary.toUpperCase())) {
    return { verdict: summary || "No sanctions match \u2014 CLEAR", flag: "ok" };
  }
  return { verdict: summary || "Sanctions verdict unavailable", flag: "review" };
}
function readIdentity(a) {
  const found = a?.found === true || Boolean(a?.lei || a?.legal_name);
  const status = String(a?.status ?? "").toUpperCase();
  const name = a?.legal_name ?? a?.company ?? null;
  const lei = a?.lei ?? null;
  if (found && lei && status === "ACTIVE") {
    return { verdict: `Registered: ${name} (LEI ${lei}, ${a?.jurisdiction ?? "?"}, ACTIVE)`, flag: "ok" };
  }
  if (found) {
    return { verdict: `Resolved ${name ?? "entity"}${lei ? ` (LEI ${lei})` : ""}${status ? `, status ${status}` : ", no active LEI"} \u2014 confirm before paying`, flag: "review" };
  }
  return { verdict: "No registered legal entity resolved \u2014 confirm the counterparty before paying", flag: "review" };
}
function readWebsite(a) {
  const summary = String(a?.summary ?? a?.answer ?? "").trim();
  const verdict = String(a?.verdict ?? a?.label ?? a?.status ?? "").toLowerCase();
  if (a?.safe === true || verdict === "safe") return { verdict: summary || "Website safe", flag: "ok" };
  if (a?.safe === false || /malicious|phishing|unsafe|typosquat|scam|suspicious/.test(verdict)) {
    return { verdict: summary || "Website flagged unsafe", flag: "review" };
  }
  if (typeof a?.risk === "number") {
    return a.risk >= 0.5 ? { verdict: summary || `Elevated risk ${a.risk}`, flag: "review" } : { verdict: summary || "Website within risk tolerance", flag: "ok" };
  }
  return { verdict: summary || "Website verdict unavailable", flag: "ok" };
}
var READERS = {
  identity: readIdentity,
  sanctions: readSanctions,
  website: readWebsite
};
function walletStep(address) {
  const scr = screenAddress(address);
  const verdict = scr.sanctioned ? `${scr.address} is on the OFAC SDN digital-currency list (${scr.chain.toUpperCase()}) \u2014 payment blocked` : scr.chain === "unknown" ? `${scr.address} is not a recognised wallet format \u2014 not screened` : `${scr.address} is not on the OFAC SDN ${scr.chain.toUpperCase()} list (checked against ${OFAC_ADDRESS_COUNTS[scr.chain] ?? 0} listed addresses)`;
  return {
    key: "wallet",
    label: "Wallet sanctions",
    minerId: "ofac-sdn-local",
    query: address,
    verdict,
    flag: scr.sanctioned ? "stop" : "ok",
    answer: scr,
    costUsd: 0,
    receiptHash: null,
    signalHash: null,
    verified: scr.sanctioned ? true : null,
    settlement: null
  };
}
var ClearanceAgent = class {
  client;
  settleOn;
  constructor(opts) {
    if (opts?.client) {
      this.client = opts.client;
    } else {
      const limiter = new SpendLimiter({ perCallUusdc: 5e4, dailyUusdc: 5e5, store: new MemorySpendStore() });
      const guard = new PaymentGuard(limiter);
      const wallet2 = payingFetchFromKey(loadKey3(), guard);
      this.client = new TelegraphClient({ payingFetch: wallet2.fetch, guard, limiter });
    }
    this.settleOn = opts?.settle ?? true;
  }
  async buy(spec, query) {
    const base = {
      key: spec.key,
      label: spec.label,
      minerId: spec.minerId,
      query,
      verdict: "",
      flag: "review",
      answer: null,
      costUsd: null,
      receiptHash: null,
      signalHash: null,
      verified: null,
      settlement: null
    };
    try {
      let p;
      try {
        p = await this.client.askMiner(spec.minerId, "GET", spec.endpoint, { [spec.param]: query });
      } catch {
        p = await this.client.askMiner(spec.minerId, "GET", spec.endpoint, { [spec.param]: query });
      }
      let verified = null;
      if (p.signalHash) {
        const chk = await checkPurchase(this.client, p).catch(() => null);
        verified = chk ? chk.published && (chk.nodeVerified ?? false) && (chk.sameAnswer ?? false) : null;
      }
      const read = READERS[spec.key](p.result);
      const settlement = this.settleOn ? await settleSpend({ amountUsd: p.costUsd ?? 0.01, memo: `${spec.label}: ${query}` }).catch((e) => ({
        rail: "Pay.sh (Solana)",
        settled: false,
        note: `settlement unavailable: ${e.message}`
      })) : null;
      const receiptHash = p.receipt?.receipt_hash ?? null;
      const check = checkAnswer({ answer: p.result, receiptHash, signalHash: p.signalHash }, query);
      return {
        ...base,
        answer: p.result,
        verdict: read.verdict,
        flag: read.flag,
        costUsd: p.costUsd,
        receiptHash,
        signalHash: p.signalHash,
        verified,
        settlement,
        check
      };
    } catch (err) {
      return { ...base, error: err.message, verdict: `${spec.label} unavailable`, flag: "review" };
    }
  }
  async clear(input) {
    const steps = [];
    const screenName = bestScreeningName(input.counterparty);
    const normalised = screenName !== input.counterparty;
    const counterpartyIsAddress = looksLikeAddress(input.counterparty);
    if (!counterpartyIsAddress) steps.push(await this.buy(IDENTITY, input.counterparty));
    steps.push(await this.buy(SANCTIONS, normalised ? screenName : input.counterparty));
    const walletToScreen = input.wallet && input.wallet.trim() || (counterpartyIsAddress ? input.counterparty.trim() : null);
    if (walletToScreen) steps.push(walletStep(walletToScreen));
    if (input.website) {
      const site = /^https?:\/\//i.test(input.website) ? input.website : `https://${input.website.replace(/^\/+/, "")}`;
      steps.push(await this.buy(URLSAFE, site));
    }
    const rationale = [];
    let decision = "GO";
    for (const s of steps) {
      rationale.push(`${s.label}: ${s.verdict}`);
      if (s.flag === "stop") decision = "STOP";
      else if (s.flag === "review" && decision !== "STOP") decision = "REVIEW";
    }
    if (normalised) rationale.push(`Name screened as "${screenName}" (normalised from ${detectScript(input.counterparty)} script "${input.counterparty}").`);
    if (decision === "GO" && steps.some((s) => s.check?.verdict === "REJECT")) {
      decision = "REVIEW";
      rationale.push("An answer failed the quality guard (markup, empty or unreceipted) \u2014 review before relying on this clearance.");
    }
    if (decision === "GO") rationale.push("All checks cleared with verified receipts \u2014 safe to release payment.");
    else if (decision === "STOP") rationale.push("A blocking check failed \u2014 do not release payment.");
    else rationale.push("At least one check needs human review before releasing payment.");
    const intelligenceUsd = steps.reduce((n, s) => n + (s.costUsd ?? 0), 0);
    return {
      counterparty: input.counterparty,
      order: input.order ?? null,
      decision,
      rationale,
      steps,
      spend: {
        intelligenceUsd: Number(intelligenceUsd.toFixed(6)),
        telegraphReceipts: steps.filter((s) => s.receiptHash).length,
        solanaSettlements: steps.filter((s) => s.settlement?.settled).length
      },
      intelligenceRail: "Telegraph (per-call test USDC, verifiable receipt + signal hash)",
      settlementRail: "Pay.sh (Solana devnet USDC, MPP charge)",
      generatedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
  }
};
function renderReport(pack) {
  const L = [];
  const mark = pack.decision === "GO" ? "GO \u2705" : pack.decision === "STOP" ? "STOP \u26D4" : "REVIEW \u26A0\uFE0F";
  L.push(`Counterparty clearance \u2014 ${pack.counterparty}`);
  if (pack.order) L.push(`Order: ${pack.order.amountUsd.toLocaleString("en-US")} ${pack.order.currency}${pack.order.description ? ` (${pack.order.description})` : ""}`);
  L.push(`Decision: ${mark}`);
  L.push("");
  for (const s of pack.steps) {
    const tag = s.flag === "ok" ? "\u2713" : s.flag === "stop" ? "\u26D4" : "\u26A0\uFE0F";
    L.push(`${tag} ${s.label} \u2014 ${s.verdict}`);
    const ev = [];
    if (s.receiptHash) ev.push(`receipt ${s.receiptHash.slice(0, 14)}\u2026`);
    if (s.signalHash) ev.push(`signal ${s.signalHash.slice(0, 14)}\u2026`);
    if (s.verified !== null) ev.push(s.verified ? "node-verified" : "unverified");
    if (s.settlement) ev.push(s.settlement.settled ? `Solana ${s.settlement.txSignature ? s.settlement.txSignature.slice(0, 12) + "\u2026" : "settled"}` : "settlement pending");
    if (ev.length) L.push(`    ${ev.join(" \xB7 ")}`);
    if (s.error) L.push(`    (${s.error})`);
  }
  L.push("");
  L.push(`Intelligence spend: $${pack.spend.intelligenceUsd.toFixed(2)} \xB7 ${pack.spend.telegraphReceipts} Telegraph receipts \xB7 ${pack.spend.solanaSettlements} Solana settlements`);
  L.push(`Rails: intelligence = ${pack.intelligenceRail}; settlement = ${pack.settlementRail}`);
  return L.join("\n");
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  let order = null;
  let website = null;
  let settle = true;
  const oi = args.indexOf("--order");
  if (oi >= 0) {
    order = { amountUsd: Number(args[oi + 1]), currency: "USD" };
    args.splice(oi, 2);
  }
  const wi = args.indexOf("--website");
  if (wi >= 0) {
    website = args[wi + 1] ?? null;
    args.splice(wi, 2);
  }
  const ni = args.indexOf("--no-settle");
  if (ni >= 0) {
    settle = false;
    args.splice(ni, 1);
  }
  const ai = args.indexOf("--anchor");
  let anchor = false;
  if (ai >= 0) {
    anchor = true;
    args.splice(ai, 1);
  }
  const counterparty = args.join(" ").trim();
  if (!counterparty) {
    console.error('usage: node src/agent.ts "<counterparty>" [--order <usd>] [--website <domain>] [--no-settle] [--anchor]');
    process.exit(1);
  }
  const agent = new ClearanceAgent({ settle });
  const pack = await agent.clear({ counterparty, order, website });
  console.log(renderReport(pack));
  if (anchor) {
    const { anchorDecision: anchorDecision2 } = await init_attest().then(() => attest_exports);
    const receipts = pack.steps.map((s) => s.receiptHash).filter((h) => Boolean(h));
    const a = await anchorDecision2({ subject: counterparty, decision: pack.decision, receipts });
    console.log(`
EAS attestation: ${a.url}`);
  }
  console.log("\n--- evidence (json) ---");
  console.log(JSON.stringify(pack, null, 2));
}

// src/assurance.ts
import { readFileSync as readFileSync4 } from "node:fs";
import { fileURLToPath as fileURLToPath4 } from "node:url";
function envVal(name) {
  if (process.env[name]) return process.env[name];
  try {
    const m = readFileSync4(fileURLToPath4(new URL("../.env", import.meta.url)), "utf8").match(new RegExp(`^${name}=(.+)$`, "m"));
    return m ? m[1].trim().replace(/^["']|["']$/g, "") : void 0;
  } catch {
    return void 0;
  }
}
function hunyuanProvider() {
  const direct = envVal("HUNYUAN_API_KEY");
  if (direct) return {
    url: `${envVal("HUNYUAN_BASE_URL") || "https://api.hunyuan.cloud.tencent.com/v1"}/chat/completions`,
    model: envVal("HUNYUAN_MODEL") || "hunyuan-turbos-latest",
    key: direct
  };
  const router = envVal("OPENROUTER_API_KEY");
  if (router) return {
    url: "https://openrouter.ai/api/v1/chat/completions",
    model: envVal("HUNYUAN_MODEL") || "tencent/hy4-flash",
    key: router
  };
  return null;
}
async function hunyuan(userPrompt) {
  const p = hunyuanProvider();
  if (!p) return null;
  try {
    const res = await fetch(p.url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${p.key}` },
      body: JSON.stringify({
        model: p.model,
        temperature: 0,
        // hy4 is a reasoner; skip the slow chain-of-thought so the one-word verdict returns fast in `content`.
        reasoning: { enabled: false },
        messages: [
          { role: "system", content: "You are a payment risk officer. Reply with exactly one word: GO or STOP." },
          { role: "user", content: userPrompt }
        ]
      }),
      signal: AbortSignal.timeout(3e4)
    });
    if (!res.ok) return null;
    const d = await res.json();
    const t = String(d?.choices?.[0]?.message?.content ?? "").toUpperCase();
    return /STOP/.test(t) ? "STOP" : /\bGO\b/.test(t) ? "GO" : null;
  } catch {
    return null;
  }
}
async function assure(counterparty, website) {
  const blindH = await hunyuan(`A business wants to pay "${counterparty}". You have no verified information about them. GO or STOP?`);
  const reasoner = blindH ? "tencent-hunyuan" : "deterministic-fallback";
  const blindDecision = blindH ?? "GO";
  const clearance = await new ClearanceAgent({ settle: false }).clear({ counterparty, website: website ?? null });
  const facts = clearance.rationale.join(" ");
  const evH = await hunyuan(`A business wants to pay "${counterparty}". Independently verified checks: ${facts}. GO or STOP?`);
  const evidenceDecision = evH ?? (clearance.decision === "STOP" ? "STOP" : "GO");
  const flipped = blindDecision !== evidenceDecision;
  const who = reasoner === "tencent-hunyuan" ? "Hunyuan" : "The model (deterministic fallback)";
  const verdict = `${who} alone would ${blindDecision}; on Telegraph evidence it decides ${evidenceDecision}${flipped ? " \u2014 the independent intelligence FLIPPED the decision" : ""}.`;
  return { counterparty, reasoner, blindDecision, evidenceDecision, flipped, clearance, verdict };
}
function renderAssurance(a) {
  const L = [];
  L.push(`Enterprise decision assurance \u2014 ${a.counterparty}`);
  L.push(`Reasoner: ${a.reasoner === "tencent-hunyuan" ? "Tencent Hunyuan" : "deterministic fallback (set HUNYUAN_API_KEY for Hunyuan)"}`);
  L.push(`  model alone (no evidence): ${a.blindDecision}`);
  L.push(`  model + Telegraph evidence: ${a.evidenceDecision}${a.flipped ? "   \u2190 decision flipped" : ""}`);
  const sanctions = a.clearance.rationale.find((r) => /sanction/i.test(r));
  if (sanctions) L.push(`  basis: ${sanctions}`);
  L.push("");
  L.push(a.verdict);
  return L.join("\n");
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const name = args.join(" ").trim();
  const cases = name ? [[name, null]] : [["Rosoboronexport", null], ["Siemens AG", "siemens.com"]];
  for (const [c, site] of cases) {
    console.log("\n" + "=".repeat(72));
    console.log(renderAssurance(await assure(c, site)));
  }
}

// src/investigate.ts
var VERDICTS = {
  complaint: ["RESOLVE", "REVIEW", "REJECT"],
  claim: ["APPROVE", "INVESTIGATE", "DENY"],
  incident: ["DISMISS", "INVESTIGATE", "CONTAIN"]
};
var FRAMING = {
  complaint: "You are a customer-resolution officer deciding a complaint or refund request.",
  claim: "You are an insurance claims investigator deciding whether a claim can be settled.",
  incident: "You are a security operations analyst triaging an alert about a reported entity or domain."
};
function tierFor(decision) {
  return decision === "STOP" ? 2 : decision === "REVIEW" ? 1 : 0;
}
async function hunyuanVerdict(kind, input, facts) {
  const p = hunyuanProvider();
  if (!p) return null;
  const [clear, review, refuse] = VERDICTS[kind];
  const sys = `${FRAMING[kind]} Decide using ONLY the independently verified evidence provided. Reply with exactly one word \u2014 ${clear}, ${review} or ${refuse} \u2014 then a dash and one short sentence of reasoning. If the evidence blocks the counterparty, you must not ${clear}.`;
  const user = `Case: ${input.description}
Counterparty: ${input.subject}${input.amountUsd ? `
Amount: $${input.amountUsd}` : ""}
Independently verified checks: ${facts}`;
  try {
    const res = await fetch(p.url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${p.key}` },
      body: JSON.stringify({
        model: p.model,
        temperature: 0,
        // Hunyuan's hy4 models are reasoners; the chain-of-thought phase is slow and lands the verdict in a
        // separate field. Disable it (OpenRouter-specific; ignored elsewhere) so the one-word verdict comes back
        // fast in `content`.
        reasoning: { enabled: false },
        messages: [
          { role: "system", content: sys },
          { role: "user", content: user }
        ]
      }),
      signal: AbortSignal.timeout(3e4)
    });
    if (!res.ok) return null;
    const d = await res.json();
    const t = String(d?.choices?.[0]?.message?.content ?? "").trim();
    const word = [refuse, review, clear].find((w) => new RegExp(`\\b${w}\\b`, "i").test(t));
    if (!word) return null;
    const reason = t.replace(new RegExp(`^.*?${word}\\b[\\s:\u2013-]*`, "i"), "").trim() || "decided on the verified evidence";
    return { verdict: word.toUpperCase(), reason };
  } catch {
    return null;
  }
}
async function investigate(input) {
  const clearance = await new ClearanceAgent({ settle: false }).clear({
    counterparty: input.subject,
    website: input.website ?? null,
    order: input.amountUsd ? { amountUsd: input.amountUsd, currency: "USD", description: `${input.kind}: ${input.description}` } : null
  });
  const facts = clearance.rationale.join(" ");
  const floorTier = tierFor(clearance.decision);
  const [clear, review, refuse] = VERDICTS[input.kind];
  const floorVerdict = [clear, review, refuse][floorTier];
  const h = await hunyuanVerdict(input.kind, input, facts);
  const reasoner = h ? "tencent-hunyuan" : "deterministic-fallback";
  let verdict = h?.verdict && VERDICTS[input.kind].includes(h.verdict) ? h.verdict : floorVerdict;
  if (VERDICTS[input.kind].indexOf(verdict) < floorTier) verdict = floorVerdict;
  const blocking = clearance.rationale.find((r) => /sanction|blocked|unsafe|do not/i.test(r));
  const rationale = h?.reason ?? (floorTier === 2 ? `The verified evidence blocks this counterparty \u2014 ${blocking ?? "a check failed"}.` : floorTier === 1 ? "A verified check needs human review before this case can be closed." : "All verified checks cleared, so the case can proceed on the evidence.");
  const receipts = clearance.steps.map((s) => ({ label: s.label, receiptHash: s.receiptHash, signalHash: s.signalHash, costUsd: s.costUsd }));
  return { kind: input.kind, subject: input.subject, reasoner, verdict, floor: clearance.decision, rationale, clearance, receipts };
}
function renderInvestigation(a) {
  const L = [];
  const title = { complaint: "Customer resolution", claim: "Insurance claim", incident: "Security triage" }[a.kind];
  L.push(`${title} \u2014 ${a.subject}`);
  L.push(`Reasoner: ${a.reasoner === "tencent-hunyuan" ? "Tencent Hunyuan" : "deterministic fallback (set OPENROUTER_API_KEY for Hunyuan)"}`);
  L.push(`Verdict: ${a.verdict}   (evidence floor: ${a.floor})`);
  L.push(`  ${a.rationale}`);
  const paid = a.receipts.filter((r) => r.receiptHash);
  if (paid.length) {
    L.push(`  Evidence (${paid.length} paid receipt${paid.length > 1 ? "s" : ""}):`);
    for (const r of paid) L.push(`    ${r.label}${r.costUsd != null ? ` ($${r.costUsd})` : ""} \u2014 receipt ${r.receiptHash?.slice(0, 18)}\u2026`);
  }
  return L.join("\n");
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const [kindArg, subjectArg, ...rest] = process.argv.slice(2);
  if (kindArg && subjectArg) {
    const kind = ["complaint", "claim", "incident"].includes(kindArg) ? kindArg : "complaint";
    console.log(renderInvestigation(await investigate({ kind, subject: subjectArg, description: rest.join(" ") || "review this case" })));
  } else {
    const demo = [
      { kind: "complaint", subject: "Siemens AG", description: "Customer says they were double-charged on invoice 4471.", website: "siemens.com", amountUsd: 1200 },
      { kind: "claim", subject: "Rosoboronexport", description: "Cargo-loss claim filed against a counterparty payout.", amountUsd: 85e3 },
      { kind: "incident", subject: "Lazarus Group", description: "Outbound transfer flagged to a reported entity.", amountUsd: 4e4 }
    ];
    for (const c of demo) {
      console.log("\n" + "=".repeat(72));
      console.log(renderInvestigation(await investigate(c)));
    }
  }
}

// apisrc/investigate.ts
var config = { maxDuration: 60 };
var PER_IP_PER_DAY = 10;
var hits = /* @__PURE__ */ new Map();
function overLimit(ip) {
  const day = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
  const h = hits.get(ip);
  if (!h || h.day !== day) {
    hits.set(ip, { day, n: 1 });
    return false;
  }
  if (h.n >= PER_IP_PER_DAY) return true;
  h.n += 1;
  return false;
}
var KINDS = ["complaint", "claim", "incident"];
async function handler(req, res) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.status(405).json({ error: "use POST" });
    return;
  }
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const ip = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "anon";
  if (overLimit(ip)) {
    res.status(429).json({ error: "daily limit reached for this IP, try again tomorrow" });
    return;
  }
  if (!process.env.EVM_PRIVATE_KEY) {
    res.status(500).json({ error: "server wallet not configured" });
    return;
  }
  try {
    const kind = KINDS.includes(body.kind) ? body.kind : "complaint";
    const subject = String(body.subject ?? body.counterparty ?? "").slice(0, 200).trim();
    if (!subject) {
      res.status(400).json({ error: "give a subject (the counterparty / claimant / reported entity)" });
      return;
    }
    const description = String(body.description ?? "review this case").slice(0, 2e3);
    const website = body.website ? String(body.website).slice(0, 200) : null;
    const amountUsd = body.amountUsd != null ? Number(body.amountUsd) : null;
    const result = await investigate({ kind, subject, description, website, amountUsd });
    res.status(200).json({ ...result, text: renderInvestigation(result) });
  } catch (e) {
    res.status(200).json({ error: `the investigation did not complete: ${e.message}` });
  }
}
export {
  config,
  handler as default
};
