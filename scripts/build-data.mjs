// COPAS TSM Chile – genera public/data/sst.json con las últimas lecturas.
// Lo ejecuta la GitHub Action cada ~15-30 minutos (SOFAR_TOKEN y SOFAR_SPOTTERS vienen de los Secrets).
import { mkdir, writeFile, readFile } from "node:fs/promises";
import sensors from "../sensors.config.mjs";
import { collectSST, zoneOf } from "../lib/sources.mjs";
import { applyAnomalies } from "../lib/climatology.mjs";

const out = new URL("../public/data/sst.json", import.meta.url);
const data = await collectSST(sensors, process.env);

// Si una fuente no respondió, reutilizar sus últimos datos publicados (se pondrán en gris
// solos cuando pasen su límite de antigüedad).
if (data.failed?.length) {
  const repo = process.env.GITHUB_REPOSITORY; // "usuario/repositorio" dentro de GitHub Actions
  const prevUrl = process.env.PREVIOUS_DATA_URL ||
    (repo ? `https://${repo.split("/")[0].toLowerCase()}.github.io/${repo.split("/")[1]}/data/sst.json` : null);
  let prev = null;
  try { if (prevUrl) prev = await (await fetch(`${prevUrl}?t=${Date.now()}`)).json(); }
  catch (e) { console.log(`No se pudieron leer los datos anteriores (${e.message})`); }
  // Los mensajes técnicos quedan solo en el registro de Actions; la página muestra un aviso simple.
  for (const f of data.failed) {
    const old = (prev?.sensors || []).filter((s) => f.cats.includes(s.category) && s.latest);
    if (old.length) {
      data.sensors.push(...old.map((s) => ({ ...s, cached: true, zone: zoneOf(sensors.zones, s.lat) })));
      data.errors = data.errors.map((m) => m.startsWith(f.label)
        ? `${f.label} no responde en este momento; se muestran sus últimos datos disponibles.` : m);
      console.log(`[${f.label}] se reutilizan ${old.length} sensores de la publicación anterior`);
    }
  }
  data.sensors = data.sensors.map((s, i) => ({ ...s, id: `s${i + 1}` }));
}
delete data.failed;
// Anomalías (solo si están activadas en sensors.config.mjs y existe la climatología elegida)
const readJson = async (f) => JSON.parse(await readFile(new URL(`../${f}`, import.meta.url), "utf8"));
if (!sensors.anomalyEnabled) console.log("Anomalías: desactivadas (anomalyEnabled: false)");
else if ((sensors.anomalyReference || "mur") === "oisst") {
  try {
    const clim = await readJson(sensors.oisst.file);
    applyAnomalies(data, clim, null); // OISST ya es una grilla de 0,25°: sin sesgo in situ
    console.log(`Anomalías: climatología ${clim.shortName} ${clim.startYear}–${clim.endYear}`);
  } catch (e) {
    console.log(`Anomalías: no se pudo leer ${sensors.oisst.file} (${e.message})`);
  }
} else try {
  const clim = await readJson(sensors.climatology.file);
  let insitu = null;
  try { insitu = await readJson(sensors.insitu.file); } catch {}
  applyAnomalies(data, clim, insitu);
  console.log(`Anomalías: climatología MUR ${clim.startYear}–${clim.endYear}${insitu ? " + sesgo in situ (Argo + GDP)" : ""}`);
} catch {
  console.log("Anomalías: aún no hay climatología (correr el workflow 'Calcular climatologia MUR 2003-2025')");
}
await mkdir(new URL(".", out), { recursive: true });
await writeFile(out, JSON.stringify(data));
console.log(`sst.json: ${data.sensors.length} sensores, errores=${(data.errors || []).length}`);
for (const s of data.sensors) console.log(` - ${s.name}: ${s.latest ? `${s.latest.v} °C @ ${s.latest.t}` : s.error}`);
