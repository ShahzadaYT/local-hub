import { Router } from 'express';
import os from 'node:os';
import fs from 'node:fs';
import { getDb } from '../db/index.js';
import { BUILD } from '../services/app-update.js';
import { getAppVersion } from '../lib/app-version.js';
import { engineState, readGpu, freeRamMiB, defaultLogFile } from '../services/engine.js';
import { redactProblemText } from '../services/problem-report.js';

// GET /api/problem-report: a short, pasteable description of this install for a bug report.
// Built on this PC, shown to the person and copied by them. Nothing is sent anywhere.
export const problemReportRouter = Router();

problemReportRouter.get('/', async (_req, res) => {
  const gpu = await readGpu().catch(() => null);
  const state = engineState();
  const failed = getDb().prepare("SELECT created_at, platform, model_id, error FROM requests WHERE status != 'success' AND error IS NOT NULL ORDER BY id DESC LIMIT 5")
    .all() as { created_at: string; platform: string; model_id: string; error: string }[];
  let engineLog: string[] = [];
  if (state.status === 'error') {
    try { engineLog = fs.readFileSync(defaultLogFile(), 'utf8').trim().split('\n').slice(-12); } catch { /* no log */ }
  }
  const lines = [
    `Local Hub ${getAppVersion() ?? 'unknown'} (build ${BUILD})`,
    `System: ${os.type()} ${os.release()} ${os.arch()}, ${Math.round(os.totalmem() / 2 ** 30)} GB RAM (${Math.round(freeRamMiB() / 1024)} GB free)`,
    `CPU: ${os.cpus()[0]?.model.trim() ?? 'unknown'}`,
    `GPU: ${gpu ? `${gpu.name}, ${Math.round(gpu.totalMiB / 1024)} GB (${Math.round(gpu.freeMiB / 1024)} GB free)` : 'none detected'}`,
    `Model: ${state.status}${state.model ? ` - ${state.model.name}` : ''}${state.context ? `, ${state.context} context` : ''}`,
    ...(state.error ? [`Model error: ${state.error}`] : []),
    '',
    failed.length ? 'Last failed requests:' : 'No failed requests recorded.',
    ...failed.map(f => `- ${f.created_at} ${f.platform}/${f.model_id}: ${f.error.slice(0, 300)}`),
    ...(engineLog.length ? ['', 'Engine log, last lines:', ...engineLog] : []),
  ];
  res.json({ text: redactProblemText(lines.join('\n')) });
});
