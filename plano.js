/* =====================================================================
   PLANO DE SIEMBRA COMPARTIDO (Conteo Statice y Conteo Limonium)
   Este mismo archivo va en los dos repositorios. Cada página indica su flor:
     <script>window.PLANO_FLOR = 'statice';</script>
     <script src="datos/siembra.js"></script>   (plano de respaldo)
     <script src="plano.js"></script>           (antes del código de la app)

   - Al cargar, si hay un plano más nuevo guardado en el teléfono, lo usa.
   - Cada 15 s pregunta a /api/plano si hay uno más nuevo; si lo hay, lo guarda
     y muestra un aviso para actualizar la página.
   - La central sube el Excel: se lee en el navegador y se guarda un plano por
     cada flor que traiga (columna Flor). Si las dos apps usan la misma base de
     Upstash, subirlo en una actualiza las dos.
   ===================================================================== */
(function () {
  'use strict';
  const FLOR = (window.PLANO_FLOR || 'statice').toLowerCase();
  const API = '/api/plano';
  const CLAVE_CACHE = 'plano:' + FLOR;
  const XLSX_URL = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';

  const norm = (t) => String(t ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
  const txt = (v) => { if (v == null) return ''; if (v instanceof Date) return v.toISOString().slice(0, 10); if (typeof v === 'number' && Number.isInteger(v)) return String(v); return String(v).trim(); };
  const ordenNat = (a, b) => String(a).localeCompare(String(b), 'es', { numeric: true });
  const leer = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch (_) { return null; } };
  const guardar = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (_) { return false; } };
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ---------- Formato normalizado -> formato de cada app ---------- */
  function grupos(camas) {
    const g = {};
    camas.forEach((c) => { const k = c.g ? `${c.b}|g${c.g}` : `${c.b}|${c.n}|${c.l}|${c.v}`; (g[k] ||= []).push(c); });
    return g;
  }
  const ADAPTADORES = {
    statice(p) {
      return {
        generado: new Date(p.version).toISOString().slice(0, 16).replace('T', ' '),
        version: p.version, origen: p.origen,
        bloques: [...new Set(p.camas.map((c) => c.b))].sort(ordenNat),
        variedades: [...new Set(p.camas.map((c) => c.v).filter(Boolean))].sort(ordenNat),
        camas: p.camas.map(({ b, n, l, c, v, p: pl, piloto, g }) => ({ b, n, l, c, v, p: pl, piloto, ...(g ? { g } : {}) })),
      };
    },
    limonium(p) {
      const pilotos = [];
      Object.values(grupos(p.camas)).forEach((x) => {
        const pi = x.find((c) => c.piloto); if (!pi) return;
        pilotos.push({
          bl: pi.b, nv: pi.n, ld: pi.l, cm: pi.c, vr: pi.v, fs: pi.fs || '', ss: pi.ss || '',
          pl: pi.p, gc: x.length, gp: x.reduce((a, c) => a + c.p, 0), camas: x.map((c) => c.c).sort(), tp: pi.tp || '',
        });
      });
      pilotos.sort((a, b) => ordenNat(a.bl, b.bl) || ordenNat(a.nv, b.nv) || ordenNat(a.ld, b.ld) || ordenNat(a.cm, b.cm));
      return { actualizado: new Date(p.version).toISOString().slice(0, 10), version: p.version, fuente: p.origen, pilotos };
    },
  };
  const adaptar = (p) => (ADAPTADORES[FLOR] || ADAPTADORES.statice)(p);
  function versionDe(s) {
    if (!s) return 0;
    if (s.version) return +s.version;
    const f = s.generado || s.actualizado; const t = f ? Date.parse(String(f).replace(' ', 'T')) : NaN;
    return isNaN(t) ? 0 : t;
  }

  /* ---------- 1. Al cargar: usar el plano más nuevo que haya en el teléfono ---------- */
  const cache = leer(CLAVE_CACHE);
  if (cache && cache.siembra && versionDe(cache.siembra) > versionDe(window.SIEMBRA)) window.SIEMBRA = cache.siembra;
  const enUso = versionDe(window.SIEMBRA);

  /* ---------- 2. Vigilar si hay un plano nuevo en la base de datos ---------- */
  let avisado = false;
  async function revisar() {
    if (avisado) return;
    try {
      const r = await fetch(`${API}?flor=${FLOR}&soloVersion=1`, { cache: 'no-store' });
      if (!r.ok) return;
      const { version } = await r.json();
      if (!version || version <= enUso) return;
      const j = await (await fetch(`${API}?flor=${FLOR}`, { cache: 'no-store' })).json();
      if (!j.plano || !Array.isArray(j.plano.camas)) return;
      guardar(CLAVE_CACHE, { siembra: adaptar(j.plano) });
      avisado = true;
      mostrarAviso(j.plano);
    } catch (_) { /* sin señal: se reintenta */ }
  }
  function mostrarAviso(p) {
    const d = document.createElement('div');
    d.setAttribute('role', 'status');
    d.style.cssText = 'position:fixed;left:12px;right:12px;bottom:calc(12px + env(safe-area-inset-bottom));z-index:70;max-width:560px;margin:0 auto;display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap;padding:12px 14px;border-radius:14px;background:var(--lav,#6b3fa0);color:#fff;font:15px/1.4 Figtree,system-ui,sans-serif';
    d.innerHTML = `<span>Hay un plano de siembra nuevo (${esc(p.origen || '')}).</span><button type="button" style="min-height:44px;padding:8px 16px;border-radius:12px;border:0;background:#fff;color:#6b3fa0;font:inherit;font-weight:700;cursor:pointer">Actualizar</button>`;
    d.querySelector('button').onclick = () => location.reload();
    document.body.appendChild(d);
  }
  addEventListener('load', () => { revisar(); setInterval(revisar, 15000); });
  addEventListener('online', revisar);

  /* ---------- 3. Leer el Excel en el navegador ---------- */
  function cargarXLSX() {
    if (window.XLSX) return Promise.resolve(window.XLSX);
    return new Promise((ok, mal) => { const s = document.createElement('script'); s.src = XLSX_URL; s.onload = () => ok(window.XLSX); s.onerror = () => mal(new Error('No se pudo cargar el lector de Excel. Revise la conexión.')); document.head.appendChild(s); });
  }
  const COLS = {
    b: ['bloque'], n: ['nave'], l: ['lado'], c: ['cama'], v: ['variedad'],
    p: ['total plantas', 'plantas', 'total de plantas'], piloto: ['piloto', 'cama piloto'],
    g: ['piloto/homogenea', 'piloto homogenea', 'grupo'], flor: ['flor'],
    fs: ['fecha de siembra'], ss: ['ano semana de siembra', 'semana de siembra'], tp: ['temporada'],
  };
  const OBLIG = ['b', 'n', 'l', 'c', 'v', 'p'];
  const VERDAD = new Set(['verdadero', 'true', '1', 'si', 'x', 'piloto', 'yes', 'v']);

  async function leerExcel(archivo) {
    const XLSX = await cargarXLSX();
    const libro = XLSX.read(await archivo.arrayBuffer(), { cellDates: true });
    for (const nombreHoja of libro.SheetNames) {
      const filas = XLSX.utils.sheet_to_json(libro.Sheets[nombreHoja], { header: 1, raw: true, defval: null });
      const iCab = filas.findIndex((f) => { const n = (f || []).map(norm); return n.includes('bloque') && n.includes('cama'); });
      if (iCab < 0) continue;
      const cab = filas[iCab].map(norm), idx = {};
      for (const [k, alias] of Object.entries(COLS)) { const a = alias.find((x) => cab.includes(x)); if (a) idx[k] = cab.indexOf(a); }
      const faltan = OBLIG.filter((k) => idx[k] == null);
      if (faltan.length) throw new Error('Faltan columnas: ' + faltan.map((k) => COLS[k][0]).join(', '));
      if (idx.piloto == null && idx.g == null) throw new Error('Falta la columna Piloto o Piloto/homogenea.');
      const porFlor = {};
      for (const f of filas.slice(iCab + 1)) {
        if (!f || f.every((x) => x == null || x === '')) continue;
        const b = txt(f[idx.b]); if (!b) continue;
        const flor = idx.flor != null ? norm(f[idx.flor]) || FLOR : FLOR;
        let g = idx.g != null ? txt(f[idx.g]).toUpperCase() : '';
        const pv = idx.piloto != null ? f[idx.piloto] : null;
        let piloto = pv === true || VERDAD.has(norm(pv));
        if (g.endsWith('P')) piloto = true;
        g = g.replace(/P$/, '').trim();
        const cama = { b, n: txt(f[idx.n]), l: txt(f[idx.l]).toUpperCase(), c: txt(f[idx.c]), v: txt(f[idx.v]), p: Math.round(Number(f[idx.p]) || 0), piloto };
        if (g) cama.g = g;
        if (idx.fs != null && f[idx.fs] != null) cama.fs = txt(f[idx.fs]).slice(0, 10);
        if (idx.ss != null && f[idx.ss] != null) cama.ss = txt(f[idx.ss]);
        if (idx.tp != null && f[idx.tp] != null) cama.tp = txt(f[idx.tp]);
        (porFlor[flor] ||= []).push(cama);
      }
      const version = Date.now();
      const planos = Object.entries(porFlor).map(([flor, camas]) => ({ flor, version, origen: `${archivo.name} / ${nombreHoja}`, camas }));
      if (!planos.length) throw new Error('La hoja no tiene camas.');
      return planos;
    }
    throw new Error('No encontré una hoja con las columnas Bloque y Cama.');
  }
  function resumen(p) {
    const gs = Object.entries(grupos(p.camas));
    const sinPiloto = gs.filter(([, x]) => !x.some((c) => c.piloto)).length;
    const varios = gs.filter(([, x]) => x.filter((c) => c.piloto).length > 1).length;
    return {
      bloques: new Set(p.camas.map((c) => c.b)).size, camas: p.camas.length,
      pilotos: p.camas.filter((c) => c.piloto).length, variedades: new Set(p.camas.map((c) => c.v)).size,
      avisos: [sinPiloto && `${sinPiloto} grupo(s) sin cama piloto`, varios && `${varios} grupo(s) con más de una piloto`].filter(Boolean),
    };
  }

  /* ---------- 4. Tarjeta para subir el plano (solo central) ---------- */
  function montarSubida(contenedor, opciones = {}) {
    if (!contenedor) return;
    const s = window.SIEMBRA || {};
    const nCamas = Array.isArray(s.camas) ? `${s.camas.length} camas` : Array.isArray(s.pilotos) ? `${s.pilotos.length} camas piloto` : '';
    const estilo = 'min-height:44px;padding:8px 16px;border-radius:12px;font:inherit;font-weight:700;cursor:pointer';
    contenedor.innerHTML = `
      <div style="background:var(--card,#fff);border:1px solid var(--line,#ddd3e8);border-radius:14px;padding:18px;margin-bottom:18px">
        <h2 style="font-family:Fraunces,Georgia,serif;font-weight:600;margin:0 0 4px;font-size:clamp(22px,4.5vw,28px)">Plano de siembra</h2>
        <p style="color:var(--mute,#5f566b);font-size:14px;margin:0 0 14px">En uso: ${esc(s.origen || s.fuente || 'archivo del repositorio')} · ${esc(s.generado || s.actualizado || '')} · ${nCamas}. Al subir un Excel se actualizan Statice y Limonium (según la columna Flor).</p>
        <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center">
          <label style="${estilo};border:1.5px solid var(--lav,#6b3fa0);color:var(--lav,#6b3fa0);display:inline-flex;align-items:center">Elegir Excel<input type="file" accept=".xlsx,.xls,.xlsm" hidden></label>
          <input type="password" inputmode="numeric" placeholder="PIN" autocomplete="off" style="min-height:44px;width:8em;padding:8px 12px;border:1px solid var(--line,#ddd3e8);border-radius:12px;background:var(--card,#fff);color:inherit;font:inherit">
          <button type="button" disabled style="${estilo};border:0;background:var(--lav,#6b3fa0);color:#fff;opacity:.5">Guardar y actualizar</button>
        </div>
        <div data-r style="margin-top:12px;font-size:14px;color:var(--mute,#5f566b)"></div>
      </div>`;
    const inp = contenedor.querySelector('input[type=file]'), pin = contenedor.querySelector('input[type=password]'), btn = contenedor.querySelector('button'), out = contenedor.querySelector('[data-r]');
    pin.value = opciones.pin || '';
    let planos = null;
    const activar = (on) => { btn.disabled = !on; btn.style.opacity = on ? 1 : .5; };
    inp.onchange = async () => {
      const f = inp.files[0]; if (!f) return;
      activar(false); planos = null; out.textContent = 'Leyendo ' + f.name + '…';
      try {
        planos = await leerExcel(f);
        out.innerHTML = planos.map((p) => { const r = resumen(p); return `<div><b style="color:var(--ink,#1d1626)">${esc(p.flor.charAt(0).toUpperCase() + p.flor.slice(1))}</b>: ${r.bloques} bloques, ${r.camas} camas, ${r.pilotos} camas piloto, ${r.variedades} variedades${r.avisos.length ? ` · <span style="color:var(--cut,#c2185b)">${esc(r.avisos.join(', '))}</span>` : ''}</div>`; }).join('');
        activar(true);
      } catch (e) { out.innerHTML = `<span style="color:var(--cut,#c2185b)">${esc(e.message)}</span>`; }
    };
    btn.onclick = async () => {
      if (!planos) return;
      activar(false); out.insertAdjacentHTML('beforeend', '<div>Guardando…</div>');
      try {
        const r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-pin': pin.value.trim() }, body: JSON.stringify({ planos }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok || j.ok === false) throw new Error(j.error || 'Error ' + r.status);
        const mio = planos.find((p) => p.flor === FLOR);
        if (mio) guardar(CLAVE_CACHE, { siembra: adaptar(mio) });
        out.innerHTML = `<b style="color:var(--green,#3f7a2b)">Plano guardado: ${esc(planos.map((p) => p.flor).join(' y '))}.</b> Los teléfonos lo reciben en menos de 15 segundos.` + (mio ? ' Esta página se actualiza ahora.' : '');
        if (mio) setTimeout(() => location.reload(), 1500);
      } catch (e) { out.insertAdjacentHTML('beforeend', `<div style="color:var(--cut,#c2185b)">No se pudo guardar: ${esc(e.message)}</div>`); activar(true); }
    };
  }

  window.PlanoCompartido = { flor: FLOR, montarSubida, leerExcel, adaptar, revisar };
})();
