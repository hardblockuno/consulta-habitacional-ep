import {
  Calendar,
  Check,
  Database,
  Download,
  FileText,
  FolderOpen,
  ListChecks,
  Loader2,
  Milestone,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";

import { api } from "../api/client.js";
import { useDebounce } from "../hooks/useDebounce.js";

function StatusDot({ color = "zinc" }) {
  const palette = {
    emerald: "bg-emerald-500",
    amber: "bg-amber-500",
    blue: "bg-blue-500",
    rose: "bg-rose-500",
    zinc: "bg-zinc-400",
  };
  return <span className={`inline-block h-1.5 w-1.5 shrink-0 rounded-full ${palette[color] || palette.zinc}`} />;
}

function diasDesde(fechaStr) {
  if (!fechaStr) return null;
  const inicio = new Date(`${fechaStr}T00:00:00`);
  if (Number.isNaN(inicio.getTime())) return null;
  const hoy = new Date();
  hoy.setHours(0, 0, 0, 0);
  const diff = Math.floor((hoy - inicio) / (1000 * 60 * 60 * 24));
  return diff;
}

export default function AdminProyectosEjecucion() {
  const [proyectos, setProyectos] = useState([]);
  const [proyectoId, setProyectoId] = useState("");
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState("base_datos");
  const [aviso, setAviso] = useState({ tipo: "", texto: "" });

  // Modal nuevo proyecto
  const [modalProyecto, setModalProyecto] = useState(false);
  const [formProyecto, setFormProyecto] = useState({
    nombre: "La Hacienda",
    codigo: "",
    fecha_inicio_obra: "",
    fecha_termino_estimada: "",
    avance_fisico_pct: "0",
    avance_financiero_pct: "0",
    estado: "en_ejecucion",
    descripcion: "",
  });
  const [guardandoProyecto, setGuardandoProyecto] = useState(false);

  // Datos de pestañas
  const [hitos, setHitos] = useState([]);
  const [documentos, setDocumentos] = useState([]);
  const [actividades, setActividades] = useState([]);
  const [pendientes, setPendientes] = useState([]);

  // Base de datos Excel
  const [archivoBase, setArchivoBase] = useState(null);
  const [subiendoBase, setSubiendoBase] = useState(false);
  const [busquedaBase, setBusquedaBase] = useState("");
  const busquedaBaseDebounced = useDebounce(busquedaBase, 200);

  // Formularios rápidos
  const [formHito, setFormHito] = useState({
    titulo: "",
    fecha: "",
    tipo: "hito",
    estado: "pendiente",
    descripcion: "",
  });
  const [guardandoHito, setGuardandoHito] = useState(false);

  const [formDoc, setFormDoc] = useState({
    titulo: "",
    categoria: "tecnico",
    jerarquia: "critico",
    fecha_documento: new Date().toISOString().slice(0, 10),
    observaciones: "",
  });
  const [archivoDoc, setArchivoDoc] = useState(null);
  const [filtroJerarquia, setFiltroJerarquia] = useState("todas");
  const [subiendoDoc, setSubiendoDoc] = useState(false);

  const [formAct, setFormAct] = useState({
    titulo: "",
    fecha_inicio: new Date().toISOString().slice(0, 10),
    hora: "",
    tipo: "visita_obra",
    estado: "programada",
    responsable: "",
    notas: "",
  });
  const [guardandoAct, setGuardandoAct] = useState(false);

  const [formPend, setFormPend] = useState({
    titulo: "",
    prioridad: "alta",
    fecha_limite: "",
    responsable: "",
    detalle: "",
  });
  const [filtroPendiente, setFiltroPendiente] = useState("activos");
  const [guardandoPend, setGuardandoPend] = useState(false);

  const proyectoActivo = useMemo(
    () => proyectos.find((p) => String(p.id) === String(proyectoId)) || null,
    [proyectos, proyectoId]
  );

  const cargarProyectos = useCallback(async (selectId = null) => {
    setLoading(true);
    try {
      const res = await api.get("/admin/proyectos-ejecucion/proyectos/");
      const lista = Array.isArray(res.data) ? res.data : res.data?.results || [];
      setProyectos(lista);
      if (selectId) {
        setProyectoId(String(selectId));
      } else if (lista.length > 0) {
        const laHacienda = lista.find((p) => p.nombre.toLowerCase().includes("hacienda"));
        setProyectoId(String((laHacienda || lista[0]).id));
      } else {
        setProyectoId("");
      }
    } catch (err) {
      setAviso({
        tipo: "error",
        texto: err.userFriendlyMessage || "No se pudieron cargar los proyectos en ejecución.",
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    cargarProyectos();
  }, [cargarProyectos]);

  const cargarDetalleProyecto = useCallback(async (id) => {
    if (!id) return;
    try {
      const [resH, resD, resA, resP] = await Promise.all([
        api.get("/admin/proyectos-ejecucion/hitos/", { params: { proyecto: id } }),
        api.get("/admin/proyectos-ejecucion/documentos/", { params: { proyecto: id } }),
        api.get("/admin/proyectos-ejecucion/actividades/", { params: { proyecto: id } }),
        api.get("/admin/proyectos-ejecucion/pendientes/", { params: { proyecto: id } }),
      ]);
      setHitos(Array.isArray(resH.data) ? resH.data : resH.data?.results || []);
      setDocumentos(Array.isArray(resD.data) ? resD.data : resD.data?.results || []);
      setActividades(Array.isArray(resA.data) ? resA.data : resA.data?.results || []);
      setPendientes(Array.isArray(resP.data) ? resP.data : resP.data?.results || []);
    } catch {
      // Silencioso en recarga secundaria
    }
  }, []);

  useEffect(() => {
    if (proyectoId) {
      cargarDetalleProyecto(proyectoId);
    }
  }, [proyectoId, cargarDetalleProyecto]);

  async function handleCrearProyecto(e) {
    e.preventDefault();
    if (!formProyecto.nombre.trim()) return;
    setGuardandoProyecto(true);
    setAviso({ tipo: "", texto: "" });
    try {
      const payload = {
        ...formProyecto,
        fecha_inicio_obra: formProyecto.fecha_inicio_obra || null,
        fecha_termino_estimada: formProyecto.fecha_termino_estimada || null,
      };
      const res = await api.post("/admin/proyectos-ejecucion/proyectos/", payload);
      setModalProyecto(false);
      await cargarProyectos(res.data.id);
      setAviso({ tipo: "ok", texto: `Proyecto "${res.data.nombre}" creado.` });
    } catch (err) {
      setAviso({
        tipo: "error",
        texto: err.response?.data?.detail || "No se pudo crear el proyecto.",
      });
    } finally {
      setGuardandoProyecto(false);
    }
  }

  async function handleActualizarCabecera(campos) {
    if (!proyectoActivo) return;
    try {
      const res = await api.patch(`/admin/proyectos-ejecucion/proyectos/${proyectoActivo.id}/`, campos);
      setProyectos((prev) => prev.map((p) => (p.id === proyectoActivo.id ? res.data : p)));
      setAviso({ tipo: "ok", texto: "Datos de obra actualizados." });
    } catch {
      setAviso({ tipo: "error", texto: "No se pudo actualizar el proyecto." });
    }
  }

  async function handleSubirBaseDatos(e) {
    e.preventDefault();
    if (!proyectoActivo || !archivoBase) return;
    setSubiendoBase(true);
    setAviso({ tipo: "", texto: "" });
    try {
      const fd = new FormData();
      fd.append("archivo", archivoBase);
      const res = await api.post(
        `/admin/proyectos-ejecucion/proyectos/${proyectoActivo.id}/subir-base-datos/`,
        fd
      );
      setProyectos((prev) => prev.map((p) => (p.id === proyectoActivo.id ? res.data : p)));
      setArchivoBase(null);
      setAviso({
        tipo: "ok",
        texto: `Base de datos actualizada: ${res.data.datos_base?.total_filas ?? 0} registros procesados.`,
      });
    } catch (err) {
      setAviso({
        tipo: "error",
        texto: err.response?.data?.detail || "Error al procesar la planilla.",
      });
    } finally {
      setSubiendoBase(false);
    }
  }

  async function handleCrearHito(e) {
    e.preventDefault();
    if (!proyectoActivo || !formHito.titulo.trim() || !formHito.fecha) return;
    setGuardandoHito(true);
    try {
      const res = await api.post("/admin/proyectos-ejecucion/hitos/", {
        ...formHito,
        proyecto: proyectoActivo.id,
      });
      setHitos((prev) => [...prev, res.data].sort((a, b) => a.fecha.localeCompare(b.fecha)));
      setFormHito({ titulo: "", fecha: "", tipo: "hito", estado: "pendiente", descripcion: "" });
    } catch {
      setAviso({ tipo: "error", texto: "No se pudo registrar el hito." });
    } finally {
      setGuardandoHito(false);
    }
  }

  async function handleCambiarEstadoHito(hito, nuevoEstado) {
    try {
      const res = await api.patch(`/admin/proyectos-ejecucion/hitos/${hito.id}/`, {
        estado: nuevoEstado,
      });
      setHitos((prev) => prev.map((h) => (h.id === hito.id ? res.data : h)));
    } catch {
      setAviso({ tipo: "error", texto: "No se pudo actualizar el hito." });
    }
  }

  async function handleEliminarHito(id) {
    try {
      await api.delete(`/admin/proyectos-ejecucion/hitos/${id}/`);
      setHitos((prev) => prev.filter((h) => h.id !== id));
    } catch {
      setAviso({ tipo: "error", texto: "No se pudo eliminar el hito." });
    }
  }

  async function handleSubirDocumento(e) {
    e.preventDefault();
    if (!proyectoActivo || !formDoc.titulo.trim() || !formDoc.fecha_documento) return;
    setSubiendoDoc(true);
    try {
      const fd = new FormData();
      fd.append("proyecto", proyectoActivo.id);
      fd.append("titulo", formDoc.titulo.trim());
      fd.append("categoria", formDoc.categoria);
      fd.append("jerarquia", formDoc.jerarquia);
      fd.append("fecha_documento", formDoc.fecha_documento);
      fd.append("observaciones", formDoc.observaciones);
      if (archivoDoc) fd.append("archivo", archivoDoc);

      const res = await api.post("/admin/proyectos-ejecucion/documentos/", fd);
      setDocumentos((prev) => [res.data, ...prev]);
      setFormDoc({
        titulo: "",
        categoria: "tecnico",
        jerarquia: "critico",
        fecha_documento: new Date().toISOString().slice(0, 10),
        observaciones: "",
      });
      setArchivoDoc(null);
    } catch {
      setAviso({ tipo: "error", texto: "No se pudo guardar el documento." });
    } finally {
      setSubiendoDoc(false);
    }
  }

  async function handleEliminarDocumento(id) {
    try {
      await api.delete(`/admin/proyectos-ejecucion/documentos/${id}/`);
      setDocumentos((prev) => prev.filter((d) => d.id !== id));
    } catch {
      setAviso({ tipo: "error", texto: "No se pudo eliminar el documento." });
    }
  }

  async function handleCrearActividad(e) {
    e.preventDefault();
    if (!proyectoActivo || !formAct.titulo.trim() || !formAct.fecha_inicio) return;
    setGuardandoAct(true);
    try {
      const res = await api.post("/admin/proyectos-ejecucion/actividades/", {
        ...formAct,
        proyecto: proyectoActivo.id,
      });
      setActividades((prev) =>
        [...prev, res.data].sort((a, b) => a.fecha_inicio.localeCompare(b.fecha_inicio))
      );
      setFormAct({
        titulo: "",
        fecha_inicio: new Date().toISOString().slice(0, 10),
        hora: "",
        tipo: "visita_obra",
        estado: "programada",
        responsable: "",
        notas: "",
      });
    } catch {
      setAviso({ tipo: "error", texto: "No se pudo programar la actividad." });
    } finally {
      setGuardandoAct(false);
    }
  }

  async function handleCambiarEstadoActividad(act, nuevoEstado) {
    try {
      const res = await api.patch(`/admin/proyectos-ejecucion/actividades/${act.id}/`, {
        estado: nuevoEstado,
      });
      setActividades((prev) => prev.map((a) => (a.id === act.id ? res.data : a)));
    } catch {
      setAviso({ tipo: "error", texto: "No se pudo actualizar la actividad." });
    }
  }

  async function handleEliminarActividad(id) {
    try {
      await api.delete(`/admin/proyectos-ejecucion/actividades/${id}/`);
      setActividades((prev) => prev.filter((a) => a.id !== id));
    } catch {
      setAviso({ tipo: "error", texto: "No se pudo eliminar la actividad." });
    }
  }

  async function handleCrearPendiente(e) {
    e.preventDefault();
    if (!proyectoActivo || !formPend.titulo.trim()) return;
    setGuardandoPend(true);
    try {
      const res = await api.post("/admin/proyectos-ejecucion/pendientes/", {
        ...formPend,
        fecha_limite: formPend.fecha_limite || null,
        proyecto: proyectoActivo.id,
      });
      setPendientes((prev) => [res.data, ...prev]);
      setFormPend({ titulo: "", prioridad: "alta", fecha_limite: "", responsable: "", detalle: "" });
    } catch {
      setAviso({ tipo: "error", texto: "No se pudo crear el pendiente." });
    } finally {
      setGuardandoPend(false);
    }
  }

  async function handleCambiarEstadoPendiente(item, nuevoEstado) {
    try {
      const res = await api.patch(`/admin/proyectos-ejecucion/pendientes/${item.id}/`, {
        estado: nuevoEstado,
      });
      setPendientes((prev) => prev.map((p) => (p.id === item.id ? res.data : p)));
    } catch {
      setAviso({ tipo: "error", texto: "No se pudo actualizar el pendiente." });
    }
  }

  async function handleEliminarPendiente(id) {
    try {
      await api.delete(`/admin/proyectos-ejecucion/pendientes/${id}/`);
      setPendientes((prev) => prev.filter((p) => p.id !== id));
    } catch {
      setAviso({ tipo: "error", texto: "No se pudo eliminar el pendiente." });
    }
  }

  const datosBase = proyectoActivo?.datos_base || {};
  const columnasBase = datosBase.columnas || [];
  const filasBase = useMemo(() => {
    const raw = datosBase.filas || [];
    const q = busquedaBaseDebounced.trim().toLowerCase();
    if (!q) return raw;
    return raw.filter((row) =>
      Object.values(row).some((v) => String(v || "").toLowerCase().includes(q))
    );
  }, [datosBase.filas, busquedaBaseDebounced]);

  const docsFiltrados = useMemo(() => {
    if (filtroJerarquia === "todas") return documentos;
    return documentos.filter((d) => d.jerarquia === filtroJerarquia);
  }, [documentos, filtroJerarquia]);

  const pendientesActivosCount = useMemo(
    () => pendientes.filter((p) => p.estado !== "resuelto").length,
    [pendientes]
  );

  const pendientesFiltrados = useMemo(() => {
    if (filtroPendiente === "activos") return pendientes.filter((p) => p.estado !== "resuelto");
    if (filtroPendiente === "resueltos") return pendientes.filter((p) => p.estado === "resuelto");
    return pendientes;
  }, [pendientes, filtroPendiente]);

  const diasTranscurridos = diasDesde(proyectoActivo?.fecha_inicio_obra);

  return (
    <div className="space-y-5">
      {/* Encabezado */}
      <div className="flex flex-col gap-3 border-b border-zinc-200/80 pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="text-[11px] font-medium tracking-wider uppercase text-zinc-500">
            SIGEP · Administración
          </div>
          <h1 className="mt-1 text-xl font-semibold tracking-tight text-zinc-900">
            Proyectos en Ejecución
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {proyectos.length > 0 && (
            <select
              value={proyectoId}
              onChange={(e) => setProyectoId(e.target.value)}
              className="bg-white border border-zinc-200 rounded-md px-3 py-1.5 text-[13px] font-medium text-zinc-900 focus:outline-none focus:ring-1 focus:ring-zinc-900"
            >
              {proyectos.map((p) => (
                <option key={p.id} value={String(p.id)}>
                  {p.nombre} ({p.estado_display})
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={() => {
              setFormProyecto({
                nombre: proyectos.some((p) => p.nombre.toLowerCase().includes("hacienda"))
                  ? ""
                  : "La Hacienda",
                codigo: "",
                fecha_inicio_obra: "",
                fecha_termino_estimada: "",
                avance_fisico_pct: "0",
                avance_financiero_pct: "0",
                estado: "en_ejecucion",
                descripcion: "",
              });
              setModalProyecto(true);
            }}
            className="inline-flex items-center gap-1.5 bg-zinc-900 text-white hover:bg-zinc-800 text-[13px] font-medium rounded-md px-3.5 py-1.5 shadow-2xs transition-colors cursor-pointer"
          >
            <Plus size={14} />
            Nuevo proyecto
          </button>
        </div>
      </div>

      {aviso.texto && (
        <div
          className={`flex items-center justify-between rounded-md border px-3.5 py-2 text-[13px] ${
            aviso.tipo === "error"
              ? "border-rose-200 bg-rose-50/60 text-rose-800"
              : "border-emerald-200 bg-emerald-50/60 text-emerald-900"
          }`}
        >
          <span>{aviso.texto}</span>
          <button type="button" onClick={() => setAviso({ tipo: "", texto: "" })} className="cursor-pointer">
            <X size={14} />
          </button>
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center rounded-lg border border-zinc-200 bg-white py-16 text-xs text-zinc-500">
          <Loader2 size={16} className="mr-2 animate-spin" />
          Cargando proyectos...
        </div>
      ) : !proyectoActivo ? (
        <div className="rounded-lg border border-zinc-200 bg-white p-8 text-center space-y-3">
          <div className="text-sm font-medium text-zinc-900">
            No hay proyectos en ejecución registrados
          </div>
          <p className="text-xs text-zinc-500">
            Crea el proyecto del comité La Hacienda para comenzar a cargar su base de datos, hitos, documentos y calendario.
          </p>
          <button
            type="button"
            onClick={() => setModalProyecto(true)}
            className="inline-flex items-center gap-1.5 bg-zinc-900 text-white hover:bg-zinc-800 text-[13px] font-medium rounded-md px-4 py-1.5 cursor-pointer"
          >
            <Plus size={14} />
            Crear proyecto La Hacienda
          </button>
        </div>
      ) : (
        <>
          {/* Resumen ejecutivo del proyecto */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-lg border border-zinc-200/80 bg-white p-3.5 shadow-2xs">
              <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                Inicio de obra
              </div>
              <div className="mt-1 flex items-center justify-between gap-2">
                <input
                  type="date"
                  value={proyectoActivo.fecha_inicio_obra || ""}
                  onChange={(e) =>
                    handleActualizarCabecera({ fecha_inicio_obra: e.target.value || null })
                  }
                  className="bg-transparent font-mono text-xs font-medium text-zinc-900 focus:outline-none"
                />
                {diasTranscurridos !== null && (
                  <span className="font-mono text-[11px] text-zinc-500 tnum">
                    {diasTranscurridos >= 0 ? `${diasTranscurridos} días` : `En ${Math.abs(diasTranscurridos)}d`}
                  </span>
                )}
              </div>
            </div>

            <div className="rounded-lg border border-zinc-200/80 bg-white p-3.5 shadow-2xs">
              <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                Avance físico / financiero
              </div>
              <div className="mt-1 flex items-center gap-3 font-mono text-sm font-semibold text-zinc-900 tnum">
                <span>{proyectoActivo.avance_fisico_pct}%</span>
                <span className="text-zinc-300">/</span>
                <span>{proyectoActivo.avance_financiero_pct}%</span>
              </div>
            </div>

            <div className="rounded-lg border border-zinc-200/80 bg-white p-3.5 shadow-2xs">
              <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                Registros en base
              </div>
              <div className="mt-1 font-mono text-sm font-semibold text-zinc-900 tnum">
                {datosBase.total_filas ?? 0}
              </div>
            </div>

            <div className="rounded-lg border border-zinc-200/80 bg-white p-3.5 shadow-2xs">
              <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                Hitos · Docs · Pendientes
              </div>
              <div className="mt-1 font-mono text-sm font-semibold text-zinc-900 tnum">
                {hitos.length} · {documentos.length} · {pendientesActivosCount}
              </div>
            </div>
          </div>

          {/* Navegación por pestañas */}
          <div className="inline-flex flex-wrap bg-zinc-100 p-0.5 rounded-lg border border-zinc-200/70">
            {[
              { id: "base_datos", label: "Base de Datos y Métricas", icon: Database },
              { id: "pendientes", label: `Pendientes (${pendientesActivosCount})`, icon: ListChecks },
              { id: "hitos", label: "Hitos y Nodos", icon: Milestone },
              { id: "documentos", label: "Documentación", icon: FolderOpen },
              { id: "calendario", label: "Calendario de Actividades", icon: Calendar },
            ].map((t) => {
              const Icon = t.icon;
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                    active ? "bg-white text-zinc-900 shadow-2xs" : "text-zinc-600 hover:text-zinc-900"
                  }`}
                >
                  <Icon size={13} />
                  {t.label}
                </button>
              );
            })}
          </div>

          {/* PESTAÑA 1: BASE DE DATOS Y MÉTRICAS */}
          {tab === "base_datos" && (
            <div className="space-y-4">
              <form
                onSubmit={handleSubirBaseDatos}
                className="flex flex-col gap-2.5 rounded-lg border border-zinc-200/80 bg-white p-4 shadow-2xs sm:flex-row sm:items-center"
              >
                <input
                  type="file"
                  accept=".xlsx,.xlsm,.csv,.txt"
                  onChange={(e) => setArchivoBase(e.target.files?.[0] || null)}
                  className="block w-full text-[13px] text-zinc-700 file:mr-3 file:rounded-md file:border file:border-zinc-200 file:bg-zinc-50 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-zinc-800 hover:file:bg-zinc-100 file:cursor-pointer"
                />
                <button
                  type="submit"
                  disabled={!archivoBase || subiendoBase}
                  className="inline-flex shrink-0 items-center justify-center gap-1.5 bg-zinc-900 text-white hover:bg-zinc-800 text-[13px] font-medium rounded-md px-3.5 py-1.5 shadow-2xs transition-colors cursor-pointer disabled:opacity-40"
                >
                  {subiendoBase ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
                  Actualizar base de datos
                </button>
              </form>

              {(datosBase.metricas_numericas?.length > 0 || datosBase.distribuciones?.length > 0) && (
                <div className="grid gap-3 md:grid-cols-2">
                  {datosBase.metricas_numericas?.map((m) => (
                    <div key={m.columna} className="rounded-lg border border-zinc-200/80 bg-white p-3.5 shadow-2xs">
                      <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                        {m.columna}
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-baseline gap-4 font-mono text-xs text-zinc-700 tnum">
                        <span>Suma: <strong className="text-zinc-900">{m.suma}</strong></span>
                        <span>Promedio: <strong className="text-zinc-900">{m.promedio}</strong></span>
                        <span>Rango: {m.min} – {m.max}</span>
                      </div>
                    </div>
                  ))}
                  {datosBase.distribuciones?.map((d) => (
                    <div key={d.columna} className="rounded-lg border border-zinc-200/80 bg-white p-3.5 shadow-2xs">
                      <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                        Distribución · {d.columna}
                      </div>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {d.valores.map((v) => (
                          <span
                            key={v.etiqueta}
                            className="inline-flex items-center gap-1.5 rounded border border-zinc-200 bg-zinc-50 px-2 py-0.5 text-xs text-zinc-700"
                          >
                            <span>{v.etiqueta}</span>
                            <strong className="font-mono text-zinc-900 tnum">{v.total}</strong>
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {datosBase.alertas_observaciones?.length > 0 && (
                <div className="grid gap-3 md:grid-cols-2">
                  {datosBase.alertas_observaciones.map((alerta) => (
                    <div key={alerta.columna} className="rounded-lg border border-amber-200/80 bg-amber-50/30 p-3.5 shadow-2xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-amber-800">
                          <StatusDot color="amber" />
                          {alerta.columna}
                        </span>
                        <span className="font-mono text-xs font-semibold text-amber-900 tnum">
                          {alerta.total_casos} casos
                        </span>
                      </div>
                      <ul className="mt-2 space-y-1 text-xs text-zinc-700">
                        {alerta.detalle.map((d, i) => (
                          <li key={i} className="flex items-start justify-between gap-2">
                            <span className="truncate" title={d.texto}>{d.texto}</span>
                            <span className="shrink-0 font-mono font-medium text-zinc-900 tnum">{d.total}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              )}

              {columnasBase.length > 0 && (
                <div className="rounded-lg border border-zinc-200/80 bg-white shadow-2xs overflow-hidden">
                  <div className="flex flex-col gap-2 border-b border-zinc-200/80 p-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="text-xs text-zinc-500">
                      Archivo: <strong className="text-zinc-800">{datosBase.nombre_archivo}</strong> ·{" "}
                      {datosBase.total_filas} filas
                    </div>
                    <div className="relative w-full sm:w-64">
                      <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-400" />
                      <input
                        type="search"
                        value={busquedaBase}
                        onChange={(e) => setBusquedaBase(e.target.value)}
                        placeholder="Buscar en la planilla..."
                        className="w-full bg-white border border-zinc-200 rounded-md pl-8 pr-3 py-1 text-xs text-zinc-900"
                      />
                    </div>
                  </div>
                  <div className="max-h-[420px] overflow-auto">
                    <table className="w-full border-separate border-spacing-0 text-left">
                      <thead className="sticky top-0 bg-zinc-50">
                        <tr>
                          {columnasBase.map((c) => (
                            <th
                              key={c}
                              className="border-b border-zinc-200 px-3 py-2 text-[11px] font-medium uppercase tracking-wider text-zinc-500 whitespace-nowrap"
                            >
                              {c}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-100">
                        {filasBase.map((row, idx) => (
                          <tr key={idx} className="hover:bg-zinc-50/70">
                            {columnasBase.map((c) => (
                              <td key={c} className="border-b border-zinc-100 px-3 py-1.5 text-xs text-zinc-700 whitespace-nowrap">
                                {row[c] || "—"}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* PESTAÑA 2: PENDIENTES */}
          {tab === "pendientes" && (
            <div className="space-y-4">
              <form
                onSubmit={handleCrearPendiente}
                className="grid gap-2.5 rounded-lg border border-zinc-200/80 bg-white p-4 shadow-2xs sm:grid-cols-6"
              >
                <input
                  type="text"
                  required
                  placeholder="Tarea o pendiente del proyecto"
                  value={formPend.titulo}
                  onChange={(e) => setFormPend((f) => ({ ...f, titulo: e.target.value }))}
                  className="sm:col-span-2 bg-white border border-zinc-200 rounded-md px-3 py-1.5 text-[13px]"
                />
                <select
                  value={formPend.prioridad}
                  onChange={(e) => setFormPend((f) => ({ ...f, prioridad: e.target.value }))}
                  className="bg-white border border-zinc-200 rounded-md px-3 py-1.5 text-[13px]"
                >
                  <option value="critica">Prioridad Crítica</option>
                  <option value="alta">Prioridad Alta</option>
                  <option value="media">Prioridad Media</option>
                  <option value="baja">Prioridad Baja</option>
                </select>
                <input
                  type="date"
                  value={formPend.fecha_limite}
                  onChange={(e) => setFormPend((f) => ({ ...f, fecha_limite: e.target.value }))}
                  className="bg-white border border-zinc-200 rounded-md px-3 py-1.5 text-[13px]"
                />
                <input
                  type="text"
                  placeholder="Responsable (opcional)"
                  value={formPend.responsable}
                  onChange={(e) => setFormPend((f) => ({ ...f, responsable: e.target.value }))}
                  className="bg-white border border-zinc-200 rounded-md px-3 py-1.5 text-[13px]"
                />
                <button
                  type="submit"
                  disabled={guardandoPend}
                  className="inline-flex items-center justify-center gap-1.5 bg-zinc-900 text-white hover:bg-zinc-800 text-[13px] font-medium rounded-md px-3 py-1.5 cursor-pointer"
                >
                  <Plus size={14} />
                  Agregar
                </button>
              </form>

              <div className="flex flex-wrap items-center gap-2">
                {[
                  ["activos", `Activos (${pendientesActivosCount})`],
                  ["resueltos", `Resueltos (${pendientes.length - pendientesActivosCount})`],
                  ["todos", `Todos (${pendientes.length})`],
                ].map(([val, lbl]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setFiltroPendiente(val)}
                    className={`rounded-md border px-2.5 py-1 text-xs font-medium cursor-pointer ${
                      filtroPendiente === val
                        ? "border-zinc-900 bg-zinc-900 text-white"
                        : "border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50"
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>

              <div className="divide-y divide-zinc-100 rounded-lg border border-zinc-200/80 bg-white shadow-2xs">
                {pendientesFiltrados.length === 0 ? (
                  <div className="p-8 text-center text-xs text-zinc-500">
                    No hay pendientes registrados en esta vista.
                  </div>
                ) : (
                  pendientesFiltrados.map((p) => (
                    <div
                      key={p.id}
                      className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <StatusDot
                            color={
                              p.estado === "resuelto"
                                ? "emerald"
                                : p.prioridad === "critica"
                                  ? "rose"
                                  : p.estado === "en_gestion"
                                    ? "blue"
                                    : "amber"
                            }
                          />
                          <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                            {p.prioridad_display}
                          </span>
                          {p.fecha_limite && (
                            <span className="font-mono text-xs text-zinc-500">
                              · Límite {p.fecha_limite}
                            </span>
                          )}
                          {p.responsable && (
                            <span className="text-xs text-zinc-500">· {p.responsable}</span>
                          )}
                        </div>
                        <div
                          className={`text-[13px] font-medium ${
                            p.estado === "resuelto" ? "line-through text-zinc-400" : "text-zinc-900"
                          }`}
                        >
                          {p.titulo}
                        </div>
                        {p.detalle && <div className="text-xs text-zinc-500">{p.detalle}</div>}
                      </div>

                      <div className="flex items-center gap-2">
                        <select
                          value={p.estado}
                          onChange={(e) => handleCambiarEstadoPendiente(p, e.target.value)}
                          className="bg-white border border-zinc-200 rounded-md px-2.5 py-1 text-xs text-zinc-700"
                        >
                          <option value="pendiente">Pendiente</option>
                          <option value="en_gestion">En gestión</option>
                          <option value="resuelto">Resuelto</option>
                        </select>
                        <button
                          type="button"
                          onClick={() => handleEliminarPendiente(p.id)}
                          className="text-zinc-400 hover:text-rose-600 cursor-pointer"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* PESTAÑA 3: HITOS Y NODOS */}
          {tab === "hitos" && (
            <div className="space-y-4">
              <form
                onSubmit={handleCrearHito}
                className="grid gap-2.5 rounded-lg border border-zinc-200/80 bg-white p-4 shadow-2xs sm:grid-cols-6"
              >
                <input
                  type="text"
                  required
                  placeholder="Título del hito o nodo crítico"
                  value={formHito.titulo}
                  onChange={(e) => setFormHito((f) => ({ ...f, titulo: e.target.value }))}
                  className="sm:col-span-2 bg-white border border-zinc-200 rounded-md px-3 py-1.5 text-[13px]"
                />
                <input
                  type="date"
                  required
                  value={formHito.fecha}
                  onChange={(e) => setFormHito((f) => ({ ...f, fecha: e.target.value }))}
                  className="bg-white border border-zinc-200 rounded-md px-3 py-1.5 text-[13px]"
                />
                <select
                  value={formHito.tipo}
                  onChange={(e) => setFormHito((f) => ({ ...f, tipo: e.target.value }))}
                  className="bg-white border border-zinc-200 rounded-md px-3 py-1.5 text-[13px]"
                >
                  <option value="hito">Hito de obra</option>
                  <option value="nodo_critico">Nodo crítico</option>
                  <option value="observacion">Observación técnica</option>
                  <option value="recepcion">Recepción / Entrega</option>
                </select>
                <input
                  type="text"
                  placeholder="Detalle breve (opcional)"
                  value={formHito.descripcion}
                  onChange={(e) => setFormHito((f) => ({ ...f, descripcion: e.target.value }))}
                  className="bg-white border border-zinc-200 rounded-md px-3 py-1.5 text-[13px]"
                />
                <button
                  type="submit"
                  disabled={guardandoHito}
                  className="inline-flex items-center justify-center gap-1.5 bg-zinc-900 text-white hover:bg-zinc-800 text-[13px] font-medium rounded-md px-3 py-1.5 cursor-pointer"
                >
                  <Plus size={14} />
                  Agregar
                </button>
              </form>

              <div className="divide-y divide-zinc-100 rounded-lg border border-zinc-200/80 bg-white shadow-2xs">
                {hitos.length === 0 ? (
                  <div className="p-8 text-center text-xs text-zinc-500">
                    Sin hitos registrados para este proyecto.
                  </div>
                ) : (
                  hitos.map((h) => (
                    <div key={h.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2">
                          <StatusDot
                            color={
                              h.estado === "completado"
                                ? "emerald"
                                : h.estado === "retrasado"
                                  ? "rose"
                                  : h.estado === "en_curso"
                                    ? "blue"
                                    : "amber"
                            }
                          />
                          <span className="font-mono text-xs text-zinc-500">{h.fecha}</span>
                          <span className="text-[11px] uppercase tracking-wider text-zinc-400">
                            · {h.tipo_display}
                          </span>
                        </div>
                        <div className="text-[13px] font-medium text-zinc-900">{h.titulo}</div>
                        {h.descripcion && <div className="text-xs text-zinc-500">{h.descripcion}</div>}
                      </div>

                      <div className="flex items-center gap-2">
                        <select
                          value={h.estado}
                          onChange={(e) => handleCambiarEstadoHito(h, e.target.value)}
                          className="bg-white border border-zinc-200 rounded-md px-2.5 py-1 text-xs text-zinc-700"
                        >
                          <option value="pendiente">Pendiente</option>
                          <option value="en_curso">En curso</option>
                          <option value="completado">Completado</option>
                          <option value="retrasado">Retrasado</option>
                        </select>
                        <button
                          type="button"
                          onClick={() => handleEliminarHito(h.id)}
                          className="text-zinc-400 hover:text-rose-600 cursor-pointer"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* PESTAÑA 3: DOCUMENTACIÓN JERARQUIZADA */}
          {tab === "documentos" && (
            <div className="space-y-4">
              <form
                onSubmit={handleSubirDocumento}
                className="grid gap-2.5 rounded-lg border border-zinc-200/80 bg-white p-4 shadow-2xs sm:grid-cols-6"
              >
                <input
                  type="text"
                  required
                  placeholder="Nombre del documento"
                  value={formDoc.titulo}
                  onChange={(e) => setFormDoc((f) => ({ ...f, titulo: e.target.value }))}
                  className="sm:col-span-2 bg-white border border-zinc-200 rounded-md px-3 py-1.5 text-[13px]"
                />
                <select
                  value={formDoc.jerarquia}
                  onChange={(e) => setFormDoc((f) => ({ ...f, jerarquia: e.target.value }))}
                  className="bg-white border border-zinc-200 rounded-md px-3 py-1.5 text-[13px]"
                >
                  <option value="critico">1 · Crítico</option>
                  <option value="alto">2 · Alto</option>
                  <option value="medio">3 · Medio</option>
                  <option value="respaldo">4 · Respaldo</option>
                </select>
                <select
                  value={formDoc.categoria}
                  onChange={(e) => setFormDoc((f) => ({ ...f, categoria: e.target.value }))}
                  className="bg-white border border-zinc-200 rounded-md px-3 py-1.5 text-[13px]"
                >
                  <option value="tecnico">Técnico</option>
                  <option value="obra">Libro / Actas de Obra</option>
                  <option value="administrativo">Administrativo</option>
                  <option value="legal">Legal / Normativo</option>
                  <option value="financiero">Financiero</option>
                </select>
                <input
                  type="date"
                  required
                  value={formDoc.fecha_documento}
                  onChange={(e) => setFormDoc((f) => ({ ...f, fecha_documento: e.target.value }))}
                  className="bg-white border border-zinc-200 rounded-md px-3 py-1.5 text-[13px]"
                />
                <button
                  type="submit"
                  disabled={subiendoDoc}
                  className="inline-flex items-center justify-center gap-1.5 bg-zinc-900 text-white hover:bg-zinc-800 text-[13px] font-medium rounded-md px-3 py-1.5 cursor-pointer"
                >
                  {subiendoDoc ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
                  Guardar
                </button>
                <div className="sm:col-span-6">
                  <input
                    type="file"
                    onChange={(e) => setArchivoDoc(e.target.files?.[0] || null)}
                    className="block w-full text-xs text-zinc-600 file:mr-3 file:rounded-md file:border file:border-zinc-200 file:bg-zinc-50 file:px-3 file:py-1 file:text-xs file:font-medium"
                  />
                </div>
              </form>

              <div className="flex flex-wrap items-center gap-2">
                {[
                  ["todas", "Todas las jerarquías"],
                  ["critico", "1 · Crítico"],
                  ["alto", "2 · Alto"],
                  ["medio", "3 · Medio"],
                  ["respaldo", "4 · Respaldo"],
                ].map(([val, lbl]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setFiltroJerarquia(val)}
                    className={`rounded-md border px-2.5 py-1 text-xs font-medium cursor-pointer ${
                      filtroJerarquia === val
                        ? "border-zinc-900 bg-zinc-900 text-white"
                        : "border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50"
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>

              <div className="divide-y divide-zinc-100 rounded-lg border border-zinc-200/80 bg-white shadow-2xs">
                {docsFiltrados.length === 0 ? (
                  <div className="p-8 text-center text-xs text-zinc-500">
                    No hay documentos registrados en esta categoría.
                  </div>
                ) : (
                  docsFiltrados.map((d) => (
                    <div key={d.id} className="flex items-center justify-between gap-3 px-4 py-3">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2">
                          <FileText size={13} className="text-zinc-400" />
                          <span className="font-mono text-xs text-zinc-500">{d.fecha_documento}</span>
                          <span className="rounded border border-zinc-200 bg-zinc-50 px-1.5 py-0.5 text-[10px] font-medium text-zinc-700">
                            {d.jerarquia_display}
                          </span>
                          <span className="text-[11px] text-zinc-400">{d.categoria_display}</span>
                        </div>
                        <div className="text-[13px] font-medium text-zinc-900">{d.titulo}</div>
                      </div>
                      <div className="flex items-center gap-2">
                        {d.archivo_url && (
                          <a
                            href={d.archivo_url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
                          >
                            <Download size={12} />
                            Abrir
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => handleEliminarDocumento(d.id)}
                          className="text-zinc-400 hover:text-rose-600 cursor-pointer"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* PESTAÑA 4: CALENDARIO DE ACTIVIDADES */}
          {tab === "calendario" && (
            <div className="space-y-4">
              <form
                onSubmit={handleCrearActividad}
                className="grid gap-2.5 rounded-lg border border-zinc-200/80 bg-white p-4 shadow-2xs sm:grid-cols-6"
              >
                <input
                  type="text"
                  required
                  placeholder="Actividad de ejecución"
                  value={formAct.titulo}
                  onChange={(e) => setFormAct((f) => ({ ...f, titulo: e.target.value }))}
                  className="sm:col-span-2 bg-white border border-zinc-200 rounded-md px-3 py-1.5 text-[13px]"
                />
                <input
                  type="date"
                  required
                  value={formAct.fecha_inicio}
                  onChange={(e) => setFormAct((f) => ({ ...f, fecha_inicio: e.target.value }))}
                  className="bg-white border border-zinc-200 rounded-md px-3 py-1.5 text-[13px]"
                />
                <input
                  type="time"
                  value={formAct.hora}
                  onChange={(e) => setFormAct((f) => ({ ...f, hora: e.target.value }))}
                  className="bg-white border border-zinc-200 rounded-md px-3 py-1.5 text-[13px]"
                />
                <select
                  value={formAct.tipo}
                  onChange={(e) => setFormAct((f) => ({ ...f, tipo: e.target.value }))}
                  className="bg-white border border-zinc-200 rounded-md px-3 py-1.5 text-[13px]"
                >
                  <option value="visita_obra">Visita a obra</option>
                  <option value="reunion">Reunión de coordinación</option>
                  <option value="inspeccion">Inspección / ITO</option>
                  <option value="hito">Hito programado</option>
                  <option value="vencimiento">Vencimiento / Plazo</option>
                  <option value="otro">Otro</option>
                </select>
                <button
                  type="submit"
                  disabled={guardandoAct}
                  className="inline-flex items-center justify-center gap-1.5 bg-zinc-900 text-white hover:bg-zinc-800 text-[13px] font-medium rounded-md px-3 py-1.5 cursor-pointer"
                >
                  <Plus size={14} />
                  Programar
                </button>
              </form>

              <div className="divide-y divide-zinc-100 rounded-lg border border-zinc-200/80 bg-white shadow-2xs">
                {actividades.length === 0 ? (
                  <div className="p-8 text-center text-xs text-zinc-500">
                    No hay actividades programadas en el calendario.
                  </div>
                ) : (
                  actividades.map((a) => (
                    <div key={a.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2">
                          <StatusDot
                            color={
                              a.estado === "realizada"
                                ? "emerald"
                                : a.estado === "cancelada"
                                  ? "rose"
                                  : a.estado === "reprogramada"
                                    ? "amber"
                                    : "blue"
                            }
                          />
                          <span className="font-mono text-xs text-zinc-600">
                            {a.fecha_inicio} {a.hora ? `· ${a.hora}` : ""}
                          </span>
                          <span className="text-[11px] uppercase tracking-wider text-zinc-400">
                            · {a.tipo_display}
                          </span>
                        </div>
                        <div className="text-[13px] font-medium text-zinc-900">{a.titulo}</div>
                      </div>

                      <div className="flex items-center gap-2">
                        <select
                          value={a.estado}
                          onChange={(e) => handleCambiarEstadoActividad(a, e.target.value)}
                          className="bg-white border border-zinc-200 rounded-md px-2.5 py-1 text-xs text-zinc-700"
                        >
                          <option value="programada">Programada</option>
                          <option value="realizada">Realizada</option>
                          <option value="reprogramada">Reprogramada</option>
                          <option value="cancelada">Cancelada</option>
                        </select>
                        <button
                          type="button"
                          onClick={() => handleEliminarActividad(a.id)}
                          className="text-zinc-400 hover:text-rose-600 cursor-pointer"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </>
      )}

      {/* Modal Nuevo Proyecto */}
      {modalProyecto && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-900/40 backdrop-blur-xs p-4">
          <form
            onSubmit={handleCrearProyecto}
            className="w-full max-w-md rounded-lg border border-zinc-200 bg-white shadow-sm overflow-hidden"
          >
            <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-3">
              <h2 className="text-sm font-semibold text-zinc-900">Nuevo Proyecto en Ejecución</h2>
              <button type="button" onClick={() => setModalProyecto(false)} className="text-zinc-400 hover:text-zinc-700 cursor-pointer">
                <X size={16} />
              </button>
            </div>
            <div className="p-4 space-y-3">
              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1">Nombre del comité / proyecto</label>
                <input
                  type="text"
                  required
                  value={formProyecto.nombre}
                  onChange={(e) => setFormProyecto((f) => ({ ...f, nombre: e.target.value }))}
                  className="w-full bg-white border border-zinc-200 rounded-md px-3 py-1.5 text-[13px]"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1">Fecha inicio de obra</label>
                  <input
                    type="date"
                    value={formProyecto.fecha_inicio_obra}
                    onChange={(e) => setFormProyecto((f) => ({ ...f, fecha_inicio_obra: e.target.value }))}
                    className="w-full bg-white border border-zinc-200 rounded-md px-3 py-1.5 text-[13px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1">Término estimado</label>
                  <input
                    type="date"
                    value={formProyecto.fecha_termino_estimada}
                    onChange={(e) => setFormProyecto((f) => ({ ...f, fecha_termino_estimada: e.target.value }))}
                    className="w-full bg-white border border-zinc-200 rounded-md px-3 py-1.5 text-[13px]"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1">Avance físico (%)</label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    max="100"
                    value={formProyecto.avance_fisico_pct}
                    onChange={(e) => setFormProyecto((f) => ({ ...f, avance_fisico_pct: e.target.value }))}
                    className="w-full bg-white border border-zinc-200 rounded-md px-3 py-1.5 text-[13px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1">Avance financiero (%)</label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    max="100"
                    value={formProyecto.avance_financiero_pct}
                    onChange={(e) => setFormProyecto((f) => ({ ...f, avance_financiero_pct: e.target.value }))}
                    className="w-full bg-white border border-zinc-200 rounded-md px-3 py-1.5 text-[13px]"
                  />
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2 border-t border-zinc-200 bg-zinc-50 px-4 py-2.5">
              <button
                type="button"
                onClick={() => setModalProyecto(false)}
                className="bg-white border border-zinc-200 text-zinc-700 text-[13px] font-medium rounded-md px-3 py-1.5 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={guardandoProyecto}
                className="inline-flex items-center gap-1.5 bg-zinc-900 text-white text-[13px] font-medium rounded-md px-3.5 py-1.5 cursor-pointer"
              >
                <Check size={14} />
                Crear proyecto
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
