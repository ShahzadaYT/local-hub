// Stands in for llama-server: same flags, /health and /v1/models. A model named "*broken*" exits at once.
import http from 'node:http';
const arg = n => process.argv[process.argv.indexOf(n) + 1];
if (/broken/i.test(arg('-m'))) { console.error('failed to load model: bad tensor'); process.exit(1); }
const alias = arg('--alias');
const ctx = Number(arg('-c'));
if (process.env.FAKE_ARGS_LOG) (await import('node:fs')).appendFileSync(process.env.FAKE_ARGS_LOG, `${process.argv.slice(2).join(' ')}\n`);
if (/oom/i.test(alias) && (/always/i.test(alias) || ctx > 8192)) { console.error('CUDA error: out of memory\nfailed to create context with model'); process.exit(1); }
if (process.env.FAKE_SPAWN_LOG) (await import('node:fs')).appendFileSync(process.env.FAKE_SPAWN_LOG, `${alias}\n`);
http.createServer((q, r) => {
  r.setHeader('content-type', 'application/json');
  if (q.url === '/health') return r.end('{"status":"ok"}');
  if (q.url.endsWith('/models')) return r.end(JSON.stringify({ object: 'list', data: [{ id: alias, object: 'model' }] }));
  if (q.url.endsWith('/chat/completions') && /mute/i.test(alias)) { r.statusCode = 500; return r.end('{"error":"cannot decode"}'); }
  if (q.url.endsWith('/chat/completions')) return r.end(JSON.stringify({ id: 'c', object: 'chat.completion', created: 1, model: alias, choices: [{ index: 0, message: { role: 'assistant', content: 'hello from the engine' }, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 4, total_tokens: 5 } }));
  r.statusCode = 404; r.end('{}');
}).listen(Number(arg('--port')), '127.0.0.1');
