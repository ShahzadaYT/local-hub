import { Router } from 'express';
import { checkForUpdate, installUpdate } from '../services/app-update.js';

// /api/app-update: check for, and install, a newer Local Hub. Behind the dashboard session.
export const appUpdateRouter = Router();
const fail = (e: unknown) => ({ error: { message: e instanceof Error ? e.message : String(e) } });

appUpdateRouter.get('/', (_req, res) => {
  checkForUpdate().then(r => res.json(r), e => res.status(502).json(fail(e)));
});
appUpdateRouter.post('/install', (_req, res) => {
  if (process.platform !== 'win32') return void res.status(400).json(fail('Installing updates from here works on Windows only.'));
  installUpdate().then(r => res.json(r), e => res.status(502).json(fail(e)));
});
