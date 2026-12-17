# COPAS TSM Chile

Sitio web para celular que muestra la **última temperatura superficial del mar (TSM) medida in situ** a lo largo de Chile, de Arica (17°S) al Cabo de Hornos (55°S): estaciones del SHOA, boyas COPAS, embarcaciones pesqueras (FVON), boyas de deriva, flotadores Argo y buques (GTS). Incluye un promedio por macrozona (Norte, Centro, Sur, Austral), un mapa con batimetría GEBCO, una lista por fuente o por zona con la tendencia reciente, y el modo **Anomalía** respecto de la climatología MUR 2003–2025. Se publica con GitHub Pages y se actualiza con GitHub Actions.

Basado en el código de TSM Biobío.

```
public/                          la página (index.html con los estilos, app.js, logos, icono)
lib/sources.mjs                  descarga y normaliza cada fuente
lib/climatology.mjs              climatología MUR y anomalías
scripts/build-data.mjs           genera public/data/sst.json
scripts/build-climatology.mjs    calcula la climatología (una vez)
sensors.config.mjs               configuración: área, macrozonas, fuentes
.github/workflows/pages.yml      actualiza los datos y publica el sitio
.github/workflows/climatology.yml  calcula la climatología MUR (manual)
server.mjs                       para probar en el computador
```

## Publicarlo (una sola vez)

1. Crea en GitHub un repositorio **público** llamado `COPAS_TSM_Chile` y sube todos los archivos (sin `.env`). Si el explorador oculta la carpeta `.github`, créala con "Add file → Create new file" escribiendo `.github/workflows/pages.yml`.
2. **Settings → Secrets and variables → Actions**: crea `SOFAR_TOKEN` (token de Sofar) y `SOFAR_SPOTTERS` (boyas COPAS, formato `Nombre1=SPOT-XXXXXX;Nombre2=SPOT-YYYYYY`). Son los mismos valores del repositorio del Biobío. Sin ellos el sitio funciona igual, pero sin boyas COPAS.
3. **Settings → Pages → Source: GitHub Actions**.
4. **Actions → "Actualizar y publicar TSM Chile" → Run workflow**. El sitio queda en `https://danarvaez.github.io/COPAS_TSM_Chile/`.
5. **Actions → "Calcular climatologia MUR 2003-2025" → Run workflow** (una vez; puede tardar 1–3 horas por el área grande). Hasta que termine, el botón "Anomalía" aparece desactivado.
6. (Recomendado) En cron-job.org, igual que en el Biobío, un disparo cada 30 min con POST a
   `https://api.github.com/repos/danarvaez/COPAS_TSM_Chile/actions/workflows/pages.yml/dispatches`
   con cuerpo `{"ref":"main"}` y un token fine-grained de este repositorio (permiso Actions: Read and write), porque GitHub retrasa o descarta ejecuciones programadas.

## Fuentes (verificadas el 12-dic-2026)

| Categoría | Fuente | Gris después de |
|---|---|---|
| Estaciones SHOA | Lista `tsm_estaciones.json` (50 estaciones) + servicio del visualizador www.shoa.cl/temp/. Se usan las 47 dentro de 17–56°S y 66–81°W (incluye Juan Fernández e Isla San Félix; quedan fuera Isla de Pascua y las bases antárticas). Se excluye Villarrica (lago). `DATO` en milésimas de °C, `FECHA` en UTC. | 6 h |
| Boyas COPAS | API Sofar (secrets `SOFAR_TOKEN`, `SOFAR_SPOTTERS`) | 6 h |
| Embarcaciones pesqueras | ERDDAP FVON `FVON_Profile_FV_NRT`, lectura más somera (≤5 m) del último perfil de cada embarcación | 3 días |
| Deriva, Argo, buques, boyas fondeadas | ERDDAP NOAA OSMC `OSMC_30day`, 17–56°S, 66–90°W, último dato de cada plataforma (`orderByMax`) | 1 día / 11 días / 2 días / 1 día |

Notas:
- OSMC ahora también entrega los tipos `DRIFTING BUOYS (GENERIC)`, `SHIPS (GENERIC)`, `VOLUNTEER OBSERVING SHIPS (GENERIC)` y `MOORED BUOYS (GENERIC)`; están incluidos en `sensors.config.mjs`.
- Las consultas al SHOA se hacen de a 3 a la vez (`shoa.concurrency`) para no sobrecargar su servidor.
- Rango válido: SHOA 4–30 °C, FVON 4–28 °C, GTS 2–30 °C. Los valores fuera de rango se descartan.
- Si una fuente no responde, la página muestra un aviso simple y los últimos datos publicados de esa fuente (se ponen en gris solos cuando pasan su límite).
- Los números de serie e IDs de plataforma no se publican: en `data/sst.json` los sensores se llaman "Boya de deriva 1", "Embarcación pesquera 2", etc.

## Macrozonas

Definidas en `sensors.config.mjs` (`zones`): Norte 17–30°S, Centro 30–38°S, Sur 38–44°S, Austral 44–56°S. El promedio de cada zona usa solo los sensores con dato reciente al este de 76°W (`zoneAverageMinLon`), para que las boyas de deriva mar adentro no lo distorsionen. La lista se puede agrupar por fuente o por zona.

## Climatología MUR (modo Anomalía)

Igual que en el Biobío (media + 3 armónicos sobre medias mensuales `jplMURSST41mday` 2003–2025), ahora con:
- sitios fijos: todas las estaciones SHOA y boyas COPAS (píxel MUR de océano más cercano);
- grilla 0,25° en 17–56°S, 66–90°W para plataformas móviles.

En el registro del workflow aparece a qué distancia quedó el píxel de cada sitio. En fiordos y canales australes (Puerto Edén, Puerto Natales, Caleta Meteoro, Puerto Chacabuco, Puerto Aguirre, Castro, Puerto Montt) MUR es poco confiable; si un píxel queda lejos o no es representativo, fija otra posición en `climatology.siteOverrides`.

## Probar en el computador

Node.js 22.9 o superior:

```bash
cp .env.example .env      # pon tus valores reales
npm start                 # http://localhost:8080
```

## Climatología in situ (Argo + Global Drifter Program) y salinidad

`scripts/build-climatology-insitu.mjs` (o el workflow "Calcular climatologia in situ Argo GDP") se corre **después** de la climatología MUR y guarda `climatology/insitu_2003_2025.json`:

- **TSM:** con los perfiles Argo (medición más somera ≤10 dbar, banderas QC 1–2, valores ajustados en modo A/D) y las boyas del GDP (`drifter_6hour_qc`, medias diarias por boya) se calcula el sesgo "in situ − MUR" en celdas de 1° (media, más el ciclo anual si hay datos todo el año). El sesgo se reduce hacia 0 cuando hay pocos datos (× n/(n+20)). La anomalía usa entonces `MUR + sesgo`.
- **Salinidad:** climatología de salinidad superficial solo con Argo, en celdas de 2° (media + hasta 2 armónicos según los datos).
- **SHOA:** el servicio en tiempo real no entrega historia (rechaza consultas de más de unos días), así que las estaciones costeras necesitan las series históricas del SHOA (cendhoc@shoa.cl).

Fuentes: Argo, ERDDAP Ifremer `ArgoFloats`; GDP, ERDDAP AOML `drifter_6hour_qc` (datos hasta mediados de 2025).

## Notebook de Jupyter (alternativa a los workflows)

`notebooks/climatologia_tsm_chile.ipynb` hace lo mismo que los dos workflows de climatología (MUR + Argo + GDP + salinidad) en Python, guarda `climatology/mur_2003_2025.json` y `climatology/insitu_2003_2025.json` con el mismo formato, y dibuja un mapa de revisión (`climatology/revision_climatologia.png`). Las descargas quedan en `climatology/cache/` (no se sube a GitHub), así que se puede cortar y retomar. Requiere numpy, requests y matplotlib.

## Modo Anomalía (climatología OISST, años neutros)

El selector Temperatura | Anomalía está activado (`anomalyEnabled: true`) y usa por defecto la **climatología mensual OISST v2.1 1982–2025 calculada solo con meses neutros según RONI** (sin El Niño ni La Niña), grilla de 0,25° en 17–56°S, 66–85°W (`anomalyReference: "oisst"` en `sensors.config.mjs`).

- `climatology/oisst_neutros_1982_2025.json` se genera una vez desde el NetCDF con
  `python scripts/convert-oisst-climatology.py climatologia_mensual_OISST_neutros_Chile_1982_2025.nc` (requiere numpy y netCDF4).
- En cada celda se ajusta media + 3 armónicos a las 12 medias mensuales (con corrección por promediar un mes), para que la climatología cambie suavemente día a día. El ajuste reproduce las medias mensuales con un error típico de 0,05 °C (máx. ~0,14 °C).
- Anomalía = medición in situ − climatología de la celda de océano más cercana, para la fecha de la medición. No se aplica el sesgo in situ (es solo para MUR).
- Sin anomalía: plataformas al oeste de ~85°W y las estaciones de Puerto Edén y Puerto Natales (fiordos sin celda OISST cercana).
- Para volver a la climatología MUR cuando esté calculada: `anomalyReference: "mur"`.
