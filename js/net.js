/* Callejero (OpenStreetMap vía Overpass), grafo, ajuste a calle, rutas y localización de tramos por nombre */
import { lsGet, lsSet, idbGet, idbSet, normName, lengthM } from './util.js?v=20261229e';

/* Zona de trabajo (localidad cuyo callejero se descarga). Por defecto, Don Benito; se puede cambiar desde la pestaña Plano. */
export const DON_BENITO = { id: 'don-benito', nombre: 'Don Benito', center: [38.9565, -5.8612], bbox: [38.936, -5.884, 38.976, -5.838] };   // bbox: S, O, N, E (casco urbano Don Benito–Villanueva)
export const CFG = { ...DON_BENITO, zoom: 15, snapMax: 70 };
const NET_KEY = 'plano.callejero.v1', ZONA_KEY = 'plano.zona.v1';
/* Servidores de Overpass (gratuitos y a veces saturados): se prueban por turno y se repite la ronda si todos fallan */
const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://lz4.overpass-api.de/api/interpreter'];
const pausa = ms => new Promise(r => setTimeout(r, ms));
async function leerCache(k) { const v = await idbGet(k); if (v) return v; try { return JSON.parse(lsGet(k, 'null')); } catch { return null; } }
async function guardarCache(k, v) { if (!(await idbSet(k, v))) lsSet(k, JSON.stringify(v)); }
async function overpass(q) {
  let lastErr;
  for (let ronda = 0; ronda < 2; ronda++) {
    if (ronda) await pausa(2500);
    for (const url of OVERPASS) {
      try {
        const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 40000);
        const r = await fetch(url, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal: ctl.signal });
        clearTimeout(to); if (!r.ok) throw new Error('HTTP ' + r.status);
        return await r.json();
      } catch (err) { lastErr = err; }
    }
  }
  throw lastErr;
}
const KY = 111320; let KX = 111320 * Math.cos(CFG.center[0] * Math.PI / 180);
export function setZona(z, recordar = true) {
  Object.assign(CFG, { id: z.id, nombre: z.nombre, center: z.center, bbox: z.bbox });
  KX = 111320 * Math.cos(CFG.center[0] * Math.PI / 180);
  Object.assign(net, { ready: false, verdes: null, _man: null });
  if (recordar) { if (z.id === DON_BENITO.id) { try { localStorage.removeItem(ZONA_KEY); } catch { /* sin almacenamiento */ } } else lsSet(ZONA_KEY, JSON.stringify(z)); }
}
/* Localiza una localidad (Nominatim) y devuelve la zona: un cuadrado de unos 5 km alrededor de su centro */
export async function buscarZona(texto) {
  const r = await fetch('https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=es&q=' + encodeURIComponent(texto));
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const j = await r.json(); if (!j.length) return null;
  const lat = +j[0].lat, lon = +j[0].lon, dla = 0.022, dlo = 0.022 / Math.cos(lat * Math.PI / 180);
  return { id: lat.toFixed(3) + ',' + lon.toFixed(3), nombre: String(j[0].display_name || texto).split(',')[0].trim(), center: [lat, lon], bbox: [+(lat - dla).toFixed(5), +(lon - dlo).toFixed(5), +(lat + dla).toFixed(5), +(lon + dlo).toFixed(5)] };
}
const xy = (lat, lon) => [(lon - CFG.center[1]) * KX, (lat - CFG.center[0]) * KY];

export const net = { verdes: null, ready: false, adj: [], X: [], Y: [], lat: [], lon: [], ea: [], eb: [], el: [], en: [], names: [], lines: [], rl: [], nways: 0, _ni: null, _ne: null };

/* Proyección Mercator normalizada (0..1) */
export const merc = (lat, lon) => [(lon + 180) / 360, 0.5 - Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)) / (2 * Math.PI)];
/* Anchura de dibujo (m) según el tipo de vía */
export const anchoVia = h => (/^(motorway|trunk|primary)/.test(h) ? 13 : /^(secondary|tertiary)/.test(h) ? 10 : /^(residential|unclassified|living_street|pedestrian)/.test(h) ? 7.5 : 4.5);

/* Manzanas: cada espacio cerrado entre calles (las caras del grafo de calles), para rellenarlas de un color sólido.
 * Se descartan la cara exterior y las zonas enormes (campo abierto). Se calcula una vez por callejero. */
export function manzanas() {
  if (net._man) return net._man;
  const N = net.lat.length, nb = new Array(N), AREA_MAX = 120000, AREA_MIN = 60;
  for (let u = 0; u < N; u++) {
    const seen = new Set(), l = [];
    for (const e of net.adj[u]) { const v = e[0]; if (v !== u && !seen.has(v)) { seen.add(v); l.push(v); } }
    l.sort((a, b) => Math.atan2(net.Y[a] - net.Y[u], net.X[a] - net.X[u]) - Math.atan2(net.Y[b] - net.Y[u], net.X[b] - net.X[u]));
    nb[u] = l;
  }
  const idx = new Map(); for (let u = 0; u < N; u++) nb[u].forEach((v, i) => idx.set(u * N + v, i));
  const vis = nb.map(l => new Uint8Array(l.length)), out = [];
  for (let u = 0; u < N; u++) for (let i = 0; i < nb[u].length; i++) {
    if (vis[u][i]) continue;
    const ring = []; let a = u, k = i, g = 0;
    while (!vis[a][k] && g++ < 200000) { vis[a][k] = 1; ring.push(a); const b = nb[a][k], j = idx.get(b * N + a), L = nb[b].length; a = b; k = (j - 1 + L) % L; }
    if (ring.length < 3) continue;
    let area = 0; for (let q = 0; q < ring.length; q++) { const p1 = ring[q], p2 = ring[(q + 1) % ring.length]; area += net.X[p1] * net.Y[p2] - net.X[p2] * net.Y[p1]; }
    area /= 2; if (!(area > AREA_MIN && area < AREA_MAX)) continue;
    const mx = new Float64Array(ring.length), my = new Float64Array(ring.length); let x0 = 9, y0 = 9, x1 = -9, y1 = -9;
    ring.forEach((p, q) => { const m = merc(net.lat[p], net.lon[p]); mx[q] = m[0]; my[q] = m[1]; if (m[0] < x0) x0 = m[0]; if (m[0] > x1) x1 = m[0]; if (m[1] < y0) y0 = m[1]; if (m[1] > y1) y1 = m[1]; });
    out.push({ mx, my, b: [x0, y0, x1, y1] });
  }
  net._man = out; return out;
}

export function buildNet(ways) {
  Object.assign(net, { _man: null, ready: false, adj: [], X: [], Y: [], lat: [], lon: [], ea: [], eb: [], el: [], en: [], names: [], lines: [], rl: [], nways: ways.length, _ni: null, _ne: null });
  const idx = new Map(), nameIdx = new Map();
  const nm = s => { s = s || ''; if (!nameIdx.has(s)) { nameIdx.set(s, net.names.length); net.names.push(s); } return nameIdx.get(s); };
  const node = (id, lat, lon) => {
    let k = idx.get(id);
    if (k === undefined) { k = net.lat.length; idx.set(id, k); net.lat.push(lat); net.lon.push(lon); const [x, y] = xy(lat, lon); net.X.push(x); net.Y.push(y); net.adj.push([]); }
    return k;
  };
  for (const w of ways) {
    const g = w.g, ids = w.n, ni = nm(w.name), line = [];
    for (let i = 0; i < ids.length; i++) {
      const lat = g[2 * i], lon = g[2 * i + 1];
      line.push([lat, lon]);
      if (i === 0) continue;
      const a = node(ids[i - 1], g[2 * i - 2], g[2 * i - 1]), b = node(ids[i], lat, lon);
      if (a === b) continue;
      const len = Math.hypot(net.X[a] - net.X[b], net.Y[a] - net.Y[b]);
      if (len < 0.05) continue;
      net.ea.push(a); net.eb.push(b); net.el.push(len); net.en.push(ni);
      net.adj[a].push([b, len, ni]); net.adj[b].push([a, len, ni]);
    }
    net.lines.push(line);
    // coordenadas Mercator precalculadas para dibujar rápido
    const mx = new Float64Array(line.length), my = new Float64Array(line.length); let x0 = 9, y0 = 9, x1 = -9, y1 = -9;
    line.forEach((p, q) => { const m = merc(p[0], p[1]); mx[q] = m[0]; my[q] = m[1]; if (m[0] < x0) x0 = m[0]; if (m[0] > x1) x1 = m[0]; if (m[1] < y0) y0 = m[1]; if (m[1] > y1) y1 = m[1]; });
    net.rl.push({ m: anchoVia(w.h || ''), mx, my, b: [x0, y0, x1, y1] });
  }
  net.ready = net.ea.length > 0;
}

async function fetchOverpass() {
  const [s, w, n, e] = CFG.bbox;
  const q = `[out:json][timeout:60];way["highway"]["highway"!~"^(footway|steps|path|cycleway|bridleway|proposed|construction|corridor|elevator|platform|raceway|bus_guideway)$"]["service"!~"^(parking_aisle|driveway)$"](${s},${w},${n},${e});out geom;`;
  const j = await overpass(q), ways = [];
  for (const el of j.elements || []) {
    if (el.type !== 'way' || !el.geometry || !el.nodes || el.nodes.length !== el.geometry.length) continue;
    const g = []; for (const p of el.geometry) g.push(+p.lat.toFixed(6), +p.lon.toFixed(6));
    ways.push({ n: el.nodes, g, name: (el.tags && (el.tags.name || el.tags.ref)) || '', h: (el.tags && el.tags.highway) || '' });
  }
  if (!ways.length) throw new Error('respuesta vacía');
  return ways;
}

/* Zonas verdes (parques, jardines, césped, arbolado) para el fondo Beige: descarga aparte y caché propia */
const VERDES_KEY = 'plano.verdes.v1';
export function buildVerdes(areas) {
  net.verdes = areas.map(g => {
    const k = g.length / 2, mx = new Float64Array(k), my = new Float64Array(k); let x0 = 9, y0 = 9, x1 = -9, y1 = -9;
    for (let i = 0; i < k; i++) { const m = merc(g[2 * i], g[2 * i + 1]); mx[i] = m[0]; my[i] = m[1]; if (m[0] < x0) x0 = m[0]; if (m[0] > x1) x1 = m[0]; if (m[1] < y0) y0 = m[1]; if (m[1] > y1) y1 = m[1]; }
    return { mx, my, b: [x0, y0, x1, y1] };
  });
}
async function fetchVerdes() {
  const [s, w, n, e] = CFG.bbox, bb = `(${s},${w},${n},${e})`;
  const q = `[out:json][timeout:60];(way["leisure"~"^(park|garden|playground|recreation_ground|nature_reserve|common)$"]${bb};way["landuse"~"^(grass|forest|meadow|recreation_ground|village_green)$"]${bb};way["natural"~"^(wood|scrub|grassland)$"]${bb};);out geom;`;
  const ok = t => !!t && (/^(park|garden|playground|recreation_ground|nature_reserve|common)$/.test(t.leisure || '') || /^(grass|forest|meadow|recreation_ground|village_green)$/.test(t.landuse || '') || /^(wood|scrub|grassland)$/.test(t.natural || ''));
  const j = await overpass(q), areas = [];
  for (const el of j.elements || []) {
    if (el.type !== 'way' || !el.geometry || el.geometry.length < 4 || !ok(el.tags)) continue;
    const g = []; for (const p of el.geometry) g.push(+p.lat.toFixed(6), +p.lon.toFixed(6)); areas.push(g);
  }
  return areas;
}
let loadingV = null;
export function loadVerdes(force) {
  if (net.verdes && !force) return Promise.resolve(true);
  if (loadingV && !force) return loadingV;
  loadingV = (async () => {
    if (!force) { try { const c = await leerCache(VERDES_KEY); if (c && Array.isArray(c.areas) && (c.zona || DON_BENITO.id) === CFG.id) { buildVerdes(c.areas); return true; } } catch { /* caché corrupta */ } }
    try { const areas = await fetchVerdes(); buildVerdes(areas); await guardarCache(VERDES_KEY, { t: Date.now(), zona: CFG.id, areas }); return true; }
    catch (err) { console.warn(err); return false; }
    finally { loadingV = null; }
  })();
  return loadingV;
}

let loading = null;
/* Carga el callejero (caché local o descarga). status(texto, clase) informa del estado. */
export function loadNet(force, status = () => {}) {
  if (loading && !force) return loading;
  loading = (async () => {
    if (!force) {
      try { const c = await leerCache(NET_KEY); if (c && c.ways && c.ways.length && (c.zona || DON_BENITO.id) === CFG.id) { buildNet(c.ways); status(`Callejero: ${c.ways.length} vías`, 'ok'); return true; } } catch { /* caché corrupta */ }
    }
    status('Callejero: descargando…', '');
    try {
      const ways = await fetchOverpass();
      buildNet(ways); await guardarCache(NET_KEY, { t: Date.now(), zona: CFG.id, ways });
      status(`Callejero: ${ways.length} vías`, 'ok'); return true;
    } catch (err) {
      console.warn(err); status('Sin callejero · trazado libre', 'bad'); return false;
    } finally { loading = null; }
  })();
  return loading;
}

/* Punto más cercano sobre una calle */
export function snap(lat, lon, maxM) {
  if (!net.ready) return null;
  const [px, py] = xy(lat, lon);
  let best = Infinity, be = -1, bt = 0;
  for (let e = 0; e < net.ea.length; e++) {
    const a = net.ea[e], b = net.eb[e];
    const ax = net.X[a], ay = net.Y[a], dx = net.X[b] - ax, dy = net.Y[b] - ay;
    let t = ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy);
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const d = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
    if (d < best) { best = d; be = e; bt = t; }
  }
  if (be < 0 || best > maxM) return null;
  const a = net.ea[be], b = net.eb[be];
  return { e: be, t: bt, lat: net.lat[a] + bt * (net.lat[b] - net.lat[a]), lon: net.lon[a] + bt * (net.lon[b] - net.lon[a]) };
}
export function snapNode(k) {
  if (!net._ne) { net._ne = new Map(); for (let e = 0; e < net.ea.length; e++) { if (!net._ne.has(net.ea[e])) net._ne.set(net.ea[e], [e, 0]); if (!net._ne.has(net.eb[e])) net._ne.set(net.eb[e], [e, 1]); } }
  const r = net._ne.get(k); if (!r) return null;
  return { e: r[0], t: r[1], lat: net.lat[k], lon: net.lon[k] };
}

class Heap {
  constructor() { this.a = []; }
  get size() { return this.a.length; }
  push(d, v) { const a = this.a; a.push([d, v]); let i = a.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (a[p][0] <= a[i][0]) break; [a[p], a[i]] = [a[i], a[p]]; i = p; } }
  pop() { const a = this.a, top = a[0], last = a.pop(); if (a.length) { a[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < a.length && a[l][0] < a[m][0]) m = l; if (r < a.length && a[r][0] < a[m][0]) m = r; if (m === i) break; [a[m], a[i]] = [a[i], a[m]]; i = m; } } return top; }
}

/* Ruta más corta por calles. opts.prefer: conjunto de nombres de vía preferidos (las demás cuestan el triple). */
export function route(s1, s2, opts = {}) {
  const pref = opts.prefer, L1 = net.el[s1.e], L2 = net.el[s2.e];
  if (s1.e === s2.e) { const nm = net.names[net.en[s1.e]]; return { path: [[s1.lat, s1.lon], [s2.lat, s2.lon]], names: [{ name: nm, len: Math.abs(s1.t - s2.t) * L1 }], tramos: [{ name: nm, pts: [[s1.lat, s1.lon], [s2.lat, s2.lon]] }] }; }
  const n = net.adj.length, dist = new Float64Array(n).fill(Infinity), prev = new Int32Array(n).fill(-1), pw = new Float64Array(n), pn = new Int32Array(n);
  const h = new Heap();
  const a1 = net.ea[s1.e], b1 = net.eb[s1.e], a2 = net.ea[s2.e], b2 = net.eb[s2.e];
  dist[a1] = s1.t * L1; h.push(dist[a1], a1);
  dist[b1] = (1 - s1.t) * L1; h.push(dist[b1], b1);
  const extra = new Map([[a2, s2.t * L2], [b2, (1 - s2.t) * L2]]);
  let best = Infinity, bestNode = -1;
  while (h.size) {
    const [d, u] = h.pop();
    if (d > dist[u]) continue;
    if (d >= best) break;
    if (extra.has(u) && d + extra.get(u) < best) { best = d + extra.get(u); bestNode = u; }
    for (const [v, w, nm] of net.adj[u]) {
      const nd = d + (pref && !pref.has(nm) ? w * 3 : w);
      if (nd < dist[v]) { dist[v] = nd; prev[v] = u; pw[v] = w; pn[v] = nm; h.push(nd, v); }
    }
  }
  if (bestNode < 0) return null;
  const nodes = [], names = [{ name: net.names[net.en[s2.e]], len: extra.get(bestNode) }];
  let u = bestNode;
  for (;;) {
    nodes.push(u);
    if (prev[u] === -1) { names.push({ name: net.names[net.en[s1.e]], len: dist[u] }); break; }
    names.push({ name: net.names[pn[u]], len: pw[u] });
    u = prev[u];
  }
  nodes.reverse();
  const path = [[s1.lat, s1.lon], ...nodes.map(k => [net.lat[k], net.lon[k]]), [s2.lat, s2.lon]];
  const fwd = names.slice().reverse().map(x => x.name), tramos = [];   // un nombre por cada tramo entre puntos consecutivos
  for (let i = 0; i < path.length - 1; i++) {
    const nm = fwd[i] || '', last = tramos[tramos.length - 1];
    if (last && (last.name === nm || !nm)) last.pts.push(path[i + 1]);
    else if (last && !last.name) { last.name = nm; last.pts.push(path[i + 1]); }
    else tramos.push({ name: nm, pts: [path[i], path[i + 1]] });
  }
  return { path, names, tramos };
}


/* Buscador de calles por nombre (para ir a una calle) */
const _norm = t => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
export function searchStreets(q) {
  const k = _norm(q).trim(); if (!k || !net.ready) return [];
  const seen = new Set(), out = [];
  for (const n of net.names) { if (!n || seen.has(n)) continue; if (_norm(n).includes(k)) { seen.add(n); out.push(n); } }
  return out.sort((a, b) => a.localeCompare(b, 'es')).slice(0, 8);
}
export function streetBounds(name) {
  let s = 90, w = 180, n = -90, e = -180;
  net.names.forEach((nm, i) => { if (nm !== name) return; for (let k = 0; k < net.ea.length; k++) if (net.en[k] === i) for (const v of [net.ea[k], net.eb[k]]) { s = Math.min(s, net.lat[v]); n = Math.max(n, net.lat[v]); w = Math.min(w, net.lon[v]); e = Math.max(e, net.lon[v]); } });
  return n < s ? null : [[s, w], [n, e]];
}

/* Recupera la zona elegida la última vez */
try { const z = JSON.parse(lsGet(ZONA_KEY, 'null')); if (z && z.id && Array.isArray(z.bbox) && Array.isArray(z.center)) setZona(z, false); } catch { /* sin zona guardada */ }
