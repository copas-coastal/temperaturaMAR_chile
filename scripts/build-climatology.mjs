// Calcula la climatología MUR 2003–2025 y la guarda en climatology/mur_2003_2025.json.
// Se ejecuta una sola vez (workflow "Calcular climatologia MUR 2003-2025").
import { mkdir, writeFile } from "node:fs/promises";
import config from "../sensors.config.mjs";
import { collectSST } from "../lib/sources.mjs";
import { fitHarmonics, nearestOceanPixel, siteSeries, gridSeries } from "../lib/climatology.mjs";

const cfg = config.climatology;
const nMonths = (cfg.endYear - cfg.startYear + 1) * 12;
const out = {
  startYear: cfg.startYear, endYear: cfg.endYear,
  source: `MUR SST v4.1 mensual (${cfg.dataset}, NOAA CoastWatch ERDDAP), ${cfg.startYear}–${cfg.endYear}; media + 3 armónicos`,
  createdAt: new Date().toISOString(),
  sites: {}, grid: null,
};

// 1) Sitios fijos: posición actual de boyas COPAS y estaciones SHOA
console.log("== Sitios fijos ==");
const data = await collectSST({ ...config, erddap: [] }, process.env);
const sites = data.sensors.filter((s) => s.climKey && Number.isFinite(s.lat) && Number.isFinite(s.lon));
for (const s of sites) {
  const pos = cfg.siteOverrides?.[s.climKey] || { lat: s.lat, lon: s.lon };
  try {
    const px = await nearestOceanPixel(cfg, pos.lat, pos.lon);
    if (!px) { console.log(`- ${s.climKey}: sin píxel de océano cercano`); continue; }
    const pts = await siteSeries(cfg, px.lat, px.lon);
    const fit = pts.length >= cfg.minMonths ? fitHarmonics(pts) : null;
    if (!fit) { console.log(`- ${s.climKey}: solo ${pts.length}/${nMonths} meses válidos`); continue; }
    out.sites[s.climKey] = { lat: pos.lat, lon: pos.lon, pixLat: px.lat, pixLon: px.lon, km: +px.km.toFixed(2), ...fit, rmse: +fit.rmse.toFixed(3) };
    const amp = Math.hypot(fit.coef[1], fit.coef[2]);
    console.log(`- ${s.climKey}: píxel a ${px.km.toFixed(1)} km, ${pts.length}/${nMonths} meses, media ${fit.coef[0].toFixed(2)} °C, amplitud anual ${amp.toFixed(2)} °C, rmse ${fit.rmse.toFixed(2)}`);
  } catch (e) {
    console.log(`- ${s.climKey}: error ${e.message}`);
  }
}

// 2) Grilla 0,25° para plataformas móviles
console.log("== Grilla ==");
const cells = await gridSeries(cfg);
const lats = [...new Set([...cells.keys()].map((k) => +k.split(",")[0]))].sort((a, b) => a - b);
const lons = [...new Set([...cells.keys()].map((k) => +k.split(",")[1]))].sort((a, b) => a - b);
const grid = { lat0: lats[0], lon0: lons[0], dLat: +(lats[1] - lats[0]).toFixed(4), dLon: +(lons[1] - lons[0]).toFixed(4),
  nLat: lats.length, nLon: lons.length, coef: [] };
let ok = 0;
for (const la of lats) for (const lo of lons) {
  const pts = cells.get(`${la},${lo}`) || [];
  const fit = pts.length >= cfg.minMonths ? fitHarmonics(pts) : null;
  grid.coef.push(fit ? fit.coef : null);
  if (fit) ok++;
}
out.grid = grid;
console.log(`grilla ${grid.nLat}×${grid.nLon}, ${ok} celdas de océano con climatología`);

const file = new URL(`../${cfg.file}`, import.meta.url);
await mkdir(new URL(".", file), { recursive: true });
await writeFile(file, JSON.stringify(out));
console.log(`Guardado ${cfg.file}: ${Object.keys(out.sites).length} sitios + grilla`);
