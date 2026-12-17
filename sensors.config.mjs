// ─────────────────────────────────────────────────────────────
//  COPAS TSM Chile – configuración de fuentes
//  Área: costa de Chile continental e islas oceánicas cercanas, 17–56°S.
//  Los secretos (token de Sofar, números de serie de las boyas) van en
//  los Secrets de GitHub, NUNCA en este archivo (el repositorio es público).
// ─────────────────────────────────────────────────────────────

export default {
  // Área del mapa y recuadro general. [sur, oeste, norte, este]
  region: {
    name: "Chile · 17°S a 55°S",
    bbox: [-56, -81, -17, -66],
  },

  // Macrozonas (por latitud) para el resumen y para agrupar la lista.
  // north/south en grados (negativos = sur). Se evalúan en orden.
  zones: [
    { key: "norte",   name: "Norte",   north: -17, south: -30 },   // Arica – Coquimbo
    { key: "centro",  name: "Centro",  north: -30, south: -38 },   // La Serena – Biobío
    { key: "sur",     name: "Sur",     north: -38, south: -44 },   // Araucanía – Chiloé
    { key: "austral", name: "Austral", north: -44, south: -56 },   // Aysén – Magallanes
  ],
  // El promedio de cada macrozona usa solo sensores al este de esta longitud
  // (cerca de la costa), para que las boyas de deriva lejanas no lo distorsionen.
  zoneAverageMinLon: -76,

  // Modo "Anomalía" en la página (selector Temperatura | Anomalía).
  anomalyEnabled: true,
  // Climatología de referencia para la anomalía:
  //   "oisst" = climatología mensual OISST v2.1 1982–2025, solo meses neutros (sin El Niño ni La Niña)
  //   "mur"   = climatología MUR 2003–2025 (+ sesgo in situ), cuando se haya calculado
  anomalyReference: "oisst",

  // ── Climatología OISST (años neutros) ───────────────────────────────────
  // Se genera UNA vez desde el NetCDF con scripts/convert-oisst-climatology.py.
  // Grilla 0,25° en 17–56°S, 66–85°W (al oeste de 85°W no hay anomalía).
  oisst: {
    file: "climatology/oisst_neutros_1982_2025.json",
  },

  // Horas de historia para las líneas de tendencia.
  historyHours: 72,

  // Una lectura más antigua que esto se muestra en gris (si la fuente no define otro límite).
  staleAfterHours: 6,

  // ── Boyas COPAS (Sofar Spotters) ───────────────────────────
  // Token: secret SOFAR_TOKEN. Boyas: secret SOFAR_SPOTTERS con el formato
  //   Nombre1=SPOT-XXXXXX;Nombre2=SPOT-YYYYYY
  sofar: {
    enabled: true,
    autoDiscover: false,
    spotters: [],
  },

  // ── Climatología MUR para el modo "Anomalía" ─────────────────────────────
  // Se calcula UNA vez con el workflow "Calcular climatologia MUR 2003-2025" (pestaña Actions).
  climatology: {
    file: "climatology/mur_2003_2025.json",
    server: "https://coastwatch.pfeg.noaa.gov/erddap",
    dataset: "jplMURSST41mday",     // MUR SST v4.1, medias mensuales, 0,01°
    startYear: 2003,
    endYear: 2025,
    minMonths: 200,                 // mínimo de meses válidos (de 276) para aceptar un punto
    // Grilla para plataformas móviles: 17–56°S, 66–90°W, cada 25 píxeles (0,25°)
    grid: { bbox: [-56, -90, -17, -66], stride: 25 },
    // Si el píxel automático de un sitio costero no es representativo (bahías, fiordos),
    // fija aquí otra posición:  "shoa:PNAT": { lat: -51.75, lon: -72.55 },
    siteOverrides: {},
  },

  // ── Climatología in situ (Argo + Global Drifter Program) ─────────────────
  // Se calcula con scripts/build-climatology-insitu.mjs DESPUÉS de la climatología MUR.
  // TSM: sesgo "in situ − MUR" por celda de 1°, que se suma a MUR (clim = MUR + sesgo).
  // Salinidad: climatología solo con Argo por celda de 2°.
  insitu: {
    file: "climatology/insitu_2003_2025.json",
    startYear: 2003,
    endYear: 2025,
    argo: { server: "https://erddap.ifremer.fr/erddap", dataset: "ArgoFloats", maxPres: 10 },          // dbar
    gdp:  { server: "https://erddap.aoml.noaa.gov/gdp/erddap", dataset: "drifter_6hour_qc" },
    sst: {
      bbox: [-56, -90, -17, -66], cell: 1,        // celdas de 1°
      maxAbsResidual: 6,                           // °C: residuos mayores se descartan
      shrinkN: 20,                                 // sesgo × n/(n+20): poca confianza con pocos datos
      // armónicos según cantidad de datos (n) y meses del año cubiertos
      rules: [{ K: 1, n: 60, months: 10 }, { K: 0, n: 10, months: 3 }],
    },
    sss: {
      bbox: [-56, -90, -17, -66], cell: 2,        // celdas de 2°
      rules: [{ K: 2, n: 80, months: 12 }, { K: 1, n: 30, months: 9 }, { K: 0, n: 10, months: 3 }],
    },
  },

  // ── SHOA – Red Mareográfica Nacional (sensor de temperatura del agua) ──
  // Se toman TODAS las estaciones de la lista oficial del visualizador del SHOA
  // (tsm_estaciones.json) que estén dentro de `bbox`, salvo las de `exclude`.
  shoa: {
    enabled: true,
    bbox: [-56, -81, -17, -66],     // deja fuera Isla de Pascua y las bases antárticas
    exclude: ["VILL"],              // VILL = Villarrica (lago, no es mar)
    historyHours: 48,
    staleAfterHours: 6,
    validRange: [4, 30],            // °C – descarta valores imposibles
    concurrency: 3,                 // consultas simultáneas al servidor del SHOA (no sobrecargarlo)
  },

  // ── ERDDAP ────────────────────────────────────────────────
  erddap: [
    // GTS vía el ERDDAP de NOAA OSMC: último valor de TSM de cada plataforma en 17–56°S, 66–90°W.
    // Los tipos son los valores exactos de platform_type en OSMC_30day (verificados dic-2026;
    // existen variantes "(GENERIC)" además de los nombres de siempre).
    {
      name: "GTS",
      failLabel: "GTS (NOAA OSMC)",
      server: "https://osmc.noaa.gov/erddap",
      datasetId: "OSMC_30day",
      mode: "latestByPlatform",
      tempVar: "sst",
      groupVar: "platform_code",
      typeVar: "platform_type",
      orderByMax: true,               // el servidor entrega solo la última fila de cada plataforma
      types: {
        "DRIFTING BUOYS":                      { category: "gdp",    label: "Boya de deriva", source: "Global Drifter Program (GTS · NOAA OSMC)", staleAfterHours: 24 },
        "DRIFTING BUOYS (GENERIC)":            { category: "gdp",    label: "Boya de deriva", source: "Boya de deriva (GTS · NOAA OSMC)",         staleAfterHours: 24 },
        "PROFILING FLOATS AND GLIDERS":        { category: "argo",   label: "Flotador Argo",  source: "Argo (GTS · NOAA OSMC)",                   staleAfterHours: 24 * 11 },
        "VOLUNTEER OBSERVING SHIPS":           { category: "buques", label: "Buque VOS",      source: "Buque de observación voluntaria (GTS)",    staleAfterHours: 48 },
        "VOLUNTEER OBSERVING SHIPS (GENERIC)": { category: "buques", label: "Buque VOS",      source: "Buque de observación voluntaria (GTS)",    staleAfterHours: 48 },
        "SHIPS":                               { category: "buques", label: "Buque",          source: "Buque (GTS · NOAA OSMC)",                  staleAfterHours: 48 },
        "SHIPS (GENERIC)":                     { category: "buques", label: "Buque",          source: "Buque (GTS · NOAA OSMC)",                  staleAfterHours: 48 },
        "MOORED BUOYS":                        { category: "otros",  label: "Boya fondeada",  source: "Boya fondeada (GTS · NOAA OSMC)",          staleAfterHours: 24 },
        "MOORED BUOYS (GENERIC)":              { category: "otros",  label: "Boya fondeada",  source: "Boya fondeada (GTS · NOAA OSMC)",          staleAfterHours: 24 },
      },
      bbox: [-56, -90, -17, -66],
      validRange: [2, 30],            // °C
      historyHours: 24 * 10,          // Argo perfila cada ~10 días
    },
    // FVON – perfiles de temperatura de sensores en artes de pesca (tiempo casi real).
    // Por cada embarcación (WMO_ID) se muestra solo la lectura más somera (≤ maxDepth) de su último perfil.
    {
      name: "FVON",
      sourceLabel: "Embarcaciones pesqueras (Asoc. Pescadores/Armadores del Biobío - FONDEF - FVON-COPAS)",
      itemName: "Embarcación pesquera",
      category: "fvon",
      server: "https://erddap.fvon.org/erddap",
      datasetId: "FVON_Profile_FV_NRT",
      mode: "profiles",
      tempVar: "temperature",
      depthVar: "depth",
      profileVar: "profile_id",
      groupVar: "WMO_ID",
      bbox: [-56, -81, -17, -66],
      maxDepth: 5,              // m
      validRange: [4, 28],      // °C (el dataset no trae banderas QC)
      historyHours: 24 * 14,
      staleAfterHours: 72,
    },
  ],
};
