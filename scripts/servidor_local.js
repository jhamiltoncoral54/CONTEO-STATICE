// Servidor de prueba local: sirve la app y la API con una base de datos en memoria
// (imita Upstash Redis). Uso: node scripts/servidor_local.js  ->  http://localhost:3000
// Si define KV_REST_API_URL y KV_REST_API_TOKEN, usa su base de datos real.
const http = require('http');
const fs = require('fs');
const path = require('path');
const RAIZ = path.join(__dirname, '..');
const PUERTO = Number(process.env.PORT || 3000);
const memoria = new Map();
if (!process.env.KV_REST_API_URL && !process.env.UPSTASH_REDIS_REST_URL) {
  process.env.KV_REST_API_URL = `http://127.0.0.1:${PUERTO}/__redis`;
  process.env.KV_REST_API_TOKEN = 'local';
}
const api = require('../api/conteos.js');
const apiPlano = require('../api/plano.js');
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.json': 'application/json' };

function fakeRedis(cmd) {
  const [op, , ...a] = cmd;
  const op2 = String(op).toUpperCase();
  if (op2 === 'HGETALL') return [...memoria].filter(([k]) => !k.startsWith('k:')).flat();
  if (op2 === 'HGET') return memoria.get(a[0]) ?? null;
  if (op2 === 'HSET') { const nuevo = !memoria.has(a[0]); memoria.set(a[0], a[1]); return nuevo ? 1 : 0; }
  if (op2 === 'GET') return memoria.get('k:' + cmd[1]) ?? null;
  if (op2 === 'SET') { memoria.set('k:' + cmd[1], cmd[2]); return 'OK'; }
  if (op2 === 'HDEL') return a.reduce((s, k) => s + (memoria.delete(k) ? 1 : 0), 0);
  throw new Error('Comando no soportado: ' + op);
}

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/__redis') {
    let d = ''; req.on('data', (c) => (d += c));
    req.on('end', () => { let out; try { out = { result: fakeRedis(JSON.parse(d)) }; } catch (e) { out = { error: e.message }; } res.end(JSON.stringify(out)); });
    return;
  }
  if (url.pathname === '/api/conteos' || url.pathname === '/api/plano') {
    req.query = Object.fromEntries(url.searchParams);
    res.status = (c) => { res.statusCode = c; return res; };
    res.json = (o) => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(o)); };
    return (url.pathname === '/api/plano' ? apiPlano : api)(req, res);
  }
  let archivo = url.pathname === '/' ? '/index.html' : url.pathname === '/central' ? '/central.html' : decodeURIComponent(url.pathname);
  archivo = path.join(RAIZ, path.normalize(archivo).replace(/^(\.\.[\/\\])+/, ''));
  if (!archivo.startsWith(RAIZ)) { res.statusCode = 403; return res.end(); }
  fs.readFile(archivo, (err, buf) => {
    if (err) { res.statusCode = 404; return res.end('No encontrado'); }
    res.setHeader('Content-Type', TIPOS[path.extname(archivo).toLowerCase()] || 'application/octet-stream');
    res.end(buf);
  });
}).listen(PUERTO, () => console.log(`Conteo Statice en http://localhost:${PUERTO}  (central: /central, PIN ${process.env.CENTRAL_PIN || '1234'})`));
