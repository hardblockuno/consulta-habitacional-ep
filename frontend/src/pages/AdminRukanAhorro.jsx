import {
  Check,
  Database,
  Download,
  ExternalLink,
  FileSpreadsheet,
  History,
  Loader2,
  Pause,
  Pencil,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  Settings2,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";

import { api } from "../api/client.js";
import { useDebounce } from "../hooks/useDebounce.js";
import {
  DEFAULT_RUKAN_CONFIG,
  detectBridge,
  loadRukanConfig,
  saveRukanConfig,
  sendBridgeCommand,
} from "../utils/rukanBridge.js";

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

function ItemStatusBadge({ estado, active }) {
  if (active) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700">
        <StatusDot color="blue" />
        Consultando
      </span>
    );
  }
  switch (estado) {
    case "ok":
      return (
        <span className="inline-flex items-center gap-1.5 text-xs text-zinc-700">
          <StatusDot color="emerald" />
          OK
        </span>
      );
    case "pendiente":
      return (
        <span className="inline-flex items-center gap-1.5 text-xs text-zinc-700">
          <StatusDot color="amber" />
          Pendiente
        </span>
      );
    case "sin_resultado_detectado":
      return (
        <span className="inline-flex items-center gap-1.5 text-xs text-zinc-700">
          <StatusDot color="amber" />
          Sin saldo
        </span>
      );
    case "error":
      return (
        <span className="inline-flex items-center gap-1.5 text-xs text-rose-700">
          <StatusDot color="rose" />
          Error
        </span>
      );
    case "omitido":
    default:
      return (
        <span className="inline-flex items-center gap-1.5 text-xs text-zinc-500">
          <StatusDot color="zinc" />
          Omitido
        </span>
      );
  }
}

function formatDurationSec(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return "—";
  const s = Math.round(seconds);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}m ${rem}s`;
}

export default function AdminRukanAhorro() {
  const progressLabelId = useId();
  const tableCaptionId = useId();

  // Estado del conector Chrome y pestaña RUKAN
  const [bridgeState, setBridgeState] = useState({
    checking: true,
    installed: false,
    version: "",
    pestanaAbierta: false,
    enConsultaAhorro: false,
    captchaDetectado: false,
    campos: null,
    urlActual: "",
    mensaje: "Verificando conector Chrome...",
  });
  const [mostrarGuiaConector, setMostrarGuiaConector] = useState(false);
  const [descargandoZip, setDescargandoZip] = useState(false);

  // Configuración avanzada (velocidades y selectores opcionales)
  const [config, setConfig] = useState(() => loadRukanConfig());
  const [modalConfigAbierto, setModalConfigAbierto] = useState(false);
  const [diagnosticoTexto, setDiagnosticoTexto] = useState("");
  const [cargandoDiagnostico, setCargandoDiagnostico] = useState(false);

  // Origen de nómina: "archivo" | "comite" | "historial"
  const [modoOrigen, setModoOrigen] = useState("archivo");
  const [comites, setComites] = useState([]);
  const [comiteIdSeleccionado, setComiteIdSeleccionado] = useState("");
  const [soloConCuenta, setSoloConCuenta] = useState(false);
  const [archivoSeleccionado, setArchivoSeleccionado] = useState(null);
  const [creandoLote, setCreandoLote] = useState(false);

  // Lote activo e historial
  const [historialLotes, setHistorialLotes] = useState([]);
  const [loteActivo, setLoteActivo] = useState(null);
  const [items, setItems] = useState([]);
  const [cargandoLote, setCargandoLote] = useState(false);

  // Ejecución en tiempo real
  const [ejecutando, setEjecutando] = useState(false);
  const [itemConsultandoId, setItemConsultandoId] = useState(null);
  const [velocidadPromedioMs, setVelocidadPromedioMs] = useState(null);
  const stopFlagRef = useRef(false);
  const pendingFlushRef = useRef([]);
  const flushChainRef = useRef(Promise.resolve());

  // Edición en línea de una fila
  const [editRowId, setEditRowId] = useState(null);
  const [editForm, setEditForm] = useState({ rut: "", cuenta_ahorro: "" });
  const [guardandoFila, setGuardandoFila] = useState(false);

  // Sincronización con fichas SIGEP y exportación
  const [campoSincronizar, setCampoSincronizar] = useState("saldo_uf_dia");
  const [sincronizando, setSincronizando] = useState(false);
  const [exportando, setExportando] = useState("");

  // Filtros de tabla
  const [filtroEstado, setFiltroEstado] = useState("todos");
  const [busqueda, setBusqueda] = useState("");
  const busquedaDebounced = useDebounce(busqueda, 200);

  // Avisos sobrios de operación
  const [aviso, setAviso] = useState({ tipo: "", texto: "" });

  const verificarConectorYPantalla = useCallback(
    async (silencioso = false) => {
      if (!silencioso) {
        setBridgeState((prev) => ({ ...prev, checking: true }));
      }
      const bridge = await detectBridge();
      if (!bridge.installed) {
        setBridgeState({
          checking: false,
          installed: false,
          version: "",
          pestanaAbierta: false,
          enConsultaAhorro: false,
          captchaDetectado: false,
          campos: null,
          urlActual: "",
          mensaje: "Conector Chrome no instalado en este navegador.",
        });
        return { installed: false, enConsultaAhorro: false };
      }

      const statusRes = await sendBridgeCommand("STATUS", config, 8000);
      const next = {
        checking: false,
        installed: true,
        version: statusRes?.version || bridge.version || "1.0.0",
        pestanaAbierta: Boolean(statusRes?.pestanaAbierta),
        enConsultaAhorro: Boolean(statusRes?.enConsultaAhorro),
        captchaDetectado: Boolean(statusRes?.captchaDetectado),
        campos: statusRes?.campos || null,
        urlActual: statusRes?.urlActual || "",
        mensaje:
          statusRes?.mensaje ||
          statusRes?.error ||
          (statusRes?.enConsultaAhorro
            ? "Pantalla Consulta Ahorro verificada."
            : "Abre RUKAN e ingresa a Consulta Ahorro."),
      };
      setBridgeState(next);
      return next;
    },
    [config]
  );

  // Detectar conector al montar y escuchar evento de activación en caliente
  useEffect(() => {
    verificarConectorYPantalla();
    const onReady = () => verificarConectorYPantalla(true);
    window.addEventListener("sigep-rukan-bridge-ready", onReady);
    return () => window.removeEventListener("sigep-rukan-bridge-ready", onReady);
  }, [verificarConectorYPantalla]);

  const cargarDatosIniciales = useCallback(async () => {
    try {
      const [resComites, resLotes] = await Promise.all([
        api.get("/comites/"),
        api.get("/admin/rukan-ahorro/lotes/"),
      ]);
      const listaComites = Array.isArray(resComites.data)
        ? resComites.data
        : resComites.data?.results || [];
      setComites(listaComites);
      if (listaComites.length > 0) {
        setComiteIdSeleccionado(String(listaComites[0].id));
      }

      const lotes = Array.isArray(resLotes.data) ? resLotes.data : resLotes.data?.results || [];
      setHistorialLotes(lotes);
      if (lotes.length > 0) {
        await abrirDetalleLote(lotes[0].id, false);
      }
    } catch (err) {
      setAviso({
        tipo: "error",
        texto: err.userFriendlyMessage || "No se pudo cargar la información inicial del módulo.",
      });
    }
  }, []);

  useEffect(() => {
    cargarDatosIniciales();
  }, [cargarDatosIniciales]);

  async function refrescarHistorial() {
    try {
      const res = await api.get("/admin/rukan-ahorro/lotes/");
      const lotes = Array.isArray(res.data) ? res.data : res.data?.results || [];
      setHistorialLotes(lotes);
    } catch {
      // Silencioso en refrescos secundarios
    }
  }

  async function abrirDetalleLote(loteId, mostrarFeedback = true) {
    if (!loteId) return;
    setCargandoLote(true);
    if (mostrarFeedback) setAviso({ tipo: "", texto: "" });
    try {
      const res = await api.get(`/admin/rukan-ahorro/lotes/${loteId}/`);
      const { items: loteItems = [], ...meta } = res.data;
      setLoteActivo(meta);
      setItems(loteItems);
      setEditRowId(null);
    } catch (err) {
      setAviso({
        tipo: "error",
        texto: err.response?.data?.detail || "No se pudo abrir el lote seleccionado.",
      });
    } finally {
      setCargandoLote(false);
    }
  }

  async function handleDescargarConector() {
    setDescargandoZip(true);
    setAviso({ tipo: "", texto: "" });
    try {
      const res = await api.get("/admin/rukan-ahorro/conector-chrome/", {
        responseType: "blob",
      });
      const blobUrl = URL.createObjectURL(new Blob([res.data], { type: "application/zip" }));
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = "sigep-rukan-conector-chrome.zip";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(blobUrl);
      setMostrarGuiaConector(true);
    } catch (err) {
      setAviso({
        tipo: "error",
        texto: err.userFriendlyMessage || "No fue posible descargar el paquete del conector Chrome.",
      });
    } finally {
      setDescargandoZip(false);
    }
  }

  function handleDescargarPlantillaEjemplo() {
    const contenido = "\uFEFFRut;DV;N° CUENTA DE AHORRO\r\n12345678;5;33461163802\r\n8765432;K;33461163803\r\n";
    const blob = new Blob([contenido], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "nomina_formato_rukan.csv";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  async function handleAbrirRukan() {
    const st = await detectBridge();
    if (!st.installed) {
      setMostrarGuiaConector(true);
      setAviso({
        tipo: "error",
        texto: "Instala primero el conector Chrome para abrir y controlar la pestaña de RUKAN.",
      });
      return;
    }
    await sendBridgeCommand("OPEN_LOGIN", { login_url: config.login_url, focus: true }, 8000);
    setTimeout(() => verificarConectorYPantalla(true), 900);
  }

  async function handleIrConsultaAhorro() {
    const st = await detectBridge();
    if (!st.installed) {
      setMostrarGuiaConector(true);
      return;
    }
    await sendBridgeCommand(
      "GO_CONSULTA",
      { consulta_ahorro_url: config.consulta_ahorro_url, focus: true },
      8000
    );
    setTimeout(() => verificarConectorYPantalla(true), 1200);
  }

  async function handleCrearDesdeArchivo(e) {
    e.preventDefault();
    if (!archivoSeleccionado) return;
    setCreandoLote(true);
    setAviso({ tipo: "", texto: "" });
    try {
      const fd = new FormData();
      fd.append("archivo", archivoSeleccionado);
      const res = await api.post("/admin/rukan-ahorro/lotes/desde-archivo/", fd);
      const { items: nuevosItems = [], ...meta } = res.data;
      setLoteActivo(meta);
      setItems(nuevosItems);
      setArchivoSeleccionado(null);
      setFiltroEstado("todos");
      await refrescarHistorial();
      setAviso({
        tipo: "ok",
        texto: `Nómina cargada: ${meta.total_registros} registros (${meta.total_validos} válidos para consulta).`,
      });
    } catch (err) {
      setAviso({
        tipo: "error",
        texto: err.response?.data?.detail || "Error al procesar el archivo de nómina.",
      });
    } finally {
      setCreandoLote(false);
    }
  }

  async function handleCrearDesdeComite() {
    if (!comiteIdSeleccionado) return;
    setCreandoLote(true);
    setAviso({ tipo: "", texto: "" });
    try {
      const res = await api.post("/admin/rukan-ahorro/lotes/desde-comite/", {
        comite_id: comiteIdSeleccionado,
        solo_con_cuenta: soloConCuenta,
      });
      const { items: nuevosItems = [], ...meta } = res.data;
      setLoteActivo(meta);
      setItems(nuevosItems);
      setFiltroEstado("todos");
      await refrescarHistorial();
      setAviso({
        tipo: "ok",
        texto: `Comité cargado: ${meta.total_registros} socios (${meta.total_validos} con RUT y cuenta válidos).`,
      });
    } catch (err) {
      setAviso({
        tipo: "error",
        texto: err.response?.data?.detail || "No se pudo cargar la nómina del comité.",
      });
    } finally {
      setCreandoLote(false);
    }
  }

  function enqueueFlush(loteId, batchUpdates, estadoLote = undefined) {
    if (!loteId || (!batchUpdates.length && !estadoLote)) return Promise.resolve();
    const payload = {
      resultados: batchUpdates,
      ...(estadoLote ? { estado_lote: estadoLote } : {}),
    };
    flushChainRef.current = flushChainRef.current
      .then(() => api.patch(`/admin/rukan-ahorro/lotes/${loteId}/actualizar-resultados/`, payload))
      .then((res) => {
        if (res?.data) {
          setLoteActivo((prev) => (prev && prev.id === loteId ? { ...prev, ...res.data } : prev));
        }
      })
      .catch(() => null);
    return flushChainRef.current;
  }

  async function handleEjecutarLote() {
    if (ejecutando || !loteActivo) return;

    const pendientes = items.filter((it) => it.valido && it.estado === "pendiente");
    if (pendientes.length === 0) {
      setAviso({
        tipo: "info",
        texto: "No quedan registros pendientes en este lote. Usa 'Reintentar fallidos' si deseas volver a consultar errores.",
      });
      return;
    }

    const estadoActual = await verificarConectorYPantalla();
    if (!estadoActual.installed) {
      setMostrarGuiaConector(true);
      setAviso({
        tipo: "error",
        texto: "Conector Chrome no detectado. Descárgalo y actívalo en chrome://extensions.",
      });
      return;
    }
    if (!estadoActual.enConsultaAhorro) {
      setAviso({
        tipo: "error",
        texto: "La pestaña de RUKAN aún no está en ConsultaAhorro.aspx. Inicia sesión y pulsa 'Verificar pantalla'.",
      });
      return;
    }
    if (estadoActual.captchaDetectado) {
      setAviso({
        tipo: "error",
        texto: "Se detectó verificación humana en RUKAN. Resuélvela manualmente en la pestaña antes de iniciar.",
      });
      return;
    }

    stopFlagRef.current = false;
    pendingFlushRef.current = [];
    setEjecutando(true);
    setAviso({ tipo: "", texto: "" });
    const muestrasMs = [];

    enqueueFlush(loteActivo.id, [], "en_ejecucion");

    let detencionFatal = "";

    for (const item of pendientes) {
      if (stopFlagRef.current) {
        break;
      }

      setItemConsultandoId(item.id);
      const t0 = performance.now();

      const res = await sendBridgeCommand(
        "CONSULTAR_REGISTRO",
        {
          registro: {
            rut_cuerpo: item.rut_cuerpo,
            dv: item.dv,
            cuenta_ahorro: item.cuenta_ahorro,
          },
          config,
        },
        42000
      );

      const dt = performance.now() - t0;
      muestrasMs.push(dt);
      const ultimas = muestrasMs.slice(-8);
      setVelocidadPromedioMs(ultimas.reduce((a, b) => a + b, 0) / ultimas.length);

      let updateRow;
      if (res?.ok) {
        updateRow = {
          id: item.id,
          saldo_uf_mes: res.saldo_uf_mes || "",
          saldo_uf_dia: res.saldo_uf_dia || "",
          estado: res.estado || (res.saldo_uf_mes || res.saldo_uf_dia ? "ok" : "sin_resultado_detectado"),
          error: res.error || "",
        };
      } else {
        updateRow = {
          id: item.id,
          saldo_uf_mes: "",
          saldo_uf_dia: "",
          estado: "error",
          error: res?.error || "Error de comunicación con la pestaña de RUKAN.",
        };
      }

      setItems((prev) =>
        prev.map((row) => (row.id === item.id ? { ...row, ...updateRow } : row))
      );

      pendingFlushRef.current.push(updateRow);

      if (res?.captcha || res?.fatal) {
        detencionFatal = res.error || "Proceso detenido por cambio de estado en RUKAN.";
        break;
      }

      if (pendingFlushRef.current.length >= 3) {
        const chunk = [...pendingFlushRef.current];
        pendingFlushRef.current = [];
        enqueueFlush(loteActivo.id, chunk, "en_ejecucion");
      }
    }

    setItemConsultandoId(null);
    const remainingChunk = [...pendingFlushRef.current];
    pendingFlushRef.current = [];
    const finalState = stopFlagRef.current || detencionFatal ? "pausado" : undefined;
    await enqueueFlush(loteActivo.id, remainingChunk, finalState);
    await refrescarHistorial();
    setEjecutando(false);

    if (detencionFatal) {
      setAviso({ tipo: "error", texto: detencionFatal });
      verificarConectorYPantalla(true);
    } else if (stopFlagRef.current) {
      setAviso({ tipo: "info", texto: "Ejecución pausada. Puedes reanudar desde el registro siguiente." });
    } else {
      setAviso({ tipo: "ok", texto: "Lote finalizado y respaldado en SIGEP." });
    }
  }

  function handlePausar() {
    stopFlagRef.current = true;
  }

  async function handleReiniciar(modo = "fallidos") {
    if (!loteActivo || ejecutando) return;
    try {
      const res = await api.post(`/admin/rukan-ahorro/lotes/${loteActivo.id}/reiniciar-pendientes/`, {
        modo,
      });
      const { items: nuevosItems = [], ...meta } = res.data.lote;
      setLoteActivo(meta);
      setItems(nuevosItems);
      await refrescarHistorial();
      setAviso({
        tipo: "info",
        texto: `${res.data.reiniciados} registros habilitados nuevamente como pendientes.`,
      });
    } catch (err) {
      setAviso({
        tipo: "error",
        texto: err.response?.data?.detail || "No fue posible reiniciar los registros.",
      });
    }
  }

  function iniciarEdicionFila(item) {
    if (ejecutando) return;
    setEditRowId(item.id);
    setEditForm({
      rut: item.rut_normalizado || item.rut_original || "",
      cuenta_ahorro: item.cuenta_ahorro || "",
    });
  }

  async function guardarEdicionFila(itemId) {
    if (!loteActivo) return;
    setGuardandoFila(true);
    try {
      const res = await api.patch(`/admin/rukan-ahorro/lotes/${loteActivo.id}/editar-item/`, {
        item_id: itemId,
        rut: editForm.rut,
        cuenta_ahorro: editForm.cuenta_ahorro,
      });
      setLoteActivo((prev) => ({ ...prev, ...res.data.lote }));
      setItems((prev) => prev.map((it) => (it.id === itemId ? res.data.item : it)));
      setEditRowId(null);
    } catch (err) {
      setAviso({
        tipo: "error",
        texto: err.response?.data?.detail || "No se pudo actualizar el registro.",
      });
    } finally {
      setGuardandoFila(false);
    }
  }

  async function handleExportar(formato) {
    if (!loteActivo) return;
    setExportando(formato);
    try {
      await flushChainRef.current;
      const endpoint =
        formato === "xlsx"
          ? `/admin/rukan-ahorro/lotes/${loteActivo.id}/exportar-xlsx/`
          : `/admin/rukan-ahorro/lotes/${loteActivo.id}/exportar-csv/`;
      const res = await api.get(endpoint, { responseType: "blob" });
      const ext = formato === "xlsx" ? "xlsx" : "csv";
      const slug = (loteActivo.nombre || `lote_${loteActivo.id}`)
        .replace(/[^a-zA-Z0-9_-]+/g, "_")
        .slice(0, 40);
      const url = URL.createObjectURL(res.data);
      const a = document.createElement("a");
      a.href = url;
      a.download = `saldos_uf_rukan_${slug}.${ext}`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) {
      setAviso({
        tipo: "error",
        texto: err.userFriendlyMessage || `No se pudo descargar el archivo .${formato}.`,
      });
    } finally {
      setExportando("");
    }
  }

  async function handleSincronizarSigep() {
    if (!loteActivo || ejecutando) return;
    setSincronizando(true);
    setAviso({ tipo: "", texto: "" });
    try {
      await flushChainRef.current;
      const res = await api.post(`/admin/rukan-ahorro/lotes/${loteActivo.id}/sincronizar-sigep/`, {
        campo_saldo: campoSincronizar,
      });
      setLoteActivo((prev) => ({ ...prev, ...res.data.lote }));
      await refrescarHistorial();
      const etiquetaCampo = campoSincronizar === "saldo_uf_dia" ? "Saldo UF Día" : "Saldo UF Mes";
      setAviso({
        tipo: "ok",
        texto: `Sincronización aplicada (${etiquetaCampo}): ${res.data.actualizados} fichas de ahorro actualizadas en SIGEP.`,
      });
    } catch (err) {
      setAviso({
        tipo: "error",
        texto: err.response?.data?.detail || "Error al sincronizar los saldos con las fichas de SIGEP.",
      });
    } finally {
      setSincronizando(false);
    }
  }

  async function handleEliminarLote(id) {
    if (ejecutando) return;
    if (!window.confirm("¿Eliminar este lote del historial?")) return;
    try {
      await api.delete(`/admin/rukan-ahorro/lotes/${id}/`);
      const restantes = historialLotes.filter((l) => l.id !== id);
      setHistorialLotes(restantes);
      if (loteActivo?.id === id) {
        if (restantes.length > 0) {
          await abrirDetalleLote(restantes[0].id, false);
        } else {
          setLoteActivo(null);
          setItems([]);
        }
      }
    } catch {
      setAviso({ tipo: "error", texto: "No se pudo eliminar el lote." });
    }
  }

  async function handleEjecutarDiagnostico() {
    setCargandoDiagnostico(true);
    const res = await sendBridgeCommand("DIAGNOSTICO", config, 10000);
    if (res?.ok) {
      setDiagnosticoTexto(res.diagnostico || "");
    } else {
      setDiagnosticoTexto(res?.error || "No se pudo obtener diagnóstico de la pestaña RUKAN.");
    }
    setCargandoDiagnostico(false);
  }

  // Métricas derivadas en vivo desde items
  const metricas = useMemo(() => {
    const total = items.length;
    let validos = 0;
    let pendientes = 0;
    let ok = 0;
    let observados = 0;
    let omitidos = 0;

    for (const it of items) {
      if (it.valido) validos += 1;
      if (it.estado === "pendiente" && it.valido) pendientes += 1;
      else if (it.estado === "ok") ok += 1;
      else if (it.estado === "error" || it.estado === "sin_resultado_detectado") observados += 1;
      else if (it.estado === "omitido" || !it.valido) omitidos += 1;
    }

    const procesados = ok + observados;
    const progresoPct = validos > 0 ? Math.round((procesados / validos) * 100) : 0;
    const etaSec =
      velocidadPromedioMs && pendientes > 0 ? (pendientes * velocidadPromedioMs) / 1000 : 0;

    return {
      total,
      validos,
      pendientes,
      procesados,
      ok,
      observados,
      omitidos,
      progresoPct,
      etaSec,
    };
  }, [items, velocidadPromedioMs]);

  const itemsFiltrados = useMemo(() => {
    const q = busquedaDebounced.trim().toLowerCase();
    return items.filter((it) => {
      if (filtroEstado === "pendientes" && !(it.valido && it.estado === "pendiente")) return false;
      if (filtroEstado === "ok" && it.estado !== "ok") return false;
      if (
        filtroEstado === "errores" &&
        it.estado !== "error" &&
        it.estado !== "sin_resultado_detectado"
      ) {
        return false;
      }
      if (filtroEstado === "omitidos" && it.estado !== "omitido" && it.valido) return false;

      if (!q) return true;
      return (
        String(it.rut_normalizado || "").toLowerCase().includes(q) ||
        String(it.cuenta_ahorro || "").toLowerCase().includes(q) ||
        String(it.nombre_socio || "").toLowerCase().includes(q) ||
        String(it.error || "").toLowerCase().includes(q)
      );
    });
  }, [items, filtroEstado, busquedaDebounced]);

  const bridgeDotColor = !bridgeState.installed
    ? "zinc"
    : bridgeState.captchaDetectado
      ? "rose"
      : bridgeState.enConsultaAhorro
        ? "emerald"
        : "amber";

  return (
    <div className="space-y-5">
      {/* Encabezado y barra de control RUKAN */}
      <div className="flex flex-col gap-4 border-b border-zinc-200/80 pb-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-medium tracking-wider uppercase text-zinc-500">
              SIGEP · Administración
            </span>
            <span className="text-zinc-300">·</span>
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-700">
              <StatusDot color={bridgeDotColor} />
              {!bridgeState.installed
                ? "Conector Chrome no instalado"
                : bridgeState.enConsultaAhorro
                  ? "Consulta Ahorro conectada"
                  : bridgeState.pestanaAbierta
                    ? "RUKAN abierto (pendiente ir a Consulta Ahorro)"
                    : "Conector activo · RUKAN cerrado"}
            </span>
          </div>
          <h1 className="mt-1 text-xl font-semibold tracking-tight text-zinc-900">
            Consulta RUKAN · Saldos UF
          </h1>
        </div>

        {/* Pasos rápidos de sesión RUKAN */}
        <div className="flex flex-wrap items-center gap-2">
          {!bridgeState.installed ? (
            <button
              type="button"
              onClick={handleDescargarConector}
              disabled={descargandoZip}
              className="inline-flex items-center gap-1.5 bg-zinc-900 text-white hover:bg-zinc-800 text-[13px] font-medium rounded-md px-3.5 py-1.5 shadow-2xs transition-colors cursor-pointer disabled:opacity-50"
            >
              {descargandoZip ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
              Descargar conector Chrome
            </button>
          ) : null}

          <button
            type="button"
            onClick={handleAbrirRukan}
            className="inline-flex items-center gap-1.5 bg-white border border-zinc-200 text-zinc-700 hover:bg-zinc-50 text-[13px] font-medium rounded-md px-3 py-1.5 shadow-2xs transition-colors cursor-pointer"
          >
            <ExternalLink size={13} />
            1. Abrir RUKAN
          </button>

          <button
            type="button"
            onClick={handleIrConsultaAhorro}
            className="inline-flex items-center gap-1.5 bg-white border border-zinc-200 text-zinc-700 hover:bg-zinc-50 text-[13px] font-medium rounded-md px-3 py-1.5 shadow-2xs transition-colors cursor-pointer"
          >
            2. Ir a Consulta Ahorro
          </button>

          <button
            type="button"
            onClick={() => verificarConectorYPantalla(false)}
            disabled={bridgeState.checking}
            className="inline-flex items-center gap-1.5 bg-white border border-zinc-200 text-zinc-700 hover:bg-zinc-50 text-[13px] font-medium rounded-md px-3 py-1.5 shadow-2xs transition-colors cursor-pointer disabled:opacity-50"
          >
            <RefreshCw size={13} className={bridgeState.checking ? "animate-spin" : ""} />
            3. Verificar pantalla
          </button>

          <button
            type="button"
            onClick={() => setModalConfigAbierto(true)}
            title="Configuración de velocidad y diagnóstico de campos"
            className="inline-flex items-center justify-center bg-white border border-zinc-200 text-zinc-700 hover:bg-zinc-50 rounded-md h-8 w-8 shadow-2xs transition-colors cursor-pointer"
          >
            <Settings2 size={14} />
          </button>
        </div>
      </div>

      {/* Guía compacta de instalación única si falta el conector */}
      {(!bridgeState.installed || mostrarGuiaConector) && (
        <div className="rounded-lg border border-zinc-200 bg-white p-3.5 shadow-2xs">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="text-[13px] font-medium text-zinc-900">
                Activación única del conector local en Google Chrome
              </div>
              <ol className="list-decimal pl-4 text-xs text-zinc-600 space-y-0.5">
                <li>
                  Descarga y descomprime{" "}
                  <button
                    type="button"
                    onClick={handleDescargarConector}
                    className="font-medium text-zinc-900 underline underline-offset-2 cursor-pointer"
                  >
                    sigep-rukan-conector-chrome.zip
                  </button>{" "}
                  en una carpeta fija de tu equipo.
                </li>
                <li>
                  Abre <code className="font-mono text-[11px] bg-zinc-100 px-1 py-0.5 rounded">chrome://extensions</code> y activa{" "}
                  <span className="font-medium text-zinc-800">Modo de desarrollador</span>.
                </li>
                <li>
                  Pulsa <span className="font-medium text-zinc-800">Cargar descomprimida</span> y selecciona la carpeta{" "}
                  <code className="font-mono text-[11px] bg-zinc-100 px-1 py-0.5 rounded">sigep-rukan-conector</code>. Esta página lo detectará al instante.
                </li>
              </ol>
            </div>
            {mostrarGuiaConector && bridgeState.installed && (
              <button
                type="button"
                onClick={() => setMostrarGuiaConector(false)}
                className="text-zinc-400 hover:text-zinc-700 cursor-pointer"
              >
                <X size={15} />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Detalle de verificación de campos cuando Consulta Ahorro está activa */}
      {bridgeState.installed && bridgeState.enConsultaAhorro && bridgeState.campos && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-200/80 bg-white px-3.5 py-2 text-xs text-zinc-600">
          <div className="flex flex-wrap items-center gap-4">
            <span className="inline-flex items-center gap-1.5">
              <StatusDot color={bridgeState.campos.rut ? "emerald" : "rose"} />
              Campo RUT
            </span>
            <span className="inline-flex items-center gap-1.5">
              <StatusDot color={bridgeState.campos.dv ? "emerald" : "rose"} />
              Campo DV
            </span>
            <span className="inline-flex items-center gap-1.5">
              <StatusDot color={bridgeState.campos.cuenta ? "emerald" : "rose"} />
              Campo N° Cuenta
            </span>
            <span className="inline-flex items-center gap-1.5">
              <StatusDot color={bridgeState.campos.boton ? "emerald" : "amber"} />
              Botón Consultar
            </span>
            {bridgeState.campos.bancoEstado && (
              <span className="inline-flex items-center gap-1.5">
                <StatusDot color="emerald" />
                Selector BancoEstado
              </span>
            )}
          </div>
          <span className="font-mono text-[11px] text-zinc-500">
            Modo: {config.modo_velocidad === "fluido" ? "Fluido reactivo" : `Pausa fija (${config.pausa_entre_consultas_segundos}s)`}
          </span>
        </div>
      )}

      {/* Aviso operativo */}
      {aviso.texto && (
        <div
          role="status"
          aria-live="polite"
          className={`flex items-center justify-between gap-3 rounded-md border px-3.5 py-2 text-[13px] ${
            aviso.tipo === "error"
              ? "border-rose-200 bg-rose-50/60 text-rose-800"
              : aviso.tipo === "ok"
                ? "border-emerald-200 bg-emerald-50/60 text-emerald-900"
                : "border-zinc-200 bg-white text-zinc-700"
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

      {/* Tarjeta de Carga de Nómina / Selección de Origen */}
      <div className="rounded-lg border border-zinc-200/80 bg-white p-4 shadow-2xs space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex bg-zinc-100 p-0.5 rounded-lg border border-zinc-200/70">
            {[
              { id: "archivo", label: "Subir Excel / CSV", icon: Upload },
              { id: "comite", label: "Comité SIGEP", icon: Database },
              { id: "historial", label: `Lotes guardados (${historialLotes.length})`, icon: History },
            ].map((tab) => {
              const Icon = tab.icon;
              const active = modoOrigen === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setModoOrigen(tab.id)}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium transition-colors cursor-pointer ${
                    active
                      ? "bg-white text-zinc-900 shadow-2xs"
                      : "text-zinc-600 hover:text-zinc-900"
                  }`}
                >
                  <Icon size={13} />
                  {tab.label}
                </button>
              );
            })}
          </div>

          {modoOrigen === "archivo" && (
            <button
              type="button"
              onClick={handleDescargarPlantillaEjemplo}
              className="text-xs font-medium text-zinc-500 hover:text-zinc-900 underline underline-offset-2 cursor-pointer"
            >
              Descargar formato ejemplo (.csv)
            </button>
          )}
        </div>

        {modoOrigen === "archivo" && (
          <form onSubmit={handleCrearDesdeArchivo} className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
            <input
              type="file"
              accept=".xlsx,.xlsm,.csv,.txt"
              disabled={ejecutando || creandoLote}
              onChange={(e) => setArchivoSeleccionado(e.target.files?.[0] || null)}
              className="block w-full text-[13px] text-zinc-700 file:mr-3 file:rounded-md file:border file:border-zinc-200 file:bg-zinc-50 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-zinc-800 hover:file:bg-zinc-100 file:cursor-pointer"
            />
            <button
              type="submit"
              disabled={!archivoSeleccionado || ejecutando || creandoLote}
              className="inline-flex shrink-0 items-center justify-center gap-1.5 bg-zinc-900 text-white hover:bg-zinc-800 text-[13px] font-medium rounded-md px-3.5 py-1.5 shadow-2xs transition-colors cursor-pointer disabled:opacity-40"
            >
              {creandoLote ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
              4. Cargar nómina
            </button>
          </form>
        )}

        {modoOrigen === "comite" && (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-3">
              <select
                value={comiteIdSeleccionado}
                onChange={(e) => setComiteIdSeleccionado(e.target.value)}
                disabled={ejecutando || creandoLote}
                className="bg-white border border-zinc-200 rounded-md px-3 py-1.5 text-[13px] text-zinc-900 focus:outline-none focus:ring-1 focus:ring-zinc-900"
              >
                {comites.map((c) => (
                  <option key={c.id} value={String(c.id)}>
                    {c.nombre} ({c.total_personas ?? 0} socios) · {c.comuna || "Sin comuna"}
                  </option>
                ))}
                <option value="todos">Todos los comités (Consolidado)</option>
              </select>

              <label className="inline-flex items-center gap-2 text-xs text-zinc-600 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={soloConCuenta}
                  onChange={(e) => setSoloConCuenta(e.target.checked)}
                  disabled={ejecutando || creandoLote}
                  className="rounded border-zinc-300 text-zinc-900 focus:ring-zinc-900"
                />
                Excluir socios sin N° de cuenta
              </label>
            </div>

            <button
              type="button"
              onClick={handleCrearDesdeComite}
              disabled={!comiteIdSeleccionado || ejecutando || creandoLote}
              className="inline-flex shrink-0 items-center justify-center gap-1.5 bg-zinc-900 text-white hover:bg-zinc-800 text-[13px] font-medium rounded-md px-3.5 py-1.5 shadow-2xs transition-colors cursor-pointer disabled:opacity-40"
            >
              {creandoLote ? <Loader2 size={14} className="animate-spin" /> : <Database size={14} />}
              4. Cargar comité
            </button>
          </div>
        )}

        {modoOrigen === "historial" && (
          <div className="divide-y divide-zinc-100 max-h-52 overflow-y-auto border border-zinc-200/70 rounded-md">
            {historialLotes.length === 0 ? (
              <div className="px-3 py-4 text-center text-xs text-zinc-500">
                Aún no hay lotes registrados.
              </div>
            ) : (
              historialLotes.map((l) => {
                const seleccionado = loteActivo?.id === l.id;
                return (
                  <div
                    key={l.id}
                    className={`flex items-center justify-between gap-3 px-3 py-2 text-xs ${
                      seleccionado ? "bg-zinc-50 font-medium" : "bg-white hover:bg-zinc-50/70"
                    }`}
                  >
                    <button
                      type="button"
                      disabled={ejecutando}
                      onClick={() => abrirDetalleLote(l.id)}
                      className="flex flex-1 items-center justify-between gap-3 text-left cursor-pointer"
                    >
                      <span className="truncate text-zinc-900">{l.nombre}</span>
                      <span className="shrink-0 font-mono text-[11px] text-zinc-500 tnum">
                        {l.total_ok}/{l.total_validos} OK ·{" "}
                        {new Date(l.creado_en).toLocaleDateString("es-CL")}
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={ejecutando}
                      onClick={() => handleEliminarLote(l.id)}
                      title="Eliminar lote"
                      className="text-zinc-400 hover:text-rose-600 cursor-pointer disabled:opacity-30"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>

      {/* Consola de Ejecución y Tabla del Lote Activo */}
      {cargandoLote ? (
        <div className="flex items-center justify-center rounded-lg border border-zinc-200/80 bg-white py-14 text-xs text-zinc-500">
          <Loader2 size={16} className="mr-2 animate-spin" />
          Cargando nómina...
        </div>
      ) : loteActivo ? (
        <div className="space-y-4">
          {/* Panel de Progreso y Ejecución */}
          <div className="rounded-lg border border-zinc-200/80 bg-white p-4 shadow-2xs space-y-3.5">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div>
                <div className="text-[11px] font-medium tracking-wider uppercase text-zinc-500">
                  Lote activo #{loteActivo.id} · {loteActivo.origen_display || loteActivo.origen}
                </div>
                <div className="text-sm font-semibold text-zinc-900">{loteActivo.nombre}</div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {!ejecutando ? (
                  <button
                    type="button"
                    onClick={handleEjecutarLote}
                    disabled={metricas.pendientes === 0}
                    className="inline-flex items-center gap-1.5 bg-zinc-900 text-white hover:bg-zinc-800 text-[13px] font-medium rounded-md px-3.5 py-1.5 shadow-2xs transition-colors cursor-pointer disabled:opacity-40"
                  >
                    <Play size={13} />
                    {metricas.procesados > 0 && metricas.pendientes > 0
                      ? `Reanudar lote (${metricas.pendientes})`
                      : "5. Ejecutar lote"}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handlePausar}
                    className="inline-flex items-center gap-1.5 bg-rose-600 text-white hover:bg-rose-700 text-[13px] font-medium rounded-md px-3.5 py-1.5 shadow-2xs transition-colors cursor-pointer"
                  >
                    <Pause size={13} />
                    Pausar
                  </button>
                )}

                {metricas.observados > 0 && !ejecutando && (
                  <button
                    type="button"
                    onClick={() => handleReiniciar("fallidos")}
                    className="inline-flex items-center gap-1.5 bg-white border border-zinc-200 text-zinc-700 hover:bg-zinc-50 text-[13px] font-medium rounded-md px-3 py-1.5 shadow-2xs transition-colors cursor-pointer"
                  >
                    <RotateCcw size={13} />
                    Reintentar fallidos ({metricas.observados})
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => handleExportar("xlsx")}
                  disabled={exportando === "xlsx"}
                  className="inline-flex items-center gap-1.5 bg-white border border-zinc-200 text-zinc-700 hover:bg-zinc-50 text-[13px] font-medium rounded-md px-3 py-1.5 shadow-2xs transition-colors cursor-pointer"
                >
                  <FileSpreadsheet size={13} />
                  Excel (.xlsx)
                </button>

                <button
                  type="button"
                  onClick={() => handleExportar("csv")}
                  disabled={exportando === "csv"}
                  className="inline-flex items-center gap-1.5 bg-white border border-zinc-200 text-zinc-700 hover:bg-zinc-50 text-[13px] font-medium rounded-md px-3 py-1.5 shadow-2xs transition-colors cursor-pointer"
                >
                  <Download size={13} />
                  CSV
                </button>
              </div>
            </div>

            {/* Métricas numéricas compactas */}
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-6">
              {[
                { label: "Registros", val: metricas.total },
                { label: "Válidos", val: metricas.validos },
                { label: "Pendientes", val: metricas.pendientes },
                { label: "Saldos OK", val: metricas.ok },
                { label: "Sin saldo / Error", val: metricas.observados },
                {
                  label: ejecutando ? "Tiempo est." : "Ritmo",
                  val: ejecutando
                    ? formatDurationSec(metricas.etaSec)
                    : velocidadPromedioMs
                      ? `${(velocidadPromedioMs / 1000).toFixed(1)}s/reg`
                      : "—",
                },
              ].map((m) => (
                <div
                  key={m.label}
                  className="rounded-md border border-zinc-200/70 bg-zinc-50/60 px-3 py-2"
                >
                  <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                    {m.label}
                  </div>
                  <div className="mt-0.5 font-mono text-sm font-semibold text-zinc-900 tnum">
                    {m.val}
                  </div>
                </div>
              ))}
            </div>

            {/* Barra de progreso nativa accesible */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs text-zinc-600">
                <span id={progressLabelId}>
                  Avance de consultas válidas: {metricas.procesados} de {metricas.validos}
                </span>
                <span className="font-mono font-medium text-zinc-800 tnum">
                  {metricas.progresoPct}%
                </span>
              </div>
              <progress
                aria-labelledby={progressLabelId}
                max={Math.max(metricas.validos, 1)}
                value={metricas.procesados}
                className={`sigep-progress ${
                  metricas.validos > 0 && metricas.procesados === metricas.validos
                    ? "sigep-progress-done"
                    : ""
                }`}
              />
            </div>

            {/* Bloque opcional de sincronización con fichas SIGEP */}
            {metricas.ok > 0 && (
              <div className="flex flex-col gap-2.5 border-t border-zinc-100 pt-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="text-xs text-zinc-600">
                  Actualizar ahorro habitacional de los socios coincidentes en SIGEP:
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={campoSincronizar}
                    onChange={(e) => setCampoSincronizar(e.target.value)}
                    disabled={sincronizando || ejecutando}
                    className="bg-white border border-zinc-200 rounded-md px-2.5 py-1 text-xs text-zinc-800 focus:outline-none focus:ring-1 focus:ring-zinc-900"
                  >
                    <option value="saldo_uf_dia">Usar Saldo UF Día</option>
                    <option value="saldo_uf_mes">Usar Saldo UF Mes</option>
                  </select>
                  <button
                    type="button"
                    onClick={handleSincronizarSigep}
                    disabled={sincronizando || ejecutando}
                    className="inline-flex items-center gap-1.5 bg-white border border-zinc-300 text-zinc-900 hover:bg-zinc-50 text-xs font-medium rounded-md px-3 py-1.5 shadow-2xs transition-colors cursor-pointer disabled:opacity-40"
                  >
                    {sincronizando ? (
                      <Loader2 size={13} className="animate-spin" />
                    ) : (
                      <Check size={13} />
                    )}
                    Sincronizar con SIGEP
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Tabla de Registros y Resultados */}
          <div className="rounded-lg border border-zinc-200/80 bg-white shadow-2xs overflow-hidden">
            {/* Barra de filtros de tabla */}
            <div className="flex flex-col gap-2.5 border-b border-zinc-200/80 p-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="inline-flex flex-wrap bg-zinc-100 p-0.5 rounded-lg border border-zinc-200/70">
                {[
                  { id: "todos", label: `Todos (${metricas.total})` },
                  { id: "pendientes", label: `Pendientes (${metricas.pendientes})` },
                  { id: "ok", label: `OK (${metricas.ok})` },
                  { id: "errores", label: `Sin saldo / Error (${metricas.observados})` },
                  { id: "omitidos", label: `Omitidos (${metricas.omitidos})` },
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setFiltroEstado(f.id)}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                      filtroEstado === f.id
                        ? "bg-white text-zinc-900 shadow-2xs"
                        : "text-zinc-600 hover:text-zinc-900"
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              <div className="relative w-full sm:w-64">
                <Search
                  size={13}
                  className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-400"
                />
                <input
                  type="search"
                  value={busqueda}
                  onChange={(e) => setBusqueda(e.target.value)}
                  placeholder="Filtrar RUT, socio o cuenta..."
                  className="w-full bg-white border border-zinc-200 rounded-md pl-8 pr-3 py-1 text-xs text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:ring-1 focus:ring-zinc-900"
                />
              </div>
            </div>

            <div
              tabIndex={0}
              role="region"
              aria-labelledby={tableCaptionId}
              className="max-h-[540px] overflow-auto"
            >
              <table className="w-full border-separate border-spacing-0 text-left">
                <caption id={tableCaptionId} className="sr-only">
                  Resultados de consulta de saldos UF en RUKAN
                </caption>
                <thead className="sticky top-0 z-10 bg-zinc-50">
                  <tr>
                    {[
                      "Fila",
                      "RUT",
                      "Socio",
                      "N° Cuenta Ahorro",
                      "Saldo UF Mes",
                      "Saldo UF Día",
                      "Estado",
                      "Observación / Acción",
                    ].map((col) => (
                      <th
                        key={col}
                        scope="col"
                        className="border-b border-zinc-200 px-3 py-2 text-[11px] font-medium uppercase tracking-wider text-zinc-500 whitespace-nowrap"
                      >
                        {col}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {itemsFiltrados.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-10 text-center text-xs text-zinc-500">
                        No hay registros para el filtro seleccionado.
                      </td>
                    </tr>
                  ) : (
                    itemsFiltrados.map((it) => {
                      const isActive = itemConsultandoId === it.id;
                      const isEditing = editRowId === it.id;
                      return (
                        <tr
                          key={it.id}
                          className={
                            isActive
                              ? "bg-blue-50/50"
                              : "hover:bg-zinc-50/70 transition-colors"
                          }
                        >
                          <td className="border-b border-zinc-100 px-3 py-2 font-mono text-xs text-zinc-400 tnum">
                            {it.fila_nomina}
                          </td>
                          <td className="border-b border-zinc-100 px-3 py-2 font-mono text-xs font-medium text-zinc-800 whitespace-nowrap">
                            {isEditing ? (
                              <input
                                type="text"
                                value={editForm.rut}
                                onChange={(e) =>
                                  setEditForm((f) => ({ ...f, rut: e.target.value }))
                                }
                                className="w-28 rounded border border-zinc-300 px-2 py-0.5 font-mono text-xs"
                              />
                            ) : (
                              it.rut_normalizado || it.rut_original || "—"
                            )}
                          </td>
                          <td className="border-b border-zinc-100 px-3 py-2 text-[13px] text-zinc-700 max-w-[200px] truncate">
                            {it.nombre_socio || <span className="text-zinc-400">—</span>}
                          </td>
                          <td className="border-b border-zinc-100 px-3 py-2 font-mono text-xs text-zinc-800 whitespace-nowrap">
                            {isEditing ? (
                              <input
                                type="text"
                                value={editForm.cuenta_ahorro}
                                onChange={(e) =>
                                  setEditForm((f) => ({ ...f, cuenta_ahorro: e.target.value }))
                                }
                                placeholder="N° cuenta"
                                className="w-36 rounded border border-zinc-300 px-2 py-0.5 font-mono text-xs"
                              />
                            ) : (
                              it.cuenta_ahorro || <span className="text-zinc-400">Sin cuenta</span>
                            )}
                          </td>
                          <td className="border-b border-zinc-100 px-3 py-2 font-mono text-xs font-medium text-zinc-900 whitespace-nowrap tnum">
                            {it.saldo_uf_mes || <span className="text-zinc-300">—</span>}
                          </td>
                          <td className="border-b border-zinc-100 px-3 py-2 font-mono text-xs font-medium text-zinc-900 whitespace-nowrap tnum">
                            {it.saldo_uf_dia || <span className="text-zinc-300">—</span>}
                          </td>
                          <td className="border-b border-zinc-100 px-3 py-2 whitespace-nowrap">
                            <ItemStatusBadge estado={it.estado} active={isActive} />
                          </td>
                          <td className="border-b border-zinc-100 px-3 py-2 text-xs text-zinc-500">
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate max-w-[260px]" title={it.error || ""}>
                                {it.error || ""}
                              </span>
                              {!ejecutando && (
                                <div className="flex shrink-0 items-center gap-1">
                                  {isEditing ? (
                                    <>
                                      <button
                                        type="button"
                                        disabled={guardandoFila}
                                        onClick={() => guardarEdicionFila(it.id)}
                                        className="rounded border border-zinc-300 bg-zinc-900 px-2 py-0.5 text-[11px] font-medium text-white cursor-pointer"
                                      >
                                        Guardar
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setEditRowId(null)}
                                        className="rounded border border-zinc-200 bg-white px-2 py-0.5 text-[11px] text-zinc-600 cursor-pointer"
                                      >
                                        Cancelar
                                      </button>
                                    </>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => iniciarEdicionFila(it)}
                                      title="Editar RUT o cuenta"
                                      className="rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 cursor-pointer"
                                    >
                                      <Pencil size={12} />
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : null}

      {/* Modal de Configuración Avanzada y Diagnóstico de Campos */}
      {modalConfigAbierto && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-900/40 backdrop-blur-xs p-4">
          <div className="w-full max-w-xl rounded-lg border border-zinc-200 bg-white shadow-sm overflow-hidden">
            <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-3">
              <div>
                <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                  Ajustes técnicos
                </div>
                <h2 className="text-sm font-semibold text-zinc-900">
                  Velocidad, Selectores CSS y Diagnóstico RUKAN
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setModalConfigAbierto(false)}
                className="text-zinc-400 hover:text-zinc-700 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="max-h-[75vh] overflow-y-auto p-4 space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1">
                    Modo de lectura de respuesta
                  </label>
                  <select
                    value={config.modo_velocidad}
                    onChange={(e) =>
                      setConfig((c) => saveRukanConfig({ ...c, modo_velocidad: e.target.value }))
                    }
                    className="w-full bg-white border border-zinc-200 rounded-md px-3 py-1.5 text-[13px] text-zinc-900"
                  >
                    <option value="fluido">Fluido reactivo (detecta fin de postback)</option>
                    <option value="clasico">Pausa fija clásica (como versión escritorio)</option>
                  </select>
                </div>

                {config.modo_velocidad === "clasico" ? (
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 mb-1">
                      Pausa fija por consulta (segundos)
                    </label>
                    <input
                      type="number"
                      step="0.2"
                      min="0.6"
                      max="10"
                      value={config.pausa_entre_consultas_segundos}
                      onChange={(e) =>
                        setConfig((c) =>
                          saveRukanConfig({
                            ...c,
                            pausa_entre_consultas_segundos: Number(e.target.value) || 2.0,
                          })
                        )
                      }
                      className="w-full bg-white border border-zinc-200 rounded-md px-3 py-1.5 text-[13px] text-zinc-900"
                    />
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 mb-1">
                      Estabilización post-respuesta (ms)
                    </label>
                    <input
                      type="number"
                      step="40"
                      min="150"
                      max="2000"
                      value={config.estabilizacion_ms}
                      onChange={(e) =>
                        setConfig((c) =>
                          saveRukanConfig({
                            ...c,
                            estabilizacion_ms: Number(e.target.value) || 260,
                          })
                        )
                      }
                      className="w-full bg-white border border-zinc-200 rounded-md px-3 py-1.5 text-[13px] text-zinc-900"
                    />
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <div className="text-xs font-medium text-zinc-700">
                  Selectores CSS opcionales (dejar en blanco para detección automática)
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  {[
                    ["campo_rut_css", "Selector CSS Campo RUT"],
                    ["campo_dv_css", "Selector CSS Campo DV"],
                    ["campo_cuenta_css", "Selector CSS Campo Cuenta"],
                    ["boton_consultar_css", "Selector CSS Botón Consultar"],
                  ].map(([key, placeholder]) => (
                    <input
                      key={key}
                      type="text"
                      value={config.selectores?.[key] || ""}
                      placeholder={placeholder}
                      onChange={(e) =>
                        setConfig((c) =>
                          saveRukanConfig({
                            ...c,
                            selectores: { ...(c.selectores || {}), [key]: e.target.value },
                          })
                        )
                      }
                      className="bg-white border border-zinc-200 rounded-md px-2.5 py-1.5 font-mono text-xs text-zinc-900 placeholder:text-zinc-400"
                    />
                  ))}
                </div>
              </div>

              <div className="space-y-2 border-t border-zinc-100 pt-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-zinc-700">
                    Diagnóstico de inputs en la pestaña actual de RUKAN
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setConfig(saveRukanConfig(DEFAULT_RUKAN_CONFIG))}
                      className="text-xs text-zinc-500 hover:text-zinc-900 cursor-pointer"
                    >
                      Restaurar valores por defecto
                    </button>
                    <button
                      type="button"
                      onClick={handleEjecutarDiagnostico}
                      disabled={cargandoDiagnostico}
                      className="inline-flex items-center gap-1.5 bg-white border border-zinc-200 text-zinc-700 hover:bg-zinc-50 text-xs font-medium rounded-md px-2.5 py-1 cursor-pointer"
                    >
                      {cargandoDiagnostico && <Loader2 size={12} className="animate-spin" />}
                      Inspeccionar pestaña
                    </button>
                  </div>
                </div>
                {diagnosticoTexto && (
                  <pre className="max-h-48 overflow-auto rounded-md border border-zinc-200 bg-zinc-50 p-2.5 font-mono text-[11px] text-zinc-700 whitespace-pre-wrap">
                    {diagnosticoTexto}
                  </pre>
                )}
              </div>
            </div>

            <div className="flex justify-end border-t border-zinc-200 bg-zinc-50 px-4 py-2.5">
              <button
                type="button"
                onClick={() => setModalConfigAbierto(false)}
                className="bg-zinc-900 text-white hover:bg-zinc-800 text-[13px] font-medium rounded-md px-3.5 py-1.5 cursor-pointer"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
