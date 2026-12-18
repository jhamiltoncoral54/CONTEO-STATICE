// Plano de siembra compartido entre Conteo Statice y Conteo Limonium (Upstash Redis / Vercel KV).
// Si los dos proyectos de Vercel usan la MISMA base de Upstash, subir el plano en uno actualiza el otro.
// Claves: plano:statice, plano:limonium (una por flor).
//
// GET  /api/plano?flor=statice[&soloVersion=1]
// POST /api/plano  cabecera x-pin, cuerpo {planos:[{flor, version, origen, camas:[...]}]}
// PIN: variable PLANO_PIN, o CENTRAL_PIN, o el valor por defecto de abajo.
const PIN_POR_DEFECTO = '1234';
const URL_DB = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const PIN = String(process.env.PLANO_PIN || process.env.CENTRAL_PIN || PIN_POR_DEFECTO);

async function redis(...comando) {
  if (!URL_DB || !TOKEN) throw new Error('Base de datos no configurada (faltan KV_REST_API_URL y KV_REST_API_TOKEN).');
  const r = await fetch(URL_DB, { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' }, body: JSON.stringify(comando) });
  const j = await r.json();
  if (j.error) throw new Error(j.error);
  return j.result;
}
const limpiarFlor = (f) => String(f || '').toLowerCase().normalize('NFKD').replace(/[^a-z]/g, '').slice(0, 30);
const t = (v, n = 40) => String(v ?? '').slice(0, n);

function limpiarPlano(p) {
  const flor = limpiarFlor(p && p.flor);
  if (!flor || !Array.isArray(p.camas) || !p.camas.length) throw new Error('Plano sin flor o sin camas.');
  if (p.camas.length > 20000) throw new Error('Demasiadas camas.');
  return {
    flor, version: Number(p.version) || Date.now(), origen: t(p.origen, 120), subido: new Date().toISOString(),
    camas: p.camas.map((c) => {
      const o = { b: t(c.b, 12), n: t(c.n, 12), l: t(c.l, 4), c: t(c.c, 12), v: t(c.v, 60), p: Math.max(0, Math.round(Number(c.p) || 0)), piloto: !!c.piloto };
      if (c.g) o.g = t(c.g, 12);
      if (c.fs) o.fs = t(c.fs, 10);
      if (c.ss) o.ss = t(c.ss, 8);
      if (c.tp) o.tp = t(c.tp, 40);
      return o;
    }),
  };
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const q = req.query || Object.fromEntries(new URL(req.url, 'http://x').searchParams);
  try {
    if (req.method === 'GET') {
      const flor = limpiarFlor(q.flor);
      if (!flor) return res.status(400).json({ ok: false, error: 'Indique flor.' });
      const crudo = await redis('GET', 'plano:' + flor);
      if (!crudo) return res.status(200).json({ ok: true, version: 0, plano: null });
      const plano = JSON.parse(crudo);
      if (q.soloVersion) return res.status(200).json({ ok: true, version: plano.version, origen: plano.origen });
      return res.status(200).json({ ok: true, version: plano.version, plano });
    }
    if (req.method === 'POST') {
      if (String(req.headers['x-pin'] || '') !== PIN) return res.status(401).json({ ok: false, error: 'PIN incorrecto.' });
      let cuerpo = req.body;
      if (typeof cuerpo === 'string') cuerpo = JSON.parse(cuerpo || '{}');
      if (!cuerpo || typeof cuerpo !== 'object') {
        cuerpo = await new Promise((ok, mal) => { let d = ''; req.on('data', (c) => (d += c)); req.on('end', () => { try { ok(JSON.parse(d || '{}')); } catch (e) { mal(e); } }); });
      }
      const planos = (cuerpo.planos || []).slice(0, 10).map(limpiarPlano);
      if (!planos.length) return res.status(400).json({ ok: false, error: 'Sin planos.' });
      for (const p of planos) await redis('SET', 'plano:' + p.flor, JSON.stringify(p));
      return res.status(200).json({ ok: true, guardados: planos.map((p) => ({ flor: p.flor, camas: p.camas.length })) });
    }
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ ok: false, error: 'Método no permitido.' });
  } catch (e) {
    return res.status(500).json({ ok: false, error: e.message });
  }
};
