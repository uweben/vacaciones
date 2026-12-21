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

  const APP_VERSION = "1.17.6";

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
  const BOLSAS = { ordinaria: "Ordinaria", navidad: "Navidad", comp: "Compensación" };

  function datosVacios() {
    return {
      version: 1,
      config: {
        cupoOrdinario: 23,
        cupoNavidad: 3,
        ventanaNavidad: { desde: "12-20", hasta: "01-07" },
        prorrogaOrdinarios: "01-06",
        cuposPorAnio: {},
        extras: [],
        compensacion: false
      },
      custodia: { base: null, cambios: [], excepciones: {}, dias: {}, reglasEscolares: {}, sigue: "" },
      vacaciones: {},
      notas: {},
      externas: {}
    };
  }

  /** Completa la estructura sin borrar nada de lo que ya existe. */
  /** Domingo de Pascua (algoritmo gregoriano anónimo) como "MM-DD" */
  function pascua(y) {
    const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
    const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
    const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
    const mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1;
    return String(mes).padStart(2, "0") + "-" + String(dia).padStart(2, "0");
  }
  /** Último día (MM-DD del año dado) en que se pueden disfrutar los ordinarios del año anterior; "SS" = hasta el domingo de Pascua */
  function finProrroga(anio, cfg) {
    const p = cfg.prorrogaOrdinarios;
    if (!p) return "";
    return p === "SS" ? pascua(anio) : p;
  }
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
    if (typeof c.prorrogaOrdinarios === "string" && (/^\d\d-\d\d$/.test(c.prorrogaOrdinarios) || c.prorrogaOrdinarios === "SS")) d.config.prorrogaOrdinarios = c.prorrogaOrdinarios;
    if (c.prorrogaOrdinarios === "") d.config.prorrogaOrdinarios = "";
    const cu = raw.custodia || {};
    d.custodia.base = cu.base && cu.base.lunes ? { lunes: mondayOf(cu.base.lunes), sinNinos: !!cu.base.sinNinos } : null;
    d.custodia.cambios = Array.isArray(cu.cambios) ? cu.cambios.filter((x) => x && x.lunes).map((x) => ({ lunes: mondayOf(x.lunes), sinNinos: !!x.sinNinos })) : [];
    d.custodia.excepciones = cu.excepciones && typeof cu.excepciones === "object" ? cu.excepciones : {};
    d.custodia.dias = cu.dias && typeof cu.dias === "object" ? cu.dias : {};
    d.custodia.reglasEscolares = cu.reglasEscolares && typeof cu.reglasEscolares === "object" ? cu.reglasEscolares : {};
    d.custodia.sigue = typeof cu.sigue === "string" ? cu.sigue : "";
    // Bolsas extra (p. ej. un puente al año o el 24 o el 31 de diciembre) y días de compensación
    d.config.extras = Array.isArray(c.extras) ? c.extras.filter((e) => e && /^x[a-z0-9-]+$/.test(e.id)).map((e) => ({
      id: e.id, nombre: String(e.nombre || "Extra"), cupo: Number.isFinite(e.cupo) ? e.cupo : 0,
      solo: Array.isArray(e.solo) ? e.solo.filter((m) => /^\d\d-\d\d$/.test(m)) : []
    })) : [];
    d.config.compensacion = !!c.compensacion;
    // Imputación de horas (TER): código ESREEP por año, código comercial, % y horas por día
    if (c.ter && typeof c.ter === "object") {
      d.config.ter = {
        esreep: c.ter.esreep && typeof c.ter.esreep === "object" ? c.ter.esreep : {},
        comercial: String(c.ter.comercial || "ACTCOMIT1"),
        comercialNombre: String(c.ter.comercialNombre || ""),
        pct: Number.isFinite(c.ter.pct) ? c.ter.pct : 20,
        // Días planificados en Navision para el proyecto ESREEP, por mes ("2027-01": 15)
        plan: c.ter.plan && typeof c.ter.plan === "object" ? c.ter.plan : {},
        horas: Number.isFinite(c.ter.horas) ? c.ter.horas : 8
      };
    }
    if (c.solicitud && typeof c.solicitud === "object") d.config.solicitud = { correo: String(c.solicitud.correo || ""), sesame: !!c.solicitud.sesame };
    d.vacaciones = raw.vacaciones && typeof raw.vacaciones === "object" ? raw.vacaciones : {};
    d.notas = raw.notas && typeof raw.notas === "object" ? raw.notas : {};
    // Vacaciones de la otra casa aceptadas (propuestas de un lector): { id: { lector, quien, desde, hasta, nota } }
    d.externas = raw.externas && typeof raw.externas === "object" ? raw.externas : {};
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

    /* --- Niños: prioridad día a mano > semana a mano > regla de vacaciones escolares > cambio desde fecha > alternancia estándar --- */
    function reglaActiva(lunes, custodia) {
      let activa = null, esBase = false;
      if (custodia.base && custodia.base.lunes <= lunes) { activa = custodia.base; esBase = true; }
      for (const c of custodia.cambios || []) {
        if (c.lunes <= lunes && (!activa || c.lunes >= activa.lunes)) { activa = c; esBase = false; }
      }
      return activa ? { regla: activa, esBase } : null;
    }
    function reglaSemana(lunes, custodia) {
      const a = reglaActiva(lunes, custodia);
      if (!a) return null;
      const semanas = Math.round(diffDays(a.regla.lunes, lunes) / 7);
      return semanas % 2 === 0 ? a.regla.sinNinos : !a.regla.sinNinos;
    }

    /* Periodos de vacaciones escolares, calculados con el calendario escolar cargado */
    const VENTANAS = {
      navidad: { nombre: "Navidad", desde: (y) => y + "-12-10", hasta: (y) => (y + 1) + "-01-20" },
      semanasanta: { nombre: "Semana Santa", desde: (y) => y + "-03-10", hasta: (y) => y + "-04-30" },
      verano: { nombre: "Verano", desde: (y) => y + "-06-05", hasta: (y) => y + "-09-20" }
    };
    const cachePeriodos = {};
    function periodoEscolar(tipo, anio) {
      const k = tipo + anio;
      if (k in cachePeriodos) return cachePeriodos[k];
      const v = VENTANAS[tipo];
      let mejor = null, cur = null;
      for (let d = v.desde(anio); d <= v.hasta(anio); d = addDays(d, 1)) {
        const libre = sinCole(d) || dow(d) >= 5 || esFestivo(d);
        if (libre) {
          if (!cur) cur = { desde: d, hasta: d, cole: 0 };
          cur.hasta = d;
          if (sinCole(d)) cur.cole++;
        } else if (cur) {
          if (cur.cole > 0 && (!mejor || cur.cole > mejor.cole)) mejor = cur;
          cur = null;
        }
      }
      if (cur && cur.cole > 0 && (!mejor || cur.cole > mejor.cole)) mejor = cur;
      if (mejor && mejor.cole < 3) mejor = null;
      if (mejor) {
        mejor.tipo = tipo;
        mejor.nombre = v.nombre;
        mejor.anio = anio;
        mejor.dias = diffDays(mejor.desde, mejor.hasta) + 1;
        const primera = Math.floor(mejor.dias / 2);
        mejor.finPrimera = addDays(mejor.desde, primera - 1);
        mejor.inicioSegunda = addDays(mejor.desde, primera);
      }
      cachePeriodos[k] = mejor;
      return mejor;
    }
    /** ¿Qué dice la regla de vacaciones escolares para este día? null si no aplica. */
    function reglaVacaciones(s, custodia) {
      const reglas = custodia.reglasEscolares || {};
      // Navidad por semanas: la semana del 25 de diciembre y la de Año Nuevo (siempre consecutivas)
      const rn = reglas.navidad;
      if (rn && rn.modo === "semanas") {
        const y = yearOf(s);
        for (const anio of [y, y - 1]) {
          const lunesNav = mondayOf(anio + "-12-25");
          const lunesAnio = addDays(lunesNav, 7);
          const navidadSin = rn.navidadSin !== false;
          if (s >= lunesNav && s <= addDays(lunesNav, 6)) return { sin: navidadSin, texto: "semana de Navidad " + anio };
          if (s >= lunesAnio && s <= addDays(lunesAnio, 6)) return { sin: !navidadSin, texto: "semana de Nochevieja y Año Nuevo " + anio + "-" + String(anio + 1).slice(2) };
        }
      }
      for (const tipo of Object.keys(VENTANAS)) {
        const r = reglas[tipo];
        if (!r || r.modo !== "mitades") continue;
        const y = yearOf(s);
        for (const anio of tipo === "navidad" ? [y, y - 1] : [y]) {
          const p = periodoEscolar(tipo, anio);
          if (!p || s < p.desde || s > p.hasta) continue;
          const primera = s <= p.finPrimera;
          const par = p.anio % 2 === 0;
          const conmigoPrimera = par ? r.paresPrimera !== false : r.paresPrimera === false;
          const conmigo = primera ? conmigoPrimera : !conmigoPrimera;
          return { sin: !conmigo, periodo: p, mitad: primera ? "primera" : "segunda", texto: p.nombre + " " + p.anio + ", " + (primera ? "primera" : "segunda") + " mitad" };
        }
      }
      return null;
    }
    /** Estado de un día: { sin: true | false | null, fuente, texto } */
    function estadoDia(s, custodia, prof) {
      const dias = custodia.dias || {};
      if (Object.prototype.hasOwnProperty.call(dias, s)) return { sin: !!dias[s], fuente: "dia", manual: true, texto: "cambiado a mano (solo ese día)" };
      const lunes = mondayOf(s);
      const exc = custodia.excepciones || {};
      if (Object.prototype.hasOwnProperty.call(exc, lunes)) return { sin: !!exc[lunes], fuente: "semana", manual: true, texto: "cambiado a mano (toda la semana)" };
      // Sigue el calendario de otra persona: sus días, salvo lo cambiado a mano aquí
      if (custodia.sigue && custodia._ref && custodia._ref !== custodia && (prof || 0) < 3) {
        const r = estadoDia(s, custodia._ref, (prof || 0) + 1);
        return { sin: r.sin, fuente: "sigue", manual: false, texto: "igual que " + (custodia._refNombre || "la otra persona") + " (" + r.texto + ")" };
      }
      const rv = reglaVacaciones(s, custodia);
      if (rv) return { sin: rv.sin, fuente: "vacaciones", manual: false, texto: rv.texto };
      const a = reglaActiva(lunes, custodia);
      if (!a) return { sin: null, fuente: null, manual: false, texto: "sin datos de custodia" };
      return { sin: reglaSemana(lunes, custodia), fuente: a.esBase ? "base" : "cambio", manual: false, texto: a.esBase ? "alternancia estándar" : "alternancia desde el " + a.regla.lunes };
    }
    /** Compatibilidad: estado de la semana según su lunes */
    function semana(lunes, custodia) {
      const e = estadoDia(lunes, custodia);
      return { sin: e.sin, manual: e.manual };
    }
    /** Día que hay que cubrir: sin cole, con niños y trabajando */
    function aCubrir(s, datos) {
      if (!esLaborable(s) || datos.vacaciones[s] || !sinCole(s)) return false;
      return estadoDia(s, datos.custodia).sin === false;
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
    /** Año anterior cuyos ordinarios aún se pueden disfrutar este día (prórroga de enero), o null */
    function anioProrroga(s, cfg) {
      const p = finProrroga(yearOf(s), cfg);
      if (!p) return null;
      return s.slice(5) <= p ? yearOf(s) - 1 : null;
    }

    /**
     * Reparte días laborables entre bolsas gastando primero lo que caduca antes:
     * 1) días de enero fuera de la ventana de Navidad → ordinarios sobrantes del año anterior
     * 2) diciembre en la ventana → ordinarios del año y, al acabarse, Navidad
     * 3) enero en la ventana → ordinarios sobrantes del año anterior, luego Navidad del año anterior
     * 4) el resto → ordinarios del año del día
     */
    function repartir(dias, modo, datos, hoy) {
      const cfg = datos.config;
      const libres = {}, antes = {};
      const k = (b, a) => {
        const key = b + "|" + a;
        if (!(key in libres)) { libres[key] = saldo(a, datos, hoy)[b].disponibles; antes[key] = libres[key]; }
        return key;
      };
      const asign = {};
      const fuera = [];
      const excede = [];
      const usar = (d, b, a) => { asign[d] = { bolsa: b, anio: a }; libres[k(b, a)]--; };
      const quedan = (b, a) => libres[k(b, a)] > 0;
      const orden = dias.slice().sort();
      const extra = (cfg.extras || []).find((e) => e.id === modo);
      if (extra || modo === "comp") {
        for (const d of orden) {
          if (extra && extra.solo.length && !extra.solo.includes(d.slice(5))) fuera.push(d);
          else usar(d, modo, yearOf(d));
        }
      } else if (modo === "navidad") {
        // Los días especiales de Navidad tienen cupo (3) y no se pasa de él
        for (const d of orden) {
          const an = anioNavidad(d, cfg);
          if (an === null) fuera.push(d);
          else if (quedan("navidad", an)) usar(d, "navidad", an);
          else excede.push(d);
        }
      } else if (modo === "ordinaria") {
        for (const d of orden) {
          const prev = anioProrroga(d, cfg);
          usar(d, "ordinaria", prev !== null && quedan("ordinaria", prev) ? prev : yearOf(d));
        }
      } else {
        const dic = [], eneDentro = [], eneFuera = [], resto = [];
        for (const d of orden) {
          const an = anioNavidad(d, cfg);
          const prev = anioProrroga(d, cfg);
          if (an !== null && an === yearOf(d)) dic.push(d);
          else if (an !== null) eneDentro.push(d);
          else if (prev !== null) eneFuera.push(d);
          else resto.push(d);
        }
        // Los días de diciembre solo pueden usar bolsas de su año: se les reserva primero lo que necesitan
        const aniosCampana = Array.from(new Set(dic.map(yearOf).concat(eneFuera.map((d) => yearOf(d) - 1))));
        const reservaDic = {};
        for (const a of aniosCampana) {
          const nDic = dic.filter((d) => yearOf(d) === a).length;
          const nav = Math.max(0, libres[k("navidad", a)]);
          reservaDic[a] = Math.min(Math.max(0, libres[k("ordinaria", a)]), Math.max(0, nDic - nav));
        }
        for (const d of eneFuera) {
          const a = yearOf(d) - 1;
          if (libres[k("ordinaria", a)] - (reservaDic[a] || 0) > 0) usar(d, "ordinaria", a);
        }
        for (const d of dic) {
          const a = yearOf(d);
          if (quedan("ordinaria", a)) usar(d, "ordinaria", a);
          else if (quedan("navidad", a)) usar(d, "navidad", a);
          else usar(d, "ordinaria", a);
        }
        for (const d of eneDentro) {
          const a = anioNavidad(d, cfg);
          if (anioProrroga(d, cfg) === a && quedan("ordinaria", a)) usar(d, "ordinaria", a);
          else if (quedan("navidad", a)) usar(d, "navidad", a);
        }
        for (const d of orden) if (!asign[d]) usar(d, "ordinaria", yearOf(d));
      }
      return { asign, fuera, excede, libres, antes };
    }

    function cupos(anio, cfg) {
      const o = (cfg.cuposPorAnio || {})[anio] || {};
      const r = {
        ordinaria: Number.isFinite(o.ordinaria) ? o.ordinaria : cfg.cupoOrdinario,
        navidad: Number.isFinite(o.navidad) ? o.navidad : cfg.cupoNavidad
      };
      for (const e of cfg.extras || []) r[e.id] = Number.isFinite(o[e.id]) ? o[e.id] : e.cupo;
      return r;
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
      for (const e of datos.config.extras || []) r[e.id] = vacia(cu[e.id]);
      // Compensación: sin cupo ni caducidad; solo se cuentan los días marcados así
      if (datos.config.compensacion) r.comp = vacia(0);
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
      for (const b of Object.keys(r)) if (b !== "noCuentan") r[b].disponibles = b === "comp" ? 0 : r[b].cupo - r[b].asignados;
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
        const fp = finProrroga(anio + 1, datos.config);
        const limite = fp ? (anio + 1) + "-" + fp : null;
        if (limite && hoy <= limite) out.push({ nivel: "warn", texto: "Aún puedes disfrutar " + plural(o.disponibles, "día ordinario", "días ordinarios") + " de " + anio + " hasta el " + fmtMD(fp) + (datos.config.prorrogaOrdinarios === "SS" ? " (Semana Santa)" : "") + "." });
        else out.push({ nivel: "info", texto: "En " + anio + " quedaron " + plural(o.disponibles, "día ordinario", "días ordinarios") + " sin usar." });
      }
      if (o.porPedir + n.porPedir > 0) {
        out.push({ nivel: "warn", texto: plural(o.porPedir + n.porPedir, "día previsto", "días previstos") + " de " + anio + " todavía " + (o.porPedir + n.porPedir === 1 ? "está" : "están") + " sin pedir en el portal de RR. HH." });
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
      const cubrir = [];
      for (let d = (anio === anioActual ? hoy : anio + "-01-01"); d <= anio + "-12-31"; d = addDays(d, 1)) if (d > hoy && aCubrir(d, datos)) cubrir.push(d);
      if (cubrir.length) {
        out.push({ nivel: "warn", texto: plural(cubrir.length, "día sin cole con niños en que trabajas", "días sin cole con niños en que trabajas") + " (" + cubrir.slice(0, 4).map((x) => fechaCorta(x)).join(", ") + (cubrir.length > 4 ? "…" : "") + "). Cúbrelos con vacaciones o con ayuda." });
      }
      if (s.noCuentan.length) {
        out.push({ nivel: "warn", texto: plural(s.noCuentan.length, "día marcado cae", "días marcados caen") + " en festivo o fin de semana y no " + (s.noCuentan.length === 1 ? "cuenta" : "cuentan") + ": " + s.noCuentan.map((x) => fechaCorta(x)).join(", ") + "." });
      }
      for (const e of datos.config.extras || []) {
        const x = s[e.id];
        if (x.disponibles < 0) out.push({ nivel: "bad", texto: "Te has pasado " + plural(-x.disponibles, "día", "días") + " en «" + e.nombre + "» de " + anio + "." });
        else if (anio === anioActual && x.disponibles > 0) out.push({ nivel: "warn", texto: "Aún no has usado " + (x.disponibles === 1 ? "1 día" : x.disponibles + " días") + " de «" + e.nombre + "» de " + anio + "." });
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

    return { esFestivo, esLaborable, escolarPrincipal, esHitoEscolar, sinCole, semana, reglaSemana, estadoDia, reglaVacaciones, periodoEscolar, aCubrir, VENTANAS, anioNavidad, anioProrroga, repartir, cupos, anioImputacion, saldo, avisos, periodos, puentes };
  }

  /** "12-20" → "20/12" (formato español para los campos de Ajustes) */
  function aDiaMes(md) {
    return /^\d\d-\d\d$/.test(md) ? md.slice(3) + "/" + md.slice(0, 2) : "";
  }
  /** "20/12", "20-12", "20.12" o "2/1" → "12-20"; null si no es una fecha válida */
  function deDiaMes(txt) {
    const m = String(txt).trim().match(/^(\d{1,2})[\/\-.](\d{1,2})$/);
    if (!m) return null;
    const d = Number(m[1]), mes = Number(m[2]);
    const max = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mes - 1];
    if (!max || d < 1 || d > max) return null;
    return String(mes).padStart(2, "0") + "-" + String(d).padStart(2, "0");
  }

  function fmtMD(md) {
    const [m, d] = md.split("-").map(Number);
    return d + " de " + MESES[m - 1];
  }

  /* ------------------------------------------------------------------------
     Exportación para pruebas automáticas (Node)
     ------------------------------------------------------------------------ */
  const API = { parse, fmt, addDays, dow, mondayOf, diffDays, normalizar, aplicarOps, aplicarOp, indexarOficial, crearMotor, datosVacios, fechaCorta, fechaLarga };
  if (typeof document === "undefined") {
    if (typeof module !== "undefined") module.exports = API;
    return;
  }
  // Otras apps del mismo sitio (Niñeras) usan solo el motor, sin la interfaz de Vacaciones
  if (window.VAC_SOLO_MOTOR) {
    window.VacMotor = API;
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
    ui: "vac.ui.v1",
    usuarios: "vac.usuarios.v1",
    otros: "vac.otros.v1",
    vistas: "vac.vistas.v1"
  };
  const $ = (id) => document.getElementById(id);
  const esMovil = () => window.matchMedia("(max-width: 760px), (max-height: 520px)").matches;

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
    capas: Object.assign({ vac: "todas", ninos: true, escolar: true, festivos: true, cubrir: true, resumen: true, otros: {} }, uiGuardada.capas || {}),
    sel: null,
    verPasados: false
  };

  /* Enlace de alta: #alta=… configura este dispositivo para una persona (repo, archivo y token) */
  (function leerEnlaceAlta() {
    const m = /^#alta=([A-Za-z0-9_-]+)/.exec(location.hash || "");
    if (!m) return;
    try {
      const b = m[1].replace(/-/g, "+").replace(/_/g, "/");
      const j = JSON.parse(decodeURIComponent(escape(atob(b + "===".slice((b.length + 3) % 4)))));
      const prev = leerLS(LS.ajustes, {});
      if ((prev.usuario || "principal") !== j.u || prev.path !== j.p) {
        // Otra persona en este dispositivo: se empieza de cero con sus datos
        for (const k of [LS.base, LS.ops, LS.sha, LS.otros, LS.vistas]) localStorage.removeItem(k);
      }
      guardarLS(LS.ajustes, { owner: j.o, repo: j.r, path: j.p, token: j.t, usuario: j.u });
      sessionStorage.setItem("vac.bienvenida", "1");
    } catch (e) { /* enlace dañado: se ignora */ }
    history.replaceState(null, "", location.pathname + location.search);
  })();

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
    usuarios: leerLS(LS.usuarios, null),
    otros: leerLS(LS.otros, {}),
    datos: null,
    motor: null,
    enVuelo: false,
    timer: null,
    estadoSync: "local"
  };
  for (const id of Object.keys(ST.otros || {})) if (ST.otros[id] && ST.otros[id].datos) ST.otros[id].datos = normalizar(ST.otros[id].datos);
  recomponer();
  ST.motor = crearMotor(indexarOficial(ST.oficial));
  UI.anioBolsas = anioBolsasPorDefecto();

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
    recomponer();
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
          recomponer();
          setSync("ok", "Guardado " + horaCorta() + describirPendientes());
          if (ST.ops.length) programarSubida(400);
          else programarVistas();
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

  /* Deshacer: por cada cambio se guardan las operaciones inversas */
  const DESHACER = [];
  function leerRuta(d, p) {
    let o = d;
    for (const k of p) {
      if (o === null || typeof o !== "object" || !Object.prototype.hasOwnProperty.call(o, k)) return undefined;
      o = o[k];
    }
    return o;
  }
  function inversas(ops) {
    let d = clone(ST.datos);
    const inv = [];
    for (const op of ops) {
      const prev = op.p.length ? leerRuta(d, op.p) : d;
      inv.unshift(prev === undefined ? { k: "del", p: op.p.slice() } : { k: "set", p: op.p.slice(), v: clone(prev) });
      d = aplicarOp(d, op);
    }
    return inv;
  }
  function deshacer() {
    const u = DESHACER.pop();
    if (!u) {
      toast("No hay nada que deshacer.");
      return;
    }
    cambiar(u.inv.map((o) => clone(o)), "deshace: " + u.mensaje, { sinDeshacer: true });
    if (!$("ninosModal").classList.contains("hidden")) pintarNinos();
    toast("Cambio deshecho.");
  }

  /** Registra cambios: se ven al momento y se suben a GitHub en segundo plano. */
  function cambiar(ops, mensaje, opciones) {
    if (!ops.length) return;
    // Las bolsas muestran el año al que cuentan los días que se acaban de añadir o cambiar
    const anios = ops.filter((o) => o.p[0] === "vacaciones" && o.k === "set" && o.v && Number.isFinite(o.v.anio)).map((o) => o.v.anio);
    if (anios.length) UI.anioBolsas = Math.min(...anios);
    if (!(opciones && opciones.sinDeshacer)) {
      DESHACER.push({ inv: inversas(ops), mensaje });
      if (DESHACER.length > 50) DESHACER.shift();
      ST.ultimoCambio = Date.now();
    }
    for (const op of ops) op.m = mensaje;
    ST.ops.push(...ops);
    if (!conectado() && ST.ops.length > 3000) {
      ST.base = aplicarOps(ST.base, ST.ops);
      ST.ops = [];
      guardarLS(LS.base, ST.base);
    }
    guardarLS(LS.ops, ST.ops);
    recomponer();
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
     4b. Varias personas: usuarios.json, datos de los demás y vistas para lectores
     ------------------------------------------------------------------------ */
  const COLORES_OTROS = ["#7c3aed", "#0e7490", "#be185d", "#4d7c0f"];
  function yo() { return ST.ajustes.usuario || "principal"; }
  function persona(id) {
    const u = ST.usuarios;
    return (u && u.personas && u.personas[id]) || null;
  }
  function nombreDe(id) {
    const p = persona(id);
    return p && p.nombre ? p.nombre : id === yo() ? "Yo" : id;
  }
  /** Quien gestiona: el principal, o quien esté marcado como administrador */
  function soyAdmin() {
    const p = persona(yo());
    if (!ST.usuarios) return yo() === "principal";
    return !!(p && p.admin);
  }
  function puedoVer(id, que) {
    if (id === yo()) return true;
    if (soyAdmin()) return true;
    const p = persona(yo());
    return !!(p && p.ve && Array.isArray(p.ve[que]) && p.ve[que].includes(id));
  }
  /** Las otras personas cuyos datos se cargan aquí (en lectura) */
  function otrosVisibles() {
    const u = ST.usuarios;
    if (!u || !u.personas) return [];
    return Object.keys(u.personas).filter((id) => id !== yo() && u.personas[id].activo !== false && (puedoVer(id, "vacaciones") || puedoVer(id, "ninos")));
  }
  function colorDe(id) {
    const ids = Object.keys((ST.usuarios && ST.usuarios.personas) || {}).filter((x) => x !== yo());
    return COLORES_OTROS[Math.max(0, ids.indexOf(id)) % COLORES_OTROS.length];
  }
  function capaOtro(id, que) {
    const c = (UI.capas.otros || {})[id];
    return !c || c[que] !== false;
  }
  function datosOtro(id) {
    const o = ST.otros[id];
    return o && o.datos ? o.datos : null;
  }

  /** Recalcula los datos propios y enlaza el calendario que se sigue (si se sigue el de otra persona) */
  function recomponer() {
    ST.datos = aplicarOps(ST.base, ST.ops);
    enlazarSeguimientos();
  }
  function enlazarRef(custodia, idRef) {
    if (!custodia || !custodia.sigue) return;
    let ref = null;
    if (custodia.sigue === yo()) ref = ST.datos && ST.datos.custodia;
    else {
      const d = ST.otros[custodia.sigue] && ST.otros[custodia.sigue].datos;
      ref = d ? d.custodia : null;
    }
    if (!ref || ref === custodia || ref._ref === custodia) return;
    Object.defineProperty(custodia, "_ref", { value: ref, enumerable: false, configurable: true, writable: true });
    Object.defineProperty(custodia, "_refNombre", { value: nombreDe(custodia.sigue), enumerable: false, configurable: true, writable: true });
  }
  function enlazarSeguimientos() {
    if (!ST.datos) return;
    for (const id of Object.keys(ST.otros || {})) {
      const d = ST.otros[id] && ST.otros[id].datos;
      if (d) enlazarRef(d.custodia);
    }
    enlazarRef(ST.datos.custodia);
  }

  /* --- Acceso genérico a GitHub (cualquier archivo y repositorio del mismo usuario) --- */
  function urlArchivo(repo, path) {
    return "https://api.github.com/repos/" + encodeURIComponent(ST.ajustes.owner) + "/" + encodeURIComponent(repo) + "/contents/" + path.split("/").map(encodeURIComponent).join("/");
  }
  async function ghLeer(repo, path) {
    const res = await fetch(urlArchivo(repo, path), { headers: cabeceras(), cache: "no-store" });
    if (res.status === 404) return null;
    if (!res.ok) { const e = new Error("GitHub " + res.status); e.status = res.status; throw e; }
    const j = await res.json();
    return { sha: j.sha, texto: b64decode(j.content || "") };
  }
  async function ghEscribir(repo, path, texto, sha, mensaje) {
    const body = { message: mensaje, content: b64encode(texto) };
    if (sha) body.sha = sha;
    const res = await fetch(urlArchivo(repo, path), { method: "PUT", headers: Object.assign({ "Content-Type": "application/json" }, cabeceras()), body: JSON.stringify(body) });
    if (!res.ok) { const e = new Error("GitHub " + res.status); e.status = res.status; throw e; }
    return (await res.json()).content.sha;
  }
  async function ghBorrar(repo, path, mensaje) {
    const a = await ghLeer(repo, path);
    if (!a) return;
    const res = await fetch(urlArchivo(repo, path), { method: "DELETE", headers: Object.assign({ "Content-Type": "application/json" }, cabeceras()), body: JSON.stringify({ message: mensaje, sha: a.sha }) });
    if (!res.ok) { const e = new Error("GitHub " + res.status); e.status = res.status; throw e; }
  }

  /** Configuración inicial de personas: solo tú, como hasta ahora */
  function usuariosIniciales() {
    return {
      version: 1,
      personas: { principal: { nombre: "Yo", archivo: ST.ajustes.path || "datos.json", admin: true, activo: true, otraCasa: "", portal: true } },
      lectores: []
    };
  }
  let ESTADO_COMPARTIR = { cargado: false, error: "", bloqueado: false, publicacion: "" };

  /** Descarga usuarios.json y los datos de las demás personas que se pueden ver */
  async function cargarCompartido() {
    if (!conectado()) return;
    try {
      const u = await ghLeer(ST.ajustes.repo, "usuarios.json");
      if (u) {
        const j = JSON.parse(u.texto);
        ST.usuarios = j && j.personas && typeof j.personas === "object" ? j : null;
        ST.usuariosSha = u.sha;
      } else {
        ST.usuarios = null;
        ST.usuariosSha = null;
      }
      guardarLS(LS.usuarios, ST.usuarios);
      const p = persona(yo());
      ESTADO_COMPARTIR.bloqueado = !!(p && p.activo === false);
      const nuevos = {};
      for (const id of otrosVisibles()) {
        const per = persona(id);
        try {
          const a = await ghLeer(ST.ajustes.repo, per.archivo);
          nuevos[id] = { nombre: per.nombre, datos: a ? normalizar(JSON.parse(a.texto)) : datosVacios() };
        } catch (e) {
          if (ST.otros[id]) nuevos[id] = ST.otros[id];
        }
      }
      ST.otros = nuevos;
      // Se guarda sin enlaces internos
      guardarLS(LS.otros, JSON.parse(JSON.stringify(nuevos)));
      for (const id of Object.keys(nuevos)) nuevos[id].datos = normalizar(nuevos[id].datos);
      ESTADO_COMPARTIR.cargado = true;
      ESTADO_COMPARTIR.error = "";
    } catch (e) {
      ESTADO_COMPARTIR.error = e.message;
      anotarError("compartido: " + e.message);
    }
    for (const id of Object.keys(ST.otros)) ST.otros[id].datos = normalizar(ST.otros[id].datos);
    enlazarSeguimientos();
    render();
    programarVistas();
    cargarPropuestas();
  }

  async function guardarUsuarios(mensaje) {
    guardarLS(LS.usuarios, ST.usuarios);
    for (let i = 0; i < 3; i++) {
      try {
        ST.usuariosSha = await ghEscribir(ST.ajustes.repo, "usuarios.json", JSON.stringify(ST.usuarios, null, 2) + "\n", ST.usuariosSha, "App: " + mensaje);
        toast("Guardado: " + mensaje + ".");
        return true;
      } catch (e) {
        if (e.status === 409 || e.status === 422) {
          const a = await ghLeer(ST.ajustes.repo, "usuarios.json");
          ST.usuariosSha = a ? a.sha : null;
          continue;
        }
        toast("No he podido guardar los usuarios (" + e.message + ").", "err");
        return false;
      }
    }
    return false;
  }

  /* --- Vistas cifradas para lectores (solo días con y sin niños) --- */
  function b64url(bytes) {
    let bin = "";
    for (const x of bytes) bin += String.fromCharCode(x);
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function deB64url(s) {
    const b = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
    return Uint8Array.from(b, (c) => c.charCodeAt(0));
  }
  function nuevaClave() {
    return b64url(crypto.getRandomValues(new Uint8Array(32)));
  }
  function nuevoId() {
    return "v" + b64url(crypto.getRandomValues(new Uint8Array(9)));
  }
  async function cifrar(texto, clave) {
    const k = await crypto.subtle.importKey("raw", deB64url(clave), "AES-GCM", false, ["encrypt"]);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, k, new TextEncoder().encode(texto)));
    return { v: 1, iv: b64url(iv), ct: b64url(ct) };
  }
  async function descifrar(obj, clave) {
    const k = await crypto.subtle.importKey("raw", deB64url(clave), "AES-GCM", false, ["decrypt"]);
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: deB64url(obj.iv) }, k, deB64url(obj.ct));
    return new TextDecoder().decode(pt);
  }
  function datosDeCasa(id) {
    if (id === yo()) return ST.datos;
    return datosOtro(id);
  }
  /** Lo que ve un lector: nombres de las dos casas y un carácter por día (1 = sin niños, 0 = con niños, - = sin datos) */
  function contenidoVista(lector) {
    const d = datosDeCasa(lector.casa);
    if (!d) return null;
    const p = persona(lector.casa) || {};
    const desde = addDays(todayStr(), -62);
    const hasta = addDays(todayStr(), 550);
    let dias = "";
    for (let x = desde; x <= hasta; x = addDays(x, 1)) {
      const e = ST.motor.estadoDia(x, d.custodia);
      dias += e.sin === true ? "1" : e.sin === false ? "0" : "-";
    }
    const out = { v: 1, casa: p.nombre || "", otra: p.otraCasa || "", ninos: p.ninos || "", lector: lector.nombre || "", desde, dias };
    // Quien puede proponer días recibe, cifrado, el acceso solo al repositorio de propuestas
    const pr = ST.usuarios && ST.usuarios.propuestas;
    if (lector.propuestas && pr && pr.repo && pr.token) out.prop = { o: ST.ajustes.owner, r: pr.repo, t: pr.token, id: lector.id };
    // Vacaciones del lector ya aceptadas (para que las vea marcadas)
    const ext = Object.entries(d.externas || {}).filter(([, e]) => e.lector === lector.id).map(([id, e]) => ({ id, desde: e.desde, hasta: e.hasta }));
    if (ext.length) out.aceptadas = ext;
    return out;
  }
  let timerVistas = null;
  function programarVistas() {
    clearTimeout(timerVistas);
    timerVistas = setTimeout(publicarVistas, 2500);
  }
  async function publicarVistas() {
    if (!conectado() || !ST.usuarios || !Array.isArray(ST.usuarios.lectores)) return;
    const hechos = leerLS(LS.vistas, {});
    const mias = ST.usuarios.lectores.filter((l) => l.activo !== false && (l.casa === yo() || soyAdmin()) && datosDeCasa(l.casa));
    let publicadas = 0;
    for (const l of mias) {
      const c = contenidoVista(l);
      if (!c) continue;
      const firma = JSON.stringify(c) + "|" + l.clave;
      if (hechos[l.id] === firma) continue;
      try {
        const a = await ghLeer(ST.ajustes.publico || "vacaciones", "vistas/" + l.id + ".json");
        if (a) {
          // Si ya está publicada igual (desde otro dispositivo), no se vuelve a subir
          try {
            const prev = JSON.parse(await descifrar(JSON.parse(a.texto), l.clave));
            delete prev.actualizado;
            if (JSON.stringify(prev) === JSON.stringify(c)) { hechos[l.id] = firma; continue; }
          } catch (e) { /* clave cambiada: se reescribe */ }
        }
        const cuerpo = JSON.stringify(await cifrar(JSON.stringify(Object.assign({}, c, { actualizado: new Date().toISOString() })), l.clave));
        await ghEscribir(ST.ajustes.publico || "vacaciones", "vistas/" + l.id + ".json", cuerpo + "\n", a ? a.sha : null, "Vista actualizada");
        hechos[l.id] = firma;
        publicadas++;
      } catch (e) {
        ESTADO_COMPARTIR.publicacion = e.status === 403 || e.status === 404
          ? "Tu token no puede escribir en el repositorio «vacaciones»: los enlaces de los lectores no se actualizan desde este dispositivo."
          : "No se han podido publicar las vistas (" + e.message + ").";
        guardarLS(LS.vistas, hechos);
        if (UI.vista === "ajustes") renderAjustes();
        return;
      }
    }
    guardarLS(LS.vistas, hechos);
    ESTADO_COMPARTIR.publicacion = publicadas ? "Enlaces de lectores actualizados a las " + horaCorta() + "." : "";
    if (UI.vista === "ajustes") renderAjustes();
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
      const prev = M.anioProrroga(s, D.config);
      const anioOrd = prev !== null && M.saldo(prev, D, todayStr()).ordinaria.disponibles > 0 ? prev : yearOf(s);
      return { op: { k: "set", p: ["vacaciones", s], v: { bolsa: "ordinaria", anio: anioOrd, estado: actual ? actual.estado : UI.estadoDefecto } } };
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
      render();
      abrirNinos(s);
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

  /* ------------------------------------------------------------------------
     Hoja «Niños»: cambiar días, semanas, periodos o la alternancia
     ------------------------------------------------------------------------ */
  const NINOS = { dia: null, periodoSin: true };

  function abrirNinos(s) {
    NINOS.dia = s;
    $("nDesde").value = s;
    $("nHasta").value = s;
    pintarNinos();
    $("ninosModal").classList.remove("hidden");
    document.body.classList.add("modal-open");
  }
  function cerrarNinos() {
    $("ninosModal").classList.add("hidden");
    document.body.classList.remove("modal-open");
  }
  function txtSin(sin) {
    return sin ? "SIN niños" : "CON niños";
  }
  function pintarNinos() {
    const s = NINOS.dia;
    if (!s) return;
    const M = ST.motor, cu = ST.datos.custodia;
    const ed = M.estadoDia(s, cu);
    const lunes = mondayOf(s), domingo = addDays(lunes, 6);
    $("ninosTitle").textContent = "Niños · " + cap(fechaCorta(s, true));
    const box = $("nEstado");
    box.className = "estado-box" + (ed.sin === true ? " y" : "");
    box.innerHTML = ed.sin === null
      ? "<b>Sin datos de custodia para este día.</b><br>Define la alternancia estándar en Ajustes o marca el día aquí."
      : "<b>" + cap(fechaLarga(s)) + ": " + txtSin(ed.sin) + "</b><br>Motivo: " + esc(ed.texto) + ".";
    const destino = ed.sin !== true;
    const bDia = $("nDia");
    bDia.className = "choice" + (destino ? " y" : "");
    bDia.innerHTML = "<b>Solo este día</b>" + fechaCorta(s) + " → " + txtSin(destino);
    const semActual = M.estadoDia(lunes, cu).sin;
    const destinoSem = semActual !== true;
    const bSem = $("nSemana");
    bSem.className = "choice" + (destinoSem ? " y" : "");
    bSem.innerHTML = "<b>Toda la semana</b>" + fechaCorta(lunes) + " – " + fechaCorta(domingo) + " → " + txtSin(destinoSem);
    bSem.dataset.sin = destinoSem;
    bDia.dataset.sin = destino;
    const regla = M.reglaSemana(lunes, cu);
    const cambioSin = regla === null ? true : !regla;
    const bC = $("nCambio");
    bC.className = "choice wide" + (cambioSin ? " y" : "");
    bC.innerHTML = "<b>Desde la semana del " + fechaCorta(lunes, true) + "</b>esa semana " + txtSin(cambioSin) + ", la siguiente " + txtSin(!cambioSin) + ", y así alternando";
    bC.dataset.sin = cambioSin;
    document.querySelectorAll(".seg-opt").forEach((b) => b.classList.toggle("on", String(NINOS.periodoSin) === b.dataset.nper));
    const manualDia = Object.prototype.hasOwnProperty.call(cu.dias || {}, s);
    const manualSem = Object.prototype.hasOwnProperty.call(cu.excepciones || {}, lunes);
    const diasSemManual = Object.keys(cu.dias || {}).some((d) => d >= lunes && d <= domingo);
    $("nRestaurarBox").classList.toggle("hidden", !(manualDia || manualSem || diasSemManual));
  }

  /** Marca un rango de días con o sin niños; si coincide con lo automático, quita el cambio manual */
  function opsNinosRango(a, b, sin) {
    const cu = ST.datos.custodia;
    const ops = [];
    const sinDias = Object.assign({}, cu, { dias: {} });
    for (let d = a; d <= b; d = addDays(d, 1)) {
      const auto = ST.motor.estadoDia(d, sinDias).sin;
      const tiene = Object.prototype.hasOwnProperty.call(cu.dias || {}, d);
      if (auto === sin) {
        if (tiene) ops.push({ k: "del", p: ["custodia", "dias", d] });
      } else if (!tiene || cu.dias[d] !== sin) ops.push({ k: "set", p: ["custodia", "dias", d], v: sin });
    }
    return ops;
  }
  function aplicarNinos(ops, mensaje, aviso) {
    if (!ops.length) {
      toast("No hay nada que cambiar: ya estaba así.");
      return;
    }
    cambiar(ops, mensaje);
    pintarNinos();
    toast(aviso, "", true);
  }

  /* ------------------------------------------------------------------------
     6. Pintado
     ------------------------------------------------------------------------ */
  function render() {
    const c = UI.capas;
    const clases = ["v-" + UI.vista, "vf-" + c.vac];
    for (const k of ["ninos", "escolar", "festivos", "cubrir", "resumen"]) if (!c[k]) clases.push("sin-" + k);
    const modalAbierto = ["modal", "ninosModal", "portalModal", "copiarModal", "pedirModal"].some((id) => !$(id).classList.contains("hidden"));
    if (modalAbierto) clases.push("modal-open");
    document.body.className = clases.join(" ");
    $("capaVac").value = c.vac;
    document.querySelectorAll("[data-capa]").forEach((cb) => (cb.checked = !!c[cb.dataset.capa]));
    renderCabecera();
    renderCompartido();
    renderBolsas();
    renderBannersPortal();
    renderBotonPedir();
    renderAvisos();
    renderHerramientas();
    if (UI.vista === "calendario") renderCalendario();
    if (UI.vista === "periodos") renderPeriodos();
    if (UI.vista === "puentes") renderPuentes();
    if (UI.vista === "ajustes") renderAjustes();
    if (UI.vista === "resumen") renderResumen();
  }


  /* Bolsas: nombre y clase visual (ordinaria azul, Navidad verde, extras y compensación ámbar) */
  function nombreBolsa(b, cfg) {
    if (BOLSAS[b]) return b === "navidad" ? "★ Navidad" : BOLSAS[b];
    const e = ((cfg || (ST.datos && ST.datos.config) || {}).extras || []).find((x) => x.id === b);
    return e ? e.nombre : b;
  }
  function claseBolsa(b) {
    return b === "ordinaria" ? "ord" : b === "navidad" ? "nav" : b === "comp" ? "comp" : "ext";
  }

  function renderCabecera() {
    const mesVista = UI.vista === "calendario" && esMovil();
    $("periodLabel").textContent = mesVista ? cap(MESES[UI.mes]) + " " + UI.anio : String(UI.anio);
    document.querySelectorAll(".yearSpan").forEach((e) => (e.textContent = UI.anio));
    document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t.dataset.view === UI.vista));
    document.querySelectorAll(".view").forEach((v) => v.classList.toggle("active", v.id === "view-" + UI.vista));
  }
  function cap(s) {
    return s.charAt(0).toUpperCase() + s.slice(1);
  }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  /** Año de bolsas por defecto: el anterior mientras aún se puedan usar sus días (ventana de Navidad o prórroga) */
  function anioBolsasPorDefecto() {
    const hoy = todayStr();
    const y = yearOf(hoy);
    const cfg = ST.datos.config;
    const fin = [cfg.ventanaNavidad.hasta, finProrroga(y, cfg) || "01-01"].sort().pop();
    if (hoy.slice(5) <= fin) {
      const s = ST.motor.saldo(y - 1, ST.datos, hoy);
      if (s.ordinaria.disponibles > 0 || s.navidad.disponibles > 0 || s.ordinaria.porPedir + s.navidad.porPedir > 0) return y - 1;
    }
    return y;
  }

  function renderBolsas() {
    const anioB = UI.anioBolsas;
    $("bolsasYear").textContent = anioB;
    const nota = $("bolsasNota");
    const hoy0 = todayStr();
    // Aviso de días de este año que caen en el año siguiente (Navidad en enero o prórroga)
    const fuera = Object.entries(ST.datos.vacaciones).filter(([d, v]) => yearOf(d) !== anioB && ST.motor.anioImputacion(d, v, ST.datos.config) === anioB).length;
    if (fuera) {
      nota.textContent = "Incluye " + plural(fuera, "día", "días") + " de " + (anioB + 1) + " que cuentan para " + anioB + ".";
      nota.classList.remove("hidden");
    } else if (anioB !== yearOf(hoy0) && anioB !== UI.anio) {
      nota.textContent = "El calendario muestra " + UI.anio + "; las bolsas, " + anioB + ".";
      nota.classList.remove("hidden");
    } else nota.classList.add("hidden");
    const s = ST.motor.saldo(anioB, ST.datos, hoy0);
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
    const cfg = ST.datos.config;
    const conNav = s.navidad.cupo > 0 || s.navidad.asignados > 0;
    const sencillo = !conNav && !(cfg.extras || []).length && !cfg.compensacion;
    // Bolsas pequeñas (un puente, el 24 o el 31, compensación): una tarjeta compacta
    const mini = (nombre, sub, b, extraHtml) =>
      '<div class="bolsa ext mini"><div class="bolsa-head"><span class="bolsa-name">' + esc(nombre) + '</span><span class="bolsa-sub">' + sub + "</span></div>" +
      '<div class="mini-fila"><span>Usados <b>' + (b.disfrutados + b.aprobados + b.pedidos) + "</b></span><span>Por pedir <b>" + b.porPedir + '</b></span><span class="' + (b.disponibles < 0 ? "neg" : "") + '">Libres <b>' + b.disponibles + "</b></span></div>" + (extraHtml || "") + "</div>";
    let html = tarjeta("ord", sencillo || !conNav ? "Ordinaria" : "Ordinaria (STD)", conNav ? "pedir antes del 31 dic" : "", s.ordinaria);
    if (conNav) html += tarjeta("nav", "★ Navidad (Special)", fmtMD(v.desde).replace(" de ", " ") + " – " + fmtMD(v.hasta).replace(" de ", " "), s.navidad);
    for (const e of cfg.extras || []) {
      if (!s[e.id].cupo && !s[e.id].asignados) continue;
      html += mini(e.nombre, e.solo.length ? "solo " + e.solo.map((m) => m.slice(3) + "/" + m.slice(0, 2)).join(" o ") : plural(s[e.id].cupo, "día en " + anioB, "días en " + anioB), s[e.id]);
    }
    if (cfg.compensacion && s.comp) {
      const c = s.comp;
      html += '<div class="bolsa comp mini"><div class="bolsa-head"><span class="bolsa-name">Compensación</span><span class="bolsa-sub">fines de semana trabajados · ' + anioB + '</span></div>' +
        '<div class="mini-fila"><span>Usados <b>' + (c.disfrutados + c.aprobados + c.pedidos) + "</b></span><span>Por pedir <b>" + c.porPedir + "</b></span></div>" +
        (c.asignados ? "" : '<p class="mini-ayuda">Para usar uno: «＋ Añadir vacaciones» → Bolsa «Día de compensación».</p>') + "</div>";
    }
    $("bolsas").innerHTML = html;
  }

  function avisosOficiales() {
    const out = [];
    const of = ST.oficial;
    if (!of) return out;
    const hoy = todayStr();
    const y = yearOf(hoy);
    const fest = Object.keys(of.festivos || {});
    if (hoy.slice(5) >= "10-01" && !fest.some((d) => yearOf(d) === y + 1)) {
      out.push({ nivel: "info", texto: "Faltan los festivos de " + (y + 1) + ". Suelen publicarse en octubre: pide a Claude que los cargue." });
    }
    if (!fest.some((d) => yearOf(d) === y)) {
      out.push({ nivel: "bad", texto: "No hay festivos cargados de " + y + ": las cuentas de días no son fiables. Pide a Claude que los cargue." });
    }
    const esc0 = (of.escolar || []).map((e) => e.desde);
    if (hoy.slice(5) >= "05-01" && !esc0.some((d) => d >= y + "-09-01")) {
      out.push({ nivel: "info", texto: "Falta el calendario escolar " + y + "-" + (y + 1) + ". Suele publicarse en primavera: pide a Claude que lo cargue." });
    }
    return out;
  }

  function renderAvisos() {
    const av = ST.motor.avisos(UI.anioBolsas, ST.datos, todayStr()).concat(avisosOficiales());
    $("alertasCard").classList.toggle("hidden", av.length === 0);
    const conPortal = !(persona(yo()) && persona(yo()).portal === false);
    $("alertas").innerHTML = av.map((a) => '<li class="' + a.nivel + '">' + esc(conPortal ? a.texto : a.texto.replace(" en el portal de RR. HH.", ".").replace("RR. HH. exige pedirlos antes del 31 de diciembre", "El año acaba el 31 de diciembre")) + "</li>").join("");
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
    // Filtro de vacaciones de la leyenda: lo oculto no se cuenta ni se deduce (para compartir pantallazos)
    const filtro = UI.capas.vac;
    const visibleVac = (v) => filtro === "todas" || (filtro === "pedidas" && v.estado !== "plan") || (filtro === "previstas" && v.estado === "plan");
    const Dcub = filtro === "ninguna" ? Object.assign({}, D, { vacaciones: {} }) : D;
    // Capas de las otras personas: sus vacaciones (barra) y sus días sin niños (esquina)
    const capasOtros = otrosVisibles().map((id) => ({ id, d: datosOtro(id), color: colorDe(id), nombre: nombreDe(id),
      vac: puedoVer(id, "vacaciones") && capaOtro(id, "vac"), ninos: puedoVer(id, "ninos") && capaOtro(id, "ninos") })).filter((o) => o.d && (o.vac || o.ninos));
    const verExt = capaOtro("_ext", "vac") && Object.keys(D.externas || {}).length;
    const marcasOtros = (s) => {
      let h = "", n = 0;
      if (verExt && externaDe(s)) h += '<i class="ov" style="--oc:' + COLOR_EXT + ";bottom:" + (2 + n++ * 5) + 'px" aria-hidden="true"></i>';
      for (const o of capasOtros) {
        const v = o.vac && o.d.vacaciones[s];
        if (v) h += '<i class="ov e-' + v.estado + '" style="--oc:' + o.color + ";bottom:" + (2 + n++ * 5) + 'px" aria-hidden="true"></i>';
        if (o.ninos) {
          const e = ST.motor.estadoDia(s, o.d.custodia);
          if (e.sin === true) h += '<i class="oc" style="--oc:' + o.color + '" aria-hidden="true"></i>';
        }
      }
      return h;
    };
    let html = "";
    for (const m of meses) {
      const primero = UI.anio + "-" + String(m + 1).padStart(2, "0") + "-01";
      const diasMes = new Date(Date.UTC(UI.anio, m + 1, 0)).getUTCDate();
      const ultimo = UI.anio + "-" + String(m + 1).padStart(2, "0") + "-" + String(diasMes).padStart(2, "0");
      const esActual = hoy.slice(0, 7) === primero.slice(0, 7);
      // Resumen del mes: laborables, vacaciones (cualquier estado) y lo que queda por trabajar
      let lab = 0, vac = 0, festSemana = 0;
      const cubrir = [];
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
        if (M.aCubrir(d, Dcub)) cubrir.push(d);
        const vv = D.vacaciones[d];
        if (vv && visibleVac(vv)) { vac++; porEstado[vv.estado] = (porEstado[vv.estado] || 0) + 1; }
      }
      const tituloVac = "Días de vacaciones en " + MESES[m] + ": " + porEstado.aprobado + " aprobados, " + porEstado.pendiente + " pedidos, " + porEstado.plan + " por pedir";
      html += '<article class="month' + (esActual ? " current" : "") + '"><div class="month-title"><span>' + cap(MESES[m]) + "</span><small>" + UI.anio + "</small></div>" +
        '<span class="mstats">' +
        '<span class="mstat" title="Días laborables del mes (lunes a viernes no festivos)">Lab ' + lab + "</span>" +
        '<span class="mstat f' + (festSemana ? " on" : "") + '" title="' + esc(festNombres.length ? "Festivos: " + festNombres.join("; ") : "Sin festivos este mes") + '">Fest ' + festSemana + "</span>" +
        (filtro === "ninguna" ? "" : '<span class="mstat v' + (vac ? " on" : "") + '" title="' + esc(tituloVac) + '">Vac ' + vac + "</span>") +
        (filtro === "todas" ? '<span class="mstat t" title="Laborables menos vacaciones: días que trabajas">Trab ' + (lab - vac) + "</span>" : "") +
        '<span class="mstat c' + (cubrir.length ? " on" : "") + '" title="' + esc(cubrir.length ? "Sin cole, con niños y trabajando: " + cubrir.map((x) => fechaCorta(x)).join(", ") : "Ningún día sin cole con niños en que trabajes") + '">Cubrir ' + cubrir.length + "</span>" +
        "</span>";
      html += '<div class="dow">' + CABECERA.map((c) => "<span>" + c + "</span>").join("") + "</div>";
      for (let lunes = mondayOf(primero); lunes <= ultimo; lunes = addDays(lunes, 7)) {
        html += '<div class="week">';
        for (let i = 0; i < 7; i++) {
          const s = addDays(lunes, i);
          const ed = M.estadoDia(s, D.custodia);
          if (s < primero || s > ultimo) {
            html += '<button class="day' + (ed.sin === true ? " free" : "") + '" type="button" disabled tabindex="-1" aria-hidden="true"></button>';
            continue;
          }
          const cls = ["day"];
          if (ed.sin === true) cls.push("free");
          if (ed.manual) cls.push("cmanual");
          if (M.aCubrir(s, Dcub)) cls.push("cubrir");
          if (i >= 5) cls.push("wkd");
          if (fest[s]) cls.push("hol");
          if (info[s]) cls.push("info");
          const sc = M.escolarPrincipal(s);
          if (sc) cls.push("s-" + sc);
          if (M.esHitoEscolar(s)) cls.push("s-hito");
          const v = D.vacaciones[s];
          if (v) {
            cls.push("v-" + claseBolsa(v.bolsa), "e-" + v.estado);
            if (s < hoy) cls.push("past");
          }
          if (s === hoy) cls.push("today");
          if (s === UI.sel) cls.push("sel");
          if (s === UI.rangoInicio) cls.push("range-start");
          const etiqueta = fechaLarga(s) + (fest[s] ? ", festivo: " + fest[s].nombre : "") + (v ? ", vacaciones " + nombreBolsa(v.bolsa) + " " + ESTADOS[v.estado] : "");
          html += '<button class="' + cls.join(" ") + '" type="button" data-d="' + s + '" aria-label="' + esc(etiqueta) + '"><span class="n">' + parse(s).getUTCDate() + "</span>" + (v && v.bolsa === "navidad" ? '<i class="star" aria-hidden="true">★</i>' : "") + (capasOtros.length || verExt ? marcasOtros(s) : "") + "</button>";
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
    $("dayNinos").classList.toggle("hidden", !s);
    if (s) $("dayNinos").dataset.d = s;
    if (!s) {
      el.innerHTML = UI.tool === "ver"
        ? "<b>Señala un día para ver sus detalles; haz clic para dejarlo fijo.</b><div class='tags'>Para planificar vacaciones usa «＋ Añadir vacaciones».</div>"
        : "<b>Marcado rápido: " + esc(document.querySelector('.tool[data-tool="' + UI.tool + '"]').textContent.trim()) + "</b><div class='tags'>Toca un día del calendario" + (UI.rango ? " (primero el inicio y después el final)" : "") + ".</div>";
      return;
    }
    const M = ST.motor, D = ST.datos;
    const tags = [];
    const ed = M.estadoDia(s, D.custodia);
    if (ed.sin === true) tags.push('<span class="tag y">Sin niños · ' + esc(ed.texto) + "</span>");
    else if (ed.sin === false) tags.push('<span class="tag">Con niños · ' + esc(ed.texto) + "</span>");
    const filtro = UI.capas.vac;
    const vVis = D.vacaciones[s] && (filtro === "todas" || (filtro === "pedidas" && D.vacaciones[s].estado !== "plan") || (filtro === "previstas" && D.vacaciones[s].estado === "plan"));
    if (M.aCubrir(s, filtro === "ninguna" ? Object.assign({}, D, { vacaciones: {} }) : D)) tags.push('<span class="tag c">Sin cole, con niños y trabajas: hay que cubrirlo</span>');
    const f = ST.oficial && ST.oficial.festivos && ST.oficial.festivos[s];
    if (f) tags.push('<span class="tag h">Festivo ' + ({ nacional: "nacional", autonomico: "de la Comunidad", local: "local de Madrid" }[f.ambito] || "") + ": " + esc(f.nombre) + "</span>");
    const inf = ST.oficial && ST.oficial.informativos && ST.oficial.informativos[s];
    if (inf) tags.push('<span class="tag">' + esc(inf) + "</span>");
    for (const e of (indexarOficialCache().escolar[s] || [])) tags.push('<span class="tag s">Cole: ' + esc(e.nombre) + "</span>");
    const v = vVis ? D.vacaciones[s] : null;
    if (v) {
      const anioI = M.anioImputacion(s, v, D.config);
      tags.push('<span class="tag ' + ({ ord: "o", nav: "n", ext: "x", comp: "cp" }[claseBolsa(v.bolsa)]) + '">' + esc(v.bolsa === "comp" ? "Compensación por fin de semana trabajado" : nombreBolsa(v.bolsa)) + (v.bolsa === "comp" ? "" : " · cuenta para " + anioI) + " · " + ESTADOS[v.estado] + (s <= todayStr() ? " · disfrutado" : "") + "</span>");
    } else if (M.esLaborable(s)) tags.push('<span class="tag">Laborable</span>');
    const ex = externaDe(s);
    if (ex) tags.unshift('<span class="tag ot" style="--oc:' + COLOR_EXT + '">Vacaciones de ' + esc(ex.quien) + " con " + esc(nombreNinos()) + "</span>");
    const pin = UI.tool === "ver" && !esMovil()
      ? (UI.fijado
        ? ' <button type="button" class="pin on" id="pinBtn" title="Soltar (Esc o clic otra vez en el día)">Fijado ✕</button>'
        : ' <span class="pin">Clic en el día para fijarlo</span>')
      : "";
    // Línea de las otras personas (siempre presente si las hay, para que el recuadro no cambie de alto)
    const otros = otrosVisibles().filter((id) => datosOtro(id));
    let lineaOtros = "";
    if (otros.length) {
      const t2 = [];
      for (const id of otros) {
        const od = datosOtro(id), col = colorDe(id), nom = esc(nombreDe(id));
        if (puedoVer(id, "vacaciones") && capaOtro(id, "vac") && od.vacaciones[s]) {
          const ov = od.vacaciones[s];
          t2.push('<span class="tag ot" style="--oc:' + col + '">' + nom + ": vacaciones (" + ESTADOS[ov.estado].toLowerCase() + ")</span>" +
            '<button type="button" class="tag ot-btn" data-copiar-vac="' + esc(id) + '" data-d="' + s + '" style="--oc:' + col + '">Copiar su periodo</button>');
        }
        if (puedoVer(id, "ninos") && capaOtro(id, "ninos")) {
          const oe = M.estadoDia(s, od.custodia);
          if (oe.sin !== null) t2.push('<span class="tag ot" style="--oc:' + col + '">' + nom + (oe.sin ? ": sin niños" : ": con niños") + "</span>");
        }
      }
      lineaOtros = "<div class='tags otros'>" + (t2.length ? t2.join(" ") : '<span class="tag-vacia">' + otros.map((id) => esc(nombreDe(id))).join(", ") + ": nada este día</span>") + "</div>";
    }
    el.classList.toggle("con-otros", !!otros.length);
    el.innerHTML = "<b>" + cap(fechaLarga(s)) + "</b>" + pin + "<div class='tags'>" + tags.join(" ") + "</div>" + lineaOtros;
    el.querySelectorAll("[data-copiar-vac]").forEach((b) => (b.onclick = () => copiarPeriodoDe(b.dataset.copiarVac, b.dataset.d)));
    const pb = $("pinBtn");
    if (pb) pb.onclick = () => { UI.fijado = false; render(); };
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
    pintarOpcionesBolsa();
    $("fBolsa").value = o.bolsa || (p ? p.bolsa : "auto");
    if (!$("fBolsa").value) $("fBolsa").value = "auto";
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
  function pintarOpcionesBolsa() {
    const c = ST.datos.config;
    const conNav = c.cupoNavidad > 0 || Object.values(ST.datos.vacaciones).some((v) => v.bolsa === "navidad");
    let h = '<option value="auto">' + (conNav ? "Automática: primero ordinaria y, si se agota, Navidad" : "Automática (ordinaria)") + "</option>" +
      '<option value="ordinaria">Ordinaria' + (conNav ? " (STD)" : "") + "</option>" +
      (conNav ? '<option value="navidad">Navidad (Special)</option>' : "");
    for (const e of c.extras || []) h += '<option value="' + esc(e.id) + '">' + esc(e.nombre) + "</option>";
    if (c.compensacion) h += '<option value="comp">Día de compensación (por fin de semana trabajado)</option>';
    $("fBolsa").innerHTML = h;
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
    // Los días del rango se van a reescribir: no cuentan como ya gastados
    const quitar = new Set(origen);
    for (let d = desde; d <= hasta; d = addDays(d, 1)) if (ST.datos.vacaciones[d]) quitar.add(d);
    const base = aplicarOps(ST.datos, Array.from(quitar).map((d) => ({ k: "del", p: ["vacaciones", d] })));
    r.base = base;
    const laborables = [];
    for (let d = desde; d <= hasta; d = addDays(d, 1)) {
      if (!M.esLaborable(d)) r.saltados.push(d);
      else laborables.push(d);
    }
    const rep = M.repartir(laborables, modo, base, hoy);
    r.libres = rep.libres;
    r.antes = rep.antes;
    r.fuera = rep.fuera;
    if (rep.excede && rep.excede.length) {
      const a = M.anioNavidad(rep.excede[0], ST.datos.config);
      const cup = M.cupos(a, ST.datos.config).navidad;
      r.errores.push("Los días especiales de Navidad de " + a + " son " + cup + " y no hay más: " + plural(rep.excede.length, "día no cabe", "días no caben") + ". Elige «Automática»: pone primero los ordinarios y deja los " + cup + " de Navidad para el final.");
    }
    for (const d of laborables) {
      const a = rep.asign[d];
      if (a) r.dias.push({ d, bolsa: a.bolsa, anio: a.anio, previo: base.vacaciones[d] || null });
    }
    const ex = (ST.datos.config.extras || []).find((e) => e.id === modo);
    if (ex && ex.solo.length) r.extraSolo = "solo " + ex.solo.map((m) => m.slice(3) + "/" + m.slice(0, 2)).join(" o ");
    if (!r.dias.length && !r.errores.length) {
      r.errores.push(r.fuera.length ? (r.extraSolo ? "Ningún día del rango vale para «" + ex.nombre + "» (" + r.extraSolo + ")." : "Ningún día del rango cae dentro de la ventana de Navidad.") : "En ese rango no hay días laborables: no gastas vacaciones.");
    }
    r.ok = r.dias.length > 0 && !r.errores.length;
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
      const k = nombreBolsa(x.bolsa) + (x.bolsa === "comp" ? "" : " " + x.anio);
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
      const nombre = nombreBolsa(bolsa);
      li.push(nombre + (bolsa === "comp" ? "" : " " + anio) + ": tenías " + r.antes[k] + (r.antes[k] === 1 ? " libre" : " libres") + " y te " + (queda === 1 ? "quedará " : "quedarán ") + '<span class="' + (queda < 0 ? "bad" : "ok") + '">' + queda + "</span>" + (queda < 0 ? " (te pasas del cupo)" : "") + ".");
    }
    const aniosNav = Array.from(new Set(r.dias.filter((x) => x.bolsa === "navidad").map((x) => x.anio)));
    for (const anio of aniosNav) {
      const ko = "ordinaria|" + anio;
      const libresOrd = ko in r.libres ? r.libres[ko] : ST.motor.saldo(anio, r.base, hoy).ordinaria.disponibles;
      if (libresOrd > 0) li.push('<span class="warn">Norma de RR. HH.: los días de Navidad van después de los ordinarios, y te ' + (libresOrd === 1 ? "queda 1 ordinario" : "quedan " + libresOrd + " ordinarios") + " de " + anio + ".</span>");
    }
    if (r.fuera.length) li.push('<span class="warn">' + plural(r.fuera.length, "día queda", "días quedan") + (r.extraSolo ? " fuera de las fechas válidas (" + r.extraSolo + ")" : " fuera de la ventana de Navidad") + " y no se añade" + (r.fuera.length === 1 ? "" : "n") + ".</span>");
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
    toast((orig ? "Periodo actualizado" : "Vacaciones añadidas") + ": " + rangoTexto(inicio, fin) + ", " + plural(r.dias.length, "día", "días") + ". Te " + (s.ordinaria.disponibles === 1 ? "queda 1 día ordinario" : "quedan " + s.ordinaria.disponibles + " días ordinarios") + (s.navidad.cupo > 0 || s.navidad.asignados > 0 ? " y " + s.navidad.disponibles + " de Navidad" : "") + " en " + anio + ".", s.ordinaria.disponibles < 0 || s.navidad.disponibles < 0 ? "warn" : "");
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
      const r = ST.motor.estadoDia(d, ST.datos.custodia).sin;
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

  function fechaPortal(s) {
    return s.slice(8, 10) + "/" + s.slice(5, 7) + "/" + s.slice(0, 4);
  }
  /* ------------------------------------------------------------------------
     Guía para pedir en el portal de RR. HH. (formulario «New vacation request»)
     ------------------------------------------------------------------------ */
  /** Solicitudes pendientes de pedir: un tramo seguido por bolsa y año, Standard antes que Special */
  let GUIA_ANIO = null; // año que muestra la guía del portal (null = todos)
  function solicitudesPorPedir(soloAnio) {
    const hoy = todayStr();
    const anios = new Set();
    for (const [d, v] of Object.entries(ST.datos.vacaciones)) {
      if (v.estado === "plan" && d >= hoy) anios.add(ST.motor.anioImputacion(d, v, ST.datos.config));
    }
    const out = [];
    for (const anio of Array.from(anios).sort()) {
      if (soloAnio != null && anio !== soloAnio) continue;
      const lista = ST.motor.periodos(anio, ST.datos).filter((p) => p.estado === "plan" && p.fin >= hoy && (p.bolsa === "ordinaria" || p.bolsa === "navidad"));
      lista.sort((a, b) => (a.bolsa === b.bolsa ? (a.inicio < b.inicio ? -1 : 1) : a.bolsa === "ordinaria" ? -1 : 1));
      const s = ST.motor.saldo(anio, ST.datos, hoy);
      // «Vacation days left» del portal: cupo menos lo aprobado y lo pedido
      const left = { ordinaria: s.ordinaria.cupo - s.ordinaria.aprobado - s.ordinaria.pendiente, navidad: s.navidad.cupo - s.navidad.aprobado - s.navidad.pendiente };
      for (const p of lista) {
        out.push({ p, anio, tipo: p.bolsa === "navidad" ? "Special" : "Standard", leftAntes: left[p.bolsa] });
        left[p.bolsa] -= p.laborables;
      }
    }
    return out;
  }

  function renderBannersPortal() {
    const sol = solicitudesPorPedir();
    const dias = sol.reduce((n, x) => n + x.p.laborables, 0);
    const aniosSol = Array.from(new Set(sol.map((x) => x.anio))).sort();
    const texto = sol.length ? plural(sol.length, "solicitud", "solicitudes") + " por pedir en el portal (" + plural(dias, "día", "días") + " de " + aniosSol.join(" y ") + ")" : "";
    document.querySelectorAll(".portal-banner-slot").forEach((slot) => {
      slot.innerHTML = sol.length
        ? '<div class="portal-banner"><span><b>' + texto + "</b><br>Te guío campo por campo con el formulario «New vacation request».</span>" +
          '<button class="primary-btn" type="button" data-abrir-portal>Pedir en el portal</button></div>'
        : "";
    });
    // En el panel de días, solo lo del año que se está viendo
    const solA = solicitudesPorPedir(UI.anioBolsas);
    const diasA = solA.reduce((n, x) => n + x.p.laborables, 0);
    const b = $("bolsasPortal");
    b.classList.toggle("hidden", !solA.length);
    b.textContent = "Pedir en el portal: " + plural(solA.length, "solicitud", "solicitudes") + " de " + UI.anioBolsas + " (" + plural(diasA, "día", "días") + ") →";
  }

  function abrirGuiaPortal(anio) {
    GUIA_ANIO = typeof anio === "number" ? anio : null;
    pintarGuiaPortal();
    $("portalModal").classList.remove("hidden");
    document.body.classList.add("modal-open");
  }
  function cerrarGuiaPortal() {
    $("portalModal").classList.add("hidden");
    document.body.classList.remove("modal-open");
  }
  function pintarGuiaPortal() {
    const sol = solicitudesPorPedir(GUIA_ANIO);
    const cont = $("portalPasos");
    if (!sol.length) {
      cont.innerHTML = '<div class="empty">No te queda nada por pedir. ✓</div>';
      $("portalCopiarTodo").classList.add("hidden");
      return;
    }
    $("portalCopiarTodo").classList.remove("hidden");
    const campo = (etiqueta, valor, copiable) =>
      '<div class="pcampo"><span class="pet">' + etiqueta + '</span><span class="pval">' + valor + "</span>" +
      (copiable ? '<button class="copiar" type="button" data-copiar="' + esc(copiable) + '" title="Copiar">Copiar</button>' : "") + "</div>";
    cont.innerHTML = sol.map((x, i) => {
      const p = x.p;
      const fest = (ST.oficial && ST.oficial.festivos) || {};
      const festDentro = [];
      for (let d = p.inicio; d <= p.fin; d = addDays(d, 1)) if (fest[d] && dow(d) < 5) festDentro.push(fechaCorta(d) + " (" + fest[d].nombre + ")");
      return '<article class="paso ' + (p.bolsa === "navidad" ? "nav" : "ord") + '">' +
        '<header><b>Solicitud ' + (i + 1) + " de " + sol.length + "</b><span>" + (p.bolsa === "navidad" ? "★ Navidad " : "Ordinaria ") + x.anio + "</span></header>" +
        campo("Type of Vacation", "<b>" + x.tipo + "</b>") +
        campo("Vacation days left", "debería poner <b>" + x.leftAntes + "</b>") +
        campo("Starting at", "<b>" + fechaPortal(p.inicio) + "</b>", fechaPortal(p.inicio)) +
        campo("Ending at", "<b>" + fechaPortal(p.fin) + "</b>", fechaPortal(p.fin)) +
        campo("Calendar", "<b>Madrid</b>") +
        campo("Vacation days", "debería calcular <b>" + p.laborables + "</b>" + (festDentro.length ? " (no cuenta " + festDentro.join(", ") + " ni fines de semana)" : "")) +
        campo("Approver", "el que te sale por defecto") +
        (ST.datos.notas[p.inicio] ? '<div class="pnota">Nota: ' + esc(ST.datos.notas[p.inicio]) + "</div>" : "") +
        '<div class="paso-pie"><span class="hint">Pulsa <b>Save</b> en el portal y después:</span><button class="primary-btn small" type="button" data-pedida="' + i + '">Ya la he guardado → marcar como pedida</button></div>' +
        "</article>";
    }).join("");
    cont.querySelectorAll("[data-copiar]").forEach((b) => b.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(b.dataset.copiar);
        b.textContent = "✓ Copiado";
        setTimeout(() => (b.textContent = "Copiar"), 1500);
      } catch (e) {
        toast("No se ha podido copiar; escríbelo a mano: " + b.dataset.copiar, "warn");
      }
    }));
    cont.querySelectorAll("[data-pedida]").forEach((b) => b.addEventListener("click", () => {
      const p = sol[Number(b.dataset.pedida)].p;
      cambiar(p.fechas.map((d) => ({ k: "set", p: ["vacaciones", d], v: Object.assign({}, ST.datos.vacaciones[d], { estado: "pendiente" }) })), "pedido " + p.inicio);
      toast("Marcada como pedida: del " + fechaPortal(p.inicio) + " al " + fechaPortal(p.fin) + ". Cuando te la aprueben, cámbiala a «Aprobado» en Periodos.");
      pintarGuiaPortal();
    }));
    $("portalCopiarTodo").onclick = async () => {
      const txt = sol.map((x, i) => "Solicitud " + (i + 1) + ": " + x.tipo + " · del " + fechaPortal(x.p.inicio) + " al " + fechaPortal(x.p.fin) + " · Madrid · " + plural(x.p.laborables, "día", "días")).join("\n");
      try {
        await navigator.clipboard.writeText(txt);
        toast("Lista copiada.");
      } catch (e) {
        toast("No se ha podido copiar.", "warn");
      }
    };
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
      return '<div class="periodo ' + claseBolsa(p.bolsa) + '">' +
        '<span class="stripe"></span>' +
        '<div class="periodo-main"><b>' + rangoTexto(p.inicio, p.fin) + "</b> " +
        '<span class="badge ' + (pasado ? "gastado" : p.estado) + '">' + (pasado ? "Disfrutado" : ESTADOS[p.estado]) + "</span>" +
        '<div class="periodo-meta">' + esc(nombreBolsa(p.bolsa)) + (p.bolsa === "comp" ? "" : " " + p.anio) + " · " + meta.join(" · ") + "</div></div>" +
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

  function statsMes(anio, m) {
    const M = ST.motor;
    const D = UI.capas.vac === "ninguna" ? Object.assign({}, ST.datos, { vacaciones: {} }) : ST.datos;
    const fest = (ST.oficial && ST.oficial.festivos) || {};
    const r = { lab: 0, fest: 0, vac: 0, aprobado: 0, pendiente: 0, plan: 0, trab: 0, cubrir: 0, sinNinos: 0, sinColeLab: 0 };
    const primero = anio + "-" + String(m + 1).padStart(2, "0") + "-01";
    const dias = new Date(Date.UTC(anio, m + 1, 0)).getUTCDate();
    for (let i = 0; i < dias; i++) {
      const d = addDays(primero, i);
      if (M.estadoDia(d, D.custodia).sin === true) r.sinNinos++;
      if (fest[d] && dow(d) < 5) r.fest++;
      if (!M.esLaborable(d)) continue;
      r.lab++;
      if (M.sinCole(d)) r.sinColeLab++;
      const v = D.vacaciones[d];
      if (v) { r.vac++; r[v.estado]++; }
      if (M.aCubrir(d, D)) r.cubrir++;
    }
    r.trab = r.lab - r.vac;
    return r;
  }

  function renderResumen() {
    const anio = UI.anio;
    const filas = [];
    const tot = { lab: 0, fest: 0, vac: 0, aprobado: 0, pendiente: 0, plan: 0, trab: 0, cubrir: 0, sinNinos: 0, sinColeLab: 0 };
    for (let m = 0; m < 12; m++) {
      const r = statsMes(anio, m);
      for (const k of Object.keys(tot)) tot[k] += r[k];
      filas.push(r);
    }
    const maxVac = Math.max(1, ...filas.map((r) => r.vac));
    const s = ST.motor.saldo(anio, ST.datos, todayStr());
    const bolsasAnio = Object.keys(s).filter((b) => b !== "noCuentan" && b !== "comp");
    const cupo = bolsasAnio.reduce((n, b) => n + s[b].cupo, 0);
    const usados = bolsasAnio.reduce((n, b) => n + s[b].asignados, 0);
    $("resumenTarjetas").innerHTML =
      '<div class="kpi"><b>' + tot.lab + "</b><span>días laborables</span></div>" +
      '<div class="kpi"><b>' + tot.fest + "</b><span>festivos entre semana</span></div>" +
      '<div class="kpi c-vac"><b>' + usados + " / " + cupo + "</b><span>vacaciones asignadas a " + anio + "</span></div>" +
      '<div class="kpi c-vac"><b>' + tot.trab + "</b><span>días de trabajo (" + (tot.lab ? Math.round((tot.trab / tot.lab) * 100) : 0) + "% de los laborables)</span></div>" +
      '<div class="kpi' + (tot.cubrir ? " warn" : "") + '"><b>' + tot.cubrir + "</b><span>días a cubrir (sin cole, con niños, trabajando)</span></div>";
    const celdaVac = (r) =>
      '<td class="vac c-vac"><div class="vbar"><span class="a" style="width:' + (r.aprobado / maxVac) * 100 + '%"></span><span class="p" style="width:' + (r.pendiente / maxVac) * 100 + '%"></span><span class="l" style="width:' + (r.plan / maxVac) * 100 + '%"></span></div><b>' + r.vac + "</b>" +
      (r.vac ? '<small>' + [r.aprobado ? r.aprobado + " aprob." : "", r.pendiente ? r.pendiente + " ped." : "", r.plan ? r.plan + " por pedir" : ""].filter(Boolean).join(" · ") + "</small>" : "") + "</td>";
    $("resumenTabla").innerHTML =
      "<thead><tr><th>Mes</th><th>Lab</th><th>Fest</th><th class=\"c-vac\">Vacaciones</th><th class=\"c-vac\">Trab</th><th>Sin cole*</th><th>Sin niños**</th><th>Cubrir</th></tr></thead><tbody>" +
      filas.map((r, m) => "<tr" + (todayStr().slice(0, 7) === anio + "-" + String(m + 1).padStart(2, "0") ? ' class="actual"' : "") + "><td>" + cap(MESES[m]) + "</td><td>" + r.lab + "</td><td>" + r.fest + "</td>" + celdaVac(r) + '<td class="c-vac">' + r.trab + "</td><td>" + r.sinColeLab + "</td><td>" + r.sinNinos + '</td><td class="' + (r.cubrir ? "cub" : "") + '">' + r.cubrir + "</td></tr>").join("") +
      '</tbody><tfoot><tr><td>Total</td><td>' + tot.lab + "</td><td>" + tot.fest + "</td>" + celdaVac(tot).replace('<div class="vbar">', '<div class="vbar" style="display:none">') + '<td class="c-vac">' + tot.trab + "</td><td>" + tot.sinColeLab + "</td><td>" + tot.sinNinos + '</td><td class="' + (tot.cubrir ? "cub" : "") + '">' + tot.cubrir + "</td></tr></tfoot>";
    renderCustodiaResumen();
    renderTer();
  }

  /** Cuenta días naturales con y sin niños entre dos fechas (incluidas) */
  function contarCustodia(desde, hasta) {
    const r = { con: 0, sin: 0, sd: 0 };
    for (let d = desde; d <= hasta; d = addDays(d, 1)) {
      const e = ST.motor.estadoDia(d, ST.datos.custodia);
      if (e.sin === null || e.sin === undefined) r.sd++;
      else if (e.sin) r.sin++;
      else r.con++;
    }
    return r;
  }
  function hitoEscolar(anio, re) {
    const lista = ((ST.oficial && ST.oficial.escolar) || []).filter((e) => e.tipo === "hito" && re.test(e.nombre || "") && e.desde.slice(0, 4) === String(anio));
    return lista.length ? lista.map((e) => e.desde).sort()[0] : null;
  }
  function renderCustodiaResumen() {
    const anio = UI.anio;
    let conSd = true;
    const fila = (nombre, r, cls) => {
      const tot = r.con + r.sin;
      const pct = tot ? Math.round((r.con / tot) * 100) : 0;
      const dif = r.con - r.sin;
      return '<tr class="' + (cls || "") + '"><td>' + nombre + "</td><td>" + r.con + "</td><td>" + r.sin + "</td>" +
        "<td>" + (tot ? '<span class="ratio-bar"><i style="width:' + pct + '%"></i></span>' + pct + " %" : "—") + "</td>" +
        '<td class="' + (dif > 0 ? "dif-pos" : dif < 0 ? "dif-neg" : "") + '">' + (tot ? (dif > 0 ? "+" : "") + dif : "—") + "</td>" +
        (conSd ? "<td>" + (r.sd ? r.sd : "") + "</td>" : "") + "</tr>";
    };
    const meses = [];
    for (let m = 0; m < 12; m++) {
      const ini = anio + "-" + String(m + 1).padStart(2, "0") + "-01";
      const fin = addDays(m === 11 ? (anio + 1) + "-01-01" : anio + "-" + String(m + 2).padStart(2, "0") + "-01", -1);
      meses.push(contarCustodia(ini, fin));
    }
    const finCurso = hitoEscolar(anio, /^Último día de clase/);
    const iniCurso = hitoEscolar(anio, /^Inicio de curso/);
    const total = contarCustodia(anio + "-01-01", anio + "-12-31");
    conSd = total.sd > 0;
    const segs = [];
    if (finCurso) segs.push(["1 ene – fin de curso (" + fechaCorta(finCurso) + ")", contarCustodia(anio + "-01-01", finCurso)]);
    else segs.push(["1 ene – fin de curso", null, "fin de curso de " + anio + " no cargado"]);
    if (finCurso && iniCurso) segs.push(["Verano (" + fechaCorta(addDays(finCurso, 1)) + " – " + fechaCorta(addDays(iniCurso, -1)) + ")", contarCustodia(addDays(finCurso, 1), addDays(iniCurso, -1))]);
    if (iniCurso) segs.push(["Inicio de curso (" + fechaCorta(iniCurso) + ") – 31 dic", contarCustodia(iniCurso, anio + "-12-31")]);
    else segs.push(["Inicio de curso – 31 dic", null, "inicio del curso " + anio + "-" + (anio + 1) + " aún no publicado"]);
    const filaSeg = ([n, r, falta]) => r ? fila(n, r, "seg") : '<tr class="seg"><td>' + n + '</td><td colspan="' + (conSd ? 5 : 4) + '" style="text-align:left;color:var(--muted);font-weight:400">' + falta + "</td></tr>";
    const tot = total.con + total.sin;
    const dif = total.con - total.sin;
    $("custodiaTarjetas").innerHTML =
      '<div class="kpi"><b>' + total.con + "</b><span>días con niños en " + anio + "</span></div>" +
      '<div class="kpi"><b>' + total.sin + "</b><span>días sin niños</span></div>" +
      '<div class="kpi"><b>' + (tot ? Math.round((total.con / tot) * 100) + " %" : "—") + "</b><span>de los días con datos, conmigo</span></div>" +
      '<div class="kpi"><b class="' + (dif > 0 ? "dif-pos" : dif < 0 ? "dif-neg" : "") + '">' + (tot ? (dif > 0 ? "+" : "") + dif : "—") + "</b><span>" +
        (!tot ? "sin datos de custodia" : dif === 0 ? "días: estáis igualados" : dif > 0 ? "días más que la otra parte" : "días menos que la otra parte") + "</span></div>";
    $("custodiaTabla").innerHTML =
      "<thead><tr><th>Periodo</th><th>Con niños</th><th>Sin niños</th><th>Ratio</th><th>Dif.</th>" + (conSd ? "<th>Sin datos</th>" : "") + "</tr></thead><tbody>" +
      meses.map((r, m) => fila(cap(MESES[m]), r, todayStr().slice(0, 7) === anio + "-" + String(m + 1).padStart(2, "0") ? "actual" : "")).join("") +
      segs.map(filaSeg).join("") + fila("Total " + anio, total, "seg total") + "</tbody>";
    $("custodiaNota").textContent = "Días naturales (incluidos fines de semana y festivos). Diferencia: días con niños menos días sin niños; si es positiva, tienes más días que la otra parte." +
      (total.sd ? " «Sin datos»: días anteriores al inicio de la alternancia (" + fechaCorta(ST.datos.custodia.base ? ST.datos.custodia.base.lunes : anio + "-01-01", true) + "), que no cuentan en el ratio." : "");
  }

  /** Agrupa las opciones de puente por bloques de festivos cercanos (a 10 días o menos) */
  function bloquesDePuentes(anio) {
    const fest = (ST.oficial && ST.oficial.festivos) || {};
    const opciones = ST.motor.puentes(anio);
    const fechas = Object.keys(fest).filter((d) => d >= addDays(anio + "-01-01", -12) && d <= addDays(anio + "-12-31", 12)).sort();
    const bloques = [];
    for (const d of fechas) {
      const ult = bloques[bloques.length - 1];
      if (ult && diffDays(ult.hasta, d) <= 10) {
        ult.hasta = d;
        ult.festivos.push(d);
      } else bloques.push({ desde: d, hasta: d, festivos: [d], opciones: [] });
    }
    for (const op of opciones) {
      const b = bloques.find((x) => op.festivos.some((f) => f >= x.desde && f <= x.hasta));
      if (b) b.opciones.push(op);
    }
    return bloques
      .filter((b) => b.opciones.length)
      .map((b) => {
        b.nombre = Array.from(new Set(b.festivos.map((d) => fest[d].nombre.replace(/ \(traslado.*\)$/, "")))).join(" · ");
        b.opciones.sort((x, y) => x.gasto - y.gasto || y.total - x.total || (x.dias[0] < y.dias[0] ? -1 : 1));
        return b;
      })
      .sort((x, y) => (x.desde < y.desde ? -1 : 1));
  }

  function renderPuentes() {
    const hoy = todayStr();
    const cont = $("puentesList");
    const bloques = bloquesDePuentes(UI.anio);
    if (!bloques.length) {
      cont.innerHTML = '<div class="empty">No hay festivos cargados para ' + UI.anio + ". Pide a Claude que cargue el calendario oficial de ese año.</div>";
      return;
    }
    const opcionesTodas = [];
    let pasados = 0;
    const html = bloques.map((b) => {
      const vigentes = b.opciones.filter((o) => o.dias[0] > hoy);
      const pasado = vigentes.length === 0;
      if (pasado) pasados++;
      if (pasado && !UI.verPasados) return "";
      const lista = pasado ? b.opciones : vigentes;
      const filas = lista.map((o) => {
        const idx = opcionesTodas.push(o) - 1;
        const asignados = o.dias.filter((d) => ST.datos.vacaciones[d]);
        const estados = Array.from(new Set(asignados.map((d) => ST.datos.vacaciones[d].estado)));
        const completo = asignados.length === o.dias.length;
        const sem = resumenSemanas(o.inicio, o.fin);
        const cole = diasSinCole(o.inicio, o.fin);
        const tags = [];
        if (sem) tags.push('<span class="' + sem.cls + '">' + sem.texto + "</span>");
        if (cole) tags.push('<span class="s">' + plural(cole, "día sin cole", "días sin cole") + "</span>");
        let marca = "";
        if (completo) marca = '<span class="hecho ' + (estados.length === 1 ? estados[0] : "plan") + '">✓ ' + (estados.length === 1 ? ESTADOS[estados[0]] : "Ya lo tienes") + "</span>";
        else if (asignados.length) marca = '<span class="parcial">' + asignados.length + " de " + o.dias.length + " ya asignados</span>";
        const boton = pasado || completo ? "" : '<button class="primary-btn small" type="button" data-puente="' + idx + '">Planificar</button>';
        return '<li class="opcion' + (completo ? " tiene" : "") + '">' +
          '<div class="op-main"><div class="op-linea">Pides <b>' + o.dias.map((d) => fechaCorta(d)).join(", ") + '</b> <span class="flecha">→</span> <b class="libres">' + o.total + " días libres</b></div>" +
          '<div class="op-sub">Del ' + rangoTexto(o.inicio, o.fin) + " · gastas " + plural(o.gasto, "día", "días") + (tags.length ? " · " : "") + '<span class="puente-tags">' + tags.join("") + "</span></div></div>" +
          '<div class="op-accion">' + marca + boton + "</div></li>";
      }).join("");
      return '<article class="bloque' + (pasado ? " pasado" : "") + '"><header><b>' + esc(b.nombre) + "</b><span>" + (b.desde === b.hasta ? fechaCorta(b.desde, true) : rangoTexto(b.desde, b.hasta)) + (pasado ? " · ya pasado" : "") + "</span></header><ul>" + filas + "</ul></article>";
    }).join("");
    const pie = pasados
      ? '<div class="puentes-pie"><button class="ghost-btn dark" type="button" id="togglePasados">' + (UI.verPasados ? "Ocultar los ya pasados" : "Ver también " + plural(pasados, "puente ya pasado", "puentes ya pasados")) + "</button></div>"
      : "";
    cont.innerHTML = (html || '<div class="empty">No quedan puentes por delante en ' + UI.anio + ".</div>") + pie;
    const tg = $("togglePasados");
    if (tg) tg.addEventListener("click", () => { UI.verPasados = !UI.verPasados; renderPuentes(); });
    cont.querySelectorAll("[data-puente]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const o = opcionesTodas[Number(btn.dataset.puente)];
        abrirFormulario({ desde: o.dias[0], hasta: o.dias[o.dias.length - 1], bolsa: "auto" });
      });
    });
  }

  function renderAjustes() {
    renderUsuarios();
    renderMisLectores();
    renderSigue();
    renderExtras();
    renderSolicitudAjustes();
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
      $("cfgNavDesde").value = aDiaMes(c.ventanaNavidad.desde);
      $("cfgNavHasta").value = aDiaMes(c.ventanaNavidad.hasta);
      $("cfgProrroga").value = c.prorrogaOrdinarios === "SS" ? "Semana Santa" : aDiaMes(c.prorrogaOrdinarios || "");
    }
    $("connInfo").innerHTML = esc(conectado()
      ? "Conectado a " + a.owner + "/" + a.repo + " (" + a.path + ")." + describirPendientes()
      : "Sin conectar: los cambios se guardan solo en este dispositivo.") +
      "<br><small>Diagnóstico · arranque " + esc(DIAG.arranque) + " · datos guardados en este dispositivo: " + DIAG.local + " días" +
      (DIAG.pendientes ? " + " + DIAG.pendientes + " cambios sin subir" : "") + " · service worker: " + (DIAG.controladoPorSW ? "sí" : "no") +
      " · descarga de GitHub: " + esc(DIAG.descarga) + " · versión de la app " + APP_VERSION +
      (DIAG.errores.length ? "<br>Errores: " + DIAG.errores.map(esc).join(" | ") : "") + "</small>";

    const cu = ST.datos.custodia;
    if (!(document.activeElement && document.activeElement.closest && document.activeElement.closest(".custodia-card"))) {
      $("baseFecha").value = cu.base ? cu.base.lunes : "";
      $("baseEstado").value = cu.base && !cu.base.sinNinos ? "false" : "true";
    }
    $("custodiaBase").textContent = cu.base
      ? "Ahora: la semana del " + fechaCorta(cu.base.lunes, true) + " es " + txtSin(cu.base.sinNinos) + " y a partir de ahí se alterna cada semana. Antes de esa fecha no se pinta nada."
      : "No hay alternancia estándar: elige una semana de referencia.";

    // Reglas de vacaciones escolares
    const reglas = cu.reglasEscolares || {};
    const hoy = todayStr();
    $("reglasEscolares").innerHTML = Object.keys(ST.motor.VENTANAS).map((tipo) => {
      const r = Object.assign({ modo: "alternancia", paresPrimera: true }, reglas[tipo]);
      const nombre = ST.motor.VENTANAS[tipo].nombre;
      let detalle = "";
      if (tipo === "navidad" && r.modo === "semanas") {
        const lista = [];
        const navSin = r.navidadSin !== false;
        for (let y = yearOf(hoy); y <= yearOf(hoy) + 1; y++) {
          const l = mondayOf(y + "-12-25");
          if (addDays(l, 13) < hoy) continue;
          lista.push('<span class="tramo ' + (navSin ? "y" : "c") + '">' + rangoTexto(l, addDays(l, 6)) + " " + (navSin ? "sin niños" : "con niños") + "</span> " +
            '<span class="tramo ' + (navSin ? "c" : "y") + '">' + rangoTexto(addDays(l, 7), addDays(l, 13)) + " " + (navSin ? "con niños" : "sin niños") + "</span>");
        }
        detalle = lista.join("<br>") + "<br>El resto de semanas sigue la alternancia.";
      } else if (r.modo === "mitades") {
        const lista = [];
        for (let y = yearOf(hoy) - 1; y <= yearOf(hoy) + 1; y++) {
          const p = ST.motor.periodoEscolar(tipo, y);
          if (!p || p.hasta < hoy) continue;
          const conmigoPrimera = p.anio % 2 === 0 ? r.paresPrimera : !r.paresPrimera;
          lista.push(nombre + " " + p.anio + (tipo === "navidad" ? "-" + String(p.anio + 1).slice(2) : "") + ": " +
            '<span class="tramo ' + (conmigoPrimera ? "c" : "y") + '">' + rangoTexto(p.desde, p.finPrimera) + " " + (conmigoPrimera ? "con niños" : "sin niños") + "</span> " +
            '<span class="tramo ' + (conmigoPrimera ? "y" : "c") + '">' + rangoTexto(p.inicioSegunda, p.hasta) + " " + (conmigoPrimera ? "sin niños" : "con niños") + "</span>");
        }
        detalle = lista.length ? lista.join("<br>") : "Aún no está cargado el calendario escolar de las próximas " + nombre.toLowerCase() + ".";
      } else {
        detalle = "Sigue la alternancia semanal.";
      }
      return '<div class="regla"><div class="regla-head"><span>' + nombre + "</span>" +
        '<select data-regla="' + tipo + '" data-campo="modo" aria-label="Reparto en ' + nombre + '">' +
        '<option value="alternancia"' + (r.modo !== "mitades" ? " selected" : "") + ">Sigue la alternancia</option>" +
        '<option value="mitades"' + (r.modo === "mitades" ? " selected" : "") + ">Por mitades</option>" +
        (tipo === "navidad" ? '<option value="semanas"' + (r.modo === "semanas" ? " selected" : "") + ">Semana de Navidad y semana de Año Nuevo</option>" : "") +
        "</select></div>" +
        (tipo === "navidad" && r.modo === "semanas"
          ? '<div class="hint">La semana del 25 de diciembre: <select data-regla="navidad" data-campo="navsin" aria-label="Semana del 25 de diciembre">' +
            '<option value="sin"' + (r.navidadSin !== false ? " selected" : "") + ">sin niños</option>" +
            '<option value="con"' + (r.navidadSin === false ? " selected" : "") + ">con niños</option></select> y la de Año Nuevo, al revés.</div>"
          : "") +
        (r.modo === "mitades"
          ? '<div class="hint">Los años pares tengo a los niños la <select data-regla="' + tipo + '" data-campo="pares" aria-label="Mitad de los años pares">' +
            '<option value="primera"' + (r.paresPrimera ? " selected" : "") + ">primera mitad</option>" +
            '<option value="segunda"' + (!r.paresPrimera ? " selected" : "") + ">segunda mitad</option></select> (los impares, la otra).</div>"
          : "") +
        '<div class="hint">' + detalle + "</div></div>";
    }).join("");

    const cambios = (cu.cambios || []).slice().sort((x, y) => (x.lunes < y.lunes ? -1 : 1));
    $("cambiosList").innerHTML = cambios.length
      ? cambios.map((c) => "<li><span>Desde el " + fechaCorta(c.lunes, true) + ": esa semana " + txtSin(c.sinNinos) + ' y alternando</span><button class="link-btn" type="button" data-del-cambio="' + c.lunes + '">Quitar</button></li>').join("")
      : '<li class="empty-li">Ninguno. Se añaden desde «Niños…» al tocar un día.</li>';

    // Cambios a mano: semanas y tramos de días seguidos con el mismo valor
    const items = [];
    for (const [l, v] of Object.entries(cu.excepciones || {})) items.push({ desde: l, hasta: addDays(l, 6), sin: !!v, tipo: "semana" });
    const dias = Object.keys(cu.dias || {}).sort();
    let tramo = null;
    for (const d of dias) {
      const v = !!cu.dias[d];
      if (tramo && tramo.sin === v && addDays(tramo.hasta, 1) === d) tramo.hasta = d;
      else {
        tramo = { desde: d, hasta: d, sin: v, tipo: "dias" };
        items.push(tramo);
      }
    }
    items.sort((x, y) => (x.desde < y.desde ? -1 : 1));
    $("excepcionesList").innerHTML = items.length
      ? items.map((it) => "<li><span>" + rangoTexto(it.desde, it.hasta) + ": " + txtSin(it.sin) + (it.tipo === "semana" ? " (semana)" : "") + "</span>" +
          (it.tipo === "semana"
            ? '<button class="link-btn" type="button" data-del-exc="' + it.desde + '">Quitar</button>'
            : '<button class="link-btn" type="button" data-del-dias="' + it.desde + "|" + it.hasta + '">Quitar</button>') + "</li>").join("")
      : '<li class="empty-li">Ninguno.</li>';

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
        "SUMMARY:" + escIcs("Vacaciones " + nombreBolsa(p.bolsa).replace("★ ", "") + " (" + ESTADOS[p.estado] + ")"),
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
    // Si el aviso llega justo después de un cambio, se ofrece deshacerlo
    if (DESHACER.length && ST.ultimoCambio && Date.now() - ST.ultimoCambio < 400) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "toast-undo";
      b.textContent = "Deshacer";
      b.addEventListener("click", () => { t.classList.add("hidden"); deshacer(); });
      t.appendChild(b);
    }
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.add("hidden"), Math.min(9000, 3000 + msg.length * 35));
  }


  /* ------------------------------------------------------------------------
     8b. Varias personas: interfaz (capas, copiar, seguir calendario, gestión)
     ------------------------------------------------------------------------ */
  function renderCompartido() {
    const p = persona(yo());
    const otros = otrosVisibles();
    const varios = !!(ST.usuarios && Object.keys(ST.usuarios.personas || {}).length > 1);
    document.querySelector(".brand-title").textContent = "Vacaciones" + (varios && p && p.nombre ? " · " + p.nombre : "");
    document.querySelectorAll(".tab-link").forEach((a) => a.classList.toggle("hidden", !soyAdmin()));
    document.body.classList.toggle("sin-portal", !!(p && p.portal === false));
    document.body.classList.toggle("no-admin", !soyAdmin());
    const cfgL = ST.datos.config;
    document.querySelectorAll(".lg-li-ext").forEach((li) => li.classList.toggle("hidden", !(cfgL.extras || []).length));
    if ($("lgExtTxt")) $("lgExtTxt").textContent = (cfgL.extras || []).map((e) => e.nombre).join(", ") + ": aprobado · pedido · por pedir";
    document.querySelectorAll(".lg-li-comp").forEach((li) => li.classList.toggle("hidden", !cfgL.compensacion));
    document.querySelectorAll(".lg-li-nav").forEach((li) => li.classList.toggle("hidden", !(cfgL.cupoNavidad > 0) && !Object.values(ST.datos.vacaciones).some((v) => v.bolsa === "navidad")));
    document.body.classList.toggle("sin-navidad", !(ST.datos.config.cupoNavidad > 0) && !Object.values(ST.datos.vacaciones).some((v) => v.bolsa === "navidad"));
    if (!soyAdmin() && UI.vista === "resumen") { UI.vista = "calendario"; setTimeout(render, 0); }
    $("copiarDeBtn").classList.toggle("hidden", !otros.some((id) => datosOtro(id)));
    // Capas de las demás personas en la leyenda
    let box = $("capasOtros");
    if (!box) {
      box = document.createElement("div");
      box.id = "capasOtros";
      box.className = "capas-otros";
      $("capas").appendChild(box);
      box.addEventListener("change", (e) => {
        const cb = e.target.closest("[data-otro]");
        if (!cb) return;
        const id = cb.dataset.otro, que = cb.dataset.que;
        UI.capas.otros = UI.capas.otros || {};
        UI.capas.otros[id] = Object.assign({ vac: true, ninos: true }, UI.capas.otros[id] || {}, { [que]: cb.checked });
        guardarLS(LS.ui, { estadoDefecto: UI.estadoDefecto, capas: UI.capas });
        render();
      });
    }
    const hayExt = Object.keys(ST.datos.externas || {}).length;
    box.innerHTML = (hayExt ? '<label class="check"><input type="checkbox" data-otro="_ext" data-que="vac"' + (capaOtro("_ext", "vac") ? " checked" : "") + '> <i class="lg-ov" style="--oc:' + COLOR_EXT + '"></i>Vacaciones de ' + esc(Array.from(new Set(Object.values(ST.datos.externas).map((e) => e.quien))).join(", ")) + "</label>" : "") + otros.map((id) => {
      const col = colorDe(id), nom = esc(nombreDe(id));
      return (puedoVer(id, "vacaciones") ? '<label class="check"><input type="checkbox" data-otro="' + esc(id) + '" data-que="vac"' + (capaOtro(id, "vac") ? " checked" : "") + '> <i class="lg-ov" style="--oc:' + col + '"></i>Vacaciones de ' + nom + "</label>" : "") +
        (puedoVer(id, "ninos") ? '<label class="check"><input type="checkbox" data-otro="' + esc(id) + '" data-que="ninos"' + (capaOtro(id, "ninos") ? " checked" : "") + '> <i class="lg-oc" style="--oc:' + col + '"></i>' + nom + ": sin niños (esquina)</label>" : "");
    }).join("");
    // Acceso desactivado por quien gestiona
    let aviso = $("bloqueoAviso");
    if (ESTADO_COMPARTIR.bloqueado) {
      if (!aviso) {
        aviso = document.createElement("div");
        aviso.id = "bloqueoAviso";
        aviso.className = "bloqueo";
        aviso.innerHTML = "<div><b>Tu acceso está desactivado.</b><p>Pide a quien gestiona la app que te vuelva a dar de alta.</p></div>";
        document.body.appendChild(aviso);
      }
    } else if (aviso) aviso.remove();
    if (sessionStorage.getItem("vac.bienvenida") && ST.usuarios && p) {
      sessionStorage.removeItem("vac.bienvenida");
      toast("Hola, " + p.nombre + ". Este dispositivo ya está conectado con tus datos.");
    }
  }

  /* --- Copiar de otra persona --- */
  function periodoQueContiene(id, d) {
    const od = datosOtro(id);
    if (!od || !od.vacaciones[d]) return null;
    const anio = ST.motor.anioImputacion(d, od.vacaciones[d], od.config);
    return ST.motor.periodos(anio, od).find((g) => g.fechas.includes(d)) || null;
  }
  function copiarPeriodoDe(id, d) {
    const g = periodoQueContiene(id, d);
    if (!g) return;
    cerrarCopiar();
    abrirFormulario({ desde: g.inicio, hasta: g.fin, estado: "plan", bolsa: "auto" });
    toast("Fechas copiadas de " + nombreDe(id) + ". Revisa la bolsa y el estado y pulsa Guardar.");
  }
  const COPIA = { id: null, pestana: "vac" };
  function abrirCopiar(id) {
    const otros = otrosVisibles().filter((x) => datosOtro(x));
    if (!otros.length) return;
    COPIA.id = id && otros.includes(id) ? id : COPIA.id && otros.includes(COPIA.id) ? COPIA.id : otros[0];
    $("copiarModal").classList.remove("hidden");
    document.body.classList.add("modal-open");
    pintarCopiar();
  }
  function cerrarCopiar() {
    $("copiarModal").classList.add("hidden");
    document.body.classList.remove("modal-open");
  }
  function pintarCopiar() {
    const otros = otrosVisibles().filter((x) => datosOtro(x));
    const id = COPIA.id, od = datosOtro(id), nom = esc(nombreDe(id));
    const hoy = todayStr();
    let h = "";
    if (otros.length > 1) h += '<label class="field">Copiar de<select id="copiarQuien">' + otros.map((x) => '<option value="' + esc(x) + '"' + (x === id ? " selected" : "") + ">" + esc(nombreDe(x)) + "</option>").join("") + "</select></label>";
    const pv = puedoVer(id, "vacaciones"), pn = puedoVer(id, "ninos");
    if (COPIA.pestana === "vac" && !pv) COPIA.pestana = "ninos";
    if (COPIA.pestana === "ninos" && !pn) COPIA.pestana = "vac";
    h += '<div class="seg copiar-seg">' + (pv ? '<button type="button" data-pest="vac" aria-pressed="' + (COPIA.pestana === "vac") + '">Sus vacaciones</button>' : "") +
      (pn ? '<button type="button" data-pest="ninos" aria-pressed="' + (COPIA.pestana === "ninos") + '">Sus niños</button>' : "") + "</div>";
    if (COPIA.pestana === "vac") {
      const anios = [yearOf(hoy) - 1, yearOf(hoy), yearOf(hoy) + 1];
      const lista = [].concat(...anios.map((a) => ST.motor.periodos(a, od))).filter((g) => g.fin >= addDays(hoy, -31)).sort((a, b) => (a.inicio < b.inicio ? -1 : 1));
      h += '<p class="hint">Elige un periodo: se abre el formulario con esas fechas para que lo guardes como tuyo, con tu bolsa y tu estado.</p>';
      h += lista.length ? '<ul class="copiar-lista">' + lista.map((g) => {
        const mio = g.fechas.filter((x) => ST.datos.vacaciones[x]).length;
        return "<li><div><b>" + esc(rangoTexto(g.inicio, g.fin)) + "</b><small>" + plural(g.laborables, "día laborable", "días laborables") + " · " + ESTADOS[g.estado] + (mio ? " · ya tienes " + mio + " de esos días" : "") + '</small></div><button type="button" class="ghost-btn dark small" data-copiar-periodo="' + g.inicio + '">Copiar</button></li>';
      }).join("") + "</ul>" : '<p class="hint">' + nom + " no tiene vacaciones desde el mes pasado.</p>";
    } else {
      const d0 = $("cpDesde") ? $("cpDesde").value : hoy;
      const d1 = $("cpHasta") ? $("cpHasta").value : addDays(hoy, 90);
      h += '<p class="hint">Copia sus días con y sin niños entre dos fechas. Solo se cambian los días que tienes distintos; luego puedes retocarlos a mano.</p>' +
        '<div class="row-inputs"><label class="field">Desde<input id="cpDesde" type="date" value="' + d0 + '"></label><label class="field">Hasta<input id="cpHasta" type="date" value="' + d1 + '"></label></div>' +
        '<div id="cpResumen" class="hint"></div><div class="row-btns"><button id="cpAplicar" class="primary-btn" type="button">Copiar sus días</button></div>' +
        '<p class="hint">Si tu calendario va siempre igual que el de ' + nom + ', mejor actívalo en Ajustes → Niños → «Seguir su calendario»: se actualiza solo.</p>';
    }
    $("copiarTitulo").textContent = "Copiar de " + nombreDe(id);
    $("copiarCuerpo").innerHTML = h;
    if ($("copiarQuien")) $("copiarQuien").onchange = (e) => { COPIA.id = e.target.value; pintarCopiar(); };
    $("copiarCuerpo").querySelectorAll("[data-pest]").forEach((b) => (b.onclick = () => { COPIA.pestana = b.dataset.pest; pintarCopiar(); }));
    $("copiarCuerpo").querySelectorAll("[data-copiar-periodo]").forEach((b) => (b.onclick = () => copiarPeriodoDe(id, b.dataset.copiarPeriodo)));
    if (COPIA.pestana === "ninos") {
      const calc = () => {
        const a = $("cpDesde").value, b = $("cpHasta").value;
        const ops = opsCopiarNinos(id, a, b);
        $("cpResumen").textContent = !a || !b || a > b ? "Elige un rango válido." : ops.length ? "Cambiaría " + plural(ops.length, "día", "días") + " de tu calendario." : "Ya tienes esos días igual que " + nombreDe(id) + ".";
        $("cpAplicar").disabled = !ops.length;
        return ops;
      };
      $("cpDesde").onchange = calc;
      $("cpHasta").onchange = calc;
      calc();
      $("cpAplicar").onclick = () => {
        const ops = calc();
        if (!ops.length) return;
        cambiar(ops, "copia niños de " + nombreDe(id) + " " + $("cpDesde").value + " a " + $("cpHasta").value);
        toast("Copiados " + plural(ops.length, "día", "días") + " de niños de " + nombreDe(id) + ". Se puede deshacer con ↶.");
        cerrarCopiar();
      };
    }
  }
  function opsCopiarNinos(id, a, b) {
    const od = datosOtro(id);
    if (!od || !a || !b || a > b || diffDays(a, b) > 800) return [];
    const ops = [];
    for (let d = a; d <= b; d = addDays(d, 1)) {
      const suyo = ST.motor.estadoDia(d, od.custodia).sin;
      if (suyo === null) continue;
      if (ST.motor.estadoDia(d, ST.datos.custodia).sin !== suyo) ops.push({ k: "set", p: ["custodia", "dias", d], v: suyo });
    }
    return ops;
  }

  /* --- Seguir el calendario de niños de otra persona (Ajustes → Niños) --- */
  function renderSigue() {
    const box = $("sigueBox");
    const cand = otrosVisibles().filter((id) => puedoVer(id, "ninos") && datosOtro(id));
    box.classList.toggle("hidden", !cand.length && !ST.datos.custodia.sigue);
    if (!cand.length && !ST.datos.custodia.sigue) return;
    const sig = ST.datos.custodia.sigue;
    box.innerHTML = '<label class="field">Seguir el calendario de niños de otra persona<select id="sigueSel"><option value="">No: uso mis propias reglas</option>' +
      cand.map((id) => '<option value="' + esc(id) + '"' + (sig === id ? " selected" : "") + ">Sí, el de " + esc(nombreDe(id)) + "</option>").join("") + "</select></label>" +
      '<p class="hint">' + (sig ? "Tus días con y sin niños son los de " + esc(nombreDe(sig)) + " y cambian solos cuando cambian los suyos. Lo que marques a mano en un día o una semana tiene prioridad. Tus reglas de abajo quedan guardadas, pero no se usan."
        : "Si lo activas, tus días con y sin niños serán los de esa persona y se actualizarán solos. Lo que cambies a mano seguirá mandando.") + "</p>";
    $("sigueSel").onchange = (e) => {
      const v = e.target.value;
      cambiar([{ k: "set", p: ["custodia", "sigue"], v }], v ? "sigue el calendario de niños de " + nombreDe(v) : "deja de seguir otro calendario de niños");
      toast(v ? "Ahora tu calendario de niños sigue el de " + nombreDe(v) + "." : "Vuelves a usar tus propias reglas de niños.");
    };
  }

  /* --- Panel de gestión (solo quien administra) --- */
  const GEST = { enlaces: {} };
  function enlaceAlta(id, token) {
    const per = persona(id);
    const j = JSON.stringify({ u: id, o: ST.ajustes.owner, r: ST.ajustes.repo, p: per.archivo, t: token });
    const b = btoa(unescape(encodeURIComponent(j))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    return location.origin + location.pathname.replace(/index\.html$/, "") + "#alta=" + b;
  }
  function enlaceLector(l) {
    return location.origin + location.pathname.replace(/index\.html$/, "") + "ver/#" + l.id + "." + l.clave;
  }
  function slug(t) {
    return String(t).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 20) || "persona";
  }
  function botonesEnlace(url, texto) {
    return '<div class="enlace-box"><input type="text" readonly value="' + esc(url) + '"><button type="button" class="ghost-btn dark small" data-copiar-enlace="' + esc(url) + '">Copiar</button>' +
      '<a class="ghost-btn dark small" target="_blank" rel="noopener" href="https://wa.me/?text=' + encodeURIComponent(texto + "\n" + url) + '">WhatsApp</a></div>';
  }
  function renderUsuarios() {
    const card = $("usuariosCard");
    card.classList.toggle("hidden", !soyAdmin() || !conectado());
    if (!soyAdmin() || !conectado()) return;
    const U = ST.usuarios;
    const P = $("usuariosPanel");
    if (!ESTADO_COMPARTIR.cargado && !U) {
      P.innerHTML = '<p class="hint">Cargando…</p>';
      return;
    }
    if (!U) {
      P.innerHTML = '<p class="hint">Ahora mismo eres la única persona. Activa la gestión para dar acceso a otras personas (con sus propias vacaciones) y a lectores que solo ven el calendario de niños.</p>' +
        '<label class="field">Tu nombre<input id="uMiNombre" type="text" placeholder="Por ejemplo, Víctor"></label>' +
        '<button id="uActivar" class="primary-btn" type="button">Activar la gestión de usuarios</button>';
      $("uActivar").onclick = async () => {
        const u = usuariosIniciales();
        u.personas.principal.nombre = $("uMiNombre").value.trim() || "Yo";
        ST.usuarios = u;
        ST.ajustes.usuario = "principal";
        guardarLS(LS.ajustes, ST.ajustes);
        if (await guardarUsuarios("activa la gestión de usuarios")) render();
      };
      return;
    }
    const ids = Object.keys(U.personas);
    let h = '<h3 class="sub-title">Personas con acceso</h3><p class="hint">Cada una tiene sus propias vacaciones y su calendario de niños. Tú ves todo; a las demás les eliges qué ven de los otros. Niñeras es solo tuya.</p>';
    for (const id of ids) {
      const per = U.personas[id];
      const esYo = id === yo();
      h += '<div class="u-persona' + (per.activo === false ? " baja" : "") + '" data-id="' + esc(id) + '">' +
        '<div class="u-cab"><b>' + esc(per.nombre) + "</b><small>" + (per.admin ? "Gestiona" : per.activo === false ? "De baja" : "Activa") + " · archivo " + esc(per.archivo) + "</small></div>" +
        '<div class="row-inputs"><label class="field">Nombre<input type="text" data-campo="nombre" value="' + esc(per.nombre) + '"></label>' +
        '<label class="field">Nombre de la otra casa (lo ven sus lectores)<input type="text" data-campo="otraCasa" value="' + esc(per.otraCasa || "") + '" placeholder="Por ejemplo, el de su ex"></label>' +
        '<label class="field">Su calendario se llama «Calendario de…»<input type="text" data-campo="ninos" value="' + esc(per.ninos || "") + '" placeholder="los niños"></label></div>';
      if (!esYo && !per.admin) {
        const ve = per.ve || {};
        h += '<div class="u-ve"><span>Ve de los demás:</span>' + ids.filter((x) => x !== id).map((x) =>
          '<label class="check"><input type="checkbox" data-ve="vacaciones" data-de="' + esc(x) + '"' + ((ve.vacaciones || []).includes(x) ? " checked" : "") + "> Vacaciones de " + esc(U.personas[x].nombre) + "</label>" +
          '<label class="check"><input type="checkbox" data-ve="ninos" data-de="' + esc(x) + '"' + ((ve.ninos || []).includes(x) ? " checked" : "") + "> Niños de " + esc(U.personas[x].nombre) + "</label>").join("") + "</div>" +
          '<label class="check"><input type="checkbox" data-campo-check="portal"' + (per.portal ? " checked" : "") + "> Mostrarle la guía del portal de RR. HH. (es la de tu empresa)</label>" +
          '<details class="u-alta"><summary>Enlace de alta para su móvil u ordenador</summary>' +
          '<ol class="hint"><li>En GitHub: Settings → Developer settings → Fine-grained tokens → Generate new token.</li><li>Nombre «Vacaciones ' + esc(per.nombre) + '», caducidad 366 días, «Only select repositories»: <b>' + esc(ST.ajustes.repo) + "</b> (y <b>" + esc(ST.ajustes.publico || "vacaciones") + "</b> si quieres que su app actualice los enlaces de sus lectores).</li><li>Permissions → Repository → Contents: <b>Read and write</b>. Generar y pegarlo aquí.</li></ol>" +
          '<label class="field">Token de ' + esc(per.nombre) + '<input type="password" data-token autocomplete="off" placeholder="github_pat_…"></label>' +
          '<button type="button" class="primary-btn small" data-crear-alta>Crear enlace</button>' +
          (GEST.enlaces[id] ? botonesEnlace(GEST.enlaces[id], "Tu acceso a la app de vacaciones (ábrelo en el móvil y añádelo a la pantalla de inicio):") + '<p class="hint">El enlace lleva su token: mándaselo solo a ' + esc(per.nombre) + ". No se guarda en ningún sitio.</p>" : "") +
          "</details>" +
          '<div class="row-btns"><button type="button" class="ghost-btn dark small' + (per.activo === false ? "" : " danger") + '" data-baja>' + (per.activo === false ? "Volver a dar de alta" : "Dar de baja") + "</button></div>" +
          (per.activo === false ? '<p class="hint">Para cortar el acceso del todo, borra también su token en GitHub (Settings → Developer settings → Fine-grained tokens).</p>' : "");
      }
      h += "</div>";
    }
    h += '<details class="u-nueva"><summary>＋ Añadir persona</summary><label class="field">Nombre<input id="uNuevaNombre" type="text"></label><button id="uNueva" type="button" class="primary-btn small">Añadir</button></details>';

    h += '<h3 class="sub-title">Lectores: solo ven el calendario de niños</h3><p class="hint">Reciben un enlace propio. Ven los días con y sin niños de una casa, con festivos y cole. Nada de vacaciones, notas ni importes.</p>';
    const lec = U.lectores || [];
    h += lec.length ? "" : '<p class="hint">Aún no hay lectores.</p>';
    for (const l of lec) {
      h += '<div class="u-lector" data-lector="' + esc(l.id) + '"><div class="u-cab"><b>' + esc(l.nombre) + "</b><small>Ve el calendario de " + esc(nombreNinos(l.casa)) + " (casa de " + esc(nombreDe(l.casa)) + ")</small></div>" +
        botonesEnlace(enlaceLector(l), "Calendario de " + nombreNinos(l.casa) + ":") +
        '<label class="check"><input type="checkbox" data-lector-prop' + (l.propuestas ? " checked" : "") + "> Puede proponer vacaciones con " + esc(nombreNinos(l.casa)) + " (le llegan a " + esc(nombreDe(l.casa)) + " para aceptarlas)</label>" +
        '<div class="row-btns"><button type="button" class="ghost-btn dark small" data-nueva-clave>Cambiar enlace</button><button type="button" class="ghost-btn dark small danger" data-quitar-lector>Quitar</button></div></div>';
    }
    h += '<details class="u-nueva"><summary>＋ Añadir lector</summary><div class="row-inputs"><label class="field">Nombre<input id="uLecNombre" type="text"></label>' +
      '<label class="field">Ve los niños de<select id="uLecCasa">' + ids.map((x) => '<option value="' + esc(x) + '">' + esc(U.personas[x].nombre) + "</option>").join("") + "</select></label></div>" +
      '<button id="uLecNuevo" type="button" class="primary-btn small">Añadir y crear enlace</button></details>';
    const pr = U.propuestas || {};
    h += '<h3 class="sub-title">Propuestas de los lectores</h3><p class="hint">Para que un lector pueda proponer días desde su enlace: repositorio privado <b>' + esc(pr.repo || "vacaciones-propuestas") + "</b> y un token solo para él (Contents: Read and write). Tu token y el de quien reciba propuestas también tienen que llegar a ese repositorio.</p>" +
      '<div class="row-inputs"><label class="field">Repositorio<input id="uPropRepo" type="text" value="' + esc(pr.repo || "vacaciones-propuestas") + '"></label>' +
      '<label class="field">Token de propuestas' + (pr.token ? " (ya guardado)" : "") + '<input id="uPropToken" type="password" autocomplete="off" placeholder="' + (pr.token ? "••••••••  (pega otro para cambiarlo)" : "github_pat_…") + '"></label>' +
      '<button id="uPropGuardar" type="button" class="primary-btn small">Guardar</button></div>';
    if (ESTADO_COMPARTIR.publicacion) h += '<p class="hint">' + esc(ESTADO_COMPARTIR.publicacion) + "</p>";
    P.innerHTML = h;
    enlazarUsuarios();
  }
  function enlazarUsuarios() {
    const P = $("usuariosPanel"), U = ST.usuarios;
    P.querySelectorAll("[data-copiar-enlace]").forEach((b) => (b.onclick = async () => {
      try { await navigator.clipboard.writeText(b.dataset.copiarEnlace); toast("Enlace copiado."); } catch (e) { b.previousElementSibling.select(); toast("Selecciona el enlace y cópialo."); }
    }));
    P.querySelectorAll(".u-persona").forEach((box) => {
      const id = box.dataset.id, per = U.personas[id];
      box.querySelectorAll("[data-campo]").forEach((inp) => (inp.onchange = () => {
        per[inp.dataset.campo] = inp.value.trim();
        guardarUsuarios("datos de " + per.nombre).then(() => { programarVistas(); render(); });
      }));
      box.querySelectorAll("[data-campo-check]").forEach((inp) => (inp.onchange = () => { per[inp.dataset.campoCheck] = inp.checked; guardarUsuarios("permisos de " + per.nombre); }));
      box.querySelectorAll("[data-ve]").forEach((inp) => (inp.onchange = () => {
        per.ve = per.ve || {};
        const l = new Set(per.ve[inp.dataset.ve] || []);
        if (inp.checked) l.add(inp.dataset.de); else l.delete(inp.dataset.de);
        per.ve[inp.dataset.ve] = Array.from(l);
        guardarUsuarios("permisos de " + per.nombre);
      }));
      const ca = box.querySelector("[data-crear-alta]");
      if (ca) ca.onclick = () => {
        const t = box.querySelector("[data-token]").value.trim();
        if (!/^(github_pat_|ghp_)/.test(t)) { toast("Pega el token que empieza por github_pat_.", "warn"); return; }
        GEST.enlaces[id] = enlaceAlta(id, t);
        renderUsuarios();
        const det = $("usuariosPanel").querySelector('.u-persona[data-id="' + id + '"] details.u-alta');
        if (det) det.open = true;
      };
      const bj = box.querySelector("[data-baja]");
      if (bj) bj.onclick = () => {
        const baja = per.activo !== false;
        if (baja && !confirm("¿Dar de baja a " + per.nombre + "? Dejará de poder usar la app. Sus datos se conservan.")) return;
        per.activo = !baja;
        guardarUsuarios((baja ? "da de baja a " : "da de alta a ") + per.nombre).then(() => renderUsuarios());
      };
    });
    const nv = $("uNueva");
    if (nv) nv.onclick = () => {
      const nombre = $("uNuevaNombre").value.trim();
      if (!nombre) return;
      let id = slug(nombre), i = 2;
      while (U.personas[id]) id = slug(nombre) + i++;
      U.personas[id] = { nombre, archivo: "datos-" + id + ".json", activo: true, otraCasa: "", portal: false, ve: { vacaciones: [yo()], ninos: [yo()] } };
      guardarUsuarios("añade a " + nombre).then(() => { cargarCompartido(); });
    };
    P.querySelectorAll(".u-lector").forEach((box) => {
      const l = (U.lectores || []).find((x) => x.id === box.dataset.lector);
      box.querySelector("[data-quitar-lector]").onclick = async () => {
        if (!confirm("¿Quitar a " + l.nombre + "? Su enlace dejará de funcionar.")) return;
        U.lectores = U.lectores.filter((x) => x !== l);
        if (await guardarUsuarios("quita al lector " + l.nombre)) {
          try { await ghBorrar(ST.ajustes.publico || "vacaciones", "vistas/" + l.id + ".json", "Vista retirada"); } catch (e) { toast("No he podido borrar su archivo publicado (" + e.message + "): su enlace dejará de actualizarse.", "warn"); }
          renderUsuarios();
        }
      };
      box.querySelector("[data-nueva-clave]").onclick = async () => {
        if (!confirm("¿Crear un enlace nuevo para " + l.nombre + "? El anterior dejará de funcionar y tendrás que mandarle el nuevo.")) return;
        l.clave = nuevaClave();
        if (await guardarUsuarios("cambia el enlace de " + l.nombre)) { renderUsuarios(); publicarVistas(); }
      };
    });
    P.querySelectorAll("[data-lector-prop]").forEach((cb) => (cb.onchange = async () => {
      const l = (U.lectores || []).find((x) => x.id === cb.closest(".u-lector").dataset.lector);
      l.propuestas = cb.checked;
      if (await guardarUsuarios((cb.checked ? "activa" : "quita") + " propuestas de " + l.nombre)) publicarVistas();
    }));
    $("uPropGuardar").onclick = async () => {
      const repo = $("uPropRepo").value.trim() || "vacaciones-propuestas", t = $("uPropToken").value.trim();
      if (t && !/^(github_pat_|ghp_)/.test(t)) { toast("Pega el token que empieza por github_pat_.", "warn"); return; }
      U.propuestas = Object.assign({}, U.propuestas || {}, { repo }, t ? { token: t } : {});
      if (await guardarUsuarios("configura las propuestas de lectores")) { renderUsuarios(); publicarVistas(); }
    };
    const ln = $("uLecNuevo");
    if (ln) ln.onclick = async () => {
      const nombre = $("uLecNombre").value.trim();
      if (!nombre) return;
      U.lectores = U.lectores || [];
      U.lectores.push({ id: nuevoId(), nombre, casa: $("uLecCasa").value, clave: nuevaClave(), activo: true });
      if (await guardarUsuarios("añade al lector " + nombre)) { renderUsuarios(); publicarVistas(); }
    };
  }


  /* ------------------------------------------------------------------------
     8c. Días adicionales (bolsas extra), cupos del año y compensación
     ------------------------------------------------------------------------ */
  function mdTexto(md) {
    return md.slice(3) + "/" + md.slice(0, 2);
  }
  function renderExtras() {
    const c = ST.datos.config;
    const box = $("extrasBox");
    if (box.contains(document.activeElement)) return;
    let h = '<ul class="mini-list extras-list">';
    for (const e of c.extras || []) {
      h += '<li data-extra="' + esc(e.id) + '"><span><b>' + esc(e.nombre) + "</b> · " + plural(e.cupo, "día al año", "días al año") + (e.solo.length ? " · solo " + e.solo.map(mdTexto).join(" o ") : "") + '</span><button type="button" class="ghost-btn dark small danger" data-quitar-extra>Quitar</button></li>';
    }
    h += "</ul>";
    h += '<details class="u-nueva"><summary>＋ Añadir días adicionales</summary>' +
      '<div class="row-inputs"><label class="field">Nombre<input id="exNombre" type="text" placeholder="Por ejemplo, Puente"></label>' +
      '<label class="field">Días al año<input id="exCupo" type="number" min="0" max="30" value="1"></label></div>' +
      '<label class="field">Solo en estas fechas (día/mes, separadas por comas; vacío = cualquier día)<input id="exSolo" type="text" placeholder="24/12, 31/12"></label>' +
      '<button id="exAnadir" type="button" class="primary-btn small">Añadir</button></details>';
    h += '<label class="check" style="margin-top:8px"><input type="checkbox" id="compActiva"' + (c.compensacion ? " checked" : "") + "> Uso días de compensación (al añadir vacaciones, se elige «Día de compensación» y no gasta de ninguna bolsa)</label>";
    box.innerHTML = h;
    box.querySelectorAll("[data-quitar-extra]").forEach((b) => (b.onclick = () => {
      const id = b.closest("li").dataset.extra;
      const e = c.extras.find((x) => x.id === id);
      const usados = Object.values(ST.datos.vacaciones).filter((v) => v.bolsa === id).length;
      if (!confirm("¿Quitar «" + e.nombre + "»?" + (usados ? " Tiene " + plural(usados, "día marcado", "días marcados") + ", que dejarán de contar." : ""))) return;
      cambiar([{ k: "set", p: ["config", "extras"], v: c.extras.filter((x) => x.id !== id) }], "quita la bolsa " + e.nombre);
    }));
    $("exAnadir").onclick = () => {
      const nombre = $("exNombre").value.trim();
      const cupo = Math.max(0, Math.min(30, parseInt($("exCupo").value, 10) || 0));
      if (!nombre) { toast("Ponle un nombre.", "warn"); return; }
      const solo = [];
      for (const t of $("exSolo").value.split(/[,;\s]+/).filter(Boolean)) {
        const m = /^(\d{1,2})\/(\d{1,2})$/.exec(t);
        if (!m) { toast("Escribe las fechas como día/mes, por ejemplo 24/12.", "warn"); return; }
        solo.push(String(m[2]).padStart(2, "0") + "-" + String(m[1]).padStart(2, "0"));
      }
      let id = "x" + slug(nombre), i = 2;
      while ((c.extras || []).some((x) => x.id === id)) id = "x" + slug(nombre) + i++;
      cambiar([{ k: "set", p: ["config", "extras"], v: (c.extras || []).concat([{ id, nombre, cupo, solo }]) }], "añade la bolsa " + nombre);
      toast("Añadido «" + nombre + "». Al añadir vacaciones, elígelo en «Bolsa».");
    };
    $("compActiva").onchange = (ev) => cambiar([{ k: "set", p: ["config", "compensacion"], v: ev.target.checked }], ev.target.checked ? "activa días de compensación" : "desactiva días de compensación");

    // Cupo de este año (para quien empieza a usar la app con días ya gastados)
    const y = yearOf(todayStr());
    const cb = $("cuposAnioBox");
    if (cb.contains(document.activeElement)) return;
    const cu = ST.motor.cupos(y, c);
    const propios = (c.cuposPorAnio || {})[y] || {};
    const filas = [["ordinaria", "Ordinarios"]];
    if (c.cupoNavidad > 0) filas.push(["navidad", "Navidad"]);
    for (const e of c.extras || []) filas.push([e.id, e.nombre]);
    cb.innerHTML = '<p class="hint">Si en ' + y + ' gastaste días antes de apuntarlos aquí, pon el total que la app debe contar este año (lo normal: los que te quedan). Vacío = el de cada año.</p><div class="row-inputs wrap">' +
      filas.map(([b, n]) => '<label class="field">' + esc(n) + " " + y + '<input type="number" min="0" max="60" data-cupo-anio="' + esc(b) + '" value="' + (Number.isFinite(propios[b]) ? propios[b] : "") + '" placeholder="' + cu[b] + '"></label>').join("") +
      "</div>";
    cb.querySelectorAll("[data-cupo-anio]").forEach((inp) => (inp.onchange = () => {
      const b = inp.dataset.cupoAnio, v = inp.value === "" ? null : Math.max(0, parseInt(inp.value, 10) || 0);
      cambiar([v === null ? { k: "del", p: ["config", "cuposPorAnio", String(y), b] } : { k: "set", p: ["config", "cuposPorAnio", String(y), b], v }], "cupo de " + y + " para " + b);
    }));
  }

  /* Lectores de mi casa (para quien no gestiona: p. ej. compartir su calendario de niños con su ex) */
  function renderMisLectores() {
    let card = $("misLectoresCard");
    const visible = conectado() && ST.usuarios && !soyAdmin() && persona(yo());
    if (!visible) { if (card) card.classList.add("hidden"); return; }
    if (!card) {
      card = document.createElement("section");
      card.id = "misLectoresCard";
      card.className = "card";
      $("usuariosCard").after(card);
    }
    card.classList.remove("hidden");
    const mios = (ST.usuarios.lectores || []).filter((l) => l.casa === yo() && l.activo !== false);
    const nn = nombreNinos();
    let h = '<h2 class="card-title">Compartir el calendario de ' + esc(nn) + '</h2><p class="hint">Quien tenga el enlace ve solo el calendario de ' + esc(nn) + " (en qué casa toca cada día), con festivos y cole. Nada de vacaciones.</p>";
    h += mios.length ? mios.map((l) => '<div class="u-lector" data-lector="' + esc(l.id) + '"><div class="u-cab"><b>' + esc(l.nombre) + "</b>" + (l.propuestas ? "<small>Puede proponerte vacaciones con " + esc(nn) + "</small>" : "") + "</div>" + botonesEnlace(enlaceLector(l), "Calendario de " + nn + ":") + "</div>").join("")
      : '<p class="hint">Aún no hay nadie. Pide a quien gestiona la app que añada a la persona.</p>';
    if (ESTADO_COMPARTIR.publicacion) h += '<p class="hint">' + esc(ESTADO_COMPARTIR.publicacion) + "</p>";
    card.innerHTML = h;
    card.querySelectorAll("[data-copiar-enlace]").forEach((b) => (b.onclick = async () => {
      try { await navigator.clipboard.writeText(b.dataset.copiarEnlace); toast("Enlace copiado."); } catch (e) { b.previousElementSibling.select(); toast("Selecciona el enlace y cópialo."); }
    }));
  }


  /* ------------------------------------------------------------------------
     8d. Pedir vacaciones por correo y Sesame (para quien no usa el portal de RR. HH.)
     ------------------------------------------------------------------------ */
  function diaMesTexto(d) {
    const dt = parse(d);
    return dt.getUTCDate() + " de " + MESES[dt.getUTCMonth()];
  }
  /** «el 24 de diciembre de 2026» · «del 21 al 24 de diciembre de 2026» · «del 28 de diciembre de 2026 al 4 de enero de 2027» */
  function rangoFrase(a, b) {
    const ya = yearOf(a), yb = yearOf(b);
    if (a === b) return "el " + diaMesTexto(a) + " de " + ya;
    if (ya !== yb) return "del " + diaMesTexto(a) + " de " + ya + " al " + diaMesTexto(b) + " de " + yb;
    if (a.slice(5, 7) === b.slice(5, 7)) return "del " + parse(a).getUTCDate() + " al " + diaMesTexto(b) + " de " + yb;
    return "del " + diaMesTexto(a) + " al " + diaMesTexto(b) + " de " + yb;
  }
  function fraseSolicitud(p) {
    const cfg = ST.datos.config;
    const r = rangoFrase(p.inicio, p.fin);
    if (p.bolsa === "ordinaria" || p.bolsa === "navidad") return p.inicio === p.fin ? "Solicito vacaciones " + r + "." : "Solicito las vacaciones " + r + ".";
    if (p.bolsa === "comp") return p.inicio === p.fin ? "Solicito el día de compensación " + r + "." : "Solicito los días de compensación " + r + ".";
    const e = (cfg.extras || []).find((x) => x.id === p.bolsa);
    if (e && e.solo.length && p.inicio === p.fin) return "Solicito " + r.replace(/^el /, "el ") + ".";
    if (e && /^puente$/i.test(e.nombre.trim())) return (p.inicio === p.fin ? "Solicito el día de puente " : "Solicito el puente ") + r + ".";
    return "Solicito «" + (e ? e.nombre : p.bolsa) + "» " + r + ".";
  }
  /** Periodos previstos (por pedir) desde hoy, de cualquier bolsa, en orden */
  function periodosPorPedir() {
    const hoy = todayStr(), y = yearOf(hoy), vistos = new Set(), out = [];
    for (const a of [y - 1, y, y + 1, y + 2]) {
      for (const p of ST.motor.periodos(a, ST.datos)) {
        const k = p.inicio + "|" + p.bolsa;
        if (p.estado !== "plan" || p.fin < hoy || vistos.has(k)) continue;
        vistos.add(k);
        out.push(p);
      }
    }
    return out.sort((a, b) => (a.inicio < b.inicio ? -1 : 1));
  }
  const PEDIR = { pest: "correo", quitados: new Set() };
  function renderBotonPedir() {
    const sol = ST.datos.config.solicitud;
    let b = $("bolsasPedir");
    if (!sol) { if (b) b.remove(); return; }
    if (!b) {
      b = document.createElement("button");
      b.id = "bolsasPedir";
      b.type = "button";
      b.className = "portal-btn";
      $("bolsasPortal").after(b);
      b.onclick = abrirPedir;
    }
    const n = periodosPorPedir().length;
    b.classList.toggle("hidden", !n);
    b.textContent = "Pedir: " + plural(n, "periodo por pedir", "periodos por pedir") + " (correo y Sesame) →";
  }
  function abrirPedir() {
    PEDIR.quitados = new Set();
    $("pedirModal").classList.remove("hidden");
    document.body.classList.add("modal-open");
    pintarPedir();
  }
  function cerrarPedir() {
    $("pedirModal").classList.add("hidden");
    document.body.classList.remove("modal-open");
  }
  function pintarPedir() {
    const sol = ST.datos.config.solicitud || {};
    const todos = periodosPorPedir();
    const elegidos = todos.filter((p) => !PEDIR.quitados.has(p.inicio + "|" + p.bolsa));
    let h = "";
    if (!todos.length) {
      $("pedirCuerpo").innerHTML = '<p class="hint">No tienes vacaciones previstas por pedir.</p>';
      return;
    }
    h += '<p class="hint">Elige qué periodos pides ahora:</p><ul class="pedir-lista">' + todos.map((p) => {
      const k = p.inicio + "|" + p.bolsa;
      return '<li><label class="check"><input type="checkbox" data-k="' + esc(k) + '"' + (PEDIR.quitados.has(k) ? "" : " checked") + "> <span><b>" + esc(rangoTexto(p.inicio, p.fin)) + "</b> · " + esc(nombreBolsa(p.bolsa)) + " · " + plural(p.laborables, "día", "días") + "</span></label></li>";
    }).join("") + "</ul>";
    h += '<div class="copiar-seg"><button type="button" data-pp="correo" aria-pressed="' + (PEDIR.pest === "correo") + '">1. Correo</button>' +
      (sol.sesame ? '<button type="button" data-pp="sesame" aria-pressed="' + (PEDIR.pest === "sesame") + '">2. Sesame</button>' : "") + "</div>";
    if (PEDIR.pest === "correo" || !sol.sesame) {
      const texto = elegidos.map(fraseSolicitud).join("\n");
      const asunto = "Solicitud de vacaciones";
      h += '<label class="field">Texto del correo' + (sol.correo ? " para " + esc(sol.correo) : "") + '<textarea id="pedirTexto" rows="' + Math.max(3, elegidos.length + 1) + '">' + esc(texto) + "</textarea></label>" +
        '<div class="row-btns"><button type="button" class="primary-btn small" id="pedirCopiar">Copiar texto</button>' +
        '<a class="ghost-btn dark small" id="pedirMail" href="mailto:' + encodeURIComponent(sol.correo || "") + "?subject=" + encodeURIComponent(asunto) + "&body=" + encodeURIComponent(texto) + '">Abrir en el correo</a></div>' +
        '<p class="hint">Si tu responsable lleva un hilo de correo para tus vacaciones, copia el texto y contesta en ese hilo.</p>';
    } else {
      const ord = elegidos.filter((p) => p.bolsa === "ordinaria");
      const resto = elegidos.filter((p) => p.bolsa !== "ordinaria");
      h += '<p class="hint">En Sesame solo se piden los días ordinarios. Antes, avisa por correo (pestaña 1).</p>';
      h += ord.length ? ord.map((p, i) =>
        '<article class="paso ext"><header><b>Solicitud ' + (i + 1) + " de " + ord.length + "</b><span>" + plural(p.laborables, "día", "días") + "</span></header><ol>" +
        "<li>En Sesame: <b>Mis ausencias</b> → botón <b>＋ Solicitar</b> (arriba a la derecha).</li>" +
        "<li><b>Tipo:</b> Vacaciones.</li>" +
        '<li><b>Fecha de inicio y de fin:</b> ' + copiable(fechaPortal(p.inicio)) + " → " + copiable(fechaPortal(p.fin)) + " (en el calendario que se abre, pulsa el primer día y después el último).</li>" +
        "<li><b>Comentario</b> (opcional): " + copiable(fraseSolicitud(p)) + "</li>" +
        "<li>Pulsa <b>Solicitar</b>. Comprueba en el resumen de la derecha que las fechas son esas.</li></ol></article>").join("")
        : '<p class="hint">No hay días ordinarios en lo que has elegido.</p>';
      if (resto.length) h += '<p class="hint">' + resto.map((p) => esc(nombreBolsa(p.bolsa)) + " (" + esc(rangoTexto(p.inicio, p.fin)) + ")").join(", ") + ": solo por correo.</p>";
    }
    h += '<div class="row-btns pedir-fin"><button type="button" class="primary-btn" id="pedirMarcar"' + (elegidos.length ? "" : " disabled") + ">Ya los he pedido: marcarlos como pedidos</button></div>";
    $("pedirCuerpo").innerHTML = h;
    $("pedirCuerpo").querySelectorAll("[data-k]").forEach((cb) => (cb.onchange = () => {
      if (cb.checked) PEDIR.quitados.delete(cb.dataset.k); else PEDIR.quitados.add(cb.dataset.k);
      pintarPedir();
    }));
    $("pedirCuerpo").querySelectorAll("[data-pp]").forEach((b) => (b.onclick = () => { PEDIR.pest = b.dataset.pp; pintarPedir(); }));
    $("pedirCuerpo").querySelectorAll("[data-copiar]").forEach((b) => (b.onclick = () => copiarTexto(b.dataset.copiar)));
    if ($("pedirCopiar")) $("pedirCopiar").onclick = () => copiarTexto($("pedirTexto").value);
    if ($("pedirTexto")) $("pedirTexto").oninput = () => {
      const m = $("pedirMail");
      m.href = "mailto:" + encodeURIComponent(sol.correo || "") + "?subject=" + encodeURIComponent("Solicitud de vacaciones") + "&body=" + encodeURIComponent($("pedirTexto").value);
    };
    $("pedirMarcar").onclick = () => {
      const ops = [];
      for (const p of elegidos) for (const d of p.fechas) ops.push({ k: "set", p: ["vacaciones", d, "estado"], v: "pendiente" });
      cambiar(ops, "marca como pedidas " + elegidos.length + " solicitudes");
      toast(plural(elegidos.length, "periodo marcado", "periodos marcados") + " como pedido. Cuando te los aprueben, cámbialos a «Aprobado» en Periodos.");
      cerrarPedir();
    };
  }
  function copiable(t) {
    return '<button type="button" class="copiable" data-copiar="' + esc(t) + '" title="Copiar">' + esc(t) + " ⧉</button>";
  }
  async function copiarTexto(t) {
    try { await navigator.clipboard.writeText(t); toast("Copiado."); } catch (e) { toast("No he podido copiar; selecciónalo a mano.", "warn"); }
  }
  /** Ajustes: cómo se piden las vacaciones (correo del responsable y Sesame) */
  function renderSolicitudAjustes() {
    let box = $("solicitudBox");
    if (!box) {
      box = document.createElement("div");
      box.id = "solicitudBox";
      $("cuposAnioBox").after(box);
    }
    if (box.contains(document.activeElement)) return;
    const sol = ST.datos.config.solicitud || null;
    box.innerHTML = '<h3 class="sub-title">Cómo pides las vacaciones</h3>' +
      '<label class="check"><input type="checkbox" id="solActiva"' + (sol ? " checked" : "") + "> Por correo a mi responsable (y Sesame)</label>" +
      (sol ? '<label class="field">Correo de tu responsable<input id="solCorreo" type="email" value="' + esc(sol.correo || "") + '" placeholder="nombre@empresa.org"></label>' +
        '<label class="check"><input type="checkbox" id="solSesame"' + (sol.sesame ? " checked" : "") + "> Los días ordinarios se piden además en Sesame</label>" : "");
    $("solActiva").onchange = (e) => cambiar([e.target.checked ? { k: "set", p: ["config", "solicitud"], v: { correo: "", sesame: true } } : { k: "del", p: ["config", "solicitud"] }], "cómo se piden las vacaciones");
    if ($("solCorreo")) $("solCorreo").onchange = (e) => cambiar([{ k: "set", p: ["config", "solicitud", "correo"], v: e.target.value.trim() }], "correo del responsable");
    if ($("solSesame")) $("solSesame").onchange = (e) => cambiar([{ k: "set", p: ["config", "solicitud", "sesame"], v: e.target.checked }], "Sesame");
  }


  /* ------------------------------------------------------------------------
     8e. Propuestas de lectores (p. ej. la otra casa propone vacaciones con los niños)
     ------------------------------------------------------------------------ */
  const PROP = { porLector: {} }; // id lector → { sha, lista }
  const COLOR_EXT = "#0d9488";
  function repoPropuestas() {
    const pr = ST.usuarios && ST.usuarios.propuestas;
    return pr && pr.repo ? pr.repo : null;
  }
  function lectoresConPropuestas() {
    if (!ST.usuarios) return [];
    return (ST.usuarios.lectores || []).filter((l) => l.activo !== false && l.propuestas && l.casa === yo());
  }
  async function cargarPropuestas() {
    const repo = repoPropuestas();
    if (!repo) return;
    for (const l of lectoresConPropuestas()) {
      try {
        const a = await ghLeer(repo, "propuestas/" + l.id + ".json");
        PROP.porLector[l.id] = a ? { sha: a.sha, lista: (JSON.parse(a.texto).lista || []) } : { sha: null, lista: [] };
      } catch (e) {
        anotarError("propuestas: " + e.message);
      }
    }
    renderPropuestas();
  }
  function nombreNinos(id) {
    const p = persona(id || yo());
    return p && p.ninos ? p.ninos : "los niños";
  }
  function renderPropuestas() {
    let card = $("propuestasCard");
    const pend = [];
    for (const l of lectoresConPropuestas()) {
      for (const x of (PROP.porLector[l.id] && PROP.porLector[l.id].lista) || []) if (x.estado === "pendiente") pend.push({ l, x });
    }
    if (!pend.length) { if (card) card.remove(); return; }
    if (!card) {
      card = document.createElement("section");
      card.id = "propuestasCard";
      card.className = "card propuestas-card";
      $("alertasCard").before(card);
    }
    card.innerHTML = '<h2 class="card-title">Propuestas</h2>' + pend.map(({ l, x }) =>
      '<div class="propuesta" data-l="' + esc(l.id) + '" data-p="' + esc(x.id) + '"><p><b>' + esc(l.nombre) + "</b> propone vacaciones con " + esc(nombreNinos()) + ": <b>" + esc(rangoTexto(x.desde, x.hasta)) + "</b>" + (x.nota ? "<br><i>«" + esc(x.nota) + "»</i>" : "") + "</p>" +
      '<div class="row-btns"><button type="button" class="primary-btn small" data-aceptar>Aceptar</button><button type="button" class="ghost-btn dark small" data-rechazar>No aceptar</button><button type="button" class="ghost-btn dark small" data-ver>Ver en el calendario</button></div></div>').join("");
    card.querySelectorAll(".propuesta").forEach((box) => {
      const l = lectoresConPropuestas().find((y) => y.id === box.dataset.l);
      const x = PROP.porLector[l.id].lista.find((y) => y.id === box.dataset.p);
      box.querySelector("[data-aceptar]").onclick = () => responderPropuesta(l, x, true);
      box.querySelector("[data-rechazar]").onclick = () => responderPropuesta(l, x, false);
      box.querySelector("[data-ver]").onclick = () => {
        UI.vista = "calendario"; UI.anio = yearOf(x.desde); UI.mes = parse(x.desde).getUTCMonth(); UI.sel = x.desde; UI.fijado = true;
        render();
        const el = document.querySelector('.day[data-d="' + x.desde + '"]');
        if (el) el.scrollIntoView({ block: "center", behavior: "smooth" });
      };
    });
  }
  /** Guarda el estado de una propuesta en su archivo (reintenta si el lector ha escrito a la vez) */
  async function escribirPropuesta(l, idProp, cambios) {
    const repo = repoPropuestas(), path = "propuestas/" + l.id + ".json";
    for (let i = 0; i < 3; i++) {
      const a = await ghLeer(repo, path);
      const obj = a ? JSON.parse(a.texto) : { lista: [] };
      const x = (obj.lista || []).find((y) => y.id === idProp);
      if (!x) return null;
      Object.assign(x, cambios);
      try {
        const sha = await ghEscribir(repo, path, JSON.stringify(obj, null, 2) + "\n", a ? a.sha : null, "Respuesta a una propuesta");
        PROP.porLector[l.id] = { sha, lista: obj.lista };
        return x;
      } catch (e) {
        if (e.status === 409 || e.status === 422) continue;
        throw e;
      }
    }
    return null;
  }
  async function responderPropuesta(l, x, acepta) {
    if (acepta && !confirm("¿Aceptar? Del " + rangoTexto(x.desde, x.hasta) + " " + nombreNinos() + " estará con " + l.nombre + " y el calendario se cambiará esos días.")) return;
    try {
      const r = await escribirPropuesta(l, x.id, { estado: acepta ? "aceptada" : "rechazada", respondida: new Date().toISOString() });
      if (!r) { toast("Esa propuesta ya no existe.", "warn"); cargarPropuestas(); return; }
    } catch (e) {
      toast("No he podido responder (" + e.message + "). Revisa la conexión.", "err");
      return;
    }
    if (acepta) {
      const ops = [{ k: "set", p: ["externas", x.id], v: { lector: l.id, quien: l.nombre, desde: x.desde, hasta: x.hasta, nota: x.nota || "" } }];
      for (let d = x.desde; d <= x.hasta; d = addDays(d, 1)) ops.push({ k: "set", p: ["custodia", "dias", d], v: true });
      cambiar(ops, "acepta las vacaciones de " + l.nombre + " " + x.desde + " a " + x.hasta);
      toast("Aceptada. Esos días " + nombreNinos() + " está con " + l.nombre + "; " + l.nombre + " lo verá en su enlace en unos minutos.");
    } else {
      toast("Propuesta no aceptada. " + l.nombre + " lo verá en su enlace.");
    }
    renderPropuestas();
  }
  /** Marca en el calendario las vacaciones aceptadas de la otra casa */
  function externaDe(s) {
    for (const [id, e] of Object.entries(ST.datos.externas || {})) if (s >= e.desde && s <= e.hasta) return Object.assign({ id }, e);
    return null;
  }


  /* ------------------------------------------------------------------------
     8f. Imputación de horas (TER): qué poner cada mes en cada código
     ------------------------------------------------------------------------ */
  const TER = { mes: null };
  /**
   * Regla: de los días laborables del mes (sin fines de semana ni festivos), el 80 % va a ESREEP
   * y el 20 % a Actividad comercial, pero las vacaciones se descuentan de ese 20 %.
   * Los días de comercial se ponen al final del mes; si sale una fracción, ese día se reparte.
   */
  function calcularTer(y, m) {
    const t = ST.datos.config.ter, M = ST.motor;
    const h = t.horas;
    const ini = y + "-" + String(m + 1).padStart(2, "0") + "-01";
    const fin = addDays(m === 11 ? (y + 1) + "-01-01" : y + "-" + String(m + 2).padStart(2, "0") + "-01", -1);
    const lab = [], vac = [], trab = [], fest = [];
    for (let d = ini; d <= fin; d = addDays(d, 1)) {
      if (dow(d) >= 5) continue;
      if (M.esFestivo(d)) { fest.push(d); continue; }
      lab.push(d);
      if (ST.datos.vacaciones[d]) vac.push(d); else trab.push(d);
    }
    const r2 = (x) => Math.round(x * 100) / 100;
    // Días para ESREEP: los planificados en Navision ese mes; si no hay dato, el 80 % de los laborables.
    // Lo que falta hasta los laborables va a comercial, descontando antes las vacaciones.
    const clave = y + "-" + String(m + 1).padStart(2, "0");
    const plan = Number.isFinite(t.plan[clave]) ? t.plan[clave] : null;
    const objetivo = plan !== null ? Math.min(plan, lab.length) : r2(lab.length * (100 - t.pct) / 100);
    const comDias = Math.min(trab.length, Math.max(0, r2(lab.length - objetivo - vac.length)));
    // Reparto por días: comercial al final del mes
    const porDia = {};
    for (const d of trab) porDia[d] = { e: h, c: 0 };
    let resto = comDias;
    for (let i = trab.length - 1; i >= 0 && resto > 0; i--) {
      const parte = Math.min(1, resto);
      porDia[trab[i]] = { e: r2(h * (1 - parte)), c: r2(h * parte) };
      resto = r2(resto - parte);
    }
    // Vacaciones por código (VAC + año al que cuentan)
    const vacPorCodigo = {};
    for (const d of vac) {
      const v = ST.datos.vacaciones[d];
      // Ordinarios: VAC + año al que cuentan (agotados los de un año, los siguientes ya van al año siguiente).
      // Días especiales de Navidad: DAEBIP + año (Special Days de BIP)
      const k = (v.bolsa === "navidad" ? "DAEBIP" : "VAC") + M.anioImputacion(d, v, ST.datos.config);
      (vacPorCodigo[k] = vacPorCodigo[k] || []).push(d);
    }
    return { y, m, lab, vac, trab, fest, comDias, porDia, vacPorCodigo, plan, objetivo, clave, esreep: t.esreep[y] || t.esreep[String(y)] || "", h };
  }
  function listaDias(dias) {
    // «1–4, 9–11, 14» con los días del mes
    const n = dias.map((d) => parse(d).getUTCDate()).sort((a, b) => a - b);
    const out = [];
    for (let i = 0; i < n.length; i++) {
      let j = i;
      while (j + 1 < n.length && n[j + 1] === n[j] + 1) j++;
      out.push(j > i ? n[i] + "–" + n[j] : String(n[i]));
      i = j;
    }
    return out.join(", ");
  }
  const horasTxt = (x) => String(Math.round(x * 10) / 10).replace(".", ",") + " h";
  function renderTer() {
    const box = $("terBox");
    const t = ST.datos.config.ter;
    box.classList.toggle("hidden", !t);
    if (!t) return;
    if (TER.mes === null || TER.anio !== UI.anio) { TER.anio = UI.anio; TER.mes = UI.anio === yearOf(todayStr()) ? parse(todayStr()).getUTCMonth() : 0; }
    const R = calcularTer(UI.anio, TER.mes);
    const esreep = R.esreep || "ESREEP (pon el código de " + R.y + " en Ajustes)";
    const e8 = R.trab.filter((d) => R.porDia[d].e === R.h), eParc = R.trab.filter((d) => R.porDia[d].e > 0 && R.porDia[d].e < R.h);
    const c8 = R.trab.filter((d) => R.porDia[d].c === R.h), cParc = R.trab.filter((d) => R.porDia[d].c > 0 && R.porDia[d].c < R.h);
    const totE = R.trab.reduce((n, d) => n + R.porDia[d].e, 0), totC = R.trab.reduce((n, d) => n + R.porDia[d].c, 0);
    const linea = (codigo, total, diasTxt) => "<tr><td><b>" + esc(codigo) + "</b></td><td>" + horasTxt(total) + "</td><td>" + diasTxt + "</td></tr>";
    const partes = (full, parc, campo) => [full.length ? "8 h: " + listaDias(full) : "", ...parc.map((d) => horasTxt(R.porDia[d][campo]) + ": " + parse(d).getUTCDate())].filter(Boolean).join(" · ") || "—";
    // Rejilla como en TER: una fila por día del mes, una columna por código
    const vacCods = Object.keys(R.vacPorCodigo).sort((a, b) => (a.slice(-4) + a < b.slice(-4) + b ? -1 : 1));
    const cols = [{ cod: esreep, tipo: "e" }].concat(vacCods.map((k) => ({ cod: k, tipo: "v" })), [{ cod: t.comercial, tipo: "c" }, { cod: "FIESTA", tipo: "f" }]);
    const dim = new Date(Date.UTC(R.y, R.m + 1, 0)).getUTCDate();
    const DIAS_SEM = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
    const sum = cols.map(() => 0);
    const num = (x) => (x ? String(Math.round(x * 10) / 10).replace(".", ",") : "");
    let filas = "";
    for (let d = 1; d <= dim; d++) {
      const k = R.y + "-" + String(R.m + 1).padStart(2, "0") + "-" + String(d).padStart(2, "0");
      const w = dow(k), finde = w >= 5;
      let fila = 0;
      const celdas = cols.map((c, i) => {
        let hh = 0;
        if (c.tipo === "e" && R.porDia[k]) hh = R.porDia[k].e;
        else if (c.tipo === "c" && R.porDia[k]) hh = R.porDia[k].c;
        else if (c.tipo === "v" && (R.vacPorCodigo[c.cod] || []).includes(k)) hh = R.h;
        else if (c.tipo === "f" && R.fest.includes(k)) hh = R.h;
        sum[i] += hh;
        fila += hh;
        return '<td class="ter-c ' + c.tipo + (hh ? " lleno" : "") + (hh && hh < R.h ? " parcial" : "") + '">' + num(hh) + "</td>";
      }).join("");
      filas += '<tr class="' + (finde ? "finde" : "") + '"><td class="ter-dia"><b>' + d + "</b> " + DIAS_SEM[w] + "</td>" + celdas + '<td class="ter-tot">' + (num(fila) || "0") + "</td></tr>";
    }
    // Totales por columna (horas y días) y suma sin festivos
    const dias = (hh) => String(Math.round((hh / R.h) * 100) / 100).replace(".", ",");
    const sinFiesta = sum.reduce((n, x, i) => n + (cols[i].tipo === "f" ? 0 : x), 0);
    const pie = '<tr class="ter-sum"><td>Horas</td>' + sum.map((x) => "<td>" + (num(x) || "0") + "</td>").join("") + "<td>" + num(sum.reduce((n, x) => n + x, 0)) + "</td></tr>" +
      '<tr class="ter-sum dias"><td>Días</td>' + sum.map((x) => "<td>" + dias(x) + "</td>").join("") + "<td></td></tr>" +
      '<tr class="ter-sum ter-final"><td colspan="' + (cols.length + 2) + '">Total para TER (proyecto + vacaciones + comercial, sin FIESTA): <b>' + (num(sinFiesta) || "0") + " h</b> (" + dias(sinFiesta) + " días)</td></tr>";
    const total = sum.reduce((n, x) => n + x, 0);
    const sinAprobar = R.vac.filter((d) => ST.datos.vacaciones[d].estado !== "aprobado").length;
    const kpi = (v, t2, cls) => '<div class="kpi ' + (cls || "") + '"><b>' + v + "</b><span>" + t2 + "</span></div>";
    box.innerHTML = '<h3 class="resumen-sub">Imputación TER</h3>' +
      '<div class="ter-cab"><label class="field">Mes<select id="terMes">' + MESES.map((n, i) => '<option value="' + i + '"' + (i === TER.mes ? " selected" : "") + ">" + cap(n) + " " + UI.anio + "</option>").join("") + "</select></label>" +
      '<label class="field ter-plan">Días en Navision (' + esc(R.esreep || "ESREEP") + ')<input id="terPlan" type="number" min="0" max="31" step="0.5" value="' + (R.plan !== null ? R.plan : "") + '" placeholder="' + String(r1(R.lab.length * (100 - t.pct) / 100)).replace(".", ",") + ' (80 %)"></label>' +
      '<p class="hint">' + R.lab.length + " días laborables · " + plural(R.vac.length, "día de vacaciones", "días de vacaciones") + " · trabajas " + R.trab.length + ". " +
      (R.plan !== null ? "Navision planifica " + String(R.plan).replace(".", ",") + " días a ESREEP" : "Sin dato de Navision: uso el 80 %, " + String(r1(R.objetivo)).replace(".", ",") + " días a ESREEP") +
      "; quedan " + String(r1(R.lab.length - R.objetivo)).replace(".", ",") + ", menos " + R.vac.length + " de vacaciones → comercial <b>" + String(r1(R.comDias)).replace(".", ",") + "</b>.</p></div>" +
      '<div class="kpis ter-kpis">' + cols.filter((c) => c.tipo !== "f").map((c) => {
        const i = cols.indexOf(c);
        return kpi(dias(sum[i]) + " d", esc(c.cod) + " · " + horasTxt(sum[i]), "ter-" + c.tipo);
      }).join("") + kpi(dias(sinFiesta) + " d", "Total sin festivos · " + horasTxt(sinFiesta), "ter-total") + "</div>" +
      '<div class="tabla-wrap ter-wrap"><table class="tabla ter-tabla"><thead><tr><th>Día</th>' + cols.map((c) => "<th>" + esc(c.cod) + "</th>").join("") + "<th></th></tr></thead><tbody>" + filas + "</tbody>" +
      "<tfoot>" + pie + "</tfoot></table></div>" +
      '<p class="hint">' + esc(t.comercial) + (t.comercialNombre ? " = " + esc(t.comercialNombre) : "") + ". FIESTA ya viene rellena en TER; aquí solo sirve para cuadrar el total del mes (" + horasTxt(total) + ").</p>" +
      (sinAprobar ? '<p class="hint warn-txt">' + plural(sinAprobar, "día de vacaciones de este mes aún no está aprobado", "días de vacaciones de este mes aún no están aprobados") + ": si cambian, cambia la imputación.</p>" : "") +
      '<div class="row-btns"><button type="button" class="ghost-btn dark small" id="terCopiar">Copiar resumen</button>' +
      '<label class="field ter-codigo">Código ESREEP de ' + UI.anio + '<input id="terEsreep" type="text" value="' + esc(R.esreep) + '" placeholder="ESREEP0XX"></label></div>';
    $("terEsreep").onchange = (e) => {
      const v = e.target.value.trim().toUpperCase();
      cambiar([v ? { k: "set", p: ["config", "ter", "esreep", String(UI.anio)], v } : { k: "del", p: ["config", "ter", "esreep", String(UI.anio)] }], "código ESREEP de " + UI.anio);
    };
    $("terMes").onchange = (e) => { TER.mes = +e.target.value; renderTer(); };
    $("terPlan").onchange = (e) => {
      const v = e.target.value === "" ? null : Math.max(0, Number(e.target.value));
      cambiar([v === null ? { k: "del", p: ["config", "ter", "plan", R.clave] } : { k: "set", p: ["config", "ter", "plan", R.clave], v }], "días de Navision de " + R.clave);
    };
    $("terCopiar").onclick = () => {
      const lineas = cols.filter((c) => c.tipo !== "f").map((c) => { const i = cols.indexOf(c); return c.cod + ": " + dias(sum[i]) + " días · " + horasTxt(sum[i]); });
      copiarTexto(cap(MESES[TER.mes]) + " " + UI.anio + "\n" + lineas.join("\n") + "\nTotal sin festivos: " + dias(sinFiesta) + " días · " + horasTxt(sinFiesta));
    };
  }
  function r1(x) { return Math.round(x * 10) / 10; }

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
      UI.anioBolsas = UI.anio;
      UI.fijado = false;
    }
    render();
    // Al cambiar de año, subir al principio del calendario (enero) si estabas más abajo
    if (UI.vista === "calendario" && !esMovil()) {
      const g = $("calendarGrid");
      const alto = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--topbar-h")) || 60;
      const top = g.getBoundingClientRect().top - alto - 12;
      if (top < 0) window.scrollTo({ top: window.scrollY + top, behavior: "smooth" });
    }
  }

  function enlazar() {
    $("prevBtn").addEventListener("click", () => mover(-1));
    $("nextBtn").addEventListener("click", () => mover(1));
    $("bolsasPrev").addEventListener("click", () => { UI.anioBolsas--; renderBolsas(); renderAvisos(); renderBannersPortal(); });
    $("bolsasNext").addEventListener("click", () => { UI.anioBolsas++; renderBolsas(); renderAvisos(); renderBannersPortal(); });
    $("todayBtn").addEventListener("click", () => {
      UI.anioBolsas = anioBolsasPorDefecto();
      const h = todayStr();
      UI.anio = yearOf(h);
      UI.mes = parse(h).getUTCMonth();
      UI.sel = h;
      UI.fijado = true;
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
      guardarLS(LS.ui, { estadoDefecto: UI.estadoDefecto, capas: UI.capas });
    });
    $("calendarGrid").addEventListener("click", (e) => {
      const b = e.target.closest(".day[data-d]");
      if (!b) return;
      if (UI.tool === "ver") {
        // Clic: fija el día en el recuadro. Otro clic en el mismo día lo suelta.
        UI.fijado = !(UI.fijado && UI.sel === b.dataset.d);
      }
      tocarDia(b.dataset.d);
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && UI.fijado && !document.querySelector(".modal:not(.hidden)")) { UI.fijado = false; render(); }
    });
    $("calendarGrid").addEventListener("mouseover", (e) => {
      // Si hay un día fijado, pasar el puntero no cambia el recuadro
      if (UI.tool !== "ver" || esMovil() || UI.fijado) return;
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

    // Capas del calendario (se recuerdan en cada dispositivo)
    $("capaVac").addEventListener("change", (e) => {
      UI.capas.vac = e.target.value;
      guardarLS(LS.ui, { estadoDefecto: UI.estadoDefecto, capas: UI.capas });
      render();
    });
    document.querySelectorAll("[data-capa]").forEach((cb) => cb.addEventListener("change", () => {
      UI.capas[cb.dataset.capa] = cb.checked;
      guardarLS(LS.ui, { estadoDefecto: UI.estadoDefecto, capas: UI.capas });
      render();
    }));

    // Guía del portal
    document.addEventListener("click", (e) => { if (e.target.closest("[data-abrir-portal]")) abrirGuiaPortal(null); });
    $("bolsasPortal").addEventListener("click", () => abrirGuiaPortal(UI.anioBolsas));
    document.querySelectorAll("[data-cerrar-portal]").forEach((b) => b.addEventListener("click", cerrarGuiaPortal));
    $("portalModal").addEventListener("click", (e) => { if (e.target === $("portalModal")) cerrarGuiaPortal(); });

    // Hoja «Niños»
    document.querySelectorAll("[data-cerrar-ninos]").forEach((b) => b.addEventListener("click", cerrarNinos));
    $("ninosModal").addEventListener("click", (e) => { if (e.target === $("ninosModal")) cerrarNinos(); });
    $("dayNinos").addEventListener("click", (e) => abrirNinos(e.currentTarget.dataset.d));
    $("nDia").addEventListener("click", () => {
      const s = NINOS.dia, sin = $("nDia").dataset.sin === "true";
      aplicarNinos(opsNinosRango(s, s, sin), "niños " + s, fechaCorta(s, true) + ": " + txtSin(sin) + ".");
    });
    $("nSemana").addEventListener("click", () => {
      const lunes = mondayOf(NINOS.dia), sin = $("nSemana").dataset.sin === "true";
      const cu = ST.datos.custodia;
      // La semana entera: se quitan los cambios por día de esa semana y se guarda como semana
      const ops = Object.keys(cu.dias || {}).filter((d) => d >= lunes && d <= addDays(lunes, 6)).map((d) => ({ k: "del", p: ["custodia", "dias", d] }));
      const regla = ST.motor.reglaSemana(lunes, cu);
      const rv = ST.motor.reglaVacaciones(lunes, cu);
      const auto = rv ? rv.sin : regla;
      if (auto === sin) {
        if (Object.prototype.hasOwnProperty.call(cu.excepciones || {}, lunes)) ops.push({ k: "del", p: ["custodia", "excepciones", lunes] });
      } else ops.push({ k: "set", p: ["custodia", "excepciones", lunes], v: sin });
      aplicarNinos(ops, "niños semana " + lunes, "Semana del " + fechaCorta(lunes, true) + ": " + txtSin(sin) + ".");
    });
    document.querySelectorAll(".seg-opt").forEach((b) => b.addEventListener("click", () => {
      NINOS.periodoSin = b.dataset.nper === "true";
      pintarNinos();
    }));
    $("nPeriodoBtn").addEventListener("click", () => {
      const a = $("nDesde").value, b = $("nHasta").value;
      if (!a || !b || b < a) {
        toast("Revisa las fechas del periodo.", "warn");
        return;
      }
      if (diffDays(a, b) > 120) {
        toast("El periodo es demasiado largo; para cambios permanentes usa «Cambiar la alternancia».", "warn");
        return;
      }
      aplicarNinos(opsNinosRango(a, b, NINOS.periodoSin), "niños " + a + " a " + b, "Del " + rangoTexto(a, b) + ": " + txtSin(NINOS.periodoSin) + ".");
    });
    $("nDesde").addEventListener("change", () => { if ($("nHasta").value < $("nDesde").value) $("nHasta").value = $("nDesde").value; });
    $("nCambio").addEventListener("click", () => {
      const lunes = mondayOf(NINOS.dia), sin = $("nCambio").dataset.sin === "true";
      const cambios = (ST.datos.custodia.cambios || []).filter((c) => c.lunes !== lunes);
      cambios.push({ lunes, sinNinos: sin });
      aplicarNinos([{ k: "set", p: ["custodia", "cambios"], v: cambios }], "alternancia desde " + lunes, "Desde la semana del " + fechaCorta(lunes, true) + " la alternancia empieza " + txtSin(sin) + ".");
    });
    $("nRestaurar").addEventListener("click", () => {
      const s = NINOS.dia, lunes = mondayOf(s), cu = ST.datos.custodia;
      const ops = Object.keys(cu.dias || {}).filter((d) => d >= lunes && d <= addDays(lunes, 6)).map((d) => ({ k: "del", p: ["custodia", "dias", d] }));
      if (Object.prototype.hasOwnProperty.call(cu.excepciones || {}, lunes)) ops.push({ k: "del", p: ["custodia", "excepciones", lunes] });
      aplicarNinos(ops, "restaura niños " + lunes, "Semana del " + fechaCorta(lunes, true) + ": vuelve a lo automático.");
    });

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
    $("undoBtn").addEventListener("click", deshacer);
    document.addEventListener("keydown", (e) => {
      const enCampo = e.target && /INPUT|SELECT|TEXTAREA/.test(e.target.tagName);
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "z" && !enCampo) {
        e.preventDefault();
        deshacer();
      }
      if (e.key === "Escape" && !$("modal").classList.contains("hidden")) cerrarFormulario();
      if (e.key === "Escape" && !$("ninosModal").classList.contains("hidden")) cerrarNinos();
      if (e.key === "Escape" && !$("portalModal").classList.contains("hidden")) cerrarGuiaPortal();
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
    $("copiarDeBtn").addEventListener("click", () => abrirCopiar());
    $("pedirCerrar").addEventListener("click", cerrarPedir);
    $("pedirModal").addEventListener("click", (e) => { if (e.target === $("pedirModal")) cerrarPedir(); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("pedirModal").classList.contains("hidden")) cerrarPedir(); });

    $("copiarCerrar").addEventListener("click", cerrarCopiar);
    $("copiarModal").addEventListener("click", (e) => { if (e.target === $("copiarModal")) cerrarCopiar(); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("copiarModal").classList.contains("hidden")) cerrarCopiar(); });
    $("pullBtn").addEventListener("click", () => (ST.ops.length ? subir() : descargar()).then(() => cargarCompartido()));
    // Para pegarlo en la app de Niñeras instalada (en el móvil cada app guarda su propia copia)
    $("copyTokenBtn").addEventListener("click", async () => {
      if (!ST.ajustes.token) { toast("No hay token guardado en este dispositivo.", "warn"); return; }
      try { await navigator.clipboard.writeText(ST.ajustes.token); toast("Token copiado. Pégalo en la app de Niñeras si te lo pide."); }
      catch (e) { toast("No he podido copiarlo en este navegador.", "warn"); }
    });
    $("forgetTokenBtn").addEventListener("click", () => {
      ST.ajustes.token = "";
      guardarLS(LS.ajustes, ST.ajustes);
      setSync("local", "Sin conectar");
      render();
      toast("Token borrado de este dispositivo.");
    });

    // Ajustes: niños
    $("saveBaseBtn").addEventListener("click", () => {
      const f = $("baseFecha").value;
      if (!f) {
        toast("Elige una semana de referencia.", "warn");
        return;
      }
      const lunes = mondayOf(f);
      const sinNinos = $("baseEstado").value === "true";
      document.activeElement && document.activeElement.blur();
      cambiar([{ k: "set", p: ["custodia", "base"], v: { lunes, sinNinos } }], "alternancia estándar " + lunes);
      toast("Alternancia estándar: la semana del " + fechaCorta(lunes, true) + " " + txtSin(sinNinos) + ", y alternando.", "", true);
    });
    $("reglasEscolares").addEventListener("change", (e) => {
      const sel = e.target.closest("select[data-regla]");
      if (!sel) return;
      const tipo = sel.dataset.regla;
      const actual = Object.assign({ modo: "alternancia", paresPrimera: true }, (ST.datos.custodia.reglasEscolares || {})[tipo]);
      if (sel.dataset.campo === "modo") actual.modo = sel.value;
      else if (sel.dataset.campo === "navsin") actual.navidadSin = sel.value === "sin";
      else actual.paresPrimera = sel.value === "primera";
      if (actual.modo === "semanas" && actual.navidadSin === undefined) actual.navidadSin = true;
      cambiar([{ k: "set", p: ["custodia", "reglasEscolares", tipo], v: actual }], "regla " + tipo);
      toast("Regla de " + ST.motor.VENTANAS[tipo].nombre + " guardada.", "", true);
    });
    $("view-ajustes").addEventListener("click", (e) => {
      const c = e.target.closest("[data-del-cambio]");
      if (c) {
        const cambios = (ST.datos.custodia.cambios || []).filter((x) => x.lunes !== c.dataset.delCambio);
        cambiar([{ k: "set", p: ["custodia", "cambios"], v: cambios }], "quita alternancia " + c.dataset.delCambio);
        toast("Cambio de alternancia quitado.", "", true);
      }
      const x = e.target.closest("[data-del-exc]");
      if (x) {
        cambiar([{ k: "del", p: ["custodia", "excepciones", x.dataset.delExc] }], "restaura semana " + x.dataset.delExc);
        toast("Semana restaurada.", "", true);
      }
      const r = e.target.closest("[data-del-dias]");
      if (r) {
        const [a, b] = r.dataset.delDias.split("|");
        const ops = Object.keys(ST.datos.custodia.dias || {}).filter((d) => d >= a && d <= b).map((d) => ({ k: "del", p: ["custodia", "dias", d] }));
        cambiar(ops, "restaura días " + a);
        toast("Días restaurados.", "", true);
      }
    });

    // Ajustes: cupos
    $("saveCuposBtn").addEventListener("click", () => {
      const ord = Number($("cfgCupoOrd").value), nav = Number($("cfgCupoNav").value);
      const desde = deDiaMes($("cfgNavDesde").value), hasta = deDiaMes($("cfgNavHasta").value);
      if (!Number.isInteger(ord) || !Number.isInteger(nav) || ord < 0 || nav < 0) {
        toast("Los días tienen que ser números enteros.", "warn");
        return;
      }
      if (!desde || !hasta) {
        toast("La ventana de Navidad va en formato día/mes, por ejemplo 20/12 y 07/01.", "warn");
        return;
      }
      const textoProrroga = $("cfgProrroga").value.trim();
      const prorroga = !textoProrroga ? "" : /santa|^ss$/i.test(textoProrroga) ? "SS" : deDiaMes(textoProrroga);
      if (textoProrroga && (!prorroga || (prorroga !== "SS" && prorroga > "04-30"))) {
        toast("La prórroga va en formato día/mes, entre enero y abril (por ejemplo 06/01), o escribe «Semana Santa». Déjala vacía si no hay prórroga.", "warn");
        return;
      }
      document.activeElement && document.activeElement.blur();
      cambiar([
        { k: "set", p: ["config", "prorrogaOrdinarios"], v: prorroga },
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
  function medirCabecera() {
    document.documentElement.style.setProperty("--topbar-h", document.querySelector(".topbar").offsetHeight + "px");
  }

  function arrancar() {
    enlazar();
    medirCabecera();
    window.addEventListener("resize", medirCabecera);
    if (esMovil()) {
      const l = document.querySelector(".legend-card");
      if (l) l.removeAttribute("open");
    }
    render();
    if (conectado()) {
      setSync("busy", "Conectando…");
      descargar().then((ok) => {
        if (ok && ST.ops.length) subir();
        cargarCompartido();
      });
      // Al volver a la app, se refrescan los datos de las demás personas
      let ultimaCarga = Date.now();
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible" && Date.now() - ultimaCarga > 60000) {
          ultimaCarga = Date.now();
          descargar().then(() => cargarCompartido());
        }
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
