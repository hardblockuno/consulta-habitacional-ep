import {
  ArrowRight,
  Check,
  Copy,
  FileSpreadsheet,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import {
  api,
  getConnectionErrorMessage,
  isConnectionOrNetworkError,
} from "../api/client.js";

const DECRETOS = [
  { id: "DS49", label: "DS49 · Fondo Solidario" },
  { id: "DS01", label: "DS01 · Sectores Medios" },
  { id: "DS19", label: "DS19 · Integración Social" },
  { id: "DS27", label: "DS27 · Mejoramiento" },
  { id: "DS10", label: "DS10 · Rural" },
];

function limpiarNombreDesdeArchivo(filename) {
  return String(filename || "")
    .replace(/\.(xlsx|xls)$/i, "")
    .replace(/^(nomina|base|padron|comite|lista)[_\-\s]+/i, "")
    .replace(/[_\-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export default function Importar({ onVerPadron, initialProyecto = "" }) {
  const [modo, setModo] = useState(initialProyecto ? "proyecto" : "individual"); // "individual" | "proyecto"
  const [colaArchivos, setColaArchivos] = useState([]); // [{ id, file, comiteNombre }]
  const [proyectoNombre, setProyectoNombre] = useState(initialProyecto);
  const [comiteIndividual, setComiteIndividual] = useState("");
  const [comuna, setComuna] = useState("");
  const [decreto, setDecreto] = useState("DS49");
  const [ahorroMinimo, setAhorroMinimo] = useState("10");
  const [usarColumnaComite, setUsarColumnaComite] = useState(Boolean(initialProyecto));
  const [todasLasHojas, setTodasLasHojas] = useState(false);

  const [loading, setLoading] = useState(false);
  const [preanalizando, setPreanalizando] = useState(false);
  const [preanalisisMap, setPreanalisisMap] = useState({}); // { itemId: resultado }
  const [progresoTexto, setProgresoTexto] = useState("");
  const [resumenLote, setResumenLote] = useState(null);
  const [error, setError] = useState("");
  const [comitesExistentes, setComitesExistentes] = useState([]);
  const [isDragOver, setIsDragOver] = useState(false);
  const [copiado, setCopiado] = useState(false);

  useEffect(() => {
    if (initialProyecto) {
      setProyectoNombre(initialProyecto);
      setModo("proyecto");
      setUsarColumnaComite(true);
    }
  }, [initialProyecto]);

  const cargarComites = () => {
    api
      .get("/comites/")
      .then((res) => {
        const list = Array.isArray(res.data) ? res.data : res.data?.results || [];
        setComitesExistentes(list);
      })
      .catch(() => {});
  };

  useEffect(() => {
    cargarComites();
  }, []);

  const proyectosExistentes = useMemo(() => {
    const set = new Set();
    for (const c of comitesExistentes) {
      if (c.proyecto && c.proyecto.trim()) set.add(c.proyecto.trim());
    }
    return Array.from(set).sort();
  }, [comitesExistentes]);

  function cambiarModo(nuevoModo) {
    setModo(nuevoModo);
    if (nuevoModo === "proyecto") {
      setUsarColumnaComite(true);
    }
  }

  function handleSelectComiteInput(nombre) {
    setComiteIndividual(nombre);
    const encontrado = comitesExistentes.find(
      (c) => c.nombre?.toLowerCase().trim() === nombre?.toLowerCase().trim()
    );
    if (encontrado) {
      if (encontrado.comuna && !comuna) setComuna(encontrado.comuna);
      if (encontrado.decreto) setDecreto(encontrado.decreto);
    }
  }

  function agregarArchivosACola(fileList) {
    const entrantes = Array.from(fileList || []);
    const validos = entrantes.filter((f) => /\.(xlsx|xls)$/i.test(f.name));
    if (validos.length === 0) {
      setError("Solo se admiten archivos Excel (.xlsx o .xls).");
      return;
    }
    setError("");
    setColaArchivos((prev) => {
      const nuevos = validos.map((file, idx) => ({
        id: `${Date.now()}_${idx}_${file.name}`,
        file,
        comiteNombre: limpiarNombreDesdeArchivo(file.name),
      }));
      if (modo === "individual" && prev.length === 0 && nuevos.length > 1) {
        setModo("proyecto");
        setUsarColumnaComite(true);
      }
      return [...prev, ...nuevos];
    });
  }

  function handleFileDrop(e) {
    e.preventDefault();
    setIsDragOver(false);
    if (e.dataTransfer.files?.length) {
      agregarArchivosACola(e.dataTransfer.files);
    }
  }

  async function onSubmit(event) {
    event.preventDefault();
    if (colaArchivos.length === 0) {
      setError("Selecciona al menos una planilla Excel (.xlsx o .xls).");
      return;
    }
    if (modo === "proyecto" && !proyectoNombre.trim()) {
      setError("Indica el nombre del Proyecto o Megaproyecto (ej. La Hacienda) para agrupar los comités.");
      return;
    }

    setLoading(true);
    setError("");
    setResumenLote(null);

    const detalles = [];
    let totalFilas = 0;
    let totalCreados = 0;
    let totalActualizados = 0;
    let totalOmitidos = 0;
    const erroresGlobales = [];

    try {
      for (let i = 0; i < colaArchivos.length; i++) {
        const item = colaArchivos[i];
        setProgresoTexto(
          `Procesando planilla ${i + 1} de ${colaArchivos.length}: ${item.file.name}`
        );

        const formData = new FormData();
        formData.append("archivo", item.file);
        formData.append("comuna", comuna);
        formData.append("decreto", decreto);
        formData.append("ahorro_minimo", ahorroMinimo || "10");
        formData.append("todas_las_hojas", todasLasHojas ? "1" : "0");
        formData.append("usar_columna_comite", usarColumnaComite ? "1" : "0");

        if (modo === "proyecto") {
          formData.append("proyecto_nombre", proyectoNombre.trim());
          if (!usarColumnaComite && !todasLasHojas && item.comiteNombre.trim()) {
            formData.append("comite_nombre", item.comiteNombre.trim());
          } else if (item.comiteNombre.trim() && colaArchivos.length > 1) {
            formData.append("comite_nombre", item.comiteNombre.trim());
          }
        } else {
          const nomCom =
            colaArchivos.length === 1
              ? comiteIndividual.trim() || item.comiteNombre.trim()
              : item.comiteNombre.trim() || comiteIndividual.trim();
          formData.append("comite_nombre", nomCom);
        }

        const response = await api.post("/importar/excel/", formData, {
          timeout: 300000,
        });
        const d = response.data;
        totalFilas += Number(d.total_filas || 0);
        totalCreados += Number(d.creados || 0);
        totalActualizados += Number(d.actualizados || 0);
        totalOmitidos += Number(d.omitidos || 0);
        if (Array.isArray(d.errores)) {
          d.errores.forEach((er) =>
            erroresGlobales.push({ ...er, archivo: item.file.name })
          );
        }
        detalles.push({
          archivo: item.file.name,
          hoja: d.hoja || "Principal",
          creados: d.creados || 0,
          actualizados: d.actualizados || 0,
          omitidos: d.omitidos || 0,
        });
      }

      setResumenLote({
        modo,
        proyectoNombre: modo === "proyecto" ? proyectoNombre.trim() : "",
        comiteDestino:
          modo === "proyecto"
            ? `proyecto:${proyectoNombre.trim()}`
            : comiteIndividual.trim() || colaArchivos[0]?.comiteNombre || "",
        totalArchivos: colaArchivos.length,
        totalFilas,
        totalCreados,
        totalActualizados,
        totalOmitidos,
        errores: erroresGlobales,
        detalles,
      });
      cargarComites();
    } catch (err) {
      const status = err.response?.status;
      const errMsg = String(err.message || "").toLowerCase();
      const errCode = String(err.code || "").toUpperCase();
      const isConn =
        err.isConnectionError ||
        isConnectionOrNetworkError(err) ||
        errCode === "ERR_NETWORK" ||
        errCode === "ECONNREFUSED";

      if (status === 502 || status === 504) {
        setError("El servidor está iniciando o procesando una planilla extensa. Reintenta en unos segundos.");
      } else if (status === 401) {
        setError("Tu sesión expiró. Inicia sesión nuevamente.");
      } else if (isConn) {
        setError(err.userFriendlyMessage || getConnectionErrorMessage());
      } else if (errCode === "ECONNABORTED" || errMsg.includes("timeout")) {
        setError("El procesamiento excedió el tiempo de espera. Intenta subir las planillas en bloques más pequeños.");
      } else {
        setError(
          err.response?.data?.detail ||
            err.response?.data?.errores?.[0]?.error ||
            err.message ||
            "No se pudo importar la planilla."
        );
      }
    } finally {
      setLoading(false);
      setProgresoTexto("");
    }
  }

  function handleCopiarErrores() {
    if (!resumenLote?.errores?.length) return;
    const texto = resumenLote.errores
      .map((item) => `[${item.archivo || "Planilla"}] Fila ${item.fila || "-"}: ${item.error}`)
      .join("\n");
    navigator.clipboard.writeText(texto);
    setCopiado(true);
    setTimeout(() => setCopiado(false), 2500);
  }

  async function handlePreanalizarCola() {
    if (colaArchivos.length === 0) return;
    setPreanalizando(true);
    setError("");
    const nuevoMapa = {};
    try {
      for (const item of colaArchivos) {
        const fd = new FormData();
        fd.append("archivo", item.file);
        fd.append("decreto", decreto);
        fd.append("todas_las_hojas", todasLasHojas ? "1" : "0");
        const res = await api.post("/importar/preanalizar/", fd, { timeout: 120000 });
        nuevoMapa[item.id] = res.data;
      }
      setPreanalisisMap(nuevoMapa);
    } catch (err) {
      setError(
        err.response?.data?.detail || "No se pudo completar el pre-análisis comparativo."
      );
    } finally {
      setPreanalizando(false);
    }
  }

  function handleReset() {
    setColaArchivos([]);
    setPreanalisisMap({});
    setResumenLote(null);
    setError("");
  }

  return (
    <div className="grid gap-5 lg:grid-cols-12 items-start">
      {/* Columna principal del cargador */}
      <div className="lg:col-span-8 space-y-4">
        <div className="rounded-lg border border-zinc-200/80 bg-white p-5 shadow-2xs space-y-4">
          {/* Selector de modalidad: Comité Individual vs Proyecto Multi-Comité */}
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between border-b border-zinc-100 pb-3.5">
            <div>
              <div className="text-xs font-semibold text-zinc-900">
                Modalidad de estructuración del padrón
              </div>
              <div className="text-[11px] text-zinc-500">
                Elige si subirás un comité único o un megaproyecto compuesto por varios comités y planillas.
              </div>
            </div>
            <div className="inline-flex rounded-lg border border-zinc-200/80 bg-zinc-100 p-0.5 shrink-0">
              <button
                type="button"
                onClick={() => cambiarModo("individual")}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  modo === "individual"
                    ? "bg-white text-zinc-900 shadow-2xs"
                    : "text-zinc-600 hover:text-zinc-900"
                }`}
              >
                Comité Individual
              </button>
              <button
                type="button"
                onClick={() => cambiarModo("proyecto")}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  modo === "proyecto"
                    ? "bg-white text-zinc-900 shadow-2xs"
                    : "text-zinc-600 hover:text-zinc-900"
                }`}
              >
                <Layers size={12} />
                Proyecto Multi-Comité
              </button>
            </div>
          </div>

          <form onSubmit={onSubmit} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-4">
              <div>
                <label className="block text-[11px] font-medium text-zinc-600 mb-1">
                  Decreto
                </label>
                <select
                  value={decreto}
                  onChange={(e) => setDecreto(e.target.value)}
                  className="h-9 w-full rounded-md border border-zinc-200 bg-white px-2.5 text-xs text-zinc-900 focus:border-zinc-900 focus:outline-none cursor-pointer"
                >
                  {DECRETOS.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.label}
                    </option>
                  ))}
                </select>
              </div>

              {modo === "proyecto" ? (
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-medium text-zinc-600 mb-1">
                    Nombre del Proyecto / Megaproyecto *
                  </label>
                  <input
                    list="lista-proyectos-social"
                    required
                    value={proyectoNombre}
                    onChange={(e) => setProyectoNombre(e.target.value)}
                    placeholder="Ej: La Hacienda (agrupa todos sus comités)"
                    className="h-9 w-full rounded-md border border-zinc-200 bg-white px-3 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-900 focus:outline-none"
                  />
                  <datalist id="lista-proyectos-social">
                    {proyectosExistentes.map((p) => (
                      <option key={p} value={p} />
                    ))}
                  </datalist>
                </div>
              ) : (
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-medium text-zinc-600 mb-1">
                    Nombre del Comité
                  </label>
                  <input
                    list="lista-comites-social"
                    value={comiteIndividual}
                    onChange={(e) => handleSelectComiteInput(e.target.value)}
                    placeholder="Ej: Comité San Pablo (o se deduce del archivo)"
                    className="h-9 w-full rounded-md border border-zinc-200 bg-white px-3 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-900 focus:outline-none"
                  />
                  <datalist id="lista-comites-social">
                    {comitesExistentes.map((c) => (
                      <option key={c.id} value={c.nombre}>
                        {c.proyecto ? `Proyecto: ${c.proyecto} ` : ""}
                        {c.comuna ? `(${c.comuna})` : ""}
                      </option>
                    ))}
                  </datalist>
                </div>
              )}

              <div>
                <label className="block text-[11px] font-medium text-zinc-600 mb-1">
                  Comuna
                </label>
                <input
                  value={comuna}
                  onChange={(e) => setComuna(e.target.value)}
                  placeholder="Ej: Loncoche"
                  className="h-9 w-full rounded-md border border-zinc-200 bg-white px-3 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-900 focus:outline-none"
                />
              </div>
            </div>

            {/* Opciones inteligentes para múltiples comités / hojas / ahorro mínimo */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-zinc-200/80 bg-zinc-50/60 px-3.5 py-2.5 text-xs">
              <div className="flex flex-wrap items-center gap-4">
                <label className="inline-flex items-center gap-2 text-zinc-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={usarColumnaComite}
                    onChange={(e) => setUsarColumnaComite(e.target.checked)}
                  />
                  <span>Separar comités si el Excel trae columna <strong>COMITÉ / PROCEDENCIA</strong></span>
                </label>

                <label className="inline-flex items-center gap-2 text-zinc-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={todasLasHojas}
                    onChange={(e) => setTodasLasHojas(e.target.checked)}
                  />
                  <span>Leer <strong>todas las pestañas</strong> del libro Excel</span>
                </label>
              </div>

              <div className="flex items-center gap-1.5">
                <span className="text-[11px] text-zinc-500">Ahorro mín. (UF):</span>
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  value={ahorroMinimo}
                  onChange={(e) => setAhorroMinimo(e.target.value)}
                  className="w-16 rounded border border-zinc-200 bg-white px-2 py-0.5 font-mono text-xs text-zinc-900"
                />
              </div>
            </div>

            {/* Zona Drag & Drop Multi-Archivo */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragOver(true);
              }}
              onDragLeave={() => setIsDragOver(false)}
              onDrop={handleFileDrop}
              className={`relative flex flex-col items-center justify-center rounded-lg border border-dashed p-5 text-center transition-colors ${
                isDragOver
                  ? "border-zinc-900 bg-zinc-100/60"
                  : "border-zinc-300 hover:border-zinc-400 bg-zinc-50/30"
              }`}
            >
              <Upload size={18} className="mx-auto text-zinc-400 mb-1.5" />
              <p className="text-xs text-zinc-700">
                Arrastra <strong>una o varias planillas Excel</strong> aquí, o{" "}
                <span className="font-semibold text-zinc-900 underline">selecciona archivos</span>
              </p>
              <p className="text-[11px] text-zinc-500 mt-0.5">
                Puedes seleccionar múltiples archivos .xlsx / .xls simultáneamente o ir sumándolos a la cola
              </p>
              <input
                type="file"
                multiple
                accept=".xlsx,.xls"
                onChange={(e) => {
                  if (e.target.files?.length) agregarArchivosACola(e.target.files);
                  e.target.value = "";
                }}
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              />
            </div>

            {/* Cola de Planillas Seleccionadas */}
            {colaArchivos.length > 0 && (
              <div className="rounded-md border border-zinc-200 overflow-hidden">
                <div className="flex items-center justify-between bg-zinc-50 px-3.5 py-2 border-b border-zinc-200 text-[11px] font-medium text-zinc-600">
                  <span>Planillas en cola para procesar ({colaArchivos.length})</span>
                  <button
                    type="button"
                    onClick={() => setColaArchivos([])}
                    className="text-zinc-500 hover:text-rose-600 cursor-pointer"
                  >
                    Vaciar cola
                  </button>
                </div>
                <div className="divide-y divide-zinc-100">
                  {colaArchivos.map((item) => {
                    const pre = preanalisisMap[item.id];
                    const mejor = pre?.mejor_coincidencia;
                    return (
                    <div
                      key={item.id}
                      className="px-3.5 py-2.5 bg-white space-y-2"
                    >
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <FileSpreadsheet size={16} className="text-emerald-700 shrink-0" />
                          <div className="min-w-0">
                            <div className="truncate text-xs font-medium text-zinc-900">
                              {item.file.name}
                            </div>
                            <div className="font-mono text-[10px] text-zinc-400">
                              {(item.file.size / 1024).toFixed(1)} KB
                              {pre ? ` · ${pre.total_filas_validas} socios válidos` : ""}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          {(modo === "proyecto" || colaArchivos.length > 1) && (
                            <input
                              type="text"
                              value={item.comiteNombre}
                              onChange={(e) =>
                                setColaArchivos((prev) =>
                                  prev.map((x) =>
                                    x.id === item.id ? { ...x, comiteNombre: e.target.value } : x
                                  )
                                )
                              }
                              placeholder="Nombre comité base de este archivo"
                              className="w-52 rounded border border-zinc-200 px-2.5 py-1 text-xs text-zinc-800"
                            />
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              setColaArchivos((prev) => prev.filter((x) => x.id !== item.id))
                            }
                            className="rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-rose-600 cursor-pointer"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>

                      {pre && (
                        <div className="rounded-md border border-zinc-200/80 bg-zinc-50/70 px-3 py-2 text-[11px] space-y-1.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-medium text-zinc-800">{pre.resumen}</span>
                            {mejor && (
                              <button
                                type="button"
                                onClick={() => {
                                  if (modo === "individual" && colaArchivos.length === 1) {
                                    setComiteIndividual(mejor.comite_nombre);
                                  } else {
                                    setColaArchivos((prev) =>
                                      prev.map((x) =>
                                        x.id === item.id
                                          ? { ...x, comiteNombre: mejor.comite_nombre }
                                          : x
                                      )
                                    );
                                  }
                                }}
                                className="shrink-0 rounded border border-zinc-300 bg-white px-2 py-0.5 text-[10px] font-semibold text-zinc-900 hover:bg-zinc-100 cursor-pointer"
                              >
                                Vincular a &ldquo;{mejor.comite_nombre}&rdquo;
                              </button>
                            )}
                          </div>
                          {pre.alerta_version && (
                            <div className="rounded border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-900">
                              {pre.alerta_version}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                  })}
                </div>
              </div>
            )}

            {error && (
              <div className="rounded-md border border-rose-200 bg-rose-50/70 px-3.5 py-2.5 text-xs text-rose-800">
                {error}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="text-xs text-zinc-500">
                {loading && progresoTexto ? progresoTexto : ""}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handlePreanalizarCola}
                  disabled={loading || preanalizando || colaArchivos.length === 0}
                  className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-3.5 py-2 text-xs font-medium text-zinc-800 hover:bg-zinc-50 disabled:opacity-50 cursor-pointer"
                >
                  {preanalizando && <Loader2 size={13} className="animate-spin" />}
                  {preanalizando ? "Analizando..." : "Pre-analizar coincidencias"}
                </button>
                <button
                  type="submit"
                  disabled={loading || colaArchivos.length === 0}
                  className="inline-flex items-center gap-2 rounded-md bg-zinc-900 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50 cursor-pointer"
                >
                  {loading ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
                  {loading
                    ? "Procesando..."
                    : colaArchivos.length > 1
                      ? `Importar ${colaArchivos.length} planillas`
                      : "Importar planilla"}
                </button>
              </div>
            </div>
          </form>
        </div>

        {/* Resultado Consolidado de la Carga */}
        {resumenLote && (
          <div className="rounded-lg border border-emerald-200 bg-white p-5 shadow-2xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 pb-3">
              <div>
                <div className="text-sm font-semibold text-zinc-900">
                  Importación completada ({resumenLote.totalArchivos}{" "}
                  {resumenLote.totalArchivos === 1 ? "planilla" : "planillas"})
                </div>
                {resumenLote.proyectoNombre && (
                  <div className="text-xs text-zinc-500">
                    Agrupadas bajo el Proyecto <strong>{resumenLote.proyectoNombre}</strong>
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleReset}
                  className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 cursor-pointer"
                >
                  <RefreshCw size={12} />
                  Subir más planillas
                </button>
                {onVerPadron && (
                  <button
                    type="button"
                    onClick={() => onVerPadron(resumenLote.comiteDestino)}
                    className="inline-flex items-center gap-1.5 rounded-md bg-zinc-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 cursor-pointer"
                  >
                    Abrir en Panel Operativo
                    <ArrowRight size={13} />
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-md border border-zinc-200/80 bg-zinc-50/50 p-3">
                <div className="text-[10px] uppercase tracking-wider text-zinc-500">Filas leídas</div>
                <div className="mt-0.5 font-mono text-lg font-semibold text-zinc-900 tnum">
                  {resumenLote.totalFilas}
                </div>
              </div>
              <div className="rounded-md border border-zinc-200/80 bg-zinc-50/50 p-3">
                <div className="text-[10px] uppercase tracking-wider text-zinc-500">Nuevos socios</div>
                <div className="mt-0.5 font-mono text-lg font-semibold text-emerald-700 tnum">
                  {resumenLote.totalCreados}
                </div>
              </div>
              <div className="rounded-md border border-zinc-200/80 bg-zinc-50/50 p-3">
                <div className="text-[10px] uppercase tracking-wider text-zinc-500">Actualizados</div>
                <div className="mt-0.5 font-mono text-lg font-semibold text-zinc-900 tnum">
                  {resumenLote.totalActualizados}
                </div>
              </div>
              <div className="rounded-md border border-zinc-200/80 bg-zinc-50/50 p-3">
                <div className="text-[10px] uppercase tracking-wider text-zinc-500">Omitidos</div>
                <div className="mt-0.5 font-mono text-lg font-semibold text-zinc-500 tnum">
                  {resumenLote.totalOmitidos}
                </div>
              </div>
            </div>

            {resumenLote.detalles.length > 1 && (
              <div className="overflow-x-auto rounded-md border border-zinc-200">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-zinc-200 bg-zinc-50 text-[10px] uppercase text-zinc-500">
                    <tr>
                      <th className="px-3 py-2">Archivo</th>
                      <th className="px-3 py-2">Hojas</th>
                      <th className="px-3 py-2 text-right">Creados</th>
                      <th className="px-3 py-2 text-right">Actualizados</th>
                      <th className="px-3 py-2 text-right">Omitidos</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 font-mono">
                    {resumenLote.detalles.map((det, idx) => (
                      <tr key={idx}>
                        <td className="px-3 py-1.5 font-sans font-medium text-zinc-900">{det.archivo}</td>
                        <td className="px-3 py-1.5 font-sans text-zinc-500">{det.hoja}</td>
                        <td className="px-3 py-1.5 text-right text-emerald-700">{det.creados}</td>
                        <td className="px-3 py-1.5 text-right text-zinc-800">{det.actualizados}</td>
                        <td className="px-3 py-1.5 text-right text-zinc-500">{det.omitidos}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {resumenLote.errores.length > 0 && (
              <div className="rounded-md border border-amber-200 bg-amber-50/50 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-amber-900">
                    Observaciones de filas ({resumenLote.errores.length})
                  </span>
                  <button
                    type="button"
                    onClick={handleCopiarErrores}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-800 hover:underline cursor-pointer"
                  >
                    {copiado ? <Check size={11} /> : <Copy size={11} />}
                    {copiado ? "Copiado" : "Copiar detalle"}
                  </button>
                </div>
                <div className="max-h-36 overflow-y-auto space-y-1 font-mono text-[11px] text-amber-900">
                  {resumenLote.errores.slice(0, 20).map((er, i) => (
                    <div key={i}>
                      [{er.archivo}] Fila {er.fila || "-"}: {er.error}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Guía operativa lateral */}
      <div className="lg:col-span-4 rounded-lg border border-zinc-200/80 bg-white p-4 shadow-2xs space-y-3 text-xs">
        <div className="font-semibold text-zinc-900">
          ¿Cómo subir proyectos con múltiples comités?
        </div>
        <div className="space-y-2.5 text-zinc-600 leading-relaxed">
          <p>
            <strong className="text-zinc-900">1. Varias planillas separadas:</strong> Activa{" "}
            <em>Proyecto Multi-Comité</em>, escribe el nombre del proyecto (ej. <em>La Hacienda</em>) y arrastra los archivos Excel de cada comité de una sola vez (o súmalos después con el mismo nombre de proyecto).
          </p>
          <p>
            <strong className="text-zinc-900">2. Sábana única con columna de comité:</strong> Si tienes una sola planilla maestra que incluye una columna <em>COMITÉ</em> o <em>COMITÉ PROCEDENCIA</em>, marca la casilla para que SIGEP cree y separe automáticamente cada comité dentro del proyecto.
          </p>
          <p>
            <strong className="text-zinc-900">3. Libro Excel con varias pestañas:</strong> Marca{" "}
            <em>Leer todas las pestañas</em> para importar cada hoja con RUT y Nombre como un comité del proyecto.
          </p>
          <p className="border-t border-zinc-100 pt-2 text-[11px] text-zinc-500">
            Si un RUT ya existía en cargas anteriores, SIGEP actualiza sus datos sin duplicar personas.
          </p>
        </div>
      </div>
    </div>
  );
}
