import {
  CalendarRange,
  Check,
  Edit3,
  GanttChartSquare,
  Loader2,
  Maximize2,
  Minimize2,
  Plus,
  RefreshCw,
  Search,
  Table2,
  Trash2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api/client.js";
import { useAuth } from "../context/AuthContext.jsx";

const ESTADOS = [
  { id: "preparacion", label: "En preparación", dot: "bg-zinc-400", badge: "bg-zinc-100 text-zinc-700 border-zinc-200", bar: "#71717a" },
  { id: "postulacion", label: "En postulación", dot: "bg-blue-500", badge: "bg-blue-50 text-blue-700 border-blue-200", bar: "#3b82f6" },
  { id: "en_ejecucion", label: "En ejecución", dot: "bg-emerald-500", badge: "bg-emerald-50 text-emerald-800 border-emerald-200", bar: "#10b981" },
  { id: "recepcion", label: "En recepción", dot: "bg-amber-500", badge: "bg-amber-50 text-amber-800 border-amber-200", bar: "#f59e0b" },
  { id: "postventa", label: "En postventa", dot: "bg-indigo-500", badge: "bg-indigo-50 text-indigo-800 border-indigo-200", bar: "#6366f1" },
  { id: "finalizado", label: "Finalizado", dot: "bg-zinc-800", badge: "bg-zinc-900 text-white border-zinc-900", bar: "#18181b" },
  { id: "pausado", label: "Pausado", dot: "bg-rose-500", badge: "bg-rose-50 text-rose-700 border-rose-200", bar: "#ef4444" },
];

const DECRETOS = [
  { id: "DS49", label: "D.S. N° 49" },
  { id: "DS10", label: "D.S. N° 10" },
  { id: "DS19", label: "D.S. N° 19" },
  { id: "DS01", label: "D.S. N° 1" },
  { id: "DS27", label: "D.S. N° 27" },
  { id: "OTRO", label: "Otro" },
];

function getEstadoMeta(id) {
  return ESTADOS.find((e) => e.id === id) || ESTADOS[0];
}

function fmtDate(iso) {
  if (!iso) return "—";
  const parts = String(iso).slice(0, 10).split("-");
  if (parts.length !== 3) return iso;
  return `${parts[2]}-${parts[1]}-${parts[0]}`;
}

const EMPTY_FORM = {
  nombre: "",
  codigo: "",
  comuna: "",
  decreto: "DS49",
  viviendas: 0,
  entidad_constructora: "",
  estado: "preparacion",
  fecha_ingreso_banco: "",
  fecha_resolucion_seleccion: "",
  fecha_inicio_subsidio: "",
  fecha_vencimiento_subsidio: "",
  fecha_inicio_obra: "",
  fecha_vivienda_piloto: "",
  fecha_termino_estimada: "",
  fecha_termino_real: "",
  fecha_recepcion_dom: "",
  fecha_escrituracion: "",
  fecha_cierre_postventa: "",
  plazo_ejecucion_dias: 630,
  dias_prorroga: 0,
  avance_fisico_pct: 0,
  observaciones: "",
};

export default function MatrizProyectos() {
  const { user } = useAuth();
  const esAdmin = Boolean(user?.es_admin);

  const containerRef = useRef(null);
  const [proyectos, setProyectos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [vista, setVista] = useState("matriz"); // "matriz" | "timeline"
  const [filtroEstado, setFiltroEstado] = useState("todos");
  const [busqueda, setBusqueda] = useState("");
  const [isFullscreen, setIsFullscreen] = useState(false);

  const [seleccionado, setSeleccionado] = useState(null);
  const [modoForm, setModoForm] = useState(false); // true = creando o editando
  const [form, setForm] = useState(EMPTY_FORM);
  const [guardando, setGuardando] = useState(false);
  const [sincronizando, setSincronizando] = useState(false);
  const [aviso, setAviso] = useState({ tipo: "", texto: "" });

  const cargar = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get("/matriz-proyectos/");
      const items = Array.isArray(res.data) ? res.data : res.data?.results || [];
      setProyectos(items);
    } catch {
      setAviso({ tipo: "error", texto: "No se pudo cargar la matriz de proyectos." });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    cargar();
  }, [cargar]);

  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  async function toggleFullscreen() {
    if (document.fullscreenElement) {
      await document.exitFullscreen().catch(() => {});
      setIsFullscreen(false);
      return;
    }
    if (isFullscreen) {
      setIsFullscreen(false);
      return;
    }
    if (containerRef.current?.requestFullscreen) {
      try {
        await containerRef.current.requestFullscreen();
        setIsFullscreen(true);
      } catch {
        setIsFullscreen(true);
      }
    } else {
      setIsFullscreen(true);
    }
  }

  async function handleSincronizar() {
    setSincronizando(true);
    setAviso({ tipo: "", texto: "" });
    try {
      const res = await api.post("/matriz-proyectos/sincronizar/");
      await cargar();
      setAviso({
        tipo: "ok",
        texto: `Sincronización lista: ${res.data.creados} creados, ${res.data.actualizados} actualizados.`,
      });
    } catch {
      setAviso({ tipo: "error", texto: "No se pudo sincronizar con Proyectos en Ejecución." });
    } finally {
      setSincronizando(false);
    }
  }

  function abrirNuevo() {
    setSeleccionado(null);
    setForm(EMPTY_FORM);
    setModoForm(true);
  }

  function abrirDetalle(p) {
    setSeleccionado(p);
    setModoForm(false);
    setForm({
      nombre: p.nombre || "",
      codigo: p.codigo || "",
      comuna: p.comuna || "",
      decreto: p.decreto || "DS49",
      viviendas: p.viviendas ?? 0,
      entidad_constructora: p.entidad_constructora || "",
      estado: p.estado || "preparacion",
      fecha_ingreso_banco: p.fecha_ingreso_banco || "",
      fecha_resolucion_seleccion: p.fecha_resolucion_seleccion || "",
      fecha_inicio_subsidio: p.fecha_inicio_subsidio || "",
      fecha_vencimiento_subsidio: p.fecha_vencimiento_subsidio || "",
      fecha_inicio_obra: p.fecha_inicio_obra || "",
      fecha_vivienda_piloto: p.fecha_vivienda_piloto || "",
      fecha_termino_estimada: p.fecha_termino_estimada || "",
      fecha_termino_real: p.fecha_termino_real || "",
      fecha_recepcion_dom: p.fecha_recepcion_dom || "",
      fecha_escrituracion: p.fecha_escrituracion || "",
      fecha_cierre_postventa: p.fecha_cierre_postventa || "",
      plazo_ejecucion_dias: p.plazo_ejecucion_dias ?? 630,
      dias_prorroga: p.dias_prorroga ?? 0,
      avance_fisico_pct: p.avance_fisico_pct ?? 0,
      observaciones: p.observaciones || "",
    });
  }

  async function handleGuardar(e) {
    e.preventDefault();
    setGuardando(true);
    setAviso({ tipo: "", texto: "" });
    const payload = {
      ...form,
      viviendas: Number(form.viviendas || 0),
      plazo_ejecucion_dias: Number(form.plazo_ejecucion_dias || 630),
      dias_prorroga: Number(form.dias_prorroga || 0),
      avance_fisico_pct: Number(form.avance_fisico_pct || 0),
    };
    for (const k of [
      "fecha_ingreso_banco",
      "fecha_resolucion_seleccion",
      "fecha_inicio_subsidio",
      "fecha_vencimiento_subsidio",
      "fecha_inicio_obra",
      "fecha_vivienda_piloto",
      "fecha_termino_estimada",
      "fecha_termino_real",
      "fecha_recepcion_dom",
      "fecha_escrituracion",
      "fecha_cierre_postventa",
    ]) {
      if (!payload[k]) payload[k] = null;
    }

    try {
      if (seleccionado?.id) {
        const res = await api.patch(`/matriz-proyectos/${seleccionado.id}/`, payload);
        setSeleccionado(res.data);
        setModoForm(false);
        setAviso({ tipo: "ok", texto: `Proyecto "${res.data.nombre}" actualizado.` });
      } else {
        const res = await api.post("/matriz-proyectos/", payload);
        setSeleccionado(res.data);
        setModoForm(false);
        setAviso({ tipo: "ok", texto: `Proyecto "${res.data.nombre}" agregado a la matriz.` });
      }
      await cargar();
    } catch (err) {
      const msg = err?.response?.data?.nombre?.[0] || err?.response?.data?.detail || "Error al guardar el proyecto.";
      setAviso({ tipo: "error", texto: msg });
    } finally {
      setGuardando(false);
    }
  }

  async function handleEliminar(p) {
    if (!window.confirm(`¿Eliminar "${p.nombre}" de la matriz de seguimiento?`)) return;
    try {
      await api.delete(`/matriz-proyectos/${p.id}/`);
      setSeleccionado(null);
      setModoForm(false);
      await cargar();
      setAviso({ tipo: "ok", texto: `Proyecto "${p.nombre}" eliminado de la matriz.` });
    } catch {
      setAviso({ tipo: "error", texto: "No se pudo eliminar el proyecto." });
    }
  }

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return proyectos.filter((p) => {
      if (filtroEstado !== "todos" && p.estado !== filtroEstado) return false;
      if (!q) return true;
      return (
        (p.nombre || "").toLowerCase().includes(q) ||
        (p.comuna || "").toLowerCase().includes(q) ||
        (p.codigo || "").toLowerCase().includes(q) ||
        (p.entidad_constructora || "").toLowerCase().includes(q)
      );
    });
  }, [proyectos, filtroEstado, busqueda]);

  const kpis = useMemo(() => {
    const total = proyectos.length;
    const ejecucion = proyectos.filter((p) => p.estado === "en_ejecucion").length;
    const recPost = proyectos.filter((p) => p.estado === "recepcion" || p.estado === "postventa").length;
    const viviendas = proyectos.reduce((acc, p) => acc + Number(p.viviendas || 0), 0);
    return { total, ejecucion, recPost, viviendas };
  }, [proyectos]);

  // Cálculo del rango de fechas para la Línea de Tiempo Multi-Proyecto
  const timelineMeta = useMemo(() => {
    const fechas = [];
    for (const p of filtrados) {
      const f1 = p.fecha_inicio_obra || p.fecha_resolucion_seleccion || p.fecha_ingreso_banco;
      const f2 = p.calculados?.fecha_postventa_ef || p.calculados?.fecha_termino_ef || p.fecha_inicio_obra;
      if (f1) fechas.push(new Date(`${f1}T00:00:00`).getTime());
      if (f2) fechas.push(new Date(`${f2}T00:00:00`).getTime());
    }
    const hoyMs = Date.now();
    fechas.push(hoyMs);
    const minMs = fechas.length ? Math.min(...fechas) : hoyMs - 180 * 86400000;
    const maxMs = fechas.length ? Math.max(...fechas) : hoyMs + 365 * 86400000;
    const padMin = minMs - 30 * 86400000;
    const padMax = Math.max(maxMs + 45 * 86400000, padMin + 90 * 86400000);
    const span = padMax - padMin;

    // Generar marcas de años/trimestres
    const startYear = new Date(padMin).getFullYear();
    const endYear = new Date(padMax).getFullYear();
    const ticks = [];
    for (let y = startYear; y <= endYear; y++) {
      for (const m of [0, 3, 6, 9]) {
        const ms = new Date(y, m, 1).getTime();
        if (ms >= padMin && ms <= padMax) {
          ticks.push({
            pct: ((ms - padMin) / span) * 100,
            label: m === 0 ? `${y}` : ["Ene", "Abr", "Jul", "Oct"][m / 3],
            isYear: m === 0,
          });
        }
      }
    }

    const hoyPct = Math.max(0, Math.min(100, ((hoyMs - padMin) / span) * 100));
    return { padMin, padMax, span, ticks, hoyPct };
  }, [filtrados]);

  return (
    <div
      ref={containerRef}
      className={
        isFullscreen
          ? "min-h-screen overflow-y-auto bg-zinc-50 p-6 space-y-5"
          : "space-y-5"
      }
    >
      {/* Encabezado limpio estilo Stripe/Apple */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
            SIGEP · Seguimiento Transversal
          </div>
          <h1 className="text-xl font-semibold tracking-tight text-zinc-900">
            Matriz de Proyectos
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg bg-zinc-100 p-0.5 border border-zinc-200/60">
            <button
              type="button"
              onClick={() => setVista("matriz")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium transition-all cursor-pointer ${
                vista === "matriz"
                  ? "bg-white text-zinc-900 shadow-2xs"
                  : "text-zinc-500 hover:text-zinc-900"
              }`}
            >
              <Table2 size={13} />
              Matriz
            </button>
            <button
              type="button"
              onClick={() => setVista("timeline")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium transition-all cursor-pointer ${
                vista === "timeline"
                  ? "bg-white text-zinc-900 shadow-2xs"
                  : "text-zinc-500 hover:text-zinc-900"
              }`}
            >
              <GanttChartSquare size={13} />
              Línea de Tiempo
            </button>
          </div>

          <button
            type="button"
            onClick={toggleFullscreen}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200/80 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 cursor-pointer"
          >
            {isFullscreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
            {isFullscreen ? "Salir" : "Pantalla completa"}
          </button>

          {esAdmin && (
            <>
              <button
                type="button"
                onClick={handleSincronizar}
                disabled={sincronizando}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200/80 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-60 cursor-pointer"
                title="Sincronizar con Proyectos en Ejecución"
              >
                <RefreshCw size={13} className={sincronizando ? "animate-spin" : ""} />
                Sincronizar
              </button>
              <button
                type="button"
                onClick={abrirNuevo}
                className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 cursor-pointer shadow-2xs"
              >
                <Plus size={14} />
                Agregar proyecto
              </button>
            </>
          )}
        </div>
      </div>

      {aviso.texto && (
        <div
          className={`flex items-center justify-between rounded-lg border px-3.5 py-2 text-xs ${
            aviso.tipo === "error"
              ? "border-rose-200 bg-rose-50 text-rose-800"
              : "border-emerald-200 bg-emerald-50 text-emerald-900"
          }`}
        >
          <span>{aviso.texto}</span>
          <button
            type="button"
            onClick={() => setAviso({ tipo: "", texto: "" })}
            className="text-zinc-400 hover:text-zinc-700 cursor-pointer"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* Barra unificada de KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-zinc-200/70 rounded-xl border border-zinc-200/80 bg-white shadow-2xs">
        {[
          { label: "Proyectos en Matriz", value: kpis.total, sub: "Cartera visible para el equipo" },
          { label: "En Ejecución", value: kpis.ejecucion, sub: "Obras activas en curso", accent: "text-emerald-700" },
          { label: "Recepción / Postventa", value: kpis.recPost, sub: "Etapa de entrega y garantía" },
          { label: "Viviendas Totales", value: kpis.viviendas.toLocaleString("es-CL"), sub: "Soluciones habitacionales" },
        ].map((k) => (
          <div key={k.label} className="px-5 py-3.5">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              {k.label}
            </div>
            <div className={`mt-1 font-mono text-2xl font-semibold tnum ${k.accent || "text-zinc-900"}`}>
              {k.value}
            </div>
            <div className="text-[11px] text-zinc-500">{k.sub}</div>
          </div>
        ))}
      </div>

      {/* Filtros */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          {[{ id: "todos", label: "Todos" }, ...ESTADOS].map((e) => (
            <button
              key={e.id}
              type="button"
              onClick={() => setFiltroEstado(e.id)}
              className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                filtroEstado === e.id
                  ? "border-zinc-900 bg-zinc-900 text-white"
                  : "border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50"
              }`}
            >
              {e.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400" />
          <input
            type="text"
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Buscar proyecto, comuna, código..."
            className="w-full rounded-lg border border-zinc-200 bg-white py-1.5 pl-8 pr-3 text-xs text-zinc-800 focus:border-zinc-900 focus:outline-none"
          />
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center rounded-xl border border-zinc-200 bg-white py-16 text-xs text-zinc-500">
          <Loader2 size={16} className="mr-2 animate-spin" />
          Cargando matriz de proyectos...
        </div>
      ) : filtrados.length === 0 ? (
        <div className="rounded-xl border border-zinc-200 bg-white p-12 text-center space-y-2">
          <CalendarRange size={24} className="mx-auto text-zinc-400" />
          <div className="text-sm font-semibold text-zinc-900">
            No hay proyectos registrados en este filtro
          </div>
          <p className="text-xs text-zinc-500">
            {esAdmin
              ? "Usa «Agregar proyecto» o «Sincronizar» para poblar la matriz."
              : "El administrador aún no ha publicado proyectos en esta vista."}
          </p>
        </div>
      ) : vista === "matriz" ? (
        /* VISTA MATRIZ (TABLA EJECUTIVA) */
        <div className="rounded-xl border border-zinc-200/80 bg-white shadow-2xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-zinc-200 bg-zinc-50/70 text-[10px] font-semibold uppercase tracking-wider text-zinc-500 [&>th]:border-r [&>th]:border-zinc-200 [&>th:last-child]:border-r-0">
                  <th className="py-3 px-4">Proyecto</th>
                  <th className="py-3 px-3">Estado</th>
                  <th className="py-3 px-3">Selección</th>
                  <th className="py-3 px-3">Inicio Subsidio</th>
                  <th className="py-3 px-3">Venc. Subsidio</th>
                  <th className="py-3 px-3">Inicio Obra</th>
                  <th className="py-3 px-3">Piloto</th>
                  <th className="py-3 px-3">Término Obra</th>
                  <th className="py-3 px-3">Escrituración</th>
                  <th className="py-3 px-3">Postventa (120d)</th>
                  <th className="py-3 px-3">Avance / Plazo</th>
                  <th className="py-3 px-4 text-right">Próximo Hito</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200/70 text-xs">
                {filtrados.map((p) => {
                  const est = getEstadoMeta(p.estado);
                  const calc = p.calculados || {};
                  const av = Math.round(Number(p.avance_fisico_pct || 0));
                  const pl = calc.plazo_transcurrido_pct || 0;
                  return (
                    <tr
                      key={p.id}
                      onClick={() => abrirDetalle(p)}
                      className="hover:bg-zinc-50/80 transition-colors cursor-pointer [&>td]:border-r [&>td]:border-zinc-200/80 [&>td:last-child]:border-r-0"
                    >
                      <td className="py-3 px-4">
                        <div className="font-semibold text-zinc-900">{p.nombre}</div>
                        <div className="text-[11px] text-zinc-500">
                          {[p.comuna, p.decreto, p.viviendas ? `${p.viviendas} viv.` : null]
                            .filter(Boolean)
                            .join(" · ")}
                        </div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${est.badge}`}
                        >
                          <span className={`h-1.5 w-1.5 rounded-full ${est.dot}`} />
                          {p.estado_display || est.label}
                        </span>
                      </td>
                      <td className="py-3 px-3 font-mono text-[11px] text-zinc-700 tnum whitespace-nowrap">
                        {fmtDate(p.fecha_resolucion_seleccion)}
                      </td>
                      <td className="py-3 px-3 font-mono text-[11px] text-zinc-700 tnum whitespace-nowrap">
                        {fmtDate(p.fecha_inicio_subsidio)}
                      </td>
                      <td
                        className={`py-3 px-3 font-mono text-[11px] tnum whitespace-nowrap ${
                          p.fecha_vencimiento_subsidio &&
                          p.estado !== "finalizado" &&
                          p.estado !== "pausado" &&
                          calc.dias_vencimiento_subsidio != null
                            ? calc.dias_vencimiento_subsidio < 0
                              ? "text-rose-600 font-semibold"
                              : calc.dias_vencimiento_subsidio <= 30
                                ? "text-amber-600 font-semibold"
                                : "text-zinc-700"
                            : "text-zinc-700"
                        }`}
                      >
                        {fmtDate(p.fecha_vencimiento_subsidio)}
                      </td>
                      <td className="py-3 px-3 font-mono text-[11px] font-semibold text-zinc-900 tnum whitespace-nowrap">
                        {fmtDate(p.fecha_inicio_obra)}
                      </td>
                      <td className="py-3 px-3 font-mono text-[11px] text-zinc-700 tnum whitespace-nowrap">
                        {fmtDate(calc.fecha_piloto_ef)}
                      </td>
                      <td className="py-3 px-3 font-mono text-[11px] font-semibold text-zinc-900 tnum whitespace-nowrap">
                        {fmtDate(calc.fecha_termino_ef)}
                      </td>
                      <td className="py-3 px-3 font-mono text-[11px] text-zinc-700 tnum whitespace-nowrap">
                        {fmtDate(calc.fecha_escrituracion_ef)}
                      </td>
                      <td className="py-3 px-3 font-mono text-[11px] text-zinc-700 tnum whitespace-nowrap">
                        {fmtDate(calc.fecha_postventa_ef)}
                      </td>
                      <td className="py-3 px-3 min-w-[130px]">
                        <div className="flex items-center justify-between text-[10px] font-mono text-zinc-600 tnum mb-1">
                          <span>Obra {av}%</span>
                          <span>Plazo {pl}%</span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-zinc-100 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-emerald-500"
                            style={{ width: `${Math.min(100, av)}%` }}
                          />
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {calc.proximo_hito ? (
                          <div>
                            <div className="text-[11px] font-medium text-zinc-900">
                              {calc.proximo_hito}
                            </div>
                            <div
                              className={`font-mono text-[10px] tnum ${
                                calc.dias_restantes_hito < 0
                                  ? "text-rose-600 font-semibold"
                                  : calc.dias_restantes_hito <= 30
                                    ? "text-amber-600 font-semibold"
                                    : "text-zinc-500"
                              }`}
                            >
                              {calc.dias_restantes_hito === 0
                                ? "Hoy"
                                : calc.dias_restantes_hito > 0
                                  ? `En ${calc.dias_restantes_hito}d`
                                  : `Hace ${Math.abs(calc.dias_restantes_hito)}d`}
                            </div>
                          </div>
                        ) : (
                          <span className="text-zinc-400">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        /* VISTA LÍNEA DE TIEMPO MULTI-PROYECTO */
        <div className="rounded-xl border border-zinc-200/80 bg-white p-5 shadow-2xs space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-zinc-900">
                Línea de Tiempo Comparativa de Proyectos
              </h3>
              <p className="text-[11px] text-zinc-500">
                Barra sólida: ejecución de obra · Tramo claro: cierre de postventa (120d)
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-blue-600">
              <span className="h-2.5 w-0.5 bg-blue-600" />
              Hoy
            </span>
          </div>

          <div className="relative overflow-x-auto">
            <div className="min-w-[760px] space-y-2.5">
              {/* Eje temporal superior */}
              <div className="grid grid-cols-12 items-center border-b border-zinc-200 pb-2">
                <div className="col-span-3 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                  Proyecto
                </div>
                <div className="col-span-9 relative h-5">
                  {timelineMeta.ticks.map((t, idx) => (
                    <div
                      key={idx}
                      style={{ left: `${t.pct}%` }}
                      className={`absolute top-0 -translate-x-1/2 text-[10px] font-mono ${
                        t.isYear ? "font-bold text-zinc-900" : "text-zinc-400"
                      }`}
                    >
                      {t.label}
                    </div>
                  ))}
                </div>
              </div>

              {/* Filas de proyectos */}
              <div className="relative space-y-2">
                {/* Línea vertical de HOY */}
                <div
                  style={{ left: `calc(25% + ${timelineMeta.hoyPct * 0.75}%)` }}
                  className="pointer-events-none absolute top-0 bottom-0 z-10 w-0.5 bg-blue-500/70"
                />

                {filtrados.map((p) => {
                  const est = getEstadoMeta(p.estado);
                  const calc = p.calculados || {};
                  const fIni = p.fecha_inicio_obra || p.fecha_resolucion_seleccion || p.fecha_ingreso_banco;
                  const fFin = calc.fecha_termino_ef || fIni;
                  const fPost = calc.fecha_postventa_ef || fFin;

                  let leftPct = 0;
                  let widthPct = 0;
                  let postWidthPct = 0;
                  if (fIni && fFin) {
                    const msIni = new Date(`${fIni}T00:00:00`).getTime();
                    const msFin = new Date(`${fFin}T00:00:00`).getTime();
                    const msPost = fPost ? new Date(`${fPost}T00:00:00`).getTime() : msFin;
                    leftPct = Math.max(0, ((msIni - timelineMeta.padMin) / timelineMeta.span) * 100);
                    widthPct = Math.max(1.5, ((msFin - msIni) / timelineMeta.span) * 100);
                    postWidthPct = Math.max(0, ((msPost - msFin) / timelineMeta.span) * 100);
                  }

                  return (
                    <div
                      key={p.id}
                      onClick={() => abrirDetalle(p)}
                      className="grid grid-cols-12 items-center py-1.5 hover:bg-zinc-50 rounded-md cursor-pointer"
                    >
                      <div className="col-span-3 pr-3 min-w-0">
                        <div className="text-xs font-semibold text-zinc-900 truncate">{p.nombre}</div>
                        <div className="text-[10px] text-zinc-500 truncate">
                          {p.estado_display || est.label} · {fmtDate(fIni)} → {fmtDate(fFin)}
                        </div>
                      </div>
                      <div className="col-span-9 relative h-6 bg-zinc-100/70 rounded">
                        {fIni ? (
                          <>
                            <div
                              style={{
                                left: `${leftPct}%`,
                                width: `${widthPct}%`,
                                backgroundColor: est.bar,
                              }}
                              className="absolute top-1 bottom-1 rounded-l flex items-center px-1.5 text-[10px] font-mono text-white truncate"
                              title={`${p.nombre}: ${fmtDate(fIni)} al ${fmtDate(fFin)}`}
                            >
                              {widthPct > 10 ? `${Math.round(Number(p.avance_fisico_pct || 0))}%` : ""}
                            </div>
                            {postWidthPct > 0 && (
                              <div
                                style={{
                                  left: `${leftPct + widthPct}%`,
                                  width: `${postWidthPct}%`,
                                  backgroundColor: est.bar,
                                  opacity: 0.25,
                                }}
                                className="absolute top-1 bottom-1 rounded-r"
                                title={`Postventa hasta ${fmtDate(fPost)}`}
                              />
                            )}
                          </>
                        ) : (
                          <div className="flex h-full items-center px-2 text-[10px] text-zinc-400">
                            Sin fecha de inicio definida
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Drawer lateral de detalle / edición */}
      {(seleccionado || modoForm) && (
        <div className="fixed inset-0 z-50 flex justify-end bg-zinc-950/30 backdrop-blur-[1px]">
          <div className="h-full w-full max-w-lg overflow-y-auto bg-white p-6 shadow-2xl border-l border-zinc-200 space-y-5">
            <div className="flex items-start justify-between gap-3 border-b border-zinc-100 pb-4">
              <div>
                <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                  {modoForm
                    ? seleccionado
                      ? "Editar proyecto en matriz"
                      : "Nuevo proyecto en matriz"
                    : "Ficha de Seguimiento"}
                </div>
                <h2 className="text-base font-semibold text-zinc-900">
                  {modoForm ? form.nombre || "Nuevo proyecto" : seleccionado?.nombre}
                </h2>
              </div>
              <div className="flex items-center gap-1.5">
                {esAdmin && seleccionado && !modoForm && (
                  <>
                    <button
                      type="button"
                      onClick={() => setModoForm(true)}
                      className="inline-flex items-center gap-1 rounded-md border border-zinc-200 px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50 cursor-pointer"
                    >
                      <Edit3 size={12} />
                      Editar
                    </button>
                    <button
                      type="button"
                      onClick={() => handleEliminar(seleccionado)}
                      className="inline-flex items-center rounded-md border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50 cursor-pointer"
                      title="Eliminar de la matriz"
                    >
                      <Trash2 size={13} />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setSeleccionado(null);
                    setModoForm(false);
                  }}
                  className="rounded-md p-1.5 text-zinc-400 hover:text-zinc-700 cursor-pointer"
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            {modoForm && esAdmin ? (
              <form onSubmit={handleGuardar} className="space-y-4 text-xs">
                <div className="grid grid-cols-2 gap-3">
                  <div className="col-span-2">
                    <label className="block font-medium text-zinc-700 mb-1">Nombre del proyecto *</label>
                    <input
                      required
                      type="text"
                      value={form.nombre}
                      onChange={(e) => setForm({ ...form, nombre: e.target.value })}
                      className="w-full rounded-md border border-zinc-200 px-3 py-1.5 focus:border-zinc-900 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-zinc-700 mb-1">Estado</label>
                    <select
                      value={form.estado}
                      onChange={(e) => setForm({ ...form, estado: e.target.value })}
                      className="w-full rounded-md border border-zinc-200 px-2.5 py-1.5 bg-white"
                    >
                      {ESTADOS.map((e) => (
                        <option key={e.id} value={e.id}>{e.label}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium text-zinc-700 mb-1">Decreto</label>
                    <select
                      value={form.decreto}
                      onChange={(e) => setForm({ ...form, decreto: e.target.value })}
                      className="w-full rounded-md border border-zinc-200 px-2.5 py-1.5 bg-white"
                    >
                      {DECRETOS.map((d) => (
                        <option key={d.id} value={d.id}>{d.label}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium text-zinc-700 mb-1">Comuna</label>
                    <input
                      type="text"
                      value={form.comuna}
                      onChange={(e) => setForm({ ...form, comuna: e.target.value })}
                      className="w-full rounded-md border border-zinc-200 px-3 py-1.5"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-zinc-700 mb-1">Viviendas</label>
                    <input
                      type="number"
                      min={0}
                      value={form.viviendas}
                      onChange={(e) => setForm({ ...form, viviendas: e.target.value })}
                      className="w-full rounded-md border border-zinc-200 px-3 py-1.5"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-zinc-700 mb-1">Código SERVIU / RUKAN</label>
                    <input
                      type="text"
                      value={form.codigo}
                      onChange={(e) => setForm({ ...form, codigo: e.target.value })}
                      className="w-full rounded-md border border-zinc-200 px-3 py-1.5"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-zinc-700 mb-1">Avance físico (%)</label>
                    <input
                      type="number"
                      step="0.01"
                      min={0}
                      max={100}
                      value={form.avance_fisico_pct}
                      onChange={(e) => setForm({ ...form, avance_fisico_pct: e.target.value })}
                      className="w-full rounded-md border border-zinc-200 px-3 py-1.5"
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="block font-medium text-zinc-700 mb-1">Empresa Constructora / EECC</label>
                    <input
                      type="text"
                      value={form.entidad_constructora}
                      onChange={(e) => setForm({ ...form, entidad_constructora: e.target.value })}
                      className="w-full rounded-md border border-zinc-200 px-3 py-1.5"
                    />
                  </div>
                </div>

                <div className="border-t border-zinc-100 pt-3">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 mb-2">
                    Fechas Clave (deja vacío para cálculo automático)
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    {[
                      ["fecha_ingreso_banco", "Ingreso a Banco"],
                      ["fecha_resolucion_seleccion", "Resolución Selección"],
                      ["fecha_inicio_subsidio", "Inicio Subsidio"],
                      ["fecha_vencimiento_subsidio", "Vencimiento Subsidio"],
                      ["fecha_inicio_obra", "Inicio de Obra"],
                      ["fecha_vivienda_piloto", "Vivienda Piloto"],
                      ["fecha_termino_estimada", "Término Estimado"],
                      ["fecha_termino_real", "Término Real"],
                      ["fecha_recepcion_dom", "Recepción DOM"],
                      ["fecha_escrituracion", "Escrituración CBR"],
                      ["fecha_cierre_postventa", "Cierre Postventa (120d)"],
                    ].map(([k, lbl]) => (
                      <div key={k}>
                        <label className="block text-[11px] font-medium text-zinc-600 mb-1">{lbl}</label>
                        <input
                          type="date"
                          value={form[k] || ""}
                          onChange={(e) => setForm({ ...form, [k]: e.target.value })}
                          className="w-full rounded-md border border-zinc-200 px-2.5 py-1 text-xs"
                        />
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block font-medium text-zinc-700 mb-1">Observaciones para el equipo</label>
                  <textarea
                    rows={3}
                    value={form.observaciones}
                    onChange={(e) => setForm({ ...form, observaciones: e.target.value })}
                    className="w-full rounded-md border border-zinc-200 px-3 py-2 text-xs"
                  />
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (seleccionado) setModoForm(false);
                      else setModoForm(false);
                    }}
                    className="rounded-md border border-zinc-200 px-3.5 py-1.5 text-xs font-medium text-zinc-700 cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={guardando}
                    className="inline-flex items-center gap-1.5 rounded-md bg-zinc-900 px-4 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-60 cursor-pointer"
                  >
                    {guardando ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
                    Guardar
                  </button>
                </div>
              </form>
            ) : seleccionado ? (
              /* Vista solo lectura del proyecto */
              <div className="space-y-4 text-xs">
                <div className="grid grid-cols-2 gap-3 rounded-lg border border-zinc-200/80 bg-zinc-50/70 p-3.5">
                  <div>
                    <div className="text-[10px] uppercase text-zinc-500">Comuna · Decreto</div>
                    <div className="font-semibold text-zinc-900 mt-0.5">
                      {seleccionado.comuna || "—"} · {seleccionado.decreto}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase text-zinc-500">Viviendas · Código</div>
                    <div className="font-semibold text-zinc-900 mt-0.5">
                      {seleccionado.viviendas || 0} viv. {seleccionado.codigo ? `· ${seleccionado.codigo}` : ""}
                    </div>
                  </div>
                  <div className="col-span-2">
                    <div className="text-[10px] uppercase text-zinc-500">Constructora / EECC</div>
                    <div className="font-medium text-zinc-800 mt-0.5">
                      {seleccionado.entidad_constructora || "No informada"}
                    </div>
                  </div>
                </div>

                <div>
                  <h4 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 mb-2">
                    Cronología de Hitos y Fechas
                  </h4>
                  <div className="divide-y divide-zinc-100 rounded-lg border border-zinc-200/80">
                    {[
                      ["Ingreso a Banco", fmtDate(seleccionado.fecha_ingreso_banco)],
                      ["Resolución de Selección", fmtDate(seleccionado.fecha_resolucion_seleccion)],
                      ["Inicio Subsidio", fmtDate(seleccionado.fecha_inicio_subsidio)],
                      ["Vencimiento Subsidio", fmtDate(seleccionado.fecha_vencimiento_subsidio)],
                      ["Inicio de Obra", fmtDate(seleccionado.fecha_inicio_obra)],
                      ["Vivienda Piloto", fmtDate(seleccionado.calculados?.fecha_piloto_ef)],
                      ["Término de Obra", fmtDate(seleccionado.calculados?.fecha_termino_ef)],
                      ["Recepción DOM", fmtDate(seleccionado.fecha_recepcion_dom)],
                      ["Escrituración (CBR)", fmtDate(seleccionado.calculados?.fecha_escrituracion_ef)],
                      ["Cierre Postventa (120d)", fmtDate(seleccionado.calculados?.fecha_postventa_ef)],
                    ].map(([lbl, val]) => (
                      <div key={lbl} className="flex items-center justify-between px-3.5 py-2">
                        <span className="text-zinc-600">{lbl}</span>
                        <span className="font-mono font-semibold text-zinc-900 tnum">{val}</span>
                      </div>
                    ))}
                  </div>
                </div>

                {seleccionado.observaciones && (
                  <div className="rounded-lg border border-zinc-200/80 bg-zinc-50 p-3.5">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500 mb-1">
                      Observaciones
                    </div>
                    <p className="text-zinc-700 whitespace-pre-line leading-relaxed">
                      {seleccionado.observaciones}
                    </p>
                  </div>
                )}
              </div>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
