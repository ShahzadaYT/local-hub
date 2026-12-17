import { Router } from 'express';
import { getUnifiedApiKey, setSetting } from '../db/index.js';
import { MCP_ENABLED_SETTING } from './mcp.js';
import { APP_IDS, connectApp, disconnectApp, listApps, type AppId } from '../services/mcp-apps.js';

// /api/mcp-apps: connect Tandemind to Claude or Antigravity on this PC. Behind the dashboard session.
export const mcpAppsRouter = Router();

mcpAppsRouter.get('/', (_req, res) => { res.json(listApps()); });
mcpAppsRouter.post('/:id', (req, res) => {
  const id = String(req.params.id) as AppId;
  if (!APP_IDS.includes(id) || typeof req.body?.connected !== 'boolean') return void res.status(400).json({ error: { message: 'Unknown app' } });
  try {
    if (req.body.connected) {
      connectApp(id, `http://127.0.0.1:${req.socket.localPort}/mcp`, getUnifiedApiKey());
      setSetting(MCP_ENABLED_SETTING, '1');
    } else disconnectApp(id);
    res.json(listApps());
  } catch (e) {
    res.status(409).json({ error: { message: e instanceof Error ? e.message : String(e) } });
  }
});
