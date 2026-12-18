// Función serverless de Vercel: guarda los conteos en Upstash Redis (Vercel KV).
// Variables de entorno (Vercel las crea al conectar Upstash/KV al proyecto):
//   KV_REST_API_URL / KV_REST_API_TOKEN   (o UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN)
//   CENTRAL_PIN   PIN de la vista /central (si no existe se usa 2027)
//
// GET    /api/conteos[?bloque=&semana=&fecha=]   lista de registros
// GET    /api/conteos?verificarPin=1  (cabecera x-pin)  valida el PIN
// POST   /api/conteos   cuerpo: registro o lista de registros (crea o reemplaza por id).
//                       Reemplazar un registro existente requiere x-pin o el mismo dispositivo.
// DELETE /api/conteos?id=ID          individual (x-pin o x-dispositivo del que lo creó)
// DELETE /api/conteos  cuerpo {ids:[...]}  masivo (requiere x-pin)

const CLAVE = 'statice:conteos';
const URL_DB = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const PIN = String(process.env.CENTRAL_PIN || '2027');

async function redis(...comando) {
  if (!URL_DB || !TOKEN) throw new Error('Base de datos no configurada (faltan KV_REST_API_URL y KV_REST_API_TOKEN).');
  const r = await fetch(URL_DB, {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(comando),
  });
  const j = await r.json();
  if (j.error) throw new Error(j.error);
  return j.result;
}

async function leerTodos() {
  const plano = (await redis('HGETALL', CLAVE)) || [];
  const lista = [];
  for (let i = 1; i < plano.length; i += 2) {
    try { lista.push(JSON.parse(plano[i])); } catch (_) { /* ignora dañados */ }
  }
  return lista;
}

function leerCuerpo(req) {
  if (req.body && typeof req.body === 'object') return Promise.resolve(req.body);
  if (typeof req.body === 'string') return Promise.resolve(req.body ? JSON.parse(req.body) : {});
  return new Promise((ok, mal) => {
    let d = '';
    req.on('data', (c) => (d += c));
    req.on('end', () => { try { ok(d ? JSON.parse(d) : {}); } catch (e) { mal(e); } });
  });
}

const n = (x) => Math.max(0, Math.round(Number(x) || 0));

function limpiar(r) {
  if (!r || !r.id || !r.bloque || !r.semana) throw new Error('Registro incompleto (id, bloque y semana son obligatorios).');
  const conteos = Array.from({ length: 6 }, (_, i) => n((r.conteos || [])[i]));
  return {
    id: String(r.id).slice(0, 64),
    fecha: String(r.fecha || '').slice(0, 10),
    semana: String(r.semana).slice(0, 6),
    bloque: String(r.bloque), nave: String(r.nave ?? ''), lado: String(r.lado ?? ''),
    cama: String(r.cama ?? ''), variedad: String(r.variedad ?? ''),
    plantasMuestra: n(r.plantasMuestra) || 10,
    plantasPiloto: n(r.plantasPiloto), plantasLados: r.plantasLados && typeof r.plantasLados === 'object'
      ? Object.fromEntries(Object.entries(r.plantasLados).slice(0, 6).map(([k, v]) => [String(k).slice(0, 4), n(v)])) : {},
    plantasGrupo: n(r.plantasGrupo),
    dias: Array.isArray(r.dias) ? r.dias.slice(0, 6).map(n) : undefined,
    conteos,
    creado: r.creado || new Date().toISOString(),
    modificado: r.modificado || null,
    dispositivo: String(r.dispositivo || '').slice(0, 64),
  };
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const pinOk = String(req.headers['x-pin'] || '') === PIN;
  const disp = String(req.headers['x-dispositivo'] || '');
  const q = req.query || Object.fromEntries(new URL(req.url, 'http://x').searchParams);
  try {
    if (req.method === 'GET') {
      if (q.verificarPin) return res.status(pinOk ? 200 : 401).json({ ok: pinOk });
      let lista = await leerTodos();
      if (q.bloque) lista = lista.filter((r) => r.bloque === q.bloque);
      if (q.semana) lista = lista.filter((r) => r.semana === q.semana);
      if (q.fecha) lista = lista.filter((r) => r.fecha === q.fecha);
      lista.sort((a, b) => (a.creado < b.creado ? 1 : -1));
      return res.status(200).json({ ok: true, registros: lista });
    }

    if (req.method === 'POST') {
      const cuerpo = await leerCuerpo(req);
      const entrada = Array.isArray(cuerpo) ? cuerpo : Array.isArray(cuerpo.registros) ? cuerpo.registros : [cuerpo];
      const guardados = [];
      for (const bruto of entrada.slice(0, 500)) {
        const r = limpiar(bruto);
        const previo = await redis('HGET', CLAVE, r.id);
        if (previo) {
          const viejo = JSON.parse(previo);
          if (!pinOk && viejo.dispositivo !== disp) { guardados.push({ id: r.id, ok: true, existente: true }); continue; }
          r.creado = viejo.creado; r.dispositivo = viejo.dispositivo || r.dispositivo;
          if (pinOk) r.modificado = new Date().toISOString();
        }
        await redis('HSET', CLAVE, r.id, JSON.stringify(r));
        guardados.push({ id: r.id, ok: true });
      }
      return res.status(200).json({ ok: true, guardados });
    }

    if (req.method === 'DELETE') {
      const cuerpo = q.id ? {} : await leerCuerpo(req).catch(() => ({}));
      const ids = q.id ? [String(q.id)] : (cuerpo.ids || []).map(String);
      if (!ids.length) return res.status(400).json({ ok: false, error: 'Indique id o ids.' });
      if (ids.length > 1 && !pinOk) return res.status(401).json({ ok: false, error: 'PIN incorrecto.' });
      if (!pinOk) {
        const previo = await redis('HGET', CLAVE, ids[0]);
        if (previo && JSON.parse(previo).dispositivo !== disp) return res.status(401).json({ ok: false, error: 'Solo el dispositivo que lo registró o la central pueden borrarlo.' });
      }
      const borrados = await redis('HDEL', CLAVE, ...ids);
      return res.status(200).json({ ok: true, borrados });
    }

    res.setHeader('Allow', 'GET, POST, DELETE');
    return res.status(405).json({ ok: false, error: 'Método no permitido.' });
  } catch (e) {
    return res.status(500).json({ ok: false, error: e.message });
  }
};
