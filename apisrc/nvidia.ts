// Source for the api/nvidia.js endpoint — NVIDIA-powered routing intelligence.
// Bundle: npx esbuild apisrc/nvidia.ts --bundle --platform=node --format=esm --packages=external --outfile=api/nvidia.js
//
//   POST {"task":"convert 14,400 USD to CNY"} -> { intent, subject, latencyMs, model }
// A small NVIDIA NIM (Nemotron) model classifies any task to a Telegraph intent and extracts its subject.

import { nvidiaRoute } from '../src/nvidia.ts';

export const config = { maxDuration: 30 };

export default async function handler(req: any, res: any): Promise<void> {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') { res.status(405).json({ error: 'use POST with {"task":"..."}' }); return; }
  if (!process.env.NVIDIA_NIM_KEY) { res.status(500).json({ error: 'NVIDIA_NIM_KEY not configured' }); return; }
  const task = String(req.body?.task ?? '').slice(0, 300).trim();
  if (!task) { res.status(400).json({ error: 'give a task' }); return; }
  try {
    res.status(200).json(await nvidiaRoute(task));
  } catch (e) {
    res.status(200).json({ error: `NVIDIA routing failed: ${(e as Error).message}` });
  }
}
