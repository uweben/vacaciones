/* ==========================================================================
   Vacaciones — aplicación personal de planificación de vacaciones
   Festivos de Madrid capital, calendario escolar, semanas sin niños,
   bolsas ordinaria y de Navidad, sincronización con un repositorio
   privado de GitHub.

   Este archivo es público: no contiene ningún dato personal.
   Los datos personales viven solo en el repositorio privado y en la
   memoria de cada dispositivo.
   ========================================================================== */
(function () {
  "use strict";

  const APP_VERSION = "1.4.2";

  /* ------------------------------------------------------------------------
     1. Fechas (siempre texto AAAA-MM-DD, calculadas en UTC)
     ------------------------------------------------------------------------ */
  const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
  const MESES_CORTOS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
  const DIAS = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"];
  const DIAS_CORTOS = ["lun", "mar", "mié", "jue", "vie", "sáb", "dom"];
  const CABECERA = ["L", "M", "X", "J", "V", "S", "D"];
  const DIA_MS = 86400000;

  function parse(s) {
    const [y, m, d] = s.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d));
  }
  function fmt(dt) {
    return dt.getUTCFullYear() + "-" + String(dt.getUTCMonth() + 1).padStart(2, "0") + "-" + String(dt.getUTCDate()).padStart(2, "0");
  }
  function addDays(s, n) {
    const dt = parse(s);
    dt.setUTCDate(dt.getUTCDate() + n);
    return fmt(dt);
  }
  /** 0 = lunes … 6 = domingo */
  function dow(s) {
    return (parse(s).getUTCDay() + 6) % 7;
  }
  function mondayOf(s) {
    return addDays(s, -dow(s));
  }
  function diffDays(a, b) {
    return Math.round((parse(b) - parse(a)) / DIA_MS);
  }
  function yearOf(s) {
    return Number(s.slice(0, 4));
  }
  function todayStr() {
    const n = new Date();
    return n.getFullYear() + "-" + String(n.getMonth() + 1).padStart(2, "0") + "-" + String(n.getDate()).padStart(2, "0");
  }
  function fechaLarga(s) {
    const dt = parse(s);
    return DIAS[dow(s)] + " " + dt.getUTCDate() + " de " + MESES[dt.getUTCMonth()] + " de " + dt.getUTCFullYear();
  }
  function fechaCorta(s, conAnio) {
    const dt = parse(s);
    return DIAS_CORTOS[dow(s)] + " " + dt.getUTCDate() + " " + MESES_CORTOS[dt.getUTCMonth()] + (conAnio ? " " + dt.getUTCFullYear() : "");
  }
  function rangoTexto(a, b) {
    if (a === b) return fechaCorta(a, true);
    const mismoAnio = yearOf(a) === yearOf(b);
    return fechaCorta(a, !mismoAnio) + " – " + fechaCorta(b, true);
  }
  function clone(o) {
    return JSON.parse(JSON.stringify(o));
  }
  function plural(n, uno, varios) {
    return n + " " + (n === 1 ? uno : varios);
  }

  /* ------------------------------------------------------------------------
     2. Modelo de datos
     ------------------------------------------------------------------------ */
  const ESTADOS = { plan: "Previsto, por pedir", pendiente: "Pedido, sin aprobar", aprobado: "Aprobado" };
  const BOLSAS = { ordinaria: "Ordinaria", navidad: "Navidad" };

  function datosVacios() {
    return {
      version: 1,
      config: {
        cupoOrdinario: 23,
        cupoNavidad: 3,
        ventanaNavidad: { desde: "12-20", hasta: "01-07" },
        cuposPorAnio: {}
      },
      custodia: { base: null, cambios: [], excepciones: {} },
      vacaciones: {},
      notas: {}
    };
  }

  /** Completa la estructura sin borrar nada de lo que ya existe. */
  function normalizar(raw) {
    const d = datosVacios();
    if (!raw || typeof raw !== "object") return d;
    const c = raw.config || {};
    d.version = 1;
    d.config.cupoOrdinario = Number.isFinite(c.cupoOrdinario) ? c.cupoOrdinario : d.config.cupoOrdinario;
    d.config.cupoNavidad = Number.isFinite(c.cupoNavidad) ? c.cupoNavidad : d.config.cupoNavidad;
    if (c.ventanaNavidad && /^\d\d-\d\d$/.test(c.ventanaNavidad.desde) && /^\d\d-\d\d$/.test(c.ventanaNavidad.hasta)) {
      d.config.ventanaNavidad = { desde: c.ventanaNavidad.desde, hasta: c.ventanaNavidad.hasta };
    }
    d.config.cuposPorAnio = c.cuposPorAnio && typeof c.cuposPorAnio === "object" ? c.cuposPorAnio : {};
    const cu = raw.custodia || {};
    d.custodia.base = cu.base && cu.base.lunes ? { lunes: mondayOf(cu.base.lunes), sinNinos: !!cu.base.sinNinos } : null;
    d.custodia.cambios = Array.isArray(cu.cambios) ? cu.cambios.filter((x) => x && x.lunes).map((x) => ({ lunes: mondayOf(x.lunes), sinNinos: !!x.sinNinos })) : [];
    d.custodia.excepciones = cu.excepciones && typeof cu.excepciones === "object" ? cu.excepciones : {};
    d.vacaciones = raw.vacaciones && typeof raw.vacaciones === "object" ? raw.vacaciones : {};
    d.notas = raw.notas && typeof raw.notas === "object" ? raw.notas : {};
    return d;
  }

  /* --- Cambios como operaciones: permiten fusionar móvil y ordenador --- */
  function aplicarOp(d, op) {
    if (!op.p || op.p.length === 0) {
      return op.k === "set" ? clone(op.v) : d;
    }
    let obj = d;
    for (let i = 0; i < op.p.length - 1; i++) {
      const k = op.p[i];
      if (obj[k] === undefined || obj[k] === null || typeof obj[k] !== "object") obj[k] = {};
      obj = obj[k];
    }
    const last = op.p[op.p.length - 1];
    if (op.k === "set") obj[last] = clone(op.v);
    else if (op.k === "del") delete obj[last];
    return d;
  }
  function aplicarOps(base, ops) {
    let d = clone(base);
    for (const op of ops) d = aplicarOp(d, op);
    return normalizar(d);
  }

  /* ------------------------------------------------------------------------
     3. Calendario oficial: festivos y calendario escolar
     ------------------------------------------------------------------------ */
  function indexarOficial(of) {
    const festivos = (of && of.festivos) || {};
    const informativos = (of && of.informativos) || {};
    const escolar = {};
    for (const ev of (of && of.escolar) || []) {
      if (!ev.desde) continue;
      const hasta = ev.hasta || ev.desde;
      for (let d = ev.desde; d <= hasta; d = addDays(d, 1)) {
        (escolar[d] = escolar[d] || []).push({ tipo: ev.tipo, nombre: ev.nombre });
      }
    }
    return { festivos, informativos, escolar };
  }

  /** Crea el motor de reglas sobre un calendario oficial indexado. */
  function crearMotor(idx) {
    const esFestivo = (s) => !!idx.festivos[s];
    const esLaborable = (s) => dow(s) < 5 && !esFestivo(s);

    /** Tipo escolar principal del día (para la marca inferior). */
    function escolarPrincipal(s) {
      const evs = idx.escolar[s];
      if (!evs) return null;
      const orden = ["no_lectivo", "vacaciones", "pendiente"];
      for (const t of orden) if (evs.some((e) => e.tipo === t)) return t;
      return null;
    }
    function esHitoEscolar(s) {
      const evs = idx.escolar[s];
      return !!(evs && evs.some((e) => e.tipo === "hito"));
    }
    function sinCole(s) {
      const t = escolarPrincipal(s);
      return t === "vacaciones" || t === "no_lectivo";
    }

    /* --- Semanas sin niños: 3 niveles de prioridad --- */
    function reglaSemana(lunes, custodia) {
      const reglas = [];
      if (custodia.base) reglas.push(custodia.base);
      for (const c of custodia.cambios || []) reglas.push(c);
      let activa = null;
      for (const r of reglas) {
        if (r.lunes <= lunes && (!activa || r.lunes > activa.lunes)) activa = r;
      }
      if (!activa) return null;
      const semanas = Math.round(diffDays(activa.lunes, lunes) / 7);
      return semanas % 2 === 0 ? activa.sinNinos : !activa.sinNinos;
    }
    /** { sin: true | false | null, manual: boolean } */
    function semana(lunes, custodia) {
      const exc = custodia.excepciones || {};
      if (Object.prototype.hasOwnProperty.call(exc, lunes)) return { sin: !!exc[lunes], manual: true };
      return { sin: reglaSemana(lunes, custodia), manual: false };
    }

    /* --- Bolsas --- */
    function anioNavidad(s, cfg) {
      const md = s.slice(5);
      const v = cfg.ventanaNavidad;
      const y = yearOf(s);
      if (v.desde <= v.hasta) return md >= v.desde && md <= v.hasta ? y : null;
      if (md >= v.desde) return y;
      if (md <= v.hasta) return y - 1;
      return null;
    }
    function cupos(anio, cfg) {
      const o = (cfg.cuposPorAnio || {})[anio] || {};
      return {
        ordinaria: Number.isFinite(o.ordinaria) ? o.ordinaria : cfg.cupoOrdinario,
        navidad: Number.isFinite(o.navidad) ? o.navidad : cfg.cupoNavidad
      };
    }
    function anioImputacion(s, v, cfg) {
      if (Number.isFinite(v.anio)) return v.anio;
      return v.bolsa === "navidad" ? anioNavidad(s, cfg) : yearOf(s);
    }
    function saldo(anio, datos, hoy) {
      const cu = cupos(anio, datos.config);
      // Cinco grupos que no se solapan y suman el cupo: disfrutados + aprobados + pedidos + porPedir + disponibles
      const vacia = (cupo) => ({ cupo, asignados: 0, disfrutados: 0, proximos: 0, disponibles: cupo, plan: 0, pendiente: 0, aprobado: 0, aprobados: 0, pedidos: 0, porPedir: 0, pasadosSinPedir: 0 });
      const r = { ordinaria: vacia(cu.ordinaria), navidad: vacia(cu.navidad), noCuentan: [] };
      for (const [s, v] of Object.entries(datos.vacaciones)) {
        if (anioImputacion(s, v, datos.config) !== anio) continue;
        const b = r[v.bolsa];
        if (!b) continue;
        if (!esLaborable(s)) { r.noCuentan.push(s); continue; }
        b.asignados++;
        b[v.estado] = (b[v.estado] || 0) + 1;
        if (s <= hoy) {
          b.disfrutados++;
          if (v.estado === "plan") b.pasadosSinPedir++;
        } else {
          b.proximos++;
          if (v.estado === "aprobado") b.aprobados++;
          else if (v.estado === "pendiente") b.pedidos++;
          else b.porPedir++;
        }
      }
      r.ordinaria.disponibles = r.ordinaria.cupo - r.ordinaria.asignados;
      r.navidad.disponibles = r.navidad.cupo - r.navidad.asignados;
      return r;
    }

    function avisos(anio, datos, hoy) {
      const s = saldo(anio, datos, hoy);
      const out = [];
      const o = s.ordinaria, n = s.navidad;
      const anioActual = yearOf(hoy);
      if (o.disponibles < 0) out.push({ nivel: "bad", texto: "Te has pasado " + plural(-o.disponibles, "día", "días") + " en la bolsa ordinaria de " + anio + "." });
      if (n.disponibles < 0) out.push({ nivel: "bad", texto: "Te has pasado " + plural(-n.disponibles, "día", "días") + " en la bolsa de Navidad de " + anio + "." });
      if (anio === anioActual && o.disponibles > 0) {
        const quedan = diffDays(hoy, anio + "-12-31");
        out.push({ nivel: "warn", texto: (o.disponibles === 1 ? "Te queda " : "Te quedan ") + plural(o.disponibles, "día ordinario", "días ordinarios") + " sin asignar. RR. HH. exige pedirlos antes del 31 de diciembre (faltan " + plural(quedan, "día", "días") + ")." });
      }
      if (anio < anioActual && o.disponibles > 0) {
        out.push({ nivel: "info", texto: "En " + anio + " quedaron " + plural(o.disponibles, "día ordinario", "días ordinarios") + " sin usar." });
      }
      if (o.porPedir + n.porPedir > 0) {
        out.push({ nivel: "warn", texto: plural(o.porPedir + n.porPedir, "día previsto está", "días previstos están") + " todavía sin pedir en el portal de RR. HH." });
      }
      if (o.pasadosSinPedir + n.pasadosSinPedir > 0) {
        out.push({ nivel: "info", texto: plural(o.pasadosSinPedir + n.pasadosSinPedir, "día ya pasado figura", "días ya pasados figuran") + " como «por pedir». Si ya los disfrutaste, márcalos como aprobados en Periodos." });
      }
      if (n.asignados > 0 && o.disponibles > 0) {
        out.push({ nivel: "warn", texto: "Norma de RR. HH.: los días de Navidad se usan después de los ordinarios, y aún te " + (o.disponibles === 1 ? "queda 1 ordinario" : "quedan " + o.disponibles + " ordinarios") + "." });
      }
      const finVentana = (anio + 1) + "-" + datos.config.ventanaNavidad.hasta;
      if (n.disponibles > 0 && hoy <= finVentana && anio >= anioActual - 1) {
        out.push({ nivel: "info", texto: "Tienes " + plural(n.disponibles, "día", "días") + " de Navidad de " + anio + " para usar entre el " + fmtMD(datos.config.ventanaNavidad.desde) + " y el " + fmtMD(datos.config.ventanaNavidad.hasta) + "." });
      }
      if (s.noCuentan.length) {
        out.push({ nivel: "warn", texto: plural(s.noCuentan.length, "día marcado cae", "días marcados caen") + " en festivo o fin de semana y no " + (s.noCuentan.length === 1 ? "cuenta" : "cuentan") + ": " + s.noCuentan.map((x) => fechaCorta(x)).join(", ") + "." });
      }
      return out;
    }

    /* --- Periodos agrupados --- */
    function periodos(anio, datos) {
      const items = Object.entries(datos.vacaciones)
        .filter(([s, v]) => anioImputacion(s, v, datos.config) === anio)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
      const grupos = [];
      let cur = null;
      for (const [s, v] of items) {
        if (cur && cur.bolsa === v.bolsa && cur.estado === v.estado && soloNoLaborablesEntre(cur.fin, s)) {
          cur.fin = s;
          cur.fechas.push(s);
        } else {
          cur = { inicio: s, fin: s, bolsa: v.bolsa, estado: v.estado, anio, fechas: [s] };
          grupos.push(cur);
        }
      }
      for (const g of grupos) {
        g.laborables = g.fechas.filter(esLaborable).length;
        let a = g.inicio, b = g.fin;
        while (!esLaborable(addDays(a, -1)) && diffDays(addDays(a, -1), g.inicio) < 20) a = addDays(a, -1);
        while (!esLaborable(addDays(b, 1)) && diffDays(g.fin, addDays(b, 1)) < 20) b = addDays(b, 1);
        g.descansoInicio = a;
        g.descansoFin = b;
        g.descansoDias = diffDays(a, b) + 1;
      }
      return grupos;
    }
    function soloNoLaborablesEntre(a, b) {
      for (let d = addDays(a, 1); d < b; d = addDays(d, 1)) if (esLaborable(d)) return false;
      return true;
    }

    /* --- Detector de puentes --- */
    function puentes(anio, opciones) {
      const maxHueco = (opciones && opciones.maxHueco) || 5;
      const desde = addDays(anio + "-01-01", -12);
      const hasta = addDays(anio + "-12-31", 12);
      // Secuencia de bloques alternos: libres y laborables
      const bloques = [];
      let d = desde;
      while (d <= hasta) {
        const lab = esLaborable(d);
        let fin = d;
        while (addDays(fin, 1) <= hasta && esLaborable(addDays(fin, 1)) === lab) fin = addDays(fin, 1);
        bloques.push({ lab, inicio: d, fin, dias: diffDays(d, fin) + 1 });
        d = addDays(fin, 1);
      }
      const conFestivo = (a, b) => {
        for (let x = a; x <= b; x = addDays(x, 1)) if (esFestivo(x)) return true;
        return false;
      };
      const out = [];
      for (let i = 1; i < bloques.length - 1; i++) {
        if (!bloques[i].lab || bloques[i - 1].lab) continue;
        let gasto = 0;
        const huecos = [];
        for (let j = i; j < bloques.length - 1; j += 2) {
          const b = bloques[j];
          if (!b.lab || b.dias > 4) break;
          gasto += b.dias;
          if (gasto > maxHueco) break;
          huecos.push(b);
          const izq = bloques[i - 1], der = bloques[j + 1];
          if (!der || der.lab) break;
          const ini = izq.inicio, fin = der.fin;
          if (yearOf(huecos[0].inicio) !== anio) continue;
          if (!conFestivo(ini, fin)) continue;
          const total = diffDays(ini, fin) + 1;
          if (total < 4) continue;
          const dias = [];
          for (const h of huecos) for (let x = h.inicio; x <= h.fin; x = addDays(x, 1)) dias.push(x);
          const festivosEn = [];
          for (let x = ini; x <= fin; x = addDays(x, 1)) if (esFestivo(x)) festivosEn.push(x);
          out.push({ dias, gasto, inicio: ini, fin, total, rendimiento: total / gasto, festivos: festivosEn });
        }
      }
      out.sort((a, b) => b.rendimiento - a.rendimiento || b.total - a.total || (a.inicio < b.inicio ? -1 : 1));
      return out;
    }

    return { esFestivo, esLaborable, escolarPrincipal, esHitoEscolar, sinCole, semana, reglaSemana, anioNavidad, cupos, anioImputacion, saldo, avisos, periodos, puentes };
  }

  function fmtMD(md) {
    const [m, d] = md.split("-").map(Number);
    return d + " de " + MESES[m - 1];
  }

  /* ------------------------------------------------------------------------
     Exportación para pruebas automáticas (Node)
     ------------------------------------------------------------------------ */
  if (typeof document === "undefined") {
    if (typeof module !== "undefined") {
      module.exports = { parse, fmt, addDays, dow, mondayOf, diffDays, normalizar, aplicarOps, indexarOficial, crearMotor, datosVacios };
    }
    return;
  }

  /* ========================================================================
     INTERFAZ
     ======================================================================== */
  const LS = {
    ajustes: "vac.ajustes.v1",
    base: "vac.base.v1",
    ops: "vac.ops.v1",
    sha: "vac.sha.v1",
    oficial: "vac.oficial.v1",
    ui: "vac.ui.v1"
  };
  const $ = (id) => document.getElementById(id);
  const esMovil = () => window.matchMedia("(max-width: 760px)").matches;

  function leerLS(k, def) {
    try {
      const v = localStorage.getItem(k);
      return v === null ? def : JSON.parse(v);
    } catch (e) {
      return def;
    }
  }
  function guardarLS(k, v) {
    try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* almacenamiento lleno o bloqueado */ }
  }

  const hoy0 = todayStr();
  const uiGuardada = leerLS(LS.ui, {});
  const UI = {
    anio: yearOf(hoy0),
    mes: parse(hoy0).getUTCMonth(),
    vista: "calendario",
    tool: "ver",
    rango: false,
    rangoInicio: null,
    estadoDefecto: uiGuardada.estadoDefecto || "plan",
    sel: null,
    verPasados: false
  };

  const ajustesDef = (() => {
    const host = location.hostname;
    const owner = host.endsWith(".github.io") ? host.split(".")[0] : "";
    return { owner, repo: "vacaciones-datos", path: "datos.json", token: "" };
  })();

  const ST = {
    ajustes: Object.assign({}, ajustesDef, leerLS(LS.ajustes, {})),
    base: normalizar(leerLS(LS.base, null)),
    ops: leerLS(LS.ops, []),
    sha: leerLS(LS.sha, null),
    oficial: leerLS(LS.oficial, null),
    datos: null,
    motor: null,
    enVuelo: false,
    timer: null,
    estadoSync: "local"
  };
  ST.datos = aplicarOps(ST.base, ST.ops);
  ST.motor = crearMotor(indexarOficial(ST.oficial));

  /* Diagnóstico: de dónde salen los datos en cada arranque (visible en Ajustes) */
  const DIAG = {
    arranque: new Date().toLocaleTimeString("es-ES"),
    local: Object.keys(ST.base.vacaciones).length,
    pendientes: ST.ops.length,
    controladoPorSW: !!(navigator.serviceWorker && navigator.serviceWorker.controller),
    descarga: "sin intentar",
    errores: []
  };
  function anotarError(msg) {
    DIAG.errores.push(new Date().toLocaleTimeString("es-ES") + " " + msg);
    if (DIAG.errores.length > 5) DIAG.errores.shift();
  }
  window.addEventListener("error", (e) => {
    anotarError((e.message || "error") + (e.filename ? " (" + e.filename.split("/").pop() + ":" + e.lineno + ")" : ""));
    try { toast("Ha fallado algo en la app: " + (e.message || "error") + ". Recarga la página; el detalle está en Ajustes.", "err"); } catch (x) { /* nada */ }
  });
  window.addEventListener("unhandledrejection", (e) => anotarError("promesa: " + (e.reason && e.reason.message ? e.reason.message : e.reason)));

  const conectado = () => !!(ST.ajustes.owner && ST.ajustes.repo && ST.ajustes.token);

  /* ------------------------------------------------------------------------
     4. Sincronización con GitHub
     ------------------------------------------------------------------------ */
  function b64encode(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = "";
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }
  function b64decode(b64) {
    const bin = atob(b64.replace(/\s/g, ""));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }
  function apiUrl() {
    const a = ST.ajustes;
    return "https://api.github.com/repos/" + encodeURIComponent(a.owner) + "/" + encodeURIComponent(a.repo) + "/contents/" + a.path.split("/").map(encodeURIComponent).join("/");
  }
  function cabeceras() {
    return {
      Authorization: "Bearer " + ST.ajustes.token,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28"
    };
  }

  function setSync(estado, texto) {
    ST.estadoSync = estado;
    const chip = $("syncChip");
    chip.className = "sync-chip " + ({ ok: "ok", busy: "busy", err: "err" }[estado] || "");
    chip.textContent = texto;
    $("setupBanner").classList.toggle("hidden", conectado());
  }
  function horaCorta() {
    return new Date().toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
  }
  function describirPendientes() {
    return ST.ops.length ? " · " + plural(ST.ops.length, "cambio", "cambios") + " sin subir" : "";
  }

  async function descargar() {
    if (!conectado()) return false;
    setSync("busy", "Descargando…");
    let res;
    try {
      res = await fetch(apiUrl(), { headers: cabeceras(), cache: "no-store" });
    } catch (e) {
      DIAG.descarga = "sin conexión " + horaCorta();
      setSync("err", "Sin conexión" + describirPendientes());
      return false;
    }
    if (!res.ok) DIAG.descarga = "error " + res.status + " " + horaCorta();
    if (res.status === 404) {
      // El archivo aún no existe: se creará con lo que haya en este dispositivo
      ST.sha = null;
      guardarLS(LS.sha, null);
      setSync("busy", "Creando datos.json…");
      return true;
    }
    if (res.status === 401 || res.status === 403) {
      setSync("err", "Token no válido o sin permiso");
      toast("GitHub rechaza el token. Revísalo en Ajustes.", "err");
      return false;
    }
    if (!res.ok) {
      setSync("err", "Error GitHub " + res.status);
      return false;
    }
    let remoto;
    let json;
    try {
      json = await res.json();
      remoto = normalizar(JSON.parse(b64decode(json.content || "")));
    } catch (e) {
      DIAG.descarga = "respuesta ilegible " + horaCorta();
      anotarError("datos.json ilegible: " + e.message);
      setSync("err", "datos.json no es válido");
      toast("No he podido leer tus datos de GitHub; sigo con los de este dispositivo.", "err");
      return false;
    }
    const nRemoto = Object.keys(remoto.vacaciones).length;
    const nLocal = Object.keys(ST.base.vacaciones).length;
    if (nRemoto === 0 && nLocal > 0 && !ST.ops.length) {
      // Protección: nunca sustituir datos buenos por una respuesta vacía
      DIAG.descarga = "GitHub devolvió 0 días (se ignora) " + horaCorta();
      anotarError("descarga vacía ignorada; se mantienen " + nLocal + " días locales");
      setSync("err", "Respuesta vacía de GitHub; uso los datos de este dispositivo");
      return false;
    }
    ST.base = remoto;
    DIAG.descarga = "correcta " + horaCorta() + " · " + nRemoto + " días · versión " + String(json.sha).slice(0, 7);
    ST.sha = json.sha;
    guardarLS(LS.base, ST.base);
    guardarLS(LS.sha, ST.sha);
    ST.datos = aplicarOps(ST.base, ST.ops);
    render();
    setSync("ok", "Sincronizado " + horaCorta() + describirPendientes());
    return true;
  }

  function programarSubida(ms) {
    clearTimeout(ST.timer);
    ST.timer = setTimeout(subir, ms === undefined ? 1200 : ms);
  }

  async function subir() {
    if (!conectado() || ST.enVuelo || ST.ops.length === 0) return;
    ST.enVuelo = true;
    const n = ST.ops.length;
    const lote = ST.ops.slice(0, n);
    const mensajes = Array.from(new Set(lote.map((o) => o.m).filter(Boolean)));
    const mensaje = "App: " + (mensajes.length ? mensajes.slice(0, 3).join("; ") + (mensajes.length > 3 ? " (+" + (mensajes.length - 3) + ")" : "") : "cambios");
    setSync("busy", "Guardando…");
    try {
      for (let intento = 0; intento < 4; intento++) {
        if (ST.sha === null && intento === 0) {
          const ok = await descargar();
          if (!ok && ST.estadoSync === "err") return;
        }
        const siguiente = aplicarOps(ST.base, lote);
        const body = { message: mensaje, content: b64encode(JSON.stringify(siguiente, null, 2) + "\n") };
        if (ST.sha) body.sha = ST.sha;
        let res;
        try {
          res = await fetch(apiUrl(), { method: "PUT", headers: Object.assign({ "Content-Type": "application/json" }, cabeceras()), body: JSON.stringify(body) });
        } catch (e) {
          setSync("err", "Sin conexión" + describirPendientes());
          return;
        }
        if (res.ok) {
          const json = await res.json();
          ST.sha = json.content.sha;
          ST.base = siguiente;
          ST.ops.splice(0, n);
          guardarLS(LS.base, ST.base);
          guardarLS(LS.sha, ST.sha);
          guardarLS(LS.ops, ST.ops);
          ST.datos = aplicarOps(ST.base, ST.ops);
          setSync("ok", "Guardado " + horaCorta() + describirPendientes());
          if (ST.ops.length) programarSubida(400);
          return;
        }
        if (res.status === 409 || res.status === 422) {
          // Otro dispositivo guardó antes: se descargan sus datos y se reaplican los cambios de aquí
          const ok = await descargar();
          if (!ok) return;
          continue;
        }
        if (res.status === 401 || res.status === 403) {
          setSync("err", "Token sin permiso de escritura");
          toast("El token no permite escribir en el repositorio. Revisa que tenga «Contents: Read and write».", "err");
          return;
        }
        if (res.status === 404) {
          setSync("err", "Repositorio no encontrado");
          toast("No encuentro el repositorio " + ST.ajustes.owner + "/" + ST.ajustes.repo + ".", "err");
          return;
        }
        setSync("err", "Error GitHub " + res.status + describirPendientes());
        return;
      }
      setSync("err", "No se pudo guardar tras varios intentos" + describirPendientes());
    } finally {
      ST.enVuelo = false;
    }
  }

  /** Registra cambios: se ven al momento y se suben a GitHub en segundo plano. */
  function cambiar(ops, mensaje) {
    if (!ops.length) return;
    for (const op of ops) op.m = mensaje;
    ST.ops.push(...ops);
    if (!conectado() && ST.ops.length > 3000) {
      ST.base = aplicarOps(ST.base, ST.ops);
      ST.ops = [];
      guardarLS(LS.base, ST.base);
    }
    guardarLS(LS.ops, ST.ops);
    ST.datos = aplicarOps(ST.base, ST.ops);
    render();
    if (conectado()) {
      setSync("busy", "Cambios pendientes de guardar…");
      programarSubida();
    } else {
      setSync("local", "Solo en este dispositivo");
    }
  }

  async function cargarOficial() {
    try {
      const res = await fetch("calendario-oficial.json", { cache: "no-store" });
      if (!res.ok) throw new Error(res.status);
      const of = await res.json();
      ST.oficial = of;
      guardarLS(LS.oficial, of);
      ST.motor = crearMotor(indexarOficial(of));
      render();
    } catch (e) {
      if (!ST.oficial) toast("No se ha podido cargar el calendario oficial. Se usará la última copia guardada cuando haya conexión.", "warn");
    }
  }

  /* ------------------------------------------------------------------------
     5. Acciones sobre días
     ------------------------------------------------------------------------ */
  function opsParaDia(s, tool, alternar) {
    const M = ST.motor, D = ST.datos;
    const actual = D.vacaciones[s];
    if (tool === "quitar") {
      return actual ? { op: { k: "del", p: ["vacaciones", s] } } : { nada: true };
    }
    if (!M.esLaborable(s)) {
      const f = ST.oficial && ST.oficial.festivos && ST.oficial.festivos[s];
      return { aviso: fechaCorta(s, true) + " no gasta vacaciones: " + (f ? "es festivo (" + f.nombre + ")" : "es fin de semana") + ".", saltado: true };
    }
    if (tool === "ordinaria") {
      if (actual && actual.bolsa === "ordinaria" && alternar) return { op: { k: "del", p: ["vacaciones", s] } };
      return { op: { k: "set", p: ["vacaciones", s], v: { bolsa: "ordinaria", anio: yearOf(s), estado: actual ? actual.estado : UI.estadoDefecto } } };
    }
    if (tool === "navidad") {
      const anio = M.anioNavidad(s, D.config);
      if (anio === null) {
        return { aviso: "Los días de Navidad solo se pueden usar entre el " + fmtMD(D.config.ventanaNavidad.desde) + " y el " + fmtMD(D.config.ventanaNavidad.hasta) + ".", error: true };
      }
      if (actual && actual.bolsa === "navidad" && alternar) return { op: { k: "del", p: ["vacaciones", s] } };
      return { op: { k: "set", p: ["vacaciones", s], v: { bolsa: "navidad", anio, estado: actual ? actual.estado : UI.estadoDefecto } } };
    }
    return { nada: true };
  }

  function avisosTrasCambio(anios) {
    const hoy = todayStr();
    const msgs = [];
    for (const anio of anios) {
      const s = ST.motor.saldo(anio, ST.datos, hoy);
      if (s.ordinaria.disponibles < 0) msgs.push("Te pasas " + plural(-s.ordinaria.disponibles, "día", "días") + " de la bolsa ordinaria de " + anio + ".");
      if (s.navidad.disponibles < 0) msgs.push("Te pasas " + plural(-s.navidad.disponibles, "día", "días") + " de la bolsa de Navidad de " + anio + ".");
    }
    return msgs;
  }

  function tocarDia(s) {
    UI.sel = s;
    if (UI.tool === "ver") {
      render();
      return;
    }
    if (UI.tool === "semana") {
      alternarSemana(s);
      return;
    }
    if (UI.rango) {
      if (!UI.rangoInicio) {
        UI.rangoInicio = s;
        render();
        return;
      }
      const a = UI.rangoInicio < s ? UI.rangoInicio : s;
      const b = UI.rangoInicio < s ? s : UI.rangoInicio;
      UI.rangoInicio = null;
      aplicarRango(a, b);
      return;
    }
    const r = opsParaDia(s, UI.tool, true);
    if (r.aviso) {
      toast(r.aviso, r.error ? "err" : "warn");
      render();
      return;
    }
    if (!r.op) {
      render();
      return;
    }
    const prelacion = prelacionNavidad(r.op);
    cambiar([r.op], (r.op.k === "del" ? "quita " : "añade ") + s);
    const extra = avisosTrasCambio([r.op.v ? r.op.v.anio : yearOf(s)]);
    if (prelacion) extra.unshift(prelacion);
    if (extra.length) toast(extra.join(" "), "warn");
  }

  function prelacionNavidad(op) {
    if (!op || op.k !== "set" || !op.v || op.v.bolsa !== "navidad") return null;
    const s = ST.motor.saldo(op.v.anio, ST.datos, todayStr());
    if (s.ordinaria.disponibles > 0) {
      return "Aviso de RR. HH.: aún te " + (s.ordinaria.disponibles === 1 ? "queda 1 día ordinario" : "quedan " + s.ordinaria.disponibles + " días ordinarios") + " de " + op.v.anio + " por asignar, y los de Navidad van después. Lo he marcado igualmente.";
    }
    return null;
  }

  function aplicarRango(a, b) {
    const ops = [];
    let saltados = 0, errores = 0, prelacion = null;
    for (let d = a; d <= b; d = addDays(d, 1)) {
      const r = opsParaDia(d, UI.tool, false);
      if (r.op) {
        ops.push(r.op);
        if (!prelacion) prelacion = prelacionNavidad(r.op);
      } else if (r.saltado) saltados++;
      else if (r.error) errores++;
    }
    if (!ops.length) {
      toast(errores ? "Ningún día del rango está dentro de la ventana de Navidad." : "No hay días laborables que cambiar en ese rango.", "warn");
      render();
      return;
    }
    const verbo = UI.tool === "quitar" ? "quitados" : "marcados";
    cambiar(ops, (UI.tool === "quitar" ? "quita " : "añade ") + a + " a " + b);
    const partes = [plural(ops.length, "día", "días") + " " + verbo + "."];
    if (saltados && UI.tool !== "quitar") partes.push("Se han saltado " + plural(saltados, "festivo o fin de semana", "festivos y fines de semana") + ".");
    if (errores) partes.push(plural(errores, "día queda", "días quedan") + " fuera de la ventana de Navidad.");
    if (prelacion) partes.push(prelacion);
    const anios = Array.from(new Set(ops.filter((o) => o.v).map((o) => o.v.anio)));
    partes.push(...avisosTrasCambio(anios));
    toast(partes.join(" "), partes.length > 1 ? "warn" : "");
  }

  function alternarSemana(s) {
    const lunes = mondayOf(s);
    const cu = ST.datos.custodia;
    const actual = ST.motor.semana(lunes, cu);
    const regla = ST.motor.reglaSemana(lunes, cu);
    const nuevo = !(actual.sin === true);
    let op;
    if (actual.manual && regla === nuevo) op = { k: "del", p: ["custodia", "excepciones", lunes] };
    else op = { k: "set", p: ["custodia", "excepciones", lunes], v: nuevo };
    cambiar([op], "semana " + lunes + (nuevo ? " sin niños" : " con niños"));
    toast("Semana del " + fechaCorta(lunes, true) + ": " + (nuevo ? "SIN niños" : "CON niños") + (op.k === "del" ? " (vuelve a la alternancia)" : " (cambio solo para esa semana)") + ".");
  }

  /* ------------------------------------------------------------------------
     6. Pintado
     ------------------------------------------------------------------------ */
  function render() {
    document.body.className = "v-" + UI.vista;
    renderCabecera();
    renderBolsas();
    renderAvisos();
    renderHerramientas();
    if (UI.vista === "calendario") renderCalendario();
    if (UI.vista === "periodos") renderPeriodos();
    if (UI.vista === "puentes") renderPuentes();
    if (UI.vista === "ajustes") renderAjustes();
  }

  function renderCabecera() {
    const mesVista = UI.vista === "calendario" && esMovil();
    $("periodLabel").textContent = mesVista ? cap(MESES[UI.mes]) + " " + UI.anio : String(UI.anio);
    document.querySelectorAll(".yearSpan").forEach((e) => (e.textContent = UI.anio));
    $("bolsasYear").textContent = UI.anio;
    document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t.dataset.view === UI.vista));
    document.querySelectorAll(".view").forEach((v) => v.classList.toggle("active", v.id === "view-" + UI.vista));
  }
  function cap(s) {
    return s.charAt(0).toUpperCase() + s.slice(1);
  }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  function renderBolsas() {
    const s = ST.motor.saldo(UI.anio, ST.datos, todayStr());
    const v = ST.datos.config.ventanaNavidad;
    const tarjeta = (cls, nombre, sub, b) => {
      const base = Math.max(b.cupo, b.asignados) || 1;
      const pct = (x) => Math.max(0, (x / base) * 100);
      const fila = (muestra, texto, corto, n, extra) =>
        '<li class="' + (extra || "") + '"><i class="sq ' + cls + " " + muestra + '"></i><span><span class="lab-l">' + texto + '</span><span class="lab-s">' + corto + "</span></span><b>" + n + "</b></li>";
      return '<div class="bolsa ' + cls + '">' +
        '<div class="bolsa-head"><span class="bolsa-name">' + nombre + '</span><span class="bolsa-sub">' + sub + "</span></div>" +
        '<div class="bar" title="Disfrutados, aprobados, pedidos, por pedir y libres">' +
        '<span class="seg ' + cls + ' m-past" style="width:' + pct(b.disfrutados) + '%"></span>' +
        '<span class="seg ' + cls + ' m-apr" style="width:' + pct(b.aprobados) + '%"></span>' +
        '<span class="seg ' + cls + ' m-pend" style="width:' + pct(b.pedidos) + '%"></span>' +
        '<span class="seg ' + cls + ' m-plan" style="width:' + pct(b.porPedir) + '%"></span>' +
        "</div>" +
        '<ul class="bolsa-rows">' +
        fila("m-past", "Disfrutados", "Disfrutados", b.disfrutados) +
        fila("m-apr", "Aprobados", "Aprobados", b.aprobados) +
        fila("m-pend", "Pedidos, sin aprobar", "Pedidos", b.pedidos) +
        fila("m-plan", "Previstos, por pedir", "Por pedir", b.porPedir) +
        fila("m-free", "Libres, sin planificar", "Libres", b.disponibles, "libres" + (b.disponibles < 0 ? " neg" : "")) +
        "</ul>" +
        '<div class="bolsa-total">Total: ' + b.cupo + " días" + (b.disponibles < 0 ? " · te pasas en " + -b.disponibles : "") + "</div>" +
        "</div>";
    };
    $("bolsas").innerHTML =
      tarjeta("ord", "Ordinaria (STD)", "pedir antes del 31 dic", s.ordinaria) +
      tarjeta("nav", "★ Navidad (Special)", fmtMD(v.desde).replace(" de ", " ") + " – " + fmtMD(v.hasta).replace(" de ", " "), s.navidad);
  }

  function renderAvisos() {
    const av = ST.motor.avisos(UI.anio, ST.datos, todayStr());
    $("alertasCard").classList.toggle("hidden", av.length === 0);
    $("alertas").innerHTML = av.map((a) => '<li class="' + a.nivel + '">' + esc(a.texto) + "</li>").join("");
  }

  function renderHerramientas() {
    document.querySelectorAll(".tool").forEach((t) => {
      const on = t.dataset.tool === UI.tool;
      t.classList.toggle("active", on);
      t.setAttribute("aria-checked", on ? "true" : "false");
    });
    $("rangeMode").checked = UI.rango;
    $("rangeMode").disabled = UI.tool === "ver" || UI.tool === "semana";
    $("defaultEstado").value = UI.estadoDefecto;
    const hint = $("rangeHint");
    if (UI.rango && UI.rangoInicio) {
      hint.textContent = "Inicio: " + fechaCorta(UI.rangoInicio, true) + ". Toca ahora el último día del rango.";
      hint.classList.remove("hidden");
    } else if (UI.rango && UI.tool !== "ver" && UI.tool !== "semana") {
      hint.textContent = "Toca el primer día del rango.";
      hint.classList.remove("hidden");
    } else hint.classList.add("hidden");
  }

  function renderCalendario() {
    const grid = $("calendarGrid");
    const hoy = todayStr();
    const meses = esMovil() ? [UI.mes] : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
    const M = ST.motor, D = ST.datos;
    const fest = (ST.oficial && ST.oficial.festivos) || {};
    const info = (ST.oficial && ST.oficial.informativos) || {};
    let html = "";
    for (const m of meses) {
      const primero = UI.anio + "-" + String(m + 1).padStart(2, "0") + "-01";
      const diasMes = new Date(Date.UTC(UI.anio, m + 1, 0)).getUTCDate();
      const ultimo = UI.anio + "-" + String(m + 1).padStart(2, "0") + "-" + String(diasMes).padStart(2, "0");
      const esActual = hoy.slice(0, 7) === primero.slice(0, 7);
      // Resumen del mes: laborables, vacaciones (cualquier estado) y lo que queda por trabajar
      let lab = 0, vac = 0, festSemana = 0;
      const porEstado = { aprobado: 0, pendiente: 0, plan: 0 };
      const festNombres = [];
      for (let d = primero; d <= ultimo; d = addDays(d, 1)) {
        if (fest[d]) {
          const enSemana = dow(d) < 5;
          if (enSemana) festSemana++;
          festNombres.push(parse(d).getUTCDate() + " " + fest[d].nombre + (enSemana ? "" : " (" + DIAS[dow(d)] + ", no resta)"));
        }
        if (!M.esLaborable(d)) continue;
        lab++;
        const vv = D.vacaciones[d];
        if (vv) { vac++; porEstado[vv.estado] = (porEstado[vv.estado] || 0) + 1; }
      }
      const tituloVac = "Días de vacaciones en " + MESES[m] + ": " + porEstado.aprobado + " aprobados, " + porEstado.pendiente + " pedidos, " + porEstado.plan + " por pedir";
      html += '<article class="month' + (esActual ? " current" : "") + '"><div class="month-title"><span>' + cap(MESES[m]) + "</span><small>" + UI.anio + "</small></div>" +
        '<span class="mstats">' +
        '<span class="mstat" title="Días laborables del mes (lunes a viernes no festivos)">Lab ' + lab + "</span>" +
        '<span class="mstat f' + (festSemana ? " on" : "") + '" title="' + esc(festNombres.length ? "Festivos: " + festNombres.join("; ") : "Sin festivos este mes") + '">Fest ' + festSemana + "</span>" +
        '<span class="mstat v' + (vac ? " on" : "") + '" title="' + esc(tituloVac) + '">Vac ' + vac + "</span>" +
        '<span class="mstat t" title="Laborables menos vacaciones: días que trabajas">Trab ' + (lab - vac) + "</span>" +
        "</span>";
      html += '<div class="dow">' + CABECERA.map((c) => "<span>" + c + "</span>").join("") + "</div>";
      for (let lunes = mondayOf(primero); lunes <= ultimo; lunes = addDays(lunes, 7)) {
        const sem = M.semana(lunes, D.custodia);
        html += '<div class="week' + (sem.sin === true ? " free" : "") + (sem.manual ? " exc" : "") + '">';
        for (let i = 0; i < 7; i++) {
          const s = addDays(lunes, i);
          if (s < primero || s > ultimo) {
            html += '<button class="day" type="button" disabled tabindex="-1" aria-hidden="true"></button>';
            continue;
          }
          const cls = ["day"];
          if (i >= 5) cls.push("wkd");
          if (fest[s]) cls.push("hol");
          if (info[s]) cls.push("info");
          const sc = M.escolarPrincipal(s);
          if (sc) cls.push("s-" + sc);
          if (M.esHitoEscolar(s)) cls.push("s-hito");
          const v = D.vacaciones[s];
          if (v) {
            cls.push(v.bolsa === "navidad" ? "v-nav" : "v-ord", "e-" + v.estado);
            if (s < hoy) cls.push("past");
          }
          if (s === hoy) cls.push("today");
          if (s === UI.sel) cls.push("sel");
          if (s === UI.rangoInicio) cls.push("range-start");
          const etiqueta = fechaLarga(s) + (fest[s] ? ", festivo: " + fest[s].nombre : "") + (v ? ", vacaciones " + BOLSAS[v.bolsa] + " " + ESTADOS[v.estado] : "");
          html += '<button class="' + cls.join(" ") + '" type="button" data-d="' + s + '" aria-label="' + esc(etiqueta) + '"><span class="n">' + parse(s).getUTCDate() + "</span>" + (v && v.bolsa === "navidad" ? '<i class="star" aria-hidden="true">★</i>' : "") + "</button>";
        }
        html += "</div>";
      }
      html += "</article>";
    }
    grid.innerHTML = html;
    renderDetalle();
  }

  function renderDetalle() {
    const el = $("dayDetail");
    const btn = $("dayAction");
    const s = UI.sel;
    btn.classList.add("hidden");
    if (!s) {
      el.innerHTML = UI.tool === "ver"
        ? "<b>Toca o señala un día para ver sus detalles.</b><div class='tags'>Para planificar vacaciones usa «＋ Añadir vacaciones».</div>"
        : "<b>Marcado rápido: " + esc(document.querySelector('.tool[data-tool="' + UI.tool + '"]').textContent.trim()) + "</b><div class='tags'>Toca un día del calendario" + (UI.rango ? " (primero el inicio y después el final)" : "") + ".</div>";
      return;
    }
    const M = ST.motor, D = ST.datos;
    const tags = [];
    const sem = M.semana(mondayOf(s), D.custodia);
    if (sem.sin === true) tags.push('<span class="tag y">Semana sin niños' + (sem.manual ? " (cambiada a mano)" : "") + "</span>");
    else if (sem.sin === false) tags.push('<span class="tag">Semana con niños' + (sem.manual ? " (cambiada a mano)" : "") + "</span>");
    const f = ST.oficial && ST.oficial.festivos && ST.oficial.festivos[s];
    if (f) tags.push('<span class="tag h">Festivo ' + ({ nacional: "nacional", autonomico: "de la Comunidad", local: "local de Madrid" }[f.ambito] || "") + ": " + esc(f.nombre) + "</span>");
    const inf = ST.oficial && ST.oficial.informativos && ST.oficial.informativos[s];
    if (inf) tags.push('<span class="tag">' + esc(inf) + "</span>");
    for (const e of (indexarOficialCache().escolar[s] || [])) tags.push('<span class="tag s">Cole: ' + esc(e.nombre) + "</span>");
    const v = D.vacaciones[s];
    if (v) {
      const anioI = M.anioImputacion(s, v, D.config);
      tags.push('<span class="tag ' + (v.bolsa === "navidad" ? "n" : "o") + '">' + (v.bolsa === "navidad" ? "★ Navidad" : "Ordinaria") + " · cuenta para " + anioI + " · " + ESTADOS[v.estado] + (s <= todayStr() ? " · disfrutado" : "") + "</span>");
    } else if (M.esLaborable(s)) tags.push('<span class="tag">Laborable</span>');
    el.innerHTML = "<b>" + cap(fechaLarga(s)) + "</b><div class='tags'>" + tags.join(" ") + "</div>";
    if (v) {
      btn.textContent = "Editar periodo";
      btn.dataset.accion = "editar";
      btn.classList.remove("hidden");
    } else if (M.esLaborable(s)) {
      btn.textContent = "＋ Vacaciones desde aquí";
      btn.dataset.accion = "nuevo";
      btn.classList.remove("hidden");
    }
    btn.dataset.d = s;
  }

  function periodoDe(s) {
    const v = ST.datos.vacaciones[s];
    if (!v) return null;
    const anio = ST.motor.anioImputacion(s, v, ST.datos.config);
    return ST.motor.periodos(anio, ST.datos).find((p) => p.fechas.includes(s)) || null;
  }

  /* ------------------------------------------------------------------------
     Formulario de vacaciones (añadir y editar periodos)
     ------------------------------------------------------------------------ */
  const FORM = { original: null };

  function siguienteLaborable(s) {
    let d = s;
    for (let i = 0; i < 30 && !ST.motor.esLaborable(d); i++) d = addDays(d, 1);
    return d;
  }

  function abrirFormulario(o) {
    o = o || {};
    FORM.original = o.periodo || null;
    const p = FORM.original;
    $("modalTitle").textContent = p ? "Editar periodo" : "Añadir vacaciones";
    const desde = o.desde || (p && p.inicio) || siguienteLaborable(addDays(todayStr(), 1));
    $("fDesde").value = desde;
    $("fHasta").value = o.hasta || (p && p.fin) || desde;
    $("fBolsa").value = o.bolsa || (p ? p.bolsa : "auto");
    $("fEstado").value = o.estado || (p ? p.estado : UI.estadoDefecto);
    $("fNota").value = p ? ST.datos.notas[p.inicio] || "" : "";
    $("fBorrar").classList.add("hidden");
    $("fBorrar").classList.toggle("hidden", !p);
    $("fBorrar").textContent = "Quitar periodo";
    $("fBorrar").dataset.confirmar = "";
    $("modal").classList.remove("hidden");
    document.body.classList.add("modal-open");
    actualizarPreview();
    if (!esMovil()) setTimeout(() => $("fDesde").focus(), 50);
  }
  function cerrarFormulario() {
    $("modal").classList.add("hidden");
    document.body.classList.remove("modal-open");
    FORM.original = null;
  }

  /** Calcula qué días se gastarían, de qué bolsa y cómo quedan los saldos. */
  function calcularPlan() {
    const desde = $("fDesde").value, hasta = $("fHasta").value, modo = $("fBolsa").value;
    const r = { ok: false, dias: [], saltados: [], fuera: [], errores: [], libres: {}, antes: {} };
    if (!desde || !hasta) { r.errores.push("Elige la fecha de inicio y la de fin."); return r; }
    if (hasta < desde) { r.errores.push("La fecha final es anterior a la inicial."); return r; }
    if (diffDays(desde, hasta) > 200) { r.errores.push("El rango es demasiado largo (máximo 200 días)."); return r; }
    const M = ST.motor;
    const hoy = todayStr();
    const origen = FORM.original ? FORM.original.fechas : [];
    const base = aplicarOps(ST.datos, origen.map((d) => ({ k: "del", p: ["vacaciones", d] })));
    r.base = base;
    const clave = (bolsa, anio) => {
      const k = bolsa + "|" + anio;
      if (!(k in r.libres)) {
        r.libres[k] = M.saldo(anio, base, hoy)[bolsa].disponibles;
        r.antes[k] = r.libres[k];
      }
      return k;
    };
    for (let d = desde; d <= hasta; d = addDays(d, 1)) {
      if (!M.esLaborable(d)) { r.saltados.push(d); continue; }
      const anioNav = M.anioNavidad(d, base.config);
      let bolsa = "ordinaria", anio = yearOf(d);
      if (modo === "navidad") {
        if (anioNav === null) { r.fuera.push(d); continue; }
        bolsa = "navidad"; anio = anioNav;
      } else if (modo === "auto" && anioNav !== null) {
        if (anioNav < yearOf(d)) {
          // Enero dentro de la ventana: primero los días de Navidad del año anterior, que caducan el 7 de enero
          if (r.libres[clave("navidad", anioNav)] > 0) { bolsa = "navidad"; anio = anioNav; }
        } else if (r.libres[clave("ordinaria", anioNav)] <= 0 && r.libres[clave("navidad", anioNav)] > 0) {
          // Diciembre: primero los ordinarios del año y, cuando se acaban, los de Navidad
          bolsa = "navidad"; anio = anioNav;
        }
      }
      r.libres[clave(bolsa, anio)]--;
      r.dias.push({ d, bolsa, anio, previo: base.vacaciones[d] || null });
    }
    if (!r.dias.length) {
      r.errores.push(r.fuera.length ? "Ningún día del rango cae dentro de la ventana de Navidad." : "En ese rango no hay días laborables: no gastas vacaciones.");
    }
    r.ok = r.dias.length > 0;
    return r;
  }

  function actualizarPreview() {
    const r = calcularPlan();
    const box = $("fPreview");
    $("fGuardar").disabled = !r.ok;
    if (!r.ok) {
      box.innerHTML = '<span class="err">' + r.errores.map(esc).join(" ") + "</span>";
      return;
    }
    const fest = (ST.oficial && ST.oficial.festivos) || {};
    const hoy = todayStr();
    const grupos = {};
    for (const x of r.dias) {
      const k = (x.bolsa === "navidad" ? "★ Navidad " : "Ordinaria ") + x.anio;
      grupos[k] = (grupos[k] || 0) + 1;
    }
    let html = '<div class="big">' + plural(r.dias.length, "día de vacaciones", "días de vacaciones") + "</div>";
    html += "<div>Se descuentan de: " + Object.entries(grupos).map(([k, n]) => "<b>" + n + " de " + k + "</b>").join(" y ") + ".</div>";

    // Descanso total: se alarga con los fines de semana y festivos que lo rodean
    let a = r.dias[0].d, b = r.dias[r.dias.length - 1].d;
    const libre = (x) => !ST.motor.esLaborable(x) || !!r.base.vacaciones[x];
    while (libre(addDays(a, -1)) && diffDays(addDays(a, -1), r.dias[0].d) < 40) a = addDays(a, -1);
    while (libre(addDays(b, 1)) && diffDays(r.dias[r.dias.length - 1].d, addDays(b, 1)) < 40) b = addDays(b, 1);
    const total = diffDays(a, b) + 1;
    html += "<div>Descansas <b>" + plural(total, "día seguido", "días seguidos") + "</b>: del " + rangoTexto(a, b) + (a < r.dias[0].d && r.base.vacaciones[addDays(r.dias[0].d, -1)] || b > r.dias[r.dias.length - 1].d && r.base.vacaciones[addDays(r.dias[r.dias.length - 1].d, 1)] ? ", sumando las vacaciones que ya tienes al lado" : "") + ".</div>";

    const li = [];
    const festEnRango = r.saltados.filter((d) => fest[d]);
    const findes = r.saltados.length - festEnRango.length;
    if (r.saltados.length) {
      li.push("No gastan días: " + (festEnRango.length ? festEnRango.map((d) => fechaCorta(d) + " (" + esc(fest[d].nombre) + ")").join(", ") + (findes ? " y " : "") : "") + (findes ? plural(findes, "día de fin de semana", "días de fin de semana") : "") + ".");
    }
    for (const k of Object.keys(r.libres)) {
      const [bolsa, anio] = k.split("|");
      const usados = r.antes[k] - r.libres[k];
      if (!usados) continue;
      const queda = r.libres[k];
      const nombre = bolsa === "navidad" ? "Navidad" : "Ordinaria";
      li.push(nombre + " " + anio + ": tenías " + r.antes[k] + (r.antes[k] === 1 ? " libre" : " libres") + " y te " + (queda === 1 ? "quedará " : "quedarán ") + '<span class="' + (queda < 0 ? "bad" : "ok") + '">' + queda + "</span>" + (queda < 0 ? " (te pasas del cupo)" : "") + ".");
    }
    const aniosNav = Array.from(new Set(r.dias.filter((x) => x.bolsa === "navidad").map((x) => x.anio)));
    for (const anio of aniosNav) {
      const ko = "ordinaria|" + anio;
      const libresOrd = ko in r.libres ? r.libres[ko] : ST.motor.saldo(anio, r.base, hoy).ordinaria.disponibles;
      if (libresOrd > 0) li.push('<span class="warn">Norma de RR. HH.: los días de Navidad van después de los ordinarios, y te ' + (libresOrd === 1 ? "queda 1 ordinario" : "quedan " + libresOrd + " ordinarios") + " de " + anio + ".</span>");
    }
    if (r.fuera.length) li.push('<span class="warn">' + plural(r.fuera.length, "día queda", "días quedan") + " fuera de la ventana de Navidad y no se añade" + (r.fuera.length === 1 ? "" : "n") + ".</span>");
    const previos = r.dias.filter((x) => x.previo).length;
    if (previos && !FORM.original) li.push(plural(previos, "día ya estaba marcado y se actualizará", "días ya estaban marcados y se actualizarán") + ".");
    const pasados = r.dias.filter((x) => x.d <= hoy).length;
    if (pasados) li.push(plural(pasados, "día ya ha pasado y contará", "días ya han pasado y contarán") + " como disfrutado" + (pasados === 1 ? "" : "s") + ".");
    if (li.length) html += "<ul>" + li.map((x) => "<li>" + x + "</li>").join("") + "</ul>";

    const chips = [];
    const sem = resumenSemanas(a, b);
    if (sem) chips.push('<span class="' + sem.cls + '">' + sem.texto + "</span>");
    const cole = diasSinCole(a, b);
    if (cole) chips.push('<span class="s">' + plural(cole, "día sin cole", "días sin cole") + "</span>");
    if (chips.length) html += '<div class="chips">' + chips.join("") + "</div>";
    box.innerHTML = html;
  }

  function guardarFormulario() {
    const r = calcularPlan();
    if (!r.ok) return;
    const estado = $("fEstado").value;
    const nota = $("fNota").value.trim();
    const nuevas = new Set(r.dias.map((x) => x.d));
    const ops = [];
    const orig = FORM.original;
    if (orig) {
      for (const d of orig.fechas) if (!nuevas.has(d)) ops.push({ k: "del", p: ["vacaciones", d] });
      if (ST.datos.notas[orig.inicio] && orig.inicio !== r.dias[0].d) ops.push({ k: "del", p: ["notas", orig.inicio] });
    }
    for (const x of r.dias) ops.push({ k: "set", p: ["vacaciones", x.d], v: { bolsa: x.bolsa, anio: x.anio, estado } });
    const inicio = r.dias[0].d;
    if (nota) ops.push({ k: "set", p: ["notas", inicio], v: nota });
    else if (ST.datos.notas[inicio]) ops.push({ k: "del", p: ["notas", inicio] });
    const fin = r.dias[r.dias.length - 1].d;
    cambiar(ops, (orig ? "edita " : "añade ") + inicio + (fin !== inicio ? " a " + fin : ""));
    cerrarFormulario();
    const anio = r.dias[0].anio;
    const s = ST.motor.saldo(anio, ST.datos, todayStr());
    toast((orig ? "Periodo actualizado" : "Vacaciones añadidas") + ": " + rangoTexto(inicio, fin) + ", " + plural(r.dias.length, "día", "días") + ". Te " + (s.ordinaria.disponibles === 1 ? "queda 1 día ordinario" : "quedan " + s.ordinaria.disponibles + " días ordinarios") + " y " + s.navidad.disponibles + " de Navidad en " + anio + ".", s.ordinaria.disponibles < 0 || s.navidad.disponibles < 0 ? "warn" : "");
    UI.sel = inicio;
    if (yearOf(inicio) !== UI.anio && UI.vista === "calendario") {
      UI.anio = yearOf(inicio);
      UI.mes = parse(inicio).getUTCMonth();
      render();
    }
  }

  function borrarDesdeFormulario() {
    const btn = $("fBorrar");
    const p = FORM.original;
    if (!p) return;
    if (btn.dataset.confirmar !== "1") {
      btn.dataset.confirmar = "1";
      btn.textContent = "¿Seguro? Pulsa otra vez";
      return;
    }
    const ops = p.fechas.map((d) => ({ k: "del", p: ["vacaciones", d] }));
    if (ST.datos.notas[p.inicio]) ops.push({ k: "del", p: ["notas", p.inicio] });
    cambiar(ops, "quita periodo " + p.inicio);
    cerrarFormulario();
    toast("Periodo quitado: " + rangoTexto(p.inicio, p.fin) + ".");
  }
  let _idxCache = null, _idxRef = null;
  function indexarOficialCache() {
    if (_idxRef !== ST.oficial) {
      _idxCache = indexarOficial(ST.oficial);
      _idxRef = ST.oficial;
    }
    return _idxCache;
  }

  function resumenSemanas(inicio, fin) {
    let sin = 0, con = 0, desconocido = 0;
    for (let d = inicio; d <= fin; d = addDays(d, 1)) {
      const r = ST.motor.semana(mondayOf(d), ST.datos.custodia).sin;
      if (r === true) sin++;
      else if (r === false) con++;
      else desconocido++;
    }
    if (sin && !con && !desconocido) return { cls: "y", texto: "Sin niños" };
    if (sin) return { cls: "y", texto: plural(sin, "día", "días") + " sin niños" };
    if (con && !desconocido) return { cls: "", texto: "Con niños" };
    return null;
  }
  function diasSinCole(inicio, fin) {
    let n = 0;
    for (let d = inicio; d <= fin; d = addDays(d, 1)) if (ST.motor.sinCole(d)) n++;
    return n;
  }

  function renderPeriodos() {
    const lista = ST.motor.periodos(UI.anio, ST.datos);
    const cont = $("periodosList");
    if (!lista.length) {
      cont.innerHTML = '<div class="empty">No hay vacaciones asignadas a ' + UI.anio + ".</div>";
      return;
    }
    const hoy = todayStr();
    cont.innerHTML = lista.map((p, i) => {
      const pasado = p.fin < hoy;
      const sem = resumenSemanas(p.inicio, p.fin);
      const cole = diasSinCole(p.descansoInicio, p.descansoFin);
      const meta = [];
      meta.push(plural(p.laborables, "día de vacaciones", "días de vacaciones"));
      if (p.descansoDias > p.laborables) meta.push(plural(p.descansoDias, "día libre seguido", "días libres seguidos") + " (" + rangoTexto(p.descansoInicio, p.descansoFin) + ")");
      if (sem) meta.push('<span class="' + sem.cls + '">' + sem.texto + "</span>");
      if (cole) meta.push(plural(cole, "día sin cole", "días sin cole"));
      const nota = ST.datos.notas[p.inicio] || "";
      return '<div class="periodo ' + (p.bolsa === "navidad" ? "nav" : "ord") + '">' +
        '<span class="stripe"></span>' +
        '<div class="periodo-main"><b>' + rangoTexto(p.inicio, p.fin) + "</b> " +
        '<span class="badge ' + (pasado ? "gastado" : p.estado) + '">' + (pasado ? "Disfrutado" : ESTADOS[p.estado]) + "</span>" +
        '<div class="periodo-meta">' + (p.bolsa === "navidad" ? "★ Navidad " : "Ordinaria ") + p.anio + " · " + meta.join(" · ") + "</div></div>" +
        '<div class="periodo-actions">' +
        '<select data-estado="' + i + '" aria-label="Estado en RR. HH.">' +
        Object.keys(ESTADOS).map((k) => '<option value="' + k + '"' + (k === p.estado ? " selected" : "") + ">" + ESTADOS[k] + "</option>").join("") +
        "</select>" +
        '<button class="ghost-btn dark" type="button" data-editar="' + i + '">Editar</button>' +
        '<button class="link-btn" type="button" data-borrar="' + i + '">Quitar</button>' +
        "</div>" +
        '<div class="periodo-note"><input type="text" data-nota="' + i + '" placeholder="Nota (destino, reservas…)" value="' + esc(nota) + '"></div>' +
        "</div>";
    }).join("");

    cont.querySelectorAll("[data-estado]").forEach((sel) => {
      sel.addEventListener("change", () => {
        const p = lista[Number(sel.dataset.estado)];
        const ops = p.fechas.map((d) => ({ k: "set", p: ["vacaciones", d], v: Object.assign({}, ST.datos.vacaciones[d], { estado: sel.value }) }));
        cambiar(ops, "estado " + p.inicio + " → " + sel.value);
        toast("Periodo " + rangoTexto(p.inicio, p.fin) + ": " + ESTADOS[sel.value] + ".");
      });
    });
    cont.querySelectorAll("[data-editar]").forEach((btn) => {
      btn.addEventListener("click", () => abrirFormulario({ periodo: lista[Number(btn.dataset.editar)] }));
    });
    cont.querySelectorAll("[data-borrar]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (btn.dataset.confirmar !== "1") {
          btn.dataset.confirmar = "1";
          btn.textContent = "¿Seguro? Toca otra vez";
          setTimeout(() => {
            btn.dataset.confirmar = "";
            btn.textContent = "Quitar";
          }, 3500);
          return;
        }
        const p = lista[Number(btn.dataset.borrar)];
        const ops = p.fechas.map((d) => ({ k: "del", p: ["vacaciones", d] }));
        if (ST.datos.notas[p.inicio]) ops.push({ k: "del", p: ["notas", p.inicio] });
        cambiar(ops, "quita periodo " + p.inicio);
        toast("Periodo quitado: " + rangoTexto(p.inicio, p.fin) + ".");
      });
    });
    cont.querySelectorAll("[data-nota]").forEach((inp) => {
      inp.addEventListener("change", () => {
        const p = lista[Number(inp.dataset.nota)];
        const txt = inp.value.trim();
        cambiar([txt ? { k: "set", p: ["notas", p.inicio], v: txt } : { k: "del", p: ["notas", p.inicio] }], "nota " + p.inicio);
      });
    });
  }

  function renderPuentes() {
    const hoy = todayStr();
    const todos = ST.motor.puentes(UI.anio);
    const futuros = todos.filter((p) => p.dias[0] > hoy);
    const pasados = todos.filter((p) => p.dias[0] <= hoy);
    const lista = (UI.verPasados ? futuros.concat(pasados) : futuros).slice(0, 30);
    const cont = $("puentesList");
    if (!todos.length) {
      cont.innerHTML = '<div class="empty">No hay festivos cargados para ' + UI.anio + ". Pide a Claude que cargue el calendario oficial de ese año.</div>";
      return;
    }
    const pie = pasados.length
      ? '<button class="ghost-btn dark" type="button" id="togglePasados">' + (UI.verPasados ? "Ocultar los ya pasados" : "Ver también " + plural(pasados.length, "puente ya pasado", "puentes ya pasados")) + "</button>"
      : "";
    const fest = (ST.oficial && ST.oficial.festivos) || {};
    cont.innerHTML = lista.map((p, i) => {
      const pasado = p.dias[0] <= hoy;
      const asignados = p.dias.filter((d) => ST.datos.vacaciones[d]).length;
      const nombres = Array.from(new Set(p.festivos.map((d) => fest[d] && fest[d].nombre).filter(Boolean)));
      const sem = resumenSemanas(p.inicio, p.fin);
      const cole = diasSinCole(p.inicio, p.fin);
      const tags = [];
      if (sem) tags.push('<span class="' + sem.cls + '">' + sem.texto + "</span>");
      if (cole) tags.push('<span class="s">' + plural(cole, "día sin cole", "días sin cole") + "</span>");
      if (asignados === p.dias.length) tags.push('<span class="ok">Ya lo tienes</span>');
      else if (asignados) tags.push('<span class="ok">' + asignados + " de " + p.dias.length + " ya asignados</span>");
      if (pasado) tags.push("<span>Ya pasado</span>");
      return '<div class="puente">' +
        '<div class="puente-head"><b>' + esc(nombres.join(" + ") || "Puente") + '</b><span class="ratio">' + p.total + " días por " + p.gasto + "</span></div>" +
        '<div class="puente-body">Pides <b>' + p.dias.map((d) => fechaCorta(d)).join(", ") + "</b> y descansas del " + rangoTexto(p.inicio, p.fin) + ".</div>" +
        '<div class="puente-tags">' + tags.join("") + "</div>" +
        (pasado || asignados === p.dias.length ? "" : '<button class="primary-btn small" type="button" data-puente="' + i + '">Planificar este puente</button>') +
        "</div>";
    }).join("") + (lista.length ? "" : '<div class="empty">No quedan puentes por delante en ' + UI.anio + ".</div>") + (pie ? '<div class="puentes-pie">' + pie + "</div>" : "");
    const tg = $("togglePasados");
    if (tg) tg.addEventListener("click", () => { UI.verPasados = !UI.verPasados; renderPuentes(); });
    cont.querySelectorAll("[data-puente]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const p = lista[Number(btn.dataset.puente)];
        abrirFormulario({ desde: p.dias[0], hasta: p.dias[p.dias.length - 1], bolsa: "auto" });
      });
    });
  }

  function renderAjustes() {
    const a = ST.ajustes;
    if (document.activeElement && document.activeElement.closest && document.activeElement.closest("#view-ajustes")) {
      // No pisar lo que se está escribiendo
    } else {
      $("cfgOwner").value = a.owner;
      $("cfgRepo").value = a.repo;
      $("cfgToken").value = a.token ? "••••••••••••" : "";
      const c = ST.datos.config;
      $("cfgCupoOrd").value = c.cupoOrdinario;
      $("cfgCupoNav").value = c.cupoNavidad;
      $("cfgNavDesde").value = c.ventanaNavidad.desde;
      $("cfgNavHasta").value = c.ventanaNavidad.hasta;
    }
    $("connInfo").innerHTML = esc(conectado()
      ? "Conectado a " + a.owner + "/" + a.repo + " (" + a.path + ")." + describirPendientes()
      : "Sin conectar: los cambios se guardan solo en este dispositivo.") +
      "<br><small>Diagnóstico · arranque " + esc(DIAG.arranque) + " · datos guardados en este dispositivo: " + DIAG.local + " días" +
      (DIAG.pendientes ? " + " + DIAG.pendientes + " cambios sin subir" : "") + " · service worker: " + (DIAG.controladoPorSW ? "sí" : "no") +
      " · descarga de GitHub: " + esc(DIAG.descarga) + " · versión de la app " + APP_VERSION +
      (DIAG.errores.length ? "<br>Errores: " + DIAG.errores.map(esc).join(" | ") : "") + "</small>";

    const cu = ST.datos.custodia;
    $("custodiaBase").innerHTML = cu.base
      ? "Alternancia estándar: la semana del <b>" + fechaCorta(cu.base.lunes, true) + "</b> es " + (cu.base.sinNinos ? "SIN niños" : "CON niños") + " y a partir de ahí se alterna cada semana (ciclo de 14 días)."
      : "No hay alternancia estándar definida. Añade un cambio desde una fecha para empezar.";
    const cambios = (cu.cambios || []).slice().sort((x, y) => (x.lunes < y.lunes ? -1 : 1));
    $("cambiosList").innerHTML = cambios.length
      ? cambios.map((c) => "<li><span>Desde el " + fechaCorta(c.lunes, true) + ": esa semana " + (c.sinNinos ? "SIN niños" : "CON niños") + '</span><button class="link-btn" type="button" data-del-cambio="' + c.lunes + '">Quitar</button></li>').join("")
      : '<li class="empty-li">Ningún cambio de alternancia.</li>';
    const exc = Object.entries(cu.excepciones || {}).sort(([x], [y]) => (x < y ? -1 : 1));
    $("excepcionesList").innerHTML = exc.length
      ? exc.map(([l, v]) => "<li><span>Semana del " + fechaCorta(l, true) + ": " + (v ? "SIN niños" : "CON niños") + '</span><button class="link-btn" type="button" data-del-exc="' + l + '">Restaurar</button></li>').join("")
      : '<li class="empty-li">Ninguna semana cambiada a mano.</li>';

    const of = ST.oficial;
    if (of) {
      const anios = Array.from(new Set(Object.keys(of.festivos || {}).map((d) => d.slice(0, 4)))).sort();
      $("oficialInfo").innerHTML = "Festivos cargados: <b>" + anios.join(", ") + "</b> (" + esc(of.ambito || "") + "). Actualizado el " + esc(of.actualizado || "?") + "." +
        (of.pendientes && of.pendientes.length ? "<br>Pendiente: " + of.pendientes.map(esc).join("; ") + "." : "") +
        "<br>Para añadir un año nuevo, pídeselo a Claude: buscará las fuentes oficiales, te enseñará las fechas y actualizará el archivo.";
    } else {
      $("oficialInfo").textContent = "Calendario oficial no disponible todavía.";
    }
    $("oficialInfo").insertAdjacentHTML("beforeend", "<br>Versión de la app: " + APP_VERSION + ".");
  }

  /* ------------------------------------------------------------------------
     7. Exportaciones
     ------------------------------------------------------------------------ */
  function descargarArchivo(nombre, contenido, tipo) {
    const blob = new Blob([contenido], { type: tipo });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = nombre;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function exportarIcs() {
    const lista = ST.motor.periodos(UI.anio, ST.datos);
    if (!lista.length) {
      toast("No hay periodos en " + UI.anio + " para exportar.", "warn");
      return;
    }
    const sello = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
    const escIcs = (t) => t.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");
    const lineas = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Vacaciones//ES", "CALSCALE:GREGORIAN", "METHOD:PUBLISH"];
    for (const p of lista) {
      const nota = ST.datos.notas[p.inicio];
      lineas.push(
        "BEGIN:VEVENT",
        "UID:vac-" + p.inicio + "-" + p.bolsa + "@vacaciones",
        "DTSTAMP:" + sello,
        "DTSTART;VALUE=DATE:" + p.inicio.replace(/-/g, ""),
        "DTEND;VALUE=DATE:" + addDays(p.fin, 1).replace(/-/g, ""),
        "SUMMARY:" + escIcs("Vacaciones " + BOLSAS[p.bolsa] + " (" + ESTADOS[p.estado] + ")"),
        "DESCRIPTION:" + escIcs(plural(p.laborables, "día de vacaciones", "días de vacaciones") + (nota ? ". " + nota : "")),
        "TRANSP:TRANSPARENT",
        "END:VEVENT"
      );
    }
    lineas.push("END:VCALENDAR");
    descargarArchivo("vacaciones-" + UI.anio + ".ics", lineas.join("\r\n") + "\r\n", "text/calendar;charset=utf-8");
  }

  /* ------------------------------------------------------------------------
     8. Aviso flotante
     ------------------------------------------------------------------------ */
  let toastTimer = null;
  function toast(msg, tipo) {
    const t = $("toast");
    t.className = "toast" + (tipo ? " " + tipo : "");
    t.textContent = msg;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.add("hidden"), Math.min(9000, 3000 + msg.length * 35));
  }

  /* ------------------------------------------------------------------------
     9. Eventos
     ------------------------------------------------------------------------ */
  function mover(delta) {
    if (UI.vista === "calendario" && esMovil()) {
      UI.mes += delta;
      if (UI.mes < 0) { UI.mes = 11; UI.anio--; }
      if (UI.mes > 11) { UI.mes = 0; UI.anio++; }
    } else {
      UI.anio += delta;
    }
    render();
  }

  function enlazar() {
    $("prevBtn").addEventListener("click", () => mover(-1));
    $("nextBtn").addEventListener("click", () => mover(1));
    $("todayBtn").addEventListener("click", () => {
      const h = todayStr();
      UI.anio = yearOf(h);
      UI.mes = parse(h).getUTCMonth();
      UI.sel = h;
      UI.vista = "calendario";
      render();
      const el = document.querySelector('.day[data-d="' + h + '"]');
      if (el) el.scrollIntoView({ block: "center", behavior: "smooth" });
    });
    document.querySelectorAll(".tab").forEach((t) =>
      t.addEventListener("click", () => {
        UI.vista = t.dataset.view;
        render();
        window.scrollTo(0, 0);
      })
    );
    $("tools").addEventListener("click", (e) => {
      const b = e.target.closest(".tool");
      if (!b) return;
      UI.tool = b.dataset.tool;
      UI.rangoInicio = null;
      render();
    });
    $("rangeMode").addEventListener("change", (e) => {
      UI.rango = e.target.checked;
      UI.rangoInicio = null;
      render();
    });
    $("defaultEstado").addEventListener("change", (e) => {
      UI.estadoDefecto = e.target.value;
      guardarLS(LS.ui, { estadoDefecto: UI.estadoDefecto });
    });
    $("calendarGrid").addEventListener("click", (e) => {
      const b = e.target.closest(".day[data-d]");
      if (b) tocarDia(b.dataset.d);
    });
    $("calendarGrid").addEventListener("mouseover", (e) => {
      if (UI.tool !== "ver" || esMovil()) return;
      const b = e.target.closest(".day[data-d]");
      if (b && b.dataset.d !== UI.sel) {
        UI.sel = b.dataset.d;
        renderDetalle();
      }
    });

    // Gestos en móvil: deslizar para cambiar de mes
    let x0 = null, y0 = null;
    $("calendarGrid").addEventListener("touchstart", (e) => {
      x0 = e.touches[0].clientX;
      y0 = e.touches[0].clientY;
    }, { passive: true });
    $("calendarGrid").addEventListener("touchend", (e) => {
      if (x0 === null || !esMovil()) return;
      const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0;
      x0 = null;
      if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) mover(dx < 0 ? 1 : -1);
    }, { passive: true });

    // Formulario de vacaciones
    const nuevo = () => {
      const s = UI.sel && !ST.datos.vacaciones[UI.sel] && UI.sel > todayStr() ? siguienteLaborable(UI.sel) : null;
      abrirFormulario(s ? { desde: s, hasta: s } : {});
    };
    $("addBtn").addEventListener("click", nuevo);
    $("addBtn2").addEventListener("click", nuevo);
    $("fab").addEventListener("click", nuevo);
    $("dayAction").addEventListener("click", (e) => {
      const b = e.currentTarget;
      if (b.dataset.accion === "editar") {
        const p = periodoDe(b.dataset.d);
        if (p) abrirFormulario({ periodo: p });
      } else abrirFormulario({ desde: b.dataset.d, hasta: b.dataset.d });
    });
    $("fDesde").addEventListener("change", () => {
      if ($("fHasta").value < $("fDesde").value) $("fHasta").value = $("fDesde").value;
      actualizarPreview();
    });
    ["fHasta", "fBolsa", "fEstado"].forEach((id) => $(id).addEventListener("change", actualizarPreview));
    $("fHasta").addEventListener("input", actualizarPreview);
    $("fGuardar").addEventListener("click", guardarFormulario);
    $("fCancelar").addEventListener("click", cerrarFormulario);
    $("modalClose").addEventListener("click", cerrarFormulario);
    $("fBorrar").addEventListener("click", borrarDesdeFormulario);
    $("modal").addEventListener("click", (e) => { if (e.target === $("modal")) cerrarFormulario(); });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !$("modal").classList.contains("hidden")) cerrarFormulario();
    });

    $("exportIcsBtn").addEventListener("click", exportarIcs);
    $("syncChip").addEventListener("click", () => {
      if (!conectado()) {
        UI.vista = "ajustes";
        render();
      } else if (ST.ops.length) subir();
      else descargar();
    });
    $("setupBannerBtn").addEventListener("click", () => {
      UI.vista = "ajustes";
      render();
      $("cfgToken").focus();
    });

    // Ajustes: conexión
    $("saveConnBtn").addEventListener("click", async () => {
      const owner = $("cfgOwner").value.trim();
      const repo = $("cfgRepo").value.trim();
      const tok = $("cfgToken").value.trim();
      if (!owner || !repo) {
        toast("Indica el usuario y el repositorio.", "warn");
        return;
      }
      const cambioRepo = owner !== ST.ajustes.owner || repo !== ST.ajustes.repo;
      ST.ajustes.owner = owner;
      ST.ajustes.repo = repo;
      if (tok && !/^•+$/.test(tok)) ST.ajustes.token = tok;
      if (!ST.ajustes.token) {
        toast("Falta el token de acceso.", "warn");
        return;
      }
      if (cambioRepo) {
        ST.sha = null;
        guardarLS(LS.sha, null);
      }
      guardarLS(LS.ajustes, ST.ajustes);
      document.activeElement && document.activeElement.blur();
      const ok = await descargar();
      if (ok) {
        toast("Conectado con GitHub.");
        if (ST.ops.length || ST.sha === null) {
          if (ST.sha === null && !ST.ops.length) ST.ops.push({ k: "set", p: ["version"], v: 1, m: "crea datos.json" });
          subir();
        }
      }
      render();
    });
    $("pullBtn").addEventListener("click", () => (ST.ops.length ? subir() : descargar()));
    $("forgetTokenBtn").addEventListener("click", () => {
      ST.ajustes.token = "";
      guardarLS(LS.ajustes, ST.ajustes);
      setSync("local", "Sin conectar");
      render();
      toast("Token borrado de este dispositivo.");
    });

    // Ajustes: custodia
    $("addCambioBtn").addEventListener("click", () => {
      const f = $("cambioFecha").value;
      if (!f) {
        toast("Elige una fecha.", "warn");
        return;
      }
      const lunes = mondayOf(f);
      const sinNinos = $("cambioEstado").value === "true";
      const cambios = (ST.datos.custodia.cambios || []).filter((c) => c.lunes !== lunes);
      cambios.push({ lunes, sinNinos });
      cambiar([{ k: "set", p: ["custodia", "cambios"], v: cambios }], "alternancia desde " + lunes);
      toast("Desde la semana del " + fechaCorta(lunes, true) + " la alternancia empieza " + (sinNinos ? "SIN" : "CON") + " niños.");
    });
    $("view-ajustes").addEventListener("click", (e) => {
      const c = e.target.closest("[data-del-cambio]");
      if (c) {
        const cambios = (ST.datos.custodia.cambios || []).filter((x) => x.lunes !== c.dataset.delCambio);
        cambiar([{ k: "set", p: ["custodia", "cambios"], v: cambios }], "quita alternancia " + c.dataset.delCambio);
      }
      const x = e.target.closest("[data-del-exc]");
      if (x) cambiar([{ k: "del", p: ["custodia", "excepciones", x.dataset.delExc] }], "restaura semana " + x.dataset.delExc);
    });

    // Ajustes: cupos
    $("saveCuposBtn").addEventListener("click", () => {
      const ord = Number($("cfgCupoOrd").value), nav = Number($("cfgCupoNav").value);
      const desde = $("cfgNavDesde").value.trim(), hasta = $("cfgNavHasta").value.trim();
      if (!Number.isInteger(ord) || !Number.isInteger(nav) || ord < 0 || nav < 0) {
        toast("Los días tienen que ser números enteros.", "warn");
        return;
      }
      if (!/^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(desde) || !/^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(hasta)) {
        toast("La ventana de Navidad va en formato MM-DD, por ejemplo 12-20 y 01-07.", "warn");
        return;
      }
      document.activeElement && document.activeElement.blur();
      cambiar([
        { k: "set", p: ["config", "cupoOrdinario"], v: ord },
        { k: "set", p: ["config", "cupoNavidad"], v: nav },
        { k: "set", p: ["config", "ventanaNavidad"], v: { desde, hasta } }
      ], "cupos");
      toast("Guardado.");
    });

    // Copia de seguridad
    $("exportJsonBtn").addEventListener("click", () => {
      descargarArchivo("vacaciones-datos-" + todayStr() + ".json", JSON.stringify(ST.datos, null, 2) + "\n", "application/json");
    });
    $("importJson").addEventListener("change", async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      try {
        const datos = normalizar(JSON.parse(await file.text()));
        cambiar([{ k: "set", p: [], v: datos }], "importa copia de seguridad");
        toast("Datos importados: " + plural(Object.keys(datos.vacaciones).length, "día de vacaciones", "días de vacaciones") + ".");
      } catch (err) {
        toast("Ese archivo no es una copia válida.", "err");
      }
      e.target.value = "";
    });

    // Volver a la app: traer cambios hechos en el otro dispositivo
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && conectado() && !ST.enVuelo) {
        if (ST.ops.length) subir();
        else descargar();
      }
    });
    window.addEventListener("online", () => {
      if (conectado() && ST.ops.length) subir();
    });
    let anchoMovil = esMovil();
    window.addEventListener("resize", () => {
      if (esMovil() !== anchoMovil) {
        anchoMovil = esMovil();
        render();
      }
    });
  }

  /* ------------------------------------------------------------------------
     10. Arranque
     ------------------------------------------------------------------------ */
  function arrancar() {
    enlazar();
    if (esMovil()) {
      const l = document.querySelector(".legend-card");
      if (l) l.removeAttribute("open");
    }
    render();
    if (conectado()) {
      setSync("busy", "Conectando…");
      descargar().then((ok) => {
        if (ok && ST.ops.length) subir();
      });
    } else {
      setSync("local", ST.ops.length ? "Solo en este dispositivo" : "Sin conectar");
    }
    cargarOficial();
    if ("serviceWorker" in navigator && location.protocol === "https:") {
      navigator.serviceWorker.register("sw.js").catch(() => {});
    }
  }

  arrancar();
})();
