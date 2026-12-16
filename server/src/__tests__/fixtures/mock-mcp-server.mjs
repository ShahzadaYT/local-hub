// Tiny MCP server over stdio for tests: tools `echo` and `add`, newline-delimited JSON-RPC.
import readline from 'node:readline';
const tools = [
  { name: 'echo', description: 'Echo text back', inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] } },
  { name: 'add', description: 'Add two numbers', inputSchema: { type: 'object', properties: { a: { type: 'number' }, b: { type: 'number' } } } },
  { name: 'boom', description: 'Always fails', inputSchema: { type: 'object', properties: {} } },
  { name: 'env', description: 'Report whether a variable is visible', inputSchema: { type: 'object', properties: { name: { type: 'string' } } } },
];
const send = m => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n');
readline.createInterface({ input: process.stdin }).on('line', line => {
  const m = JSON.parse(line);
  if (m.id === undefined) return;
  if (m.method === 'initialize') return send({ id: m.id, result: { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'mock', version: '1' } } });
  if (m.method === 'tools/list') return send({ id: m.id, result: { tools } });
  if (m.method === 'tools/call') {
    const { name, arguments: a = {} } = m.params;
    if (name === 'echo') return send({ id: m.id, result: { content: [{ type: 'text', text: String(a.text) }] } });
    if (name === 'add') return send({ id: m.id, result: { content: [{ type: 'text', text: String(a.a + a.b) }] } });
    if (name === 'env') return send({ id: m.id, result: { content: [{ type: 'text', text: process.env[a.name] ?? 'unset' }] } });
    return send({ id: m.id, result: { isError: true, content: [{ type: 'text', text: 'boom happened' }] } });
  }
  send({ id: m.id, error: { code: -32601, message: 'no such method' } });
});
