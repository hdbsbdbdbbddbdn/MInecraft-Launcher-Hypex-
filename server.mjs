import http from 'node:http';

const PORT = Number(process.env.PORT || 8787);
const TTL_MS = Math.max(45000, Number(process.env.CLIENT_TTL_MS || 75000));
const clients = new Map();

function cleanup() {
  const now = Date.now();
  for (const [id, seenAt] of clients) if (now - seenAt > TTL_MS) clients.delete(id);
}
function send(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' });
  res.end(body);
}
async function readBody(req) {
  let raw = '';
  for await (const chunk of req) { raw += chunk; if (raw.length > 2048) throw new Error('Request body too large'); }
  return raw ? JSON.parse(raw) : {};
}
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    if (req.method === 'OPTIONS') {
      res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' });
      return res.end();
    }
    cleanup();
    if (req.method === 'GET' && url.pathname === '/health') return send(res, 200, { ok: true, service: 'hypex-presence' });
    if (req.method === 'GET' && url.pathname === '/stats') return send(res, 200, { online: clients.size, updatedAt: new Date().toISOString() });
    if (req.method === 'POST' && (url.pathname === '/heartbeat' || url.pathname === '/goodbye')) {
      const body = await readBody(req);
      const id = String(body.clientId || '');
      if (!/^[0-9a-f-]{36}$/i.test(id)) return send(res, 400, { error: 'Invalid clientId' });
      if (url.pathname === '/heartbeat') clients.set(id, Date.now());
      else clients.delete(id);
      return send(res, 200, { ok: true });
    }
    return send(res, 404, { error: 'Not found' });
  } catch (error) {
    return send(res, 400, { error: error.message || 'Bad request' });
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Hypex presence server listening on port ${PORT}`);
});
