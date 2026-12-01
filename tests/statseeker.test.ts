// Offline unit tests for Statseeker #39-44 verdict logic — no network, no spend. Run: node --test
//
// classifyService is a pure function over an already-measured snapshot, so the SLA decision is tested
// deterministically here. The live DNS/TLS/HTTP probing is exercised separately by the CLI against real hosts.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { classifyService, DEFAULT_SLO, type Measurement } from '../src/statseeker.ts';

const mkMeasure = (over: Partial<{
  availability: number; p50: number; p95: number; daysToExpiry: number | null;
  tlsOk: boolean; authorized: boolean; dnsOk: boolean; addresses: string[];
}> = {}): Measurement => {
  const o = {
    availability: 100, p50: 120, p95: 180, daysToExpiry: 90,
    tlsOk: true, authorized: true, dnsOk: true, addresses: ['93.184.216.34'],
    ...over,
  };
  return {
    host: 'example.test', at: new Date().toISOString(),
    dns: { ok: o.dnsOk, ms: 40, addresses: o.dnsOk ? o.addresses : [], error: o.dnsOk ? undefined : 'ENOTFOUND' },
    tls: { ok: o.tlsOk, ms: 120, issuer: 'Test CA', validTo: 'na', daysToExpiry: o.daysToExpiry, authorized: o.authorized, error: o.tlsOk ? undefined : 'handshake failed' },
    http: { samples: [], availability: o.availability, p50: o.p50, p95: o.p95, min: o.p50, max: o.p95 },
  };
};

test('healthy service is OK', () => {
  const r = classifyService(mkMeasure(), DEFAULT_SLO);
  assert.equal(r.verdict, 'OK');
});

test('p95 just under SLO but within 20% → DEGRADED', () => {
  const r = classifyService(mkMeasure({ p95: 700 }), DEFAULT_SLO); // 700 > 0.8*800=640
  assert.equal(r.verdict, 'DEGRADED');
});

test('p95 over SLO → AT_RISK', () => {
  const r = classifyService(mkMeasure({ p95: 900 }), DEFAULT_SLO);
  assert.equal(r.verdict, 'AT_RISK');
  assert.ok(r.reasons.some((x) => /exceeds the 800ms SLO/.test(x)));
});

test('cert expiring inside risk window → AT_RISK', () => {
  const r = classifyService(mkMeasure({ daysToExpiry: 10 }), DEFAULT_SLO);
  assert.equal(r.verdict, 'AT_RISK');
  assert.ok(r.useCases['#42 Predictive reliability']!.includes('renew now'));
});

test('cert expiring inside warn window → DEGRADED', () => {
  const r = classifyService(mkMeasure({ daysToExpiry: 20 }), DEFAULT_SLO);
  assert.equal(r.verdict, 'DEGRADED');
});

test('expired cert → DOWN', () => {
  const r = classifyService(mkMeasure({ daysToExpiry: -3 }), DEFAULT_SLO);
  assert.equal(r.verdict, 'DOWN');
  assert.ok(r.reasons.some((x) => /EXPIRED/.test(x)));
});

test('availability below 50% → DOWN', () => {
  const r = classifyService(mkMeasure({ availability: 33 }), DEFAULT_SLO);
  assert.equal(r.verdict, 'DOWN');
});

test('availability below SLO but serving → AT_RISK', () => {
  const r = classifyService(mkMeasure({ availability: 80 }), DEFAULT_SLO);
  assert.equal(r.verdict, 'AT_RISK');
});

test('DNS failure → DOWN', () => {
  const r = classifyService(mkMeasure({ dnsOk: false }), DEFAULT_SLO);
  assert.equal(r.verdict, 'DOWN');
  assert.ok(r.useCases['#41 Network intelligence']!.includes('DNS does not resolve'));
});

test('capacity headroom math is the measured p95 vs SLO', () => {
  const r = classifyService(mkMeasure({ p95: 200 }), DEFAULT_SLO); // (800-200)/800 = 75%
  assert.ok(r.useCases['#43 Capacity planning']!.includes('75% latency headroom'));
});

test('custom SLO target changes the verdict', () => {
  const r = classifyService(mkMeasure({ p95: 300 }), { ...DEFAULT_SLO, latencyMs: 250 });
  assert.equal(r.verdict, 'AT_RISK'); // 300 > 250
});
