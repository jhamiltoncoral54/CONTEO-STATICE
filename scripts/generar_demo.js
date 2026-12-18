// Genera una versión de demostración en un solo archivo (sin servidor):
// incluye el plano de siembra y guarda los conteos solo en el navegador.
// Uso: node scripts/generar_demo.js [carpeta]   (crea demo/index.html y demo/central.html)
const fs = require('fs');
const path = require('path');
const raiz = path.join(__dirname, '..');
const siembra = fs.readFileSync(path.join(raiz, 'datos', 'siembra.js'), 'utf8');

// Fotos de las etapas incrustadas (la demo es un solo archivo)
const imgs = {};
for (let n = 1; n <= 6; n++) {
  for (const ext of ['jpg', 'png', 'webp']) {
    const f = path.join(raiz, 'img', `etapa-${n}.${ext}`);
    if (fs.existsSync(f)) { imgs[n] = `data:image/${ext === 'jpg' ? 'jpeg' : ext};base64,` + fs.readFileSync(f).toString('base64'); break; }
  }
}

const simulador = `
window.MODO_DEMO = true;
window.IMGS_DEMO = ${JSON.stringify(imgs)};
(function () {
  // API simulada: misma interfaz que /api/conteos, guardada en este navegador.
  const PIN = '2027', K = 'cs_demo_db';
  const leer = () => { try { return JSON.parse(localStorage.getItem(K)) || {}; } catch (_) { return {}; } };
  const escribir = (db) => { try { localStorage.setItem(K, JSON.stringify(db)); } catch (_) {} };
  const resp = (status, obj) => new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json' } });
  const fetchReal = window.fetch.bind(window);
  window.fetch = async (url, op = {}) => {
    if (String(url).startsWith('/api/plano')) {
      const qp = new URL(url, 'http://x').searchParams;
      if ((op.method || 'GET').toUpperCase() === 'POST') {
        if ((op.headers || {})['x-pin'] !== PIN) return resp(401, { ok: false, error: 'PIN incorrecto.' });
        JSON.parse(op.body).planos.forEach((p) => { try { localStorage.setItem('cs_demo_plano:' + p.flor, JSON.stringify(p)); } catch (_) {} });
        return resp(200, { ok: true });
      }
      let p = null; try { p = JSON.parse(localStorage.getItem('cs_demo_plano:' + qp.get('flor'))); } catch (_) {}
      return resp(200, { ok: true, version: p ? p.version : 0, plano: qp.get('soloVersion') ? undefined : p });
    }
    if (!String(url).startsWith('/api/conteos')) return fetchReal(url, op);
    await new Promise((r) => setTimeout(r, 120));
    const q = new URL(url, 'http://x').searchParams, h = op.headers || {};
    const pinOk = h['x-pin'] === PIN, disp = h['x-dispositivo'];
    const metodo = (op.method || 'GET').toUpperCase(), db = leer();
    const cuerpo = op.body ? JSON.parse(op.body) : {};
    if (metodo === 'GET') {
      if (q.get('verificarPin')) return resp(pinOk ? 200 : 401, { ok: pinOk });
      return resp(200, { ok: true, registros: Object.values(db).sort((a, b) => (a.creado < b.creado ? 1 : -1)) });
    }
    if (metodo === 'POST') {
      (cuerpo.registros || [cuerpo]).forEach((r) => {
        const v = db[r.id];
        if (v && !pinOk && v.dispositivo !== disp) return;
        db[r.id] = v ? { ...r, creado: v.creado, modificado: pinOk ? new Date().toISOString() : null } : r;
      });
      escribir(db); return resp(200, { ok: true });
    }
    if (metodo === 'DELETE') {
      const ids = q.get('id') ? [q.get('id')] : cuerpo.ids || [];
      if (ids.length > 1 && !pinOk) return resp(401, { ok: false, error: 'PIN incorrecto.' });
      ids.forEach((id) => delete db[id]); escribir(db); return resp(200, { ok: true, borrados: ids.length });
    }
    return resp(405, { ok: false, error: 'Método no permitido.' });
  };
})();`;

const aviso = (enlace) => `<div style="background:#fff4e0;color:#5a3a00;font-size:13px;padding:8px 14px;text-align:center">Versión de prueba: los conteos se guardan solo en este navegador. PIN de la central: 2027. ${enlace}</div>`;

const archivos = [
  { fuente: 'index.html', salida: 'index.html', titulo: 'Conteo Statice · Operario', enlace: '<a href="central.html" style="color:inherit;font-weight:700">Abrir la central</a>' },
  { fuente: 'central.html', salida: 'central.html', titulo: 'Conteo Statice · Central', enlace: '<a href="index.html" style="color:inherit;font-weight:700">Abrir el operario</a>' },
];
const carpeta = process.argv[2] || path.join(raiz, 'demo');
fs.mkdirSync(carpeta, { recursive: true });
for (const a of archivos) {
  let html = fs.readFileSync(path.join(raiz, a.fuente), 'utf8');
  const rep = [
    ['imagenes: (n) => [`img/etapa-${n}.jpg`, `img/etapa-${n}.png`, `img/etapa-${n}.webp`],', 'imagenes: (n) => [window.IMGS_DEMO[n]].filter(Boolean),'],
    ['<script src="datos/siembra.js"></script>', `<script>\n${siembra}\n${simulador}\n</script>`],
    ['<script src="plano.js"></script>', `<script>\n${fs.readFileSync(path.join(raiz, 'plano.js'), 'utf8')}\n</script>`],
    [`<title>${a.titulo}</title>`, `<title>${a.titulo}</title>\n<meta name="claude:search" content="Aplicación móvil para contar tallos de Statice por etapas de desarrollo y estimar la producción por bloque y variedad. Operario con botones grandes y central con PIN, curva de producción y resumen para Excel. Versión de prueba sin servidor.">`],
    ['<main>', aviso(a.enlace) + '\n<main>'],
  ];
  for (const [x, y] of rep) {
    if (!html.includes(x)) { if (x.startsWith('imagenes')) continue; throw new Error(`${a.fuente}: no encontré ${x.slice(0, 60)}`); }
    html = html.replace(x, y);
  }
  fs.writeFileSync(path.join(carpeta, a.salida), html);
  console.log('Demo:', path.join(carpeta, a.salida), (html.length / 1024).toFixed(0) + ' KB');
}
