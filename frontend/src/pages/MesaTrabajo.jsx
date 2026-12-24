import {
  Calendar as CalendarIcon,
  CalendarPlus,
  Check,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Clock,
  Columns3,
  Download,
  FolderKanban,
  Loader2,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../api/client.js";
import { exportarKanbanHorizontalPng } from "../utils/exportMesaTrabajoPng.js";

const COLUMNAS = [
  { id: "pendiente", label: "Por hacer", dot: "bg-zinc-400", badge: "bg-zinc-100 text-zinc-700" },
  { id: "en_progreso", label: "En curso", dot: "bg-blue-500", badge: "bg-blue-50 text-blue-700" },
  { id: "en_revision", label: "En revisión", dot: "bg-amber-500", badge: "bg-amber-50 text-amber-800" },
  { id: "completada", label: "Completada", dot: "bg-emerald-500", badge: "bg-emerald-50 text-emerald-700" },
];

const PRIORIDADES = [
  { id: "alta", label: "Alta", dot: "bg-rose-500", pill: "bg-rose-50 text-rose-700 border-rose-200/80" },
  { id: "media", label: "Media", dot: "bg-amber-500", pill: "bg-amber-50 text-amber-800 border-amber-200/80" },
  { id: "baja", label: "Baja", dot: "bg-zinc-400", pill: "bg-zinc-100 text-zinc-600 border-zinc-200/80" },
];

const CATEGORIAS = [
  { id: "terreno", label: "Terreno / Visita", chip: "bg-emerald-50 text-emerald-700" },
  { id: "reunion", label: "Reunión / Asamblea", chip: "bg-indigo-50 text-indigo-700" },
  { id: "serviu", label: "Gestión SERVIU / RUKAN", chip: "bg-sky-50 text-sky-700" },
  { id: "informe", label: "Informe / Minuta", chip: "bg-violet-50 text-violet-700" },
  { id: "seguimiento", label: "Seguimiento Comité", chip: "bg-amber-50 text-amber-800" },
  { id: "general", label: "General", chip: "bg-zinc-100 text-zinc-700" },
];

const MESES_ES = [
  "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
  "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre",
];
const DIAS_SEM = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];

function toIsoDate(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function formatShortDate(iso) {
  if (!iso) return "";
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y.slice(2)}`;
}

function getPriorityMeta(id) {
  return PRIORIDADES.find((p) => p.id === id) || PRIORIDADES[1];
}

function getCategoriaMeta(id) {
  return CATEGORIAS.find((c) => c.id === id) || CATEGORIAS[5];
}

const EMPTY_FORM = {
  id: null,
  titulo: "",
  descripcion: "",
  estado: "pendiente",
  prioridad: "media",
  categoria: "general",
  fecha_programada: "",
  hora_inicio: "",
  hora_fin: "",
  etiqueta_proyecto: "",
  checklist: [],
};

export default function MesaTrabajo() {
  const [vista, setVista] = useState("kanban"); // "kanban" | "calendario"
  const [tareas, setTareas] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [errorMsg, setErrorMsg] = useState("");

  // Filtros
  const [busqueda, setBusqueda] = useState("");
  const [filtroPrioridad, setFiltroPrioridad] = useState("");
  const [filtroCategoria, setFiltroCategoria] = useState("");

  // Kanban inline quick-add
  const [quickCol, setQuickCol] = useState(null);
  const [quickTitle, setQuickTitle] = useState("");
  const [dragTaskId, setDragTaskId] = useState(null);
  const [dragOverTarget, setDragOverTarget] = useState(null);

  // Calendario
  const hoyIso = useMemo(() => toIsoDate(new Date()), []);
  const [mesCursor, setMesCursor] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [diaSeleccionado, setDiaSeleccionado] = useState(hoyIso);

  // Modal / Drawer editor
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [guardando, setGuardando] = useState(false);
  const [nuevoCheckTexto, setNuevoCheckTexto] = useState("");

  const cargarTareas = useCallback(async () => {
    setCargando(true);
    setErrorMsg("");
    try {
      const { data } = await api.get("/mesa-trabajo/tareas/");
      const list = Array.isArray(data) ? data : data?.results || [];
      setTareas(list);
    } catch (err) {
      console.error(err);
      setErrorMsg("No se pudieron cargar las actividades de tu mesa de trabajo.");
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    cargarTareas();
  }, [cargarTareas]);

  const tareasFiltradas = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return tareas.filter((t) => {
      if (filtroPrioridad && t.prioridad !== filtroPrioridad) return false;
      if (filtroCategoria && t.categoria !== filtroCategoria) return false;
      if (q) {
        const hay =
          (t.titulo || "").toLowerCase().includes(q) ||
          (t.descripcion || "").toLowerCase().includes(q) ||
          (t.etiqueta_proyecto || "").toLowerCase().includes(q);
        if (!hay) return false;
      }
      return true;
    });
  }, [tareas, busqueda, filtroPrioridad, filtroCategoria]);

  const kpis = useMemo(() => {
    const activas = tareas.filter((t) => t.estado !== "completada").length;
    const paraHoy = tareas.filter(
      (t) => t.estado !== "completada" && t.fecha_programada === hoyIso
    ).length;
    const vencidas = tareas.filter(
      (t) => t.estado !== "completada" && t.fecha_programada && t.fecha_programada < hoyIso
    ).length;
    const completadas = tareas.filter((t) => t.estado === "completada").length;
    return { activas, paraHoy, vencidas, completadas };
  }, [tareas, hoyIso]);

  function abrirNueva(overrides = {}) {
    setForm({
      ...EMPTY_FORM,
      ...overrides,
      checklist: [],
    });
    setNuevoCheckTexto("");
    setModalOpen(true);
  }

  function abrirEditar(tarea) {
    setForm({
      id: tarea.id,
      titulo: tarea.titulo || "",
      descripcion: tarea.descripcion || "",
      estado: tarea.estado || "pendiente",
      prioridad: tarea.prioridad || "media",
      categoria: tarea.categoria || "general",
      fecha_programada: tarea.fecha_programada || "",
      hora_inicio: tarea.hora_inicio ? tarea.hora_inicio.slice(0, 5) : "",
      hora_fin: tarea.hora_fin ? tarea.hora_fin.slice(0, 5) : "",
      etiqueta_proyecto: tarea.etiqueta_proyecto || "",
      checklist: Array.isArray(tarea.checklist) ? tarea.checklist : [],
    });
    setNuevoCheckTexto("");
    setModalOpen(true);
  }

  async function guardarTarea(e) {
    e.preventDefault();
    if (!form.titulo.trim()) return;
    setGuardando(true);
    const payload = {
      titulo: form.titulo.trim(),
      descripcion: form.descripcion.trim(),
      estado: form.estado,
      prioridad: form.prioridad,
      categoria: form.categoria,
      fecha_programada: form.fecha_programada || null,
      hora_inicio: form.hora_inicio || null,
      hora_fin: form.hora_fin || null,
      etiqueta_proyecto: form.etiqueta_proyecto.trim(),
      checklist: form.checklist,
    };
    try {
      if (form.id) {
        const { data } = await api.patch(`/mesa-trabajo/tareas/${form.id}/`, payload);
        setTareas((prev) => prev.map((t) => (t.id === data.id ? data : t)));
      } else {
        const { data } = await api.post("/mesa-trabajo/tareas/", payload);
        setTareas((prev) => [data, ...prev]);
      }
      setModalOpen(false);
    } catch (err) {
      console.error(err);
      setErrorMsg("Error al guardar la actividad.");
    } finally {
      setGuardando(false);
    }
  }

  async function eliminarTarea(id) {
    try {
      await api.delete(`/mesa-trabajo/tareas/${id}/`);
      setTareas((prev) => prev.filter((t) => t.id !== id));
      setModalOpen(false);
    } catch (err) {
      console.error(err);
      setErrorMsg("No se pudo eliminar la actividad.");
    }
  }

  async function moverTarea(id, cambios) {
    // Optimistic update
    const prevSnapshot = tareas;
    setTareas((prev) =>
      prev.map((t) => (t.id === id ? { ...t, ...cambios } : t))
    );
    try {
      const { data } = await api.post(`/mesa-trabajo/tareas/${id}/mover/`, cambios);
      setTareas((prev) => prev.map((t) => (t.id === data.id ? data : t)));
    } catch (err) {
      console.error(err);
      setTareas(prevSnapshot);
      setErrorMsg("No se pudo actualizar el estado o fecha de la actividad.");
    }
  }

  async function toggleCompletadaRapido(tarea, e) {
    e?.stopPropagation();
    const nuevoEstado = tarea.estado === "completada" ? "pendiente" : "completada";
    await moverTarea(tarea.id, { estado: nuevoEstado });
  }

  async function crearRapidaEnColumna(colId) {
    const titulo = quickTitle.trim();
    if (!titulo) {
      setQuickCol(null);
      return;
    }
    try {
      const { data } = await api.post("/mesa-trabajo/tareas/", {
        titulo,
        estado: colId,
        prioridad: "media",
        categoria: "general",
      });
      setTareas((prev) => [data, ...prev]);
      setQuickTitle("");
      setQuickCol(null);
    } catch (err) {
      console.error(err);
      setErrorMsg("No se pudo crear la tarjeta.");
    }
  }

  // Construcción de grilla mensual (Lunes a Domingo)
  const diasCalendario = useMemo(() => {
    const year = mesCursor.getFullYear();
    const month = mesCursor.getMonth();
    const primerDia = new Date(year, month, 1);
    const ultimoDia = new Date(year, month + 1, 0);
    // getDay(): 0=Dom..6=Sab -> queremos 0=Lun..6=Dom
    const offsetInicio = (primerDia.getDay() + 6) % 7;
    const totalCeldas = Math.ceil((offsetInicio + ultimoDia.getDate()) / 7) * 7;

    const celdas = [];
    for (let i = 0; i < totalCeldas; i++) {
      const d = new Date(year, month, 1 - offsetInicio + i);
      celdas.push({
        iso: toIsoDate(d),
        dayNum: d.getDate(),
        enMes: d.getMonth() === month,
      });
    }
    return celdas;
  }, [mesCursor]);

  const tareasPorFecha = useMemo(() => {
    const mapa = {};
    for (const t of tareasFiltradas) {
      if (!t.fecha_programada) continue;
      if (!mapa[t.fecha_programada]) mapa[t.fecha_programada] = [];
      mapa[t.fecha_programada].push(t);
    }
    for (const k of Object.keys(mapa)) {
      mapa[k].sort((a, b) => (a.hora_inicio || "99:99").localeCompare(b.hora_inicio || "99:99"));
    }
    return mapa;
  }, [tareasFiltradas]);

  const tareasSinFecha = useMemo(
    () => tareasFiltradas.filter((t) => !t.fecha_programada && t.estado !== "completada"),
    [tareasFiltradas]
  );

  const agendaDia = tareasPorFecha[diaSeleccionado] || [];

  return (
    <div className="space-y-5">
      {/* Cabecera estilo Stripe / Linear */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-400">
            SIGEP · Espacio Personal del Profesional
          </div>
          <h1 className="text-xl font-semibold tracking-tight text-zinc-900">
            Mesa de Trabajo
          </h1>
          <p className="text-xs text-zinc-500">
            Organiza tus funciones, reuniones, plazos SERVIU y tareas diarias en un solo lugar.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-zinc-200/80 bg-zinc-100/80 p-0.5">
            <button
              type="button"
              onClick={() => setVista("kanban")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-all cursor-pointer ${
                vista === "kanban"
                  ? "bg-white text-zinc-900 shadow-2xs"
                  : "text-zinc-500 hover:text-zinc-800"
              }`}
            >
              <Columns3 size={14} />
              Tablero Kanban
            </button>
            <button
              type="button"
              onClick={() => setVista("calendario")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-all cursor-pointer ${
                vista === "calendario"
                  ? "bg-white text-zinc-900 shadow-2xs"
                  : "text-zinc-500 hover:text-zinc-800"
              }`}
            >
              <CalendarIcon size={14} />
              Calendario
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              const filtros = [];
              if (filtroPrioridad) filtros.push(`Prioridad: ${filtroPrioridad}`);
              if (filtroCategoria) filtros.push(`Categoría: ${getCategoriaMeta(filtroCategoria).label}`);
              if (busqueda.trim()) filtros.push(`Filtro: "${busqueda.trim()}"`);
              exportarKanbanHorizontalPng({
                tareas: tareasFiltradas,
                kpis,
                hoyIso,
                filtrosTexto: filtros.join(" · "),
              });
            }}
            title="Exportar tablero Kanban completo en PNG horizontal (3x alta definición)"
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200/80 bg-white px-3 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-50 hover:text-zinc-900 transition-colors cursor-pointer shadow-2xs"
          >
            <Download size={14} />
            Exportar PNG
          </button>

          <button
            type="button"
            onClick={() =>
              abrirNueva(
                vista === "calendario" ? { fecha_programada: diaSeleccionado } : {}
              )
            }
            className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-zinc-800 transition-colors cursor-pointer shadow-2xs"
          >
            <Plus size={14} />
            Nueva actividad
          </button>
        </div>
      </div>

      {/* Tira unificada de 4 KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-zinc-200/70 rounded-xl border border-zinc-200/80 bg-white shadow-2xs">
        {[
          { label: "Actividades Activas", val: kpis.activas, sub: "Pendientes, en curso o revisión", tone: "text-zinc-900" },
          { label: "Programadas Hoy", val: kpis.paraHoy, sub: `Fecha ${formatShortDate(hoyIso)}`, tone: "text-blue-700" },
          {
            label: "Vencidas",
            val: kpis.vencidas,
            sub: kpis.vencidas > 0 ? "Requieren reprogramación o cierre" : "Sin atrasos",
            tone: kpis.vencidas > 0 ? "text-rose-600" : "text-zinc-900",
          },
          { label: "Completadas", val: kpis.completadas, sub: "Cerradas en tu mesa", tone: "text-emerald-700" },
        ].map((k) => (
          <div key={k.label} className="px-4 py-3">
            <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-400">
              {k.label}
            </div>
            <div className={`mt-0.5 font-mono text-2xl font-semibold tracking-tight tnum ${k.tone}`}>
              {k.val}
            </div>
            <div className="text-[11px] text-zinc-500">{k.sub}</div>
          </div>
        ))}
      </div>

      {/* Barra de filtros */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-zinc-200/80 bg-white px-3.5 py-2.5 shadow-2xs">
        <div className="relative flex-1 min-w-[200px]">
          <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-400" />
          <input
            type="text"
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Buscar actividad, proyecto o nota..."
            className="w-full rounded-lg border border-zinc-200/80 bg-zinc-50/50 pl-8 pr-3 py-1.5 text-xs text-zinc-800 focus:border-zinc-900 focus:bg-white focus:outline-none"
          />
        </div>

        <select
          value={filtroPrioridad}
          onChange={(e) => setFiltroPrioridad(e.target.value)}
          className="rounded-lg border border-zinc-200/80 bg-white px-2.5 py-1.5 text-xs text-zinc-700 focus:border-zinc-900 focus:outline-none"
        >
          <option value="">Prioridad: Todas</option>
          {PRIORIDADES.map((p) => (
            <option key={p.id} value={p.id}>
              Prioridad: {p.label}
            </option>
          ))}
        </select>

        <select
          value={filtroCategoria}
          onChange={(e) => setFiltroCategoria(e.target.value)}
          className="rounded-lg border border-zinc-200/80 bg-white px-2.5 py-1.5 text-xs text-zinc-700 focus:border-zinc-900 focus:outline-none"
        >
          <option value="">Categoría: Todas</option>
          {CATEGORIAS.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>

        {(busqueda || filtroPrioridad || filtroCategoria) && (
          <button
            type="button"
            onClick={() => {
              setBusqueda("");
              setFiltroPrioridad("");
              setFiltroCategoria("");
            }}
            className="text-xs font-medium text-zinc-500 hover:text-zinc-900 px-2 py-1 cursor-pointer"
          >
            Limpiar
          </button>
        )}
      </div>

      {errorMsg && (
        <div className="flex items-center justify-between rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs text-rose-800">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg("")} className="cursor-pointer">
            <X size={14} />
          </button>
        </div>
      )}

      {cargando ? (
        <div className="flex h-64 items-center justify-center rounded-xl border border-zinc-200/80 bg-white">
          <Loader2 size={20} className="animate-spin text-zinc-400" />
        </div>
      ) : vista === "kanban" ? (
        /* ================================================================
           VISTA 1: TABLERO KANBAN
           ================================================================ */
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3.5 items-stretch">
          {COLUMNAS.map((col) => {
            const colTareas = tareasFiltradas.filter((t) => t.estado === col.id);
            const isOver = dragOverTarget === `col:${col.id}`;
            return (
              <div
                key={col.id}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOverTarget(`col:${col.id}`);
                }}
                onDragLeave={() => setDragOverTarget(null)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOverTarget(null);
                  if (dragTaskId) {
                    moverTarea(dragTaskId, { estado: col.id });
                    setDragTaskId(null);
                  }
                }}
                className={`flex flex-col rounded-xl border transition-colors p-3 space-y-2.5 min-h-[500px] ${
                  isOver
                    ? "border-zinc-900 bg-zinc-100/80"
                    : "border-zinc-200/80 bg-zinc-50/70"
                }`}
              >
                <div className="flex items-center justify-between px-1">
                  <div className="flex items-center gap-2">
                    <span className={`h-2 w-2 rounded-full ${col.dot}`} />
                    <h3 className="text-xs font-semibold text-zinc-800">{col.label}</h3>
                  </div>
                  <span className={`rounded-full px-2 py-0.5 font-mono text-[11px] font-semibold tnum ${col.badge}`}>
                    {colTareas.length}
                  </span>
                </div>

                <div className="space-y-2">
                  {colTareas.map((t) => {
                    const pri = getPriorityMeta(t.prioridad);
                    const cat = getCategoriaMeta(t.categoria);
                    const totalCheck = Array.isArray(t.checklist) ? t.checklist.length : 0;
                    const doneCheck = totalCheck
                      ? t.checklist.filter((c) => c.hecho).length
                      : 0;
                    const isVencida =
                      t.estado !== "completada" &&
                      t.fecha_programada &&
                      t.fecha_programada < hoyIso;

                    return (
                      <div
                        key={t.id}
                        draggable
                        onDragStart={() => setDragTaskId(t.id)}
                        onDragEnd={() => {
                          setDragTaskId(null);
                          setDragOverTarget(null);
                        }}
                        onClick={() => abrirEditar(t)}
                        className="group rounded-lg border border-zinc-200/90 bg-white p-3 shadow-2xs hover:border-zinc-300 hover:shadow-xs transition-all cursor-pointer space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium ${cat.chip}`}>
                              {cat.label}
                            </span>
                            {t.etiqueta_proyecto && (
                              <span className="inline-flex items-center gap-1 rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] font-medium text-zinc-700">
                                <FolderKanban size={10} />
                                {t.etiqueta_proyecto}
                              </span>
                            )}
                          </div>
                          <button
                            type="button"
                            title={t.estado === "completada" ? "Reabrir" : "Marcar completada"}
                            onClick={(e) => toggleCompletadaRapido(t, e)}
                            className={`h-4 w-4 shrink-0 rounded border flex items-center justify-center transition-colors cursor-pointer ${
                              t.estado === "completada"
                                ? "border-emerald-600 bg-emerald-600 text-white"
                                : "border-zinc-300 text-transparent hover:border-zinc-500"
                            }`}
                          >
                            <Check size={11} />
                          </button>
                        </div>

                        <div
                          className={`text-xs font-medium leading-snug ${
                            t.estado === "completada"
                              ? "line-through text-zinc-400"
                              : "text-zinc-900"
                          }`}
                        >
                          {t.titulo}
                        </div>

                        {t.descripcion && (
                          <p className="text-[11px] text-zinc-500 line-clamp-2">
                            {t.descripcion}
                          </p>
                        )}

                        <div className="flex items-center justify-between pt-1 border-t border-zinc-100 text-[11px]">
                          <div className="flex items-center gap-2">
                            <span className="inline-flex items-center gap-1 text-zinc-600">
                              <span className={`h-1.5 w-1.5 rounded-full ${pri.dot}`} />
                              {pri.label}
                            </span>
                            {totalCheck > 0 && (
                              <span className="inline-flex items-center gap-1 font-mono text-zinc-500 tnum">
                                <CheckSquare size={11} />
                                {doneCheck}/{totalCheck}
                              </span>
                            )}
                          </div>

                          {t.fecha_programada && (
                            <span
                              className={`inline-flex items-center gap-1 font-mono tnum ${
                                isVencida
                                  ? "text-rose-600 font-semibold"
                                  : t.fecha_programada === hoyIso
                                  ? "text-blue-600 font-semibold"
                                  : "text-zinc-500"
                              }`}
                            >
                              <Clock size={10} />
                              {formatShortDate(t.fecha_programada)}
                              {t.hora_inicio ? ` ${t.hora_inicio.slice(0, 5)}` : ""}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Añadir rápido en columna */}
                {quickCol === col.id ? (
                  <div className="rounded-lg border border-zinc-300 bg-white p-2 space-y-2">
                    <input
                      autoFocus
                      type="text"
                      value={quickTitle}
                      onChange={(e) => setQuickTitle(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") crearRapidaEnColumna(col.id);
                        if (e.key === "Escape") {
                          setQuickCol(null);
                          setQuickTitle("");
                        }
                      }}
                      placeholder="Título de la actividad..."
                      className="w-full text-xs text-zinc-900 focus:outline-none"
                    />
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setQuickCol(null);
                          setQuickTitle("");
                        }}
                        className="rounded px-2 py-1 text-[11px] text-zinc-500 hover:bg-zinc-100 cursor-pointer"
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        onClick={() => crearRapidaEnColumna(col.id)}
                        className="rounded bg-zinc-900 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-zinc-800 cursor-pointer"
                      >
                        Añadir
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setQuickCol(col.id);
                      setQuickTitle("");
                    }}
                    className="flex w-full items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium text-zinc-500 hover:bg-zinc-200/60 hover:text-zinc-800 transition-colors cursor-pointer"
                  >
                    <Plus size={13} />
                    Añadir tarjeta
                  </button>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        /* ================================================================
           VISTA 2: CALENDARIO MENSUAL + AGENDA DEL DÍA
           ================================================================ */
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
          {/* Grilla del mes */}
          <div className="xl:col-span-8 rounded-xl border border-zinc-200/80 bg-white p-4 shadow-2xs space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-zinc-900">
                  {MESES_ES[mesCursor.getMonth()]} {mesCursor.getFullYear()}
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    const now = new Date();
                    setMesCursor(new Date(now.getFullYear(), now.getMonth(), 1));
                    setDiaSeleccionado(hoyIso);
                  }}
                  className="rounded-md border border-zinc-200 px-2 py-0.5 text-[11px] font-medium text-zinc-600 hover:bg-zinc-50 cursor-pointer"
                >
                  Hoy
                </button>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() =>
                    setMesCursor(
                      (prev) => new Date(prev.getFullYear(), prev.getMonth() - 1, 1)
                    )
                  }
                  className="rounded-md border border-zinc-200 p-1.5 text-zinc-600 hover:bg-zinc-50 cursor-pointer"
                >
                  <ChevronLeft size={14} />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setMesCursor(
                      (prev) => new Date(prev.getFullYear(), prev.getMonth() + 1, 1)
                    )
                  }
                  className="rounded-md border border-zinc-200 p-1.5 text-zinc-600 hover:bg-zinc-50 cursor-pointer"
                >
                  <ChevronRight size={14} />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-7 border-b border-zinc-200 pb-1.5">
              {DIAS_SEM.map((d) => (
                <div
                  key={d}
                  className="text-center text-[11px] font-semibold uppercase tracking-wider text-zinc-400"
                >
                  {d}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-px bg-zinc-200/70 rounded-lg overflow-hidden border border-zinc-200/70">
              {diasCalendario.map((celda) => {
                const items = tareasPorFecha[celda.iso] || [];
                const isToday = celda.iso === hoyIso;
                const isSelected = celda.iso === diaSeleccionado;
                const isOver = dragOverTarget === `day:${celda.iso}`;

                return (
                  <div
                    key={celda.iso}
                    onClick={() => setDiaSeleccionado(celda.iso)}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragOverTarget(`day:${celda.iso}`);
                    }}
                    onDragLeave={() => setDragOverTarget(null)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDragOverTarget(null);
                      if (dragTaskId) {
                        moverTarea(dragTaskId, { fecha_programada: celda.iso });
                        setDragTaskId(null);
                      }
                    }}
                    className={`group min-h-[96px] p-1.5 transition-colors cursor-pointer flex flex-col gap-1 ${
                      isOver
                        ? "bg-blue-50"
                        : isSelected
                        ? "bg-zinc-50 ring-1 ring-inset ring-zinc-900"
                        : celda.enMes
                        ? "bg-white hover:bg-zinc-50/70"
                        : "bg-zinc-50/60 text-zinc-400"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span
                        className={`inline-flex h-5 w-5 items-center justify-center rounded-full font-mono text-[11px] font-medium tnum ${
                          isToday
                            ? "bg-zinc-900 text-white"
                            : celda.enMes
                            ? "text-zinc-700"
                            : "text-zinc-400"
                        }`}
                      >
                        {celda.dayNum}
                      </span>
                      <button
                        type="button"
                        title="Agendar en este día"
                        onClick={(e) => {
                          e.stopPropagation();
                          setDiaSeleccionado(celda.iso);
                          abrirNueva({ fecha_programada: celda.iso });
                        }}
                        className="opacity-0 group-hover:opacity-100 rounded p-0.5 text-zinc-400 hover:bg-zinc-200/70 hover:text-zinc-800 transition-opacity cursor-pointer"
                      >
                        <Plus size={12} />
                      </button>
                    </div>

                    <div className="space-y-0.5">
                      {items.slice(0, 3).map((it) => {
                        const pri = getPriorityMeta(it.prioridad);
                        return (
                          <div
                            key={it.id}
                            draggable
                            onDragStart={(e) => {
                              e.stopPropagation();
                              setDragTaskId(it.id);
                            }}
                            onClick={(e) => {
                              e.stopPropagation();
                              abrirEditar(it);
                            }}
                            className={`flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] truncate border ${
                              it.estado === "completada"
                                ? "bg-zinc-50 border-zinc-200/60 text-zinc-400 line-through"
                                : "bg-zinc-50 border-zinc-200/80 text-zinc-800 hover:bg-zinc-100"
                            }`}
                          >
                            <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${pri.dot}`} />
                            {it.hora_inicio && (
                              <span className="font-mono text-[9px] text-zinc-500 shrink-0">
                                {it.hora_inicio.slice(0, 5)}
                              </span>
                            )}
                            <span className="truncate">{it.titulo}</span>
                          </div>
                        );
                      })}
                      {items.length > 3 && (
                        <div className="px-1 text-[10px] font-medium text-zinc-500">
                          +{items.length - 3} más
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Panel lateral: Agenda del día + Sin fecha */}
          <div className="xl:col-span-4 space-y-4">
            <div className="rounded-xl border border-zinc-200/80 bg-white p-4 shadow-2xs space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-400">
                    Agenda del día
                  </div>
                  <h3 className="text-sm font-semibold text-zinc-900">
                    {formatShortDate(diaSeleccionado)}
                    {diaSeleccionado === hoyIso ? " · Hoy" : ""}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => abrirNueva({ fecha_programada: diaSeleccionado })}
                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50 cursor-pointer"
                >
                  <CalendarPlus size={13} />
                  Agendar
                </button>
              </div>

              {agendaDia.length === 0 ? (
                <div className="rounded-lg border border-dashed border-zinc-200 py-8 text-center text-xs text-zinc-400">
                  Sin actividades programadas para este día.
                  <br />
                  Puedes arrastrar una tarjeta desde el listado inferior o agendar una nueva.
                </div>
              ) : (
                <div className="space-y-2">
                  {agendaDia.map((t) => {
                    const cat = getCategoriaMeta(t.categoria);
                    return (
                      <div
                        key={t.id}
                        onClick={() => abrirEditar(t)}
                        className="rounded-lg border border-zinc-200/80 p-2.5 hover:border-zinc-300 cursor-pointer space-y-1.5 transition-colors"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <button
                              type="button"
                              onClick={(e) => toggleCompletadaRapido(t, e)}
                              className={`h-4 w-4 shrink-0 rounded border flex items-center justify-center cursor-pointer ${
                                t.estado === "completada"
                                  ? "border-emerald-600 bg-emerald-600 text-white"
                                  : "border-zinc-300 text-transparent hover:border-zinc-500"
                              }`}
                            >
                              <Check size={11} />
                            </button>
                            <span
                              className={`text-xs font-medium truncate ${
                                t.estado === "completada"
                                  ? "line-through text-zinc-400"
                                  : "text-zinc-900"
                              }`}
                            >
                              {t.titulo}
                            </span>
                          </div>
                          {t.hora_inicio && (
                            <span className="font-mono text-[11px] text-zinc-500 shrink-0 tnum">
                              {t.hora_inicio.slice(0, 5)}
                              {t.hora_fin ? `–${t.hora_fin.slice(0, 5)}` : ""}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 pl-6">
                          <span className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${cat.chip}`}>
                            {cat.label}
                          </span>
                          {t.etiqueta_proyecto && (
                            <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] text-zinc-600">
                              {t.etiqueta_proyecto}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Backlog sin fecha para arrastrar al calendario */}
            <div className="rounded-xl border border-zinc-200/80 bg-white p-4 shadow-2xs space-y-2.5">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-semibold text-zinc-800">
                  Sin fecha programada ({tareasSinFecha.length})
                </h4>
                <span className="text-[11px] text-zinc-400">Arrastra a un día</span>
              </div>
              {tareasSinFecha.length === 0 ? (
                <div className="text-xs text-zinc-400 py-2">
                  Todas tus actividades activas tienen fecha asignada.
                </div>
              ) : (
                <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
                  {tareasSinFecha.map((t) => (
                    <div
                      key={t.id}
                      draggable
                      onDragStart={() => setDragTaskId(t.id)}
                      onClick={() => abrirEditar(t)}
                      className="flex items-center justify-between gap-2 rounded-lg border border-zinc-200/80 bg-zinc-50/60 px-2.5 py-1.5 text-xs hover:bg-zinc-100 cursor-pointer"
                    >
                      <span className="truncate text-zinc-800 font-medium">{t.titulo}</span>
                      <button
                        type="button"
                        title={`Asignar a ${formatShortDate(diaSeleccionado)}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          moverTarea(t.id, { fecha_programada: diaSeleccionado });
                        }}
                        className="shrink-0 text-[11px] font-medium text-blue-600 hover:text-blue-800 cursor-pointer"
                      >
                        + Hoy/Sel
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ====================================================================
          MODAL / EDITOR DE ACTIVIDAD
         ==================================================================== */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/40 p-4 backdrop-blur-[1px]">
          <div className="w-full max-w-lg rounded-2xl border border-zinc-200 bg-white shadow-xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-zinc-100 px-5 py-3.5">
              <h3 className="text-sm font-semibold text-zinc-900">
                {form.id ? "Editar actividad" : "Nueva actividad en Mesa de Trabajo"}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-md p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={guardarTarea} className="p-5 space-y-4 max-h-[80vh] overflow-y-auto">
              <div>
                <label className="block text-[11px] font-medium uppercase tracking-wider text-zinc-500 mb-1">
                  Título *
                </label>
                <input
                  required
                  type="text"
                  value={form.titulo}
                  onChange={(e) => setForm({ ...form, titulo: e.target.value })}
                  placeholder="Ej: Revisar nómina DS49 catástrofe y enviar minuta SERVIU"
                  className="w-full rounded-lg border border-zinc-200 px-3 py-2 text-xs text-zinc-900 focus:border-zinc-900 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11px] font-medium uppercase tracking-wider text-zinc-500 mb-1">
                    Estado
                  </label>
                  <select
                    value={form.estado}
                    onChange={(e) => setForm({ ...form, estado: e.target.value })}
                    className="w-full rounded-lg border border-zinc-200 px-2.5 py-2 text-xs text-zinc-800 focus:border-zinc-900 focus:outline-none"
                  >
                    {COLUMNAS.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-medium uppercase tracking-wider text-zinc-500 mb-1">
                    Prioridad
                  </label>
                  <select
                    value={form.prioridad}
                    onChange={(e) => setForm({ ...form, prioridad: e.target.value })}
                    className="w-full rounded-lg border border-zinc-200 px-2.5 py-2 text-xs text-zinc-800 focus:border-zinc-900 focus:outline-none"
                  >
                    {PRIORIDADES.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-medium uppercase tracking-wider text-zinc-500 mb-1">
                    Categoría
                  </label>
                  <select
                    value={form.categoria}
                    onChange={(e) => setForm({ ...form, categoria: e.target.value })}
                    className="w-full rounded-lg border border-zinc-200 px-2.5 py-2 text-xs text-zinc-800 focus:border-zinc-900 focus:outline-none"
                  >
                    {CATEGORIAS.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11px] font-medium uppercase tracking-wider text-zinc-500 mb-1">
                    Fecha
                  </label>
                  <input
                    type="date"
                    value={form.fecha_programada}
                    onChange={(e) => setForm({ ...form, fecha_programada: e.target.value })}
                    className="w-full rounded-lg border border-zinc-200 px-2.5 py-1.5 text-xs text-zinc-800 focus:border-zinc-900 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium uppercase tracking-wider text-zinc-500 mb-1">
                    Hora inicio
                  </label>
                  <input
                    type="time"
                    value={form.hora_inicio}
                    onChange={(e) => setForm({ ...form, hora_inicio: e.target.value })}
                    className="w-full rounded-lg border border-zinc-200 px-2.5 py-1.5 text-xs text-zinc-800 focus:border-zinc-900 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium uppercase tracking-wider text-zinc-500 mb-1">
                    Hora fin
                  </label>
                  <input
                    type="time"
                    value={form.hora_fin}
                    onChange={(e) => setForm({ ...form, hora_fin: e.target.value })}
                    className="w-full rounded-lg border border-zinc-200 px-2.5 py-1.5 text-xs text-zinc-800 focus:border-zinc-900 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-medium uppercase tracking-wider text-zinc-500 mb-1">
                  Proyecto / Comité asociado (opcional)
                </label>
                <input
                  type="text"
                  value={form.etiqueta_proyecto}
                  onChange={(e) => setForm({ ...form, etiqueta_proyecto: e.target.value })}
                  placeholder="Ej: La Hacienda, Ecobarrio Lautaro, Campos del Sur 2..."
                  className="w-full rounded-lg border border-zinc-200 px-3 py-1.5 text-xs text-zinc-800 focus:border-zinc-900 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium uppercase tracking-wider text-zinc-500 mb-1">
                  Notas / Detalle
                </label>
                <textarea
                  rows={3}
                  value={form.descripcion}
                  onChange={(e) => setForm({ ...form, descripcion: e.target.value })}
                  placeholder="Acuerdos, pendientes, personas a contactar..."
                  className="w-full rounded-lg border border-zinc-200 px-3 py-2 text-xs text-zinc-800 focus:border-zinc-900 focus:outline-none"
                />
              </div>

              {/* Checklist de subtareas */}
              <div className="space-y-2">
                <label className="block text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                  Subtareas ({form.checklist.filter((c) => c.hecho).length}/{form.checklist.length})
                </label>
                <div className="space-y-1.5">
                  {form.checklist.map((item, idx) => (
                    <div
                      key={idx}
                      className="flex items-center justify-between gap-2 rounded-lg border border-zinc-200/80 bg-zinc-50/70 px-2.5 py-1.5"
                    >
                      <label className="flex items-center gap-2 text-xs text-zinc-800 cursor-pointer flex-1">
                        <input
                          type="checkbox"
                          checked={!!item.hecho}
                          onChange={() => {
                            const next = form.checklist.map((c, i) =>
                              i === idx ? { ...c, hecho: !c.hecho } : c
                            );
                            setForm({ ...form, checklist: next });
                          }}
                          className="rounded border-zinc-300"
                        />
                        <span className={item.hecho ? "line-through text-zinc-400" : ""}>
                          {item.texto}
                        </span>
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          setForm({
                            ...form,
                            checklist: form.checklist.filter((_, i) => i !== idx),
                          })
                        }
                        className="text-zinc-400 hover:text-rose-600 cursor-pointer"
                      >
                        <X size={13} />
                      </button>
                    </div>
                  ))}
                </div>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={nuevoCheckTexto}
                    onChange={(e) => setNuevoCheckTexto(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        const txt = nuevoCheckTexto.trim();
                        if (!txt) return;
                        setForm({
                          ...form,
                          checklist: [...form.checklist, { texto: txt, hecho: false }],
                        });
                        setNuevoCheckTexto("");
                      }
                    }}
                    placeholder="Agregar subtarea y presionar Enter..."
                    className="flex-1 rounded-lg border border-zinc-200 px-2.5 py-1.5 text-xs text-zinc-800 focus:border-zinc-900 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const txt = nuevoCheckTexto.trim();
                      if (!txt) return;
                      setForm({
                        ...form,
                        checklist: [...form.checklist, { texto: txt, hecho: false }],
                      });
                      setNuevoCheckTexto("");
                    }}
                    className="rounded-lg border border-zinc-200 px-2.5 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 cursor-pointer"
                  >
                    +
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-zinc-100">
                {form.id ? (
                  <button
                    type="button"
                    onClick={() => eliminarTarea(form.id)}
                    className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50 cursor-pointer"
                  >
                    <Trash2 size={13} />
                    Eliminar
                  </button>
                ) : (
                  <span />
                )}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setModalOpen(false)}
                    className="rounded-lg border border-zinc-200 px-3.5 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={guardando}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-4 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-60 cursor-pointer"
                  >
                    {guardando && <Loader2 size={13} className="animate-spin" />}
                    {form.id ? "Guardar cambios" : "Crear actividad"}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
