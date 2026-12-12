// Climatología in situ (Argo + Global Drifter Program) para complementar la climatología MUR.
//
// TSM: MUR es la base. Con las observaciones in situ se calcula, por celda de 1°, el sesgo
//   "in situ − MUR climatológico" (media + armónico anual si hay datos suficientes), y se
//   reduce hacia 0 cuando hay pocos datos (n / (n + shrinkN)). La climatología combinada es:
//     clim(t) = MUR(t) + sesgo(celda, t)
// Salinidad: solo Argo (salinidad práctica, PSS-78) por celdas de 2°: media + armónicos.
//
// Fuentes (verificadas 12-dic-2026):
//  - Argo: ERDDAP Ifremer, dataset ArgoFloats. Se usan valores *_adjusted en modo A/D y valores
//    en tiempo real en modo R, solo con bandera QC 1 o 2, y la medición más somera (≤ maxPres dbar).
//  - GDP: ERDDAP AOML, dataset drifter_6hour_qc (TSM interpolada cada 6 h, con control de calidad).

import { evalClim } from "./climatology.mjs";

const q = (a) => a.map(encodeURIComponent).join("&");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJson(url, tries = 4) {
  for (let k = 1; k <= tries; k++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(300_000) });
      if (res.ok) return await res.json();
      if (res.status === 404) return null; // ERDDAP: sin datos en ese recorte
      const body = await res.text().catch(() => "");
      if (/no matching results|Your query produced no matching/i.test(body)) return null;
      throw new Error(`HTTP ${res.status}`);
    } catch (e) {
      if (k === tries) throw e;
      console.log(`   reintento ${k} (${e.message})`);
      await sleep(5000 * k);
    }
  }
}

function* monthsOf(y0, y1) {
  for (let y = y0; y <= y1; y++) for (let m = 0; m < 12; m++) {
    const a = new Date(Date.UTC(y, m, 1)), b = new Date(Date.UTC(y, m + 1, 1));
    yield [a.toISOString().slice(0, 19) + "Z", b.toISOString().slice(0, 19) + "Z", `${y}-${String(m + 1).padStart(2, "0")}`];
  }
}

const good = (qc) => qc === "1" || qc === "2" || qc === 1 || qc === 2;

// ── Argo: valor más somero de cada perfil (T y S) ───────────────────────────
export async function argoSurface(cfg, bbox, y0, y1) {
  const [south, west, north, east] = bbox;
  const vars = "platform_number,cycle_number,time,latitude,longitude,position_qc,data_mode,pres,temp,temp_qc,temp_adjusted,temp_adjusted_qc,psal,psal_qc,psal_adjusted,psal_adjusted_qc";
  const profiles = [];
  for (const [t0, t1, label] of monthsOf(y0, y1)) {
    const url = `${cfg.server}/tabledap/${cfg.dataset}.json?` + q([vars, `time>=${t0}`, `time<${t1}`,
      `latitude>=${south}`, `latitude<=${north}`, `longitude>=${west}`, `longitude<=${east}`, `pres<=${cfg.maxPres}`]);
    const j = await getJson(url);
    const c = j ? Object.fromEntries(j.table.columnNames.map((n, i) => [n, i])) : null;
    const byProf = new Map();
    for (const r of j?.table?.rows || []) {
      if (!good(r[c.position_qc])) continue;
      const mode = String(r[c.data_mode] || "R").trim();
      const adj = mode === "A" || mode === "D";
      const T = adj ? r[c.temp_adjusted] : r[c.temp], Tq = adj ? r[c.temp_adjusted_qc] : r[c.temp_qc];
      const S = adj ? r[c.psal_adjusted] : r[c.psal], Sq = adj ? r[c.psal_adjusted_qc] : r[c.psal_qc];
      const key = `${r[c.platform_number]}|${r[c.cycle_number]}`;
      let p = byProf.get(key);
      if (!p) byProf.set(key, (p = { t: r[c.time], lat: r[c.latitude], lon: r[c.longitude], tp: Infinity, sp: Infinity, T: null, S: null }));
      const pres = r[c.pres];
      if (Number.isFinite(T) && good(Tq) && T > -2 && T < 35 && pres < p.tp) { p.tp = pres; p.T = T; }
      if (Number.isFinite(S) && good(Sq) && S > 2 && S < 41 && pres < p.sp) { p.sp = pres; p.S = S; }
    }
    let nT = 0, nS = 0;
    for (const p of byProf.values()) {
      if (p.T == null && p.S == null) continue;
      profiles.push({ t: p.t, lat: p.lat, lon: p.lon, T: p.T, S: p.S });
      if (p.T != null) nT++; if (p.S != null) nS++;
    }
    console.log(`   Argo ${label}: ${byProf.size} perfiles, ${nT} con T, ${nS} con S`);
  }
  return profiles;
}

// ── GDP: medias diarias por boya (reduce la autocorrelación de los datos cada 6 h) ──
export async function gdpDaily(cfg, bbox, y0, y1) {
  const [south, west, north, east] = bbox;
  const out = [];
  for (const [t0, t1, label] of monthsOf(y0, y1)) {
    const url = `${cfg.server}/tabledap/${cfg.dataset}.json?` + q(["ID,time,latitude,longitude,sst", `time>=${t0}`, `time<${t1}`,
      `latitude>=${south}`, `latitude<=${north}`, `longitude>=${west}`, `longitude<=${east}`, "sst>=-2", "sst<=35"]);
    const j = await getJson(url);
    const day = new Map();
    for (const [id, t, lat, lon, v] of j?.table?.rows || []) {
      if (!Number.isFinite(v)) continue;
      const k = `${id}|${String(t).slice(0, 10)}`;
      let d = day.get(k);
      if (!d) day.set(k, (d = { t: `${String(t).slice(0, 10)}T12:00:00Z`, n: 0, lat: 0, lon: 0, v: 0 }));
      d.n++; d.lat += lat; d.lon += lon; d.v += v;
    }
    for (const d of day.values()) out.push({ t: d.t, lat: d.lat / d.n, lon: d.lon / d.n, T: d.v / d.n });
    console.log(`   GDP ${label}: ${j?.table?.rows?.length || 0} datos, ${day.size} días-boya`);
  }
  return out;
}

// ── utilidades de grilla ──────────────────────────────────────────────────
export function makeGrid(bbox, d) {
  const [south, west, north, east] = bbox;
  const nLat = Math.round((north - south) / d), nLon = Math.round((east - west) / d);
  return { lat0: south + d / 2, lon0: west + d / 2, d, nLat, nLon }; // centros de celda
}
export function cellIndex(g, lat, lon) {
  const i = Math.floor((lat - (g.lat0 - g.d / 2)) / g.d), j = Math.floor((lon - (g.lon0 - g.d / 2)) / g.d);
  return i < 0 || j < 0 || i >= g.nLat || j >= g.nLon ? -1 : i * g.nLon + j;
}
const monthsCovered = (pts) => new Set(pts.map((p) => new Date(p.t).getUTCMonth())).size;
const r3 = (x) => Math.round(x * 1000) / 1000;

// Ajuste de media + K armónicos (K = 0…3) con datos puntuales
function fitFew(points, K) {
  if (K === 0) return [points.reduce((a, p) => a + p.v, 0) / points.length, 0, 0, 0, 0, 0, 0];
  const m = 1 + 2 * K;
  const A = Array.from({ length: m }, () => new Array(m).fill(0)), b = new Array(m).fill(0);
  for (const { t, v } of points) {
    const d = new Date(t), y = d.getUTCFullYear();
    const x = 2 * Math.PI * (d - Date.UTC(y, 0, 1)) / (Date.UTC(y + 1, 0, 1) - Date.UTC(y, 0, 1));
    const bs = [1]; for (let k = 1; k <= K; k++) bs.push(Math.cos(k * x), Math.sin(k * x));
    for (let i = 0; i < m; i++) { b[i] += bs[i] * v; for (let j = 0; j < m; j++) A[i][j] += bs[i] * bs[j]; }
  }
  // Gauss simple
  const M = A.map((r, i) => [...r, b[i]]);
  for (let i = 0; i < m; i++) {
    let p = i; for (let k = i + 1; k < m; k++) if (Math.abs(M[k][i]) > Math.abs(M[p][i])) p = k;
    if (Math.abs(M[p][i]) < 1e-9) return null;
    [M[i], M[p]] = [M[p], M[i]];
    for (let k = i + 1; k < m; k++) { const f = M[k][i] / M[i][i]; for (let j = i; j <= m; j++) M[k][j] -= f * M[i][j]; }
  }
  const x = new Array(m).fill(0);
  for (let i = m - 1; i >= 0; i--) { let s = M[i][m]; for (let j = i + 1; j < m; j++) s -= M[i][j] * x[j]; x[i] = s / M[i][i]; }
  return [...x, ...new Array(7 - m).fill(0)];
}

// Elige cuántos armónicos según la cantidad y cobertura estacional de los datos
function chooseK(points, rules) {
  const n = points.length, mc = monthsCovered(points);
  for (const r of rules) if (n >= r.n && mc >= r.months) return r.K;
  return null;
}

// ── TSM: sesgo in situ − MUR por celda ─────────────────────────────────────
export function sstBiasGrid(obs, murCoefAt, cfg) {
  const g = makeGrid(cfg.bbox, cfg.cell);
  const cells = Array.from({ length: g.nLat * g.nLon }, () => []);
  let used = 0;
  for (const o of obs) {
    if (!Number.isFinite(o.T)) continue;
    const idx = cellIndex(g, o.lat, o.lon);
    if (idx < 0) continue;
    const coef = murCoefAt(o.lat, o.lon);
    if (!coef) continue;
    const res = o.T - evalClim(coef, o.t);
    if (Math.abs(res) > cfg.maxAbsResidual) continue; // descarta valores aberrantes
    cells[idx].push({ t: o.t, v: res }); used++;
  }
  const bias = cells.map((pts) => {
    const K = chooseK(pts, cfg.rules);
    if (K == null) return null;
    const c = fitFew(pts, K);
    if (!c) return null;
    const w = pts.length / (pts.length + cfg.shrinkN); // se reduce hacia 0 con pocos datos
    return { coef: c.map((x) => r3(x * w)), n: pts.length };
  });
  return { ...g, used, cells: bias };
}

// ── Salinidad Argo por celda ────────────────────────────────────────────────
export function sssGrid(profiles, cfg) {
  const g = makeGrid(cfg.bbox, cfg.cell);
  const cells = Array.from({ length: g.nLat * g.nLon }, () => []);
  for (const p of profiles) {
    if (!Number.isFinite(p.S)) continue;
    const idx = cellIndex(g, p.lat, p.lon);
    if (idx >= 0) cells[idx].push({ t: p.t, v: p.S });
  }
  const out = cells.map((pts) => {
    const K = chooseK(pts, cfg.rules);
    if (K == null) return null;
    // descarta valores a más de 4 desviaciones de la mediana de la celda
    const s = [...pts.map((p) => p.v)].sort((a, b) => a - b), med = s[s.length >> 1];
    const mad = s.map((v) => Math.abs(v - med)).sort((a, b) => a - b)[s.length >> 1] || 0.05;
    const kept = pts.filter((p) => Math.abs(p.v - med) <= 4 * 1.4826 * mad);
    const c = fitFew(kept, chooseK(kept, cfg.rules) ?? 0);
    return c ? { coef: c.map(r3), n: kept.length } : null;
  });
  return { ...g, cells: out };
}

// Valor de una grilla de celdas en (lat, lon) – celda que contiene el punto
export function cellCoef(g, lat, lon) {
  if (!g) return null;
  const idx = cellIndex(g, lat, lon);
  return idx < 0 ? null : g.cells[idx]?.coef || null;
}
