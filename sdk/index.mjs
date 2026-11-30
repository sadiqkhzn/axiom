// axiom-telegraph — a tiny, zero-dependency client for Axiom: verified, receipted answers and counterparty
// clearance for agents, from the Telegraph network. Uses the global fetch (Node 18+). No API key.

const DEFAULT_BASE = 'https://axiom-telegraph.vercel.app';

async function post(baseUrl, path, body, timeoutMs) {
  const signal = typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(timeoutMs) : undefined;
  const res = await fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { json = { raw: text }; }
  if (!res.ok) {
    const err = new Error((json && json.error) || `Axiom ${path} failed: HTTP ${res.status}`);
    err.status = res.status;
    err.body = json;
    throw err;
  }
  return json;
}

export class Axiom {
  /** @param {{ baseUrl?: string, timeoutMs?: number }} [opts] */
  constructor(opts = {}) {
    this.baseUrl = String(opts.baseUrl || DEFAULT_BASE).replace(/\/+$/, '');
    this.timeoutMs = opts.timeoutMs ?? 60000;
  }

  /** Buy a verified answer to any plain-language question, with a receipt. */
  ask(task) {
    return post(this.baseUrl, '/api/ask', { task: String(task) }, this.timeoutMs);
  }

  /** Clear a counterparty before paying: identity + sanctions + (optional) site safety → GO / REVIEW / STOP. */
  clear(counterparty, opts = {}) {
    return post(this.baseUrl, '/api/agent', {
      mode: 'clear',
      counterparty: String(counterparty),
      website: opts.website,
      orderUsd: opts.orderUsd,
    }, this.timeoutMs);
  }

  /** Grade another agent's claims against Telegraph → COMPLETE / INCORRECT / INCOMPLETE. */
  verify(submission) {
    return post(this.baseUrl, '/api/agent', { mode: 'verify', submission }, this.timeoutMs);
  }
}

export default Axiom;
