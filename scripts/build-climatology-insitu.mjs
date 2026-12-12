// Climatología in situ (Argo + Global Drifter Program), 2003–2025.
// Requiere que ya exista la climatología MUR (climatology/mur_2003_2025.json).
// Resultado: climatology/insitu_2003_2025.json con
//   - sst: sesgo "in situ − MUR" por celda de 1° (se suma a MUR para la anomalía)
//   - sss: climatología de salinidad superficial Argo por celda de 2°
// Uso:  node scripts/build-climatology-insitu.mjs
import { mkdir, writeFile, readFile } from "node:fs/promises";
import config from "../sensors.config.mjs";
import { gridCoef } from "../lib/climatology.mjs";
import { argoSurface, gdpDaily, sstBiasGrid, sssGrid } from "../lib/insitu.mjs";

const cfg = config.insitu;
const mur = JSON.parse(await readFile(new URL(`../${config.climatology.file}`, import.meta.url), "utf8"));
console.log(`MUR: ${mur.startYear}–${mur.endYear}, grilla ${mur.grid.nLat}×${mur.grid.nLon}`);

console.log("== Descargando Argo y GDP (en paralelo) ==");
const [argo, gdp] = await Promise.all([
  argoSurface(cfg.argo, cfg.sst.bbox, cfg.startYear, cfg.endYear),
  gdpDaily(cfg.gdp, cfg.sst.bbox, cfg.startYear, cfg.endYear),
]);
console.log(`Argo: ${argo.length} perfiles; GDP: ${gdp.length} días-boya`);

console.log("== TSM: sesgo in situ − MUR ==");
const murAt = (lat, lon) => gridCoef(mur.grid, lat, lon);
const obs = [...argo.filter((p) => p.T != null), ...gdp];
const sst = sstBiasGrid(obs, murAt, cfg.sst);
const okT = sst.cells.filter(Boolean);
const meanB = okT.reduce((a, c) => a + c.coef[0], 0) / (okT.length || 1);
console.log(`${sst.used} observaciones usadas; ${okT.length} de ${sst.cells.length} celdas con sesgo; sesgo medio ${meanB.toFixed(2)} °C`);

console.log("== Salinidad Argo ==");
const sss = sssGrid(argo, cfg.sss);
const okS = sss.cells.filter(Boolean);
console.log(`${okS.length} de ${sss.cells.length} celdas con climatología de salinidad`);
if (okS.length) {
  const m = okS.map((c) => c.coef[0]);
  console.log(`salinidad media por celda: ${Math.min(...m).toFixed(2)} a ${Math.max(...m).toFixed(2)}`);
}

const out = {
  startYear: cfg.startYear, endYear: cfg.endYear, createdAt: new Date().toISOString(),
  source: `Argo (${cfg.argo.dataset}, Ifremer ERDDAP; QC 1-2, ≤${cfg.argo.maxPres} dbar) + Global Drifter Program (${cfg.gdp.dataset}, AOML ERDDAP), ${cfg.startYear}–${cfg.endYear}`,
  counts: { argoProfiles: argo.length, argoWithS: argo.filter((p) => p.S != null).length, gdpBuoyDays: gdp.length },
  sst, sss,
};
const file = new URL(`../${cfg.file}`, import.meta.url);
await mkdir(new URL(".", file), { recursive: true });
await writeFile(file, JSON.stringify(out));
console.log(`Guardado ${cfg.file}`);
