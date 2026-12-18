import {
  BarChart3,
  Building2,
  Check,
  Copy,
  Download,
  ExternalLink,
  FileCheck,
  FileSpreadsheet,
  FileText,
  Filter,
  Layers,
  Loader2,
  PiggyBank,
  Plus,
  RefreshCw,
  ScanLine,
  Search,
  Upload,
  Users,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { api } from "../api/client.js";
import AreaSocialMetricas from "../components/AreaSocialMetricas.jsx";
import GestionComites from "../components/GestionComites.jsx";
import { useDebounce } from "../hooks/useDebounce.js";
import Importar from "./Importar.jsx";

function StatusDot({ color = "zinc" }) {
  const map = {
    emerald: "bg-emerald-500",
    amber: "bg-amber-500",
    rose: "bg-rose-500",
    blue: "bg-blue-500",
    zinc: "bg-zinc-400",
  };
  return (
    <span
      className={`inline-block h-1.5 w-1.5 shrink-0 rounded-full ${map[color] || map.zinc}`}
    />
  );
}

function estadoTone(estado) {
  if (estado === "apta") return { dot: "emerald", label: "Habilitada", badge: "bg-emerald-50 text-emerald-800 border-emerald-200" };
  if (estado === "bloqueada") return { dot: "rose", label: "Bloqueada", badge: "bg-rose-50 text-rose-800 border-rose-200" };
  return { dot: "amber", label: "Observada", badge: "bg-amber-50 text-amber-800 border-amber-200" };
}

function formatUf(val) {
  if (val === null || val === undefined || val === "") return "—";
  const num = Number(val);
  if (Number.isNaN(num)) return "—";
  return `${num.toLocaleString("es-CL", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} UF`;
}

function buildWhatsappUrl(tel) {
  const clean = String(tel || "").replace(/\D/g, "");
  if (!clean) return "";
  return `https://wa.me/${clean.startsWith("56") ? clean : `56${clean}`}`;
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function descargarArchivo(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export default function AreaSocialOperativa() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab = searchParams.get("tab") || "embudo";
  const initialComite = searchParams.get("comite") || "";

  const [tab, setTab] = useState(initialTab);
  const [comiteParam, setComiteParam] = useState(initialComite);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [aviso, setAviso] = useState({ tipo: "", texto: "" });

  // Filtros Nómina Operativa y Ahorro
  const [busqueda, setBusqueda] = useState("");
  const busquedaDebounced = useDebounce(busqueda, 200);
  const [filtroSem, setFiltroSem] = useState("todos");
  const [filtroSubComite, setFiltroSubComite] = useState("");
  const [copiadoId, setCopiadoId] = useState(null);

  // Drawer lateral de gestión rápida de socio
  const [socioActivo, setSocioActivo] = useState(null);
  const [formSocio, setFormSocio] = useState(null);
  const [guardandoSocio, setGuardandoSocio] = useState(false);

  // Importación rápida de observaciones en pestaña Ahorro
  const [subiendoObs, setSubiendoObs] = useState(false);

  // Cruce RUKAN PDF
  const [archivoRukan, setArchivoRukan] = useState(null);
  const [procesandoRukan, setProcesandoRukan] = useState(false);
  const [resultadoRukan, setResultadoRukan] = useState(null);
  const [aplicandoRukan, setAplicandoRukan] = useState(false);

  // Asistente Operativo (Oficios, Comunicados, Diagnóstico)
  const [modoIa, setModoIa] = useState("oficio");
  const [segmentoIa, setSegmentoIa] = useState("falta_ahorro");
  const [instruccionIa, setInstruccionIa] = useState("");
  const [generandoIa, setGenerandoIa] = useState(false);
  const [borradorIa, setBorradorIa] = useState(null);
  const [diagnosticoRapido, setDiagnosticoRapido] = useState("");
  const [cargandoDiag, setCargandoDiag] = useState(false);

  // Sub-modo en pestaña Importar / Comités
  const [subTabImportar, setSubTabImportar] = useState("excel");

  const cargarPanel = useCallback(async (targetComite, targetSubcomite = "") => {
    setLoading(true);
    try {
      const params = {};
      if (targetComite) params.comite = targetComite;
      if (targetSubcomite) params.subcomite = targetSubcomite;
      const res = await api.get("/area-social/comite-operativo/", { params });
      setData(res.data);
      if (!targetComite) {
        if (res.data?.proyecto_activo?.nombre) {
          setComiteParam(`proyecto:${res.data.proyecto_activo.nombre}`);
        } else if (res.data?.comite_activo?.id) {
          setComiteParam(String(res.data.comite_activo.id));
        }
      }
    } catch {
      setAviso({
        tipo: "error",
        texto: "No se pudo cargar la información operativa del comité.",
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    cargarPanel(comiteParam, filtroSubComite);
  }, [comiteParam, filtroSubComite, cargarPanel]);

  useEffect(() => {
    const t = searchParams.get("tab");
    if (t && t !== tab) setTab(t);
  }, [searchParams]); // eslint-disable-line react-hooks/exhaustive-deps

  function cambiarTab(nextTab) {
    setTab(nextTab);
    const next = new URLSearchParams(searchParams);
    if (nextTab === "embudo") next.delete("tab");
    else next.set("tab", nextTab);
    setSearchParams(next, { replace: true });
  }

  function cambiarComite(nextComite) {
    setComiteParam(nextComite);
    setFiltroSubComite("");
    setDiagnosticoRapido("");
    const next = new URLSearchParams(searchParams);
    if (nextComite) next.set("comite", nextComite);
    else next.delete("comite");
    setSearchParams(next, { replace: true });
  }

  function irANominaConFiltro(filtro) {
    setFiltroSem(filtro);
    cambiarTab("nomina");
  }

  function abrirDrawerSocio(s) {
    setSocioActivo(s);
    setFormSocio({
      rut: s.rut_pendiente ? "" : s.rut || "",
      nombre: s.nombre || "",
      telefono: s.telefono || "",
      correo: s.correo || "",
      direccion: s.direccion || "",
      estado_general: s.estado_general || "apta",
      rsh_porcentaje: s.rsh_porcentaje ?? "",
      minvu_conecta: s.minvu_conecta ?? "",
      ahorro_monto: s.ahorro_monto ?? "",
      ahorro_minimo: s.ahorro_minimo ?? "10",
      ahorro_cuenta: s.ahorro_cuenta || "",
      ahorro_banco: s.ahorro_banco || "",
      integrantes: s.integrantes ?? "",
      persona_mayor: Boolean(s.persona_mayor),
      discapacidad: Boolean(s.discapacidad),
      etnia: s.etnia || "",
      observacion_social: s.observacion_social || "",
      nueva_observacion: "",
    });
  }

  async function handleGuardarSocio(e, extraPayload = {}) {
    if (e) e.preventDefault();
    if (!socioActivo || !formSocio) return;
    setGuardandoSocio(true);
    try {
      const res = await api.patch(
        `/area-social/personas/${socioActivo.id}/gestionar/`,
        { ...formSocio, ...extraPayload }
      );
      const actualizado = res.data;
      setSocioActivo(actualizado);
      setFormSocio((prev) => ({
        ...prev,
        estado_general: actualizado.estado_general,
        nueva_observacion: "",
      }));
      setData((prev) => {
        if (!prev) return prev;
        const nuevaNomina = prev.nomina.map((x) => (x.id === actualizado.id ? actualizado : x));
        return { ...prev, nomina: nuevaNomina };
      });
      cargarPanel(comiteParam);
      setAviso({ tipo: "ok", texto: `Ficha de ${actualizado.nombre} actualizada.` });
    } catch {
      setAviso({ tipo: "error", texto: "No se pudieron guardar los cambios del socio." });
    } finally {
      setGuardandoSocio(false);
    }
  }

  const nomina = data?.nomina || [];
  const embudo = data?.embudo || {
    total: 0,
    aptos: 0,
    aptos_pct: 0,
    observados: 0,
    bloqueados: 0,
    falta_ahorro: 0,
    sin_cuenta: 0,
    rsh_observado: 0,
    alertas_criticas: 0,
    casos_especiales: 0,
    ahorro_total_uf: 0,
    ahorro_promedio_uf: 0,
    rsh_preferente_pct: 0,
  };
  const comites = data?.comites || [];
  const proyectos = data?.proyectos || [];
  const comiteActivo = data?.comite_activo;
  const proyectoActivo = data?.proyecto_activo;

  const nominaFiltrada = useMemo(() => {
    const q = busquedaDebounced.trim().toLowerCase();
    return nomina.filter((s) => {
      if (filtroSubComite && String(s.comite_id) !== String(filtroSubComite)) return false;
      if (filtroSem === "aptos" && s.estado_general !== "apta") return false;
      if (filtroSem === "rut_pendiente" && !s.rut_pendiente) return false;
      if (filtroSem === "sobre_40" && !s.sobre_40) return false;
      if (filtroSem === "falta_ahorro" && !s.falta_ahorro) return false;
      if (filtroSem === "sin_cuenta" && !s.sin_cuenta) return false;
      if (filtroSem === "rsh_observado" && !s.rsh_observado) return false;
      if (filtroSem === "bloqueados" && s.estado_general !== "bloqueada") return false;
      if (filtroSem === "observados" && s.estado_general === "apta") return false;
      if (
        filtroSem === "casos_especiales" &&
        !s.persona_mayor &&
        !s.discapacidad &&
        !String(s.etnia || "").trim()
      ) {
        return false;
      }
      if (!q) return true;
      return (
        s.nombre.toLowerCase().includes(q) ||
        s.rut.toLowerCase().includes(q) ||
        (s.comite_nombre || "").toLowerCase().includes(q) ||
        (s.telefono || "").toLowerCase().includes(q) ||
        (s.ahorro_cuenta || "").toLowerCase().includes(q) ||
        (s.motivos_pendientes || []).some((m) => m.toLowerCase().includes(q))
      );
    });
  }, [nomina, filtroSubComite, filtroSem, busquedaDebounced]);

  function exportarNominaCsv() {
    const headers = [
      "RUT",
      "Nombre",
      "Estado",
      "Telefono",
      "RSH_%",
      "Ahorro_UF",
      "N_Cuenta",
      "Banco",
      "Integrantes",
      "Pendientes",
    ];
    const rows = nominaFiltrada.map((s) => [
      s.rut,
      `"${(s.nombre || "").replace(/"/g, '""')}"`,
      s.estado_general,
      s.telefono || "",
      s.rsh_porcentaje ?? "",
      s.ahorro_monto ?? "",
      s.ahorro_cuenta || "",
      `"${(s.ahorro_banco || "").replace(/"/g, '""')}"`,
      s.integrantes ?? "",
      `"${(s.motivos_pendientes || []).join("; ").replace(/"/g, '""')}"`,
    ]);
    const csv = "\ufeff" + [headers.join(";"), ...rows.map((r) => r.join(";"))].join("\n");
    const slug = (comiteActivo?.nombre || "consolidado").replace(/[^a-zA-Z0-9_-]+/g, "_");
    descargarArchivo(new Blob([csv], { type: "text/csv;charset=utf-8" }), `NOMINA_${slug}.csv`);
  }

  function copiarNominaTabulada() {
    const lines = [
      ["RUT", "NOMBRE", "TELÉFONO", "N° CUENTA", "BANCO", "AHORRO UF", "RSH %", "ESTADO"].join("\t"),
      ...nominaFiltrada.map((s) =>
        [
          s.rut,
          s.nombre,
          s.telefono || "",
          s.ahorro_cuenta || "",
          s.ahorro_banco || "",
          s.ahorro_monto ?? "",
          s.rsh_porcentaje ?? "",
          s.estado_general,
        ].join("\t")
      ),
    ];
    navigator.clipboard.writeText(lines.join("\n"));
    setAviso({ tipo: "ok", texto: `${nominaFiltrada.length} filas copiadas para pegar en Excel.` });
  }

  function exportarListaAsistenciaDoc() {
    const nombreCom = comiteActivo?.nombre || "Consolidado Área Social";
    const filas = nominaFiltrada
      .map(
        (s, idx) => `
      <tr>
        <td style="text-align:center;font-family:Consolas,monospace;">${idx + 1}</td>
        <td style="font-family:Consolas,monospace;">${escapeHtml(s.rut)}</td>
        <td><strong>${escapeHtml(s.nombre)}</strong></td>
        <td>${escapeHtml(s.telefono || "—")}</td>
        <td style="height:26pt;"></td>
      </tr>`
      )
      .join("");

    const html = `
    <html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">
    <head><meta charset="utf-8" />
      <style>
        @page WordSection1 { size: 216mm 330mm; margin: 15mm; }
        div.WordSection1 { page: WordSection1; }
        body { font-family: Calibri, Arial, sans-serif; font-size: 10pt; color: #09090b; }
        table { width: 100%; border-collapse: collapse; margin-top: 10pt; }
        th, td { border: 1px solid #a1a1aa; padding: 5pt 6pt; text-align: left; }
        th { background: #f4f4f5; }
      </style>
    </head>
    <body>
      <div class="WordSection1">
        <div style="font-size:9pt;color:#52525b;">PLAN SOCIAL · ENTIDAD PATROCINANTE · ÁREA SOCIAL</div>
        <h2 style="margin:2pt 0 4pt 0;">LISTA DE ASISTENCIA · ${escapeHtml(nombreCom.toUpperCase())}</h2>
        <div style="font-size:9.5pt;color:#3f3f46;margin-bottom:8pt;">
          Actividad: _________________________________________ &nbsp;&nbsp; Fecha: ____/____/202__ &nbsp;&nbsp; Total convocados: ${nominaFiltrada.length}
        </div>
        <table>
          <thead>
            <tr>
              <th style="width:28pt;text-align:center;">N°</th>
              <th style="width:78pt;">RUT</th>
              <th>Nombre Completo</th>
              <th style="width:82pt;">Teléfono</th>
              <th style="width:130pt;">Firma</th>
            </tr>
          </thead>
          <tbody>${filas}</tbody>
        </table>
      </div>
    </body></html>`;
    const slug = nombreCom.replace(/[^a-zA-Z0-9_-]+/g, "_");
    descargarArchivo(
      new Blob(["\ufeff", html], { type: "application/msword;charset=utf-8" }),
      `LISTA_ASISTENCIA_${slug}.doc`
    );
  }

  async function handleSubirObservacionesAhorro(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setSubiendoObs(true);
    const fd = new FormData();
    fd.append("archivo", file);
    if (comiteActivo?.nombre) fd.append("comite_nombre", comiteActivo.nombre);
    try {
      await api.post("/importar/observaciones/", fd);
      setAviso({ tipo: "ok", texto: "Planilla de observaciones de ahorro procesada." });
      cargarPanel(comiteParam);
    } catch {
      setAviso({ tipo: "error", texto: "No se pudo importar la planilla de observaciones." });
    } finally {
      setSubiendoObs(false);
      e.target.value = "";
    }
  }

  async function handleCruzarRukan(e) {
    e.preventDefault();
    if (!archivoRukan) return;
    setProcesandoRukan(true);
    setResultadoRukan(null);
    const fd = new FormData();
    fd.append("archivo", archivoRukan);
    if (comiteActivo?.id) fd.append("comite_id", comiteActivo.id);
    try {
      const res = await api.post("/area-social/cruzar-rukan/", fd, { timeout: 300000 });
      setResultadoRukan(res.data);
    } catch (err) {
      setAviso({
        tipo: "error",
        texto: err.response?.data?.detail || "No fue posible analizar el PDF RUKAN.",
      });
    } finally {
      setProcesandoRukan(false);
    }
  }

  async function handleAplicarRukan() {
    if (!resultadoRukan?.extraccion) return;
    setAplicandoRukan(true);
    try {
      const res = await api.post("/area-social/aplicar-rukan/", {
        extraccion: resultadoRukan.extraccion,
        persona_id: resultadoRukan.cruce?.socio_actual?.id || null,
        comite_id: comiteActivo?.id || null,
      });
      setAviso({
        tipo: "ok",
        texto: `Ficha RUKAN sincronizada en SIGEP para ${res.data.nombre} (${res.data.rut}).`,
      });
      setArchivoRukan(null);
      cargarPanel(comiteParam);
    } catch (err) {
      setAviso({
        tipo: "error",
        texto: err.response?.data?.detail || "No se pudo sincronizar la ficha RUKAN.",
      });
    } finally {
      setAplicandoRukan(false);
    }
  }

  async function handleGenerarBorradorIa(e) {
    if (e) e.preventDefault();
    setGenerandoIa(true);
    try {
      const targetIa = proyectoActivo
        ? `proyecto:${proyectoActivo.nombre}`
        : comiteActivo?.id || "__all__";
      const res = await api.post("/area-social/asistente-ia/", {
        comite_id: targetIa,
        modo: modoIa,
        segmento: segmentoIa,
        instruccion_extra: instruccionIa,
      });
      setBorradorIa(res.data);
    } catch {
      setAviso({ tipo: "error", texto: "No se pudo generar el documento operativo." });
    } finally {
      setGenerandoIa(false);
    }
  }

  async function handleGenerarDiagnosticoRapido() {
    setCargandoDiag(true);
    try {
      const targetIa = proyectoActivo
        ? `proyecto:${proyectoActivo.nombre}`
        : comiteActivo?.id || "__all__";
      const res = await api.post("/area-social/asistente-ia/", {
        comite_id: targetIa,
        modo: "diagnostico",
        segmento: "observados",
      });
      setDiagnosticoRapido(res.data.texto || "");
    } catch {
      setAviso({ tipo: "error", texto: "No se pudo generar el diagnóstico." });
    } finally {
      setCargandoDiag(false);
    }
  }

  function descargarOficioDoc() {
    if (!borradorIa) return;
    const filas = (borradorIa.nomina_segmento || [])
      .map(
        (s, idx) => `
      <tr>
        <td style="text-align:center;font-family:Consolas,monospace;">${idx + 1}</td>
        <td style="font-family:Consolas,monospace;">${escapeHtml(s.rut)}</td>
        <td>${escapeHtml(s.nombre)}</td>
        <td>${escapeHtml(s.motivos)}</td>
      </tr>`
      )
      .join("");
    const parrafos = escapeHtml(borradorIa.texto)
      .split("\n")
      .map((line) => `<p style="margin:0 0 6pt 0;line-height:1.4;">${line || "&nbsp;"}</p>`)
      .join("");

    const html = `
    <html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">
    <head><meta charset="utf-8" />
      <style>
        @page WordSection1 { size: 216mm 330mm; margin: 20mm; }
        div.WordSection1 { page: WordSection1; }
        body { font-family: Calibri, Arial, sans-serif; font-size: 10.5pt; color: #09090b; }
        table { width: 100%; border-collapse: collapse; margin-top: 14pt; font-size: 9pt; }
        th, td { border: 1px solid #d4d4d8; padding: 4pt 6pt; text-align: left; }
        th { background: #f4f4f5; }
      </style>
    </head>
    <body>
      <div class="WordSection1">
        <div style="font-size:8.5pt;color:#71717a;margin-bottom:8pt;">PLAN SOCIAL · ENTIDAD PATROCINANTE HABITACIONAL</div>
        <h2 style="font-size:14pt;margin:0 0 12pt 0;">${escapeHtml(borradorIa.titulo)}</h2>
        ${parrafos}
        ${
          filas
            ? `<h3>Anexo: Nómina de Familias (${borradorIa.destinatarios_count})</h3>
               <table><thead><tr><th style="width:28pt;">N°</th><th style="width:80pt;">RUT</th><th>Nombre</th><th>Detalle / Causal</th></tr></thead><tbody>${filas}</tbody></table>`
            : ""
        }
      </div>
    </body></html>`;
    descargarArchivo(
      new Blob(["\ufeff", html], { type: "application/msword;charset=utf-8" }),
      `${(borradorIa.titulo || "OFICIO").replace(/[^a-zA-Z0-9_-]+/g, "_")}.doc`
    );
  }

  return (
    <div className="space-y-4">
      {/* Barra Superior Fija Estilo Stripe / Apple */}
      <div className="sticky top-0 z-20 -mx-4 sm:-mx-6 px-4 sm:px-6 pt-1 bg-[#f8fafc]/95 backdrop-blur-xs border-b border-zinc-200/80">
        <div className="flex flex-col gap-3 pb-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2 text-[11px] font-medium tracking-wider uppercase text-zinc-500">
              <span>SIGEP · Área Social</span>
              {proyectoActivo && (
                <>
                  <span className="text-zinc-300">·</span>
                  <span className="font-mono text-zinc-700">
                    Proyecto Multi-Comité ({proyectoActivo.comites?.length || 0} comités)
                  </span>
                </>
              )}
              {comiteActivo && (
                <>
                  <span className="text-zinc-300">·</span>
                  <span className="font-mono text-zinc-700">
                    {comiteActivo.proyecto ? `${comiteActivo.proyecto} · ` : ""}
                    {comiteActivo.decreto}
                    {comiteActivo.comuna ? ` · ${comiteActivo.comuna}` : ""}
                  </span>
                </>
              )}
            </div>
            <h1 className="mt-0.5 text-xl font-semibold tracking-tight text-zinc-900">
              {proyectoActivo
                ? `Proyecto ${proyectoActivo.nombre}`
                : comiteActivo
                  ? comiteActivo.nombre
                  : "Gestión Operativa de Comités"}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 shadow-2xs">
              <Building2 size={14} className="text-zinc-500" />
              <select
                value={
                  comiteParam ||
                  (proyectoActivo
                    ? `proyecto:${proyectoActivo.nombre}`
                    : comiteActivo
                      ? String(comiteActivo.id)
                      : "__all__")
                }
                onChange={(e) => cambiarComite(e.target.value)}
                className="bg-transparent text-[13px] font-medium text-zinc-900 focus:outline-none cursor-pointer max-w-[260px]"
              >
                <option value="__all__">
                  Consolidado General ({comites.reduce((a, c) => a + c.total, 0)})
                </option>
                {proyectos.length > 0 && (
                  <optgroup label="Proyectos Multi-Comité">
                    {proyectos.map((pr) => (
                      <option key={`proy_${pr.nombre}`} value={`proyecto:${pr.nombre}`}>
                        Proyecto: {pr.nombre} ({pr.total} · {pr.comites.length} comités)
                      </option>
                    ))}
                  </optgroup>
                )}
                <optgroup label="Comités">
                  {comites.map((c) => (
                    <option key={c.id} value={String(c.id)}>
                      {c.proyecto ? `[${c.proyecto}] ` : ""}
                      {c.nombre} ({c.total})
                    </option>
                  ))}
                </optgroup>
              </select>
            </div>

            <button
              type="button"
              onClick={() => {
                setSubTabImportar("excel");
                cambiarTab("importar");
              }}
              className="inline-flex items-center gap-1.5 rounded-md bg-zinc-900 px-3.5 py-1.5 text-[13px] font-medium text-white hover:bg-zinc-800 shadow-2xs transition-colors cursor-pointer"
            >
              <Plus size={14} />
              {proyectoActivo ? "Sumar planilla al proyecto" : "Crear / Importar"}
            </button>
          </div>
        </div>

        {/* Pestañas con indicador inferior estilo Stripe */}
        <nav
          aria-label="Secciones operativas del comité"
          className="flex items-center gap-5 overflow-x-auto scrollbar-none -mb-px"
        >
          {[
            { id: "embudo", label: "Embudo y Semáforo", icon: Layers },
            { id: "metricas", label: "Métricas y Presentación", icon: BarChart3 },
            { id: "nomina", label: "Nómina Operativa", count: embudo.total, icon: Users },
            { id: "ahorro", label: "Ahorro y Certificación", count: embudo.falta_ahorro, icon: PiggyBank },
            { id: "rukan", label: "Cruce RUKAN PDF", icon: ScanLine },
            { id: "asistente", label: "Oficios y Comunicados", icon: FileText },
            { id: "importar", label: "Importar / Comités", icon: Upload },
          ].map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => cambiarTab(t.id)}
                className={`inline-flex shrink-0 items-center gap-1.5 border-b-2 py-2.5 text-[13px] transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? "border-zinc-900 font-semibold text-zinc-900"
                    : "border-transparent font-medium text-zinc-500 hover:border-zinc-300 hover:text-zinc-900"
                }`}
              >
                <Icon size={14} className={active ? "text-zinc-900" : "text-zinc-400"} />
                <span>{t.label}</span>
                {typeof t.count === "number" && (
                  <span
                    className={`rounded-full px-1.5 py-0.2 font-mono text-[10px] tnum ${
                      active ? "bg-zinc-900 text-white" : "bg-zinc-200/70 text-zinc-600"
                    }`}
                  >
                    {t.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {aviso.texto && (
        <div
          role="status"
          className={`flex items-center justify-between rounded-md border px-3.5 py-2 text-[13px] ${
            aviso.tipo === "error"
              ? "border-rose-200 bg-rose-50/70 text-rose-800"
              : "border-emerald-200 bg-emerald-50/70 text-emerald-900"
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

      {/* Franja de sub-comités cuando se visualiza un Proyecto Multi-Comité */}
      {tab !== "importar" && proyectoActivo?.comites?.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-200/80 bg-white px-3.5 py-2 shadow-2xs text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-medium text-zinc-500 mr-1">
              Comités integrantes:
            </span>
            <button
              type="button"
              onClick={() => setFiltroSubComite("")}
              className={`rounded-md border px-2.5 py-0.5 text-[11px] font-medium cursor-pointer ${
                !filtroSubComite
                  ? "border-zinc-900 bg-zinc-900 text-white"
                  : "border-zinc-200 bg-zinc-50 text-zinc-700 hover:bg-zinc-100"
              }`}
            >
              Todos ({proyectoActivo.total})
            </button>
            {proyectoActivo.comites.map((sc) => (
              <button
                key={sc.id}
                type="button"
                onClick={() =>
                  setFiltroSubComite((prev) => (prev === String(sc.id) ? "" : String(sc.id)))
                }
                className={`rounded-md border px-2.5 py-0.5 text-[11px] font-medium cursor-pointer ${
                  filtroSubComite === String(sc.id)
                    ? "border-zinc-900 bg-zinc-900 text-white"
                    : "border-zinc-200 bg-zinc-50 text-zinc-700 hover:bg-zinc-100"
                }`}
              >
                {sc.nombre} ({sc.total})
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => {
              setSubTabImportar("excel");
              cambiarTab("importar");
            }}
            className="text-[11px] font-medium text-zinc-700 hover:text-zinc-900 underline cursor-pointer"
          >
            + Agregar otro comité / planilla a {proyectoActivo.nombre}
          </button>
        </div>
      )}

      {/* Franja de Telemetría del Comité */}
      {tab !== "importar" && (
        <div className="grid grid-cols-2 divide-y divide-zinc-200/80 rounded-lg border border-zinc-200/80 bg-white shadow-2xs sm:grid-cols-5 sm:divide-y-0 sm:divide-x">
          <div className="px-3.5 py-2.5">
            <div className="text-[10px] font-medium uppercase tracking-wider text-zinc-500">
              Padrón Comité
            </div>
            <div className="mt-0.5 font-mono text-base font-semibold text-zinc-900 tnum">
              {embudo.total} <span className="text-xs font-normal text-zinc-500">familias</span>
            </div>
          </div>

          <div className="px-3.5 py-2.5">
            <div className="flex items-center justify-between text-[10px] font-medium uppercase tracking-wider text-zinc-500">
              <span>Habilitadas</span>
              <span className="font-mono text-emerald-700 font-semibold tnum">
                {embudo.aptos_pct}%
              </span>
            </div>
            <div className="mt-0.5 font-mono text-base font-semibold text-emerald-700 tnum">
              {embudo.aptos}
            </div>
          </div>

          <div className="px-3.5 py-2.5">
            <div className="text-[10px] font-medium uppercase tracking-wider text-zinc-500">
              Observadas · Bloqueadas
            </div>
            <div className="mt-0.5 font-mono text-base font-semibold text-zinc-900 tnum">
              <span className="text-amber-600">{embudo.observados}</span>
              <span className="mx-1.5 text-zinc-300">/</span>
              <span className="text-rose-600">{embudo.bloqueados}</span>
            </div>
          </div>

          <div className="px-3.5 py-2.5">
            <div className="text-[10px] font-medium uppercase tracking-wider text-zinc-500">
              Ahorro Acumulado
            </div>
            <div className="mt-0.5 font-mono text-sm font-semibold text-zinc-900 tnum">
              {formatUf(embudo.ahorro_total_uf)}
            </div>
          </div>

          <div className="px-3.5 py-2.5">
            <div className="text-[10px] font-medium uppercase tracking-wider text-zinc-500">
              RSH Preferente (&le;40%)
            </div>
            <div className="mt-0.5 font-mono text-base font-semibold text-zinc-900 tnum">
              {embudo.rsh_preferente_pct}%
            </div>
          </div>
        </div>
      )}

      {loading && !data ? (
        <div className="flex items-center justify-center rounded-lg border border-zinc-200 bg-white py-16 text-xs text-zinc-500">
          <Loader2 size={16} className="mr-2 animate-spin" />
          Cargando panel operativo...
        </div>
      ) : (
        <>
          {/* PESTAÑA 1: EMBUDO Y SEMÁFORO */}
          {tab === "embudo" && (
            <div className="space-y-4">
              {comites.length === 0 ? (
                <div className="rounded-lg border border-zinc-200 bg-white p-10 text-center space-y-3">
                  <div className="text-sm font-semibold text-zinc-900">
                    Aún no hay comités cargados en Área Social
                  </div>
                  <p className="text-xs text-zinc-500 max-w-md mx-auto">
                    Sube la planilla Excel del comité para crear su padrón operativo, analizar columnas automáticamente y activar el semáforo de habilitación.
                  </p>
                  <button
                    type="button"
                    onClick={() => cambiarTab("importar")}
                    className="inline-flex items-center gap-1.5 rounded-md bg-zinc-900 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800 cursor-pointer"
                  >
                    <Upload size={14} />
                    Importar primera nómina Excel
                  </button>
                </div>
              ) : (
                <>
                  {/* Tarjetas accionables del Embudo Operativo */}
                  <div className="rounded-lg border border-zinc-200/80 bg-white p-4 shadow-2xs space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-semibold text-zinc-900">
                          Semáforo de Habilitación para Postulación
                        </div>
                        <div className="text-[11px] text-zinc-500">
                          Haz clic en cualquier indicador para filtrar y gestionar directamente a esas familias.
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={handleGenerarDiagnosticoRapido}
                        disabled={cargandoDiag}
                        className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-zinc-50 px-3 py-1.5 text-xs font-medium text-zinc-800 hover:bg-zinc-100 cursor-pointer"
                      >
                        {cargandoDiag ? <Loader2 size={12} className="animate-spin" /> : <FileText size={12} />}
                        Generar diagnóstico ejecutivo
                      </button>
                    </div>

                    {diagnosticoRapido && (
                      <div className="rounded-md border border-zinc-200 bg-zinc-50/80 p-3.5 text-xs text-zinc-800 whitespace-pre-line leading-relaxed">
                        {diagnosticoRapido}
                      </div>
                    )}

                    <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                      {[
                        {
                          id: "aptos",
                          titulo: "Listas para postular",
                          sub: "Sin alertas ni brechas activas",
                          valor: embudo.aptos,
                          dot: "emerald",
                        },
                        {
                          id: "falta_ahorro",
                          titulo: "Brecha de ahorro mínimo",
                          sub: "Saldo insuficiente o sin informar",
                          valor: embudo.falta_ahorro,
                          dot: "amber",
                        },
                        {
                          id: "sin_cuenta",
                          titulo: "Sin cuenta o banco registrado",
                          sub: "Requiere completar libreta bancaria",
                          valor: embudo.sin_cuenta,
                          dot: "amber",
                        },
                        {
                          id: "rsh_observado",
                          titulo: "RSH observado (>40% o sin dato)",
                          sub: "Revisar tramo o causal de excepción",
                          valor: embudo.rsh_observado,
                          dot: "amber",
                        },
                        {
                          id: "bloqueados",
                          titulo: "Bloqueos críticos activos",
                          sub: "Impedimento directo de postulación",
                          valor: embudo.bloqueados,
                          dot: "rose",
                        },
                        {
                          id: "rut_pendiente",
                          titulo: "RUT pendiente de completar",
                          sub: "Fichas creadas por nombre listas para completar",
                          valor: embudo.rut_pendiente || 0,
                          dot: "amber",
                        },
                        {
                          id: "sobre_40",
                          titulo: "Sobre 40% · Vivienda Tipo 35 UF",
                          sub: "Verificar exigencia de ahorro según decreto",
                          valor: embudo.sobre_40 || 0,
                          dot: "blue",
                        },
                        {
                          id: "casos_especiales",
                          titulo: "Adulto Mayor / Discapacidad / Etnia",
                          sub: "Sujetos a subsidio complementario o exención",
                          valor: embudo.casos_especiales,
                          dot: "blue",
                        },
                      ].map((card) => (
                        <button
                          key={card.id}
                          type="button"
                          onClick={() => irANominaConFiltro(card.id)}
                          className="group flex items-center justify-between rounded-md border border-zinc-200/80 bg-white p-3.5 text-left hover:border-zinc-900 hover:bg-zinc-50/40 transition-colors cursor-pointer"
                        >
                          <div className="min-w-0 pr-3">
                            <div className="flex items-center gap-2 text-xs font-semibold text-zinc-900">
                              <StatusDot color={card.dot} />
                              <span className="truncate">{card.titulo}</span>
                            </div>
                            <div className="mt-0.5 text-[11px] text-zinc-500 truncate">
                              {card.sub}
                            </div>
                          </div>
                          <div className="font-mono text-xl font-semibold text-zinc-900 tnum">
                            {card.valor}
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Tabla Comparativa de Comités */}
                  <div className="rounded-lg border border-zinc-200/80 bg-white shadow-2xs overflow-hidden">
                    <div className="flex items-center justify-between border-b border-zinc-100 px-4 py-2.5">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                        Comités Activos en Plataforma ({comites.length})
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setSubTabImportar("comites");
                          cambiarTab("importar");
                        }}
                        className="text-xs font-medium text-zinc-600 hover:text-zinc-900 cursor-pointer"
                      >
                        Administrar comités
                      </button>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-zinc-200 bg-zinc-50/60 text-[10px] uppercase tracking-wider text-zinc-500">
                          <tr>
                            <th className="px-4 py-2.5">Comité</th>
                            <th className="px-4 py-2.5">Comuna</th>
                            <th className="px-4 py-2.5">Decreto</th>
                            <th className="px-4 py-2.5 text-right">Familias</th>
                            <th className="px-4 py-2.5 text-right">Habilitadas</th>
                            <th className="px-4 py-2.5 text-right">Obs. / Bloq.</th>
                            <th className="px-4 py-2.5 text-right">% Avance</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-zinc-100">
                          {comites.map((c) => {
                            const isSel = comiteActivo?.id === c.id;
                            return (
                              <tr
                                key={c.id}
                                onClick={() => cambiarComite(String(c.id))}
                                className={`cursor-pointer transition-colors ${
                                  isSel ? "bg-zinc-100/80 font-medium" : "hover:bg-zinc-50/70"
                                }`}
                              >
                                <td className="px-4 py-2.5 font-medium text-zinc-900">
                                  {c.nombre}
                                </td>
                                <td className="px-4 py-2.5 text-zinc-600">{c.comuna || "—"}</td>
                                <td className="px-4 py-2.5 font-mono text-[11px] text-zinc-600">
                                  {c.decreto}
                                </td>
                                <td className="px-4 py-2.5 text-right font-mono tnum text-zinc-900">
                                  {c.total}
                                </td>
                                <td className="px-4 py-2.5 text-right font-mono tnum text-emerald-700 font-semibold">
                                  {c.aptos}
                                </td>
                                <td className="px-4 py-2.5 text-right font-mono tnum text-zinc-600">
                                  {c.observados} / {c.bloqueados}
                                </td>
                                <td className="px-4 py-2.5 text-right font-mono tnum font-semibold text-zinc-900">
                                  {c.habilitacion_pct}%
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {/* PESTAÑA 1B: MÉTRICAS Y PRESENTACIÓN EJECUTIVA */}
          {tab === "metricas" && (
            <AreaSocialMetricas
              metricas={data?.metricas}
              comiteParam={comiteParam}
              subcomiteId={filtroSubComite}
              onIrANomina={irANominaConFiltro}
            />
          )}

          {/* PESTAÑA 2: NÓMINA OPERATIVA */}
          {tab === "nomina" && (
            <div className="space-y-3">
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-wrap items-center gap-1.5">
                  {[
                    ["todos", `Todos (${nomina.length})`],
                    ["aptos", "Habilitados"],
                    ["rut_pendiente", "RUT pendiente"],
                    ["sobre_40", "Sobre 40% (35 UF)"],
                    ["falta_ahorro", "Falta ahorro"],
                    ["sin_cuenta", "Sin cuenta"],
                    ["rsh_observado", "RSH observado"],
                    ["bloqueados", "Bloqueados"],
                    ["casos_especiales", "Casos especiales"],
                  ].map(([id, lbl]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setFiltroSem(id)}
                      className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                        filtroSem === id
                          ? "border-zinc-900 bg-zinc-900 text-white"
                          : "border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50"
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search size={13} className="absolute left-2.5 top-2 text-zinc-400" />
                    <input
                      type="text"
                      value={busqueda}
                      onChange={(e) => setBusqueda(e.target.value)}
                      placeholder="Buscar RUT, nombre, motivo..."
                      className="w-56 rounded-md border border-zinc-200 bg-white pl-8 pr-3 py-1 text-xs text-zinc-900 focus:border-zinc-900 focus:outline-none"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={exportarListaAsistenciaDoc}
                    className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50 cursor-pointer"
                  >
                    <FileText size={12} />
                    Lista Asistencia (.doc)
                  </button>
                  <button
                    type="button"
                    onClick={exportarNominaCsv}
                    className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50 cursor-pointer"
                  >
                    <Download size={12} />
                    CSV
                  </button>
                </div>
              </div>

              <div className="rounded-lg border border-zinc-200/80 bg-white shadow-2xs overflow-hidden">
                <div className="border-b border-zinc-100 bg-zinc-50/50 px-4 py-2 text-[11px] text-zinc-500 flex items-center justify-between">
                  <span>
                    Mostrando <strong className="text-zinc-900">{nominaFiltrada.length}</strong> de {nomina.length} familias
                  </span>
                  <span>Haz clic en cualquier fila para abrir el panel lateral de gestión</span>
                </div>

                {nominaFiltrada.length === 0 ? (
                  <div className="p-10 text-center text-xs text-zinc-500">
                    No hay familias que coincidan con el filtro actual.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-zinc-200 bg-zinc-50/60 text-[10px] uppercase tracking-wider text-zinc-500">
                        <tr>
                          <th className="px-3.5 py-2.5">Estado</th>
                          <th className="px-3.5 py-2.5">Socio / RUT</th>
                          <th className="px-3.5 py-2.5">Contacto</th>
                          <th className="px-3.5 py-2.5 text-right">RSH</th>
                          <th className="px-3.5 py-2.5 text-right">Ahorro</th>
                          <th className="px-3.5 py-2.5">Pendientes / Observaciones</th>
                          <th className="px-3.5 py-2.5 text-right">Acción</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-100">
                        {nominaFiltrada.map((s) => {
                          const tone = estadoTone(s.estado_general);
                          const wa = buildWhatsappUrl(s.telefono);
                          return (
                            <tr
                              key={s.id}
                              onClick={() => abrirDrawerSocio(s)}
                              className="hover:bg-zinc-50/80 cursor-pointer transition-colors"
                            >
                              <td className="px-3.5 py-2.5 whitespace-nowrap">
                                <span
                                  className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 text-[11px] font-medium ${tone.badge}`}
                                >
                                  <StatusDot color={tone.dot} />
                                  {tone.label}
                                </span>
                              </td>
                              <td className="px-3.5 py-2.5">
                                <div className="font-medium text-zinc-900">{s.nombre}</div>
                                <div className="flex items-center gap-1.5 font-mono text-[11px] text-zinc-500">
                                  {s.rut_pendiente ? (
                                    <span className="rounded border border-amber-200 bg-amber-50 px-1.5 py-0.2 font-sans text-[10px] font-medium text-amber-800">
                                      RUT pendiente
                                    </span>
                                  ) : (
                                    <span>{s.rut}</span>
                                  )}
                                  {(proyectoActivo || !comiteActivo) && s.comite_nombre && (
                                    <span className="rounded bg-zinc-100 px-1.5 py-0.2 font-sans text-[10px] text-zinc-600">
                                      {s.comite_nombre}
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td
                                className="px-3.5 py-2.5 whitespace-nowrap"
                                onClick={(e) => e.stopPropagation()}
                              >
                                {s.telefono ? (
                                  <div className="flex items-center gap-2">
                                    <span className="font-mono text-[11px] text-zinc-700">
                                      {s.telefono}
                                    </span>
                                    {wa && (
                                      <a
                                        href={wa}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="text-[11px] font-medium text-emerald-700 hover:underline"
                                      >
                                        WhatsApp
                                      </a>
                                    )}
                                  </div>
                                ) : (
                                  <span className="text-zinc-400">Sin teléfono</span>
                                )}
                              </td>
                              <td className="px-3.5 py-2.5 text-right font-mono tnum">
                                {s.pct_efectivo !== null && s.pct_efectivo !== undefined ? (
                                  <div className="inline-flex items-center gap-1">
                                    <span
                                      className={
                                        s.sobre_40 ? "text-amber-600 font-semibold" : "text-zinc-800"
                                      }
                                    >
                                      {s.pct_efectivo}%
                                    </span>
                                    {s.fuente_pct === "MINVU Conecta" && (
                                      <span
                                        title={`MINVU Conecta (${s.minvu_conecta}%) menor que RSH (${s.rsh_porcentaje ?? "—"}%)`}
                                        className="rounded bg-blue-50 px-1 py-0.2 font-sans text-[9px] font-semibold text-blue-700"
                                      >
                                        MC
                                      </span>
                                    )}
                                  </div>
                                ) : (
                                  <span className="text-zinc-400">Pend.</span>
                                )}
                              </td>
                              <td className="px-3.5 py-2.5 text-right font-mono tnum whitespace-nowrap">
                                <span
                                  className={
                                    s.falta_ahorro ? "text-amber-600 font-semibold" : "text-zinc-900"
                                  }
                                >
                                  {formatUf(s.ahorro_monto)}
                                </span>
                              </td>
                              <td className="px-3.5 py-2.5">
                                {s.motivos_pendientes?.length > 0 ? (
                                  <div className="flex flex-wrap gap-1">
                                    {s.motivos_pendientes.slice(0, 3).map((m) => (
                                      <span
                                        key={m}
                                        className="rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] font-medium text-zinc-700"
                                      >
                                        {m}
                                      </span>
                                    ))}
                                  </div>
                                ) : (
                                  <span className="text-[11px] text-emerald-700 font-medium">
                                    Carpeta al día
                                  </span>
                                )}
                              </td>
                              <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                                <span className="text-xs font-medium text-zinc-700 hover:text-zinc-900">
                                  Gestionar &rarr;
                                </span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* PESTAÑA 3: AHORRO Y CERTIFICACIÓN BANCARIA */}
          {tab === "ahorro" && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {[
                    ["todos", `Toda la nómina (${nomina.length})`],
                    ["falta_ahorro", `Bajo mínimo (${embudo.falta_ahorro})`],
                    ["sin_cuenta", `Sin cuenta/banco (${embudo.sin_cuenta})`],
                  ].map(([id, lbl]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setFiltroSem(id)}
                      className={`rounded-md border px-2.5 py-1 text-xs font-medium cursor-pointer ${
                        filtroSem === id
                          ? "border-zinc-900 bg-zinc-900 text-white"
                          : "border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50"
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={copiarNominaTabulada}
                    className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 cursor-pointer"
                  >
                    <Copy size={12} />
                    Copiar para Excel
                  </button>
                  <button
                    type="button"
                    onClick={exportarNominaCsv}
                    className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 cursor-pointer"
                  >
                    <Download size={12} />
                    CSV Certificación
                  </button>
                  <label className="inline-flex items-center gap-1.5 rounded-md bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 cursor-pointer">
                    {subiendoObs ? <Loader2 size={12} className="animate-spin" /> : <FileSpreadsheet size={12} />}
                    Importar observaciones
                    <input
                      type="file"
                      accept=".xlsx,.xls"
                      onChange={handleSubirObservacionesAhorro}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              <div className="rounded-lg border border-zinc-200/80 bg-white shadow-2xs overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-zinc-200 bg-zinc-50/60 text-[10px] uppercase tracking-wider text-zinc-500">
                    <tr>
                      <th className="px-4 py-2.5">Socio</th>
                      <th className="px-4 py-2.5">RUT</th>
                      <th className="px-4 py-2.5">Banco</th>
                      <th className="px-4 py-2.5">N° Cuenta Ahorro</th>
                      <th className="px-4 py-2.5 text-right">Saldo Actual</th>
                      <th className="px-4 py-2.5 text-right">Mínimo</th>
                      <th className="px-4 py-2.5 text-right">Estado Ahorro</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {nominaFiltrada.map((s) => (
                      <tr
                        key={s.id}
                        onClick={() => abrirDrawerSocio(s)}
                        className="hover:bg-zinc-50/70 cursor-pointer"
                      >
                        <td className="px-4 py-2.5 font-medium text-zinc-900">{s.nombre}</td>
                        <td className="px-4 py-2.5 font-mono text-zinc-600">{s.rut}</td>
                        <td className="px-4 py-2.5 text-zinc-700">{s.ahorro_banco || "—"}</td>
                        <td
                          className="px-4 py-2.5 font-mono text-zinc-900"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {s.ahorro_cuenta ? (
                            <button
                              type="button"
                              onClick={() => {
                                navigator.clipboard.writeText(s.ahorro_cuenta);
                                setCopiadoId(s.id);
                                setTimeout(() => setCopiadoId(null), 1500);
                              }}
                              className="inline-flex items-center gap-1.5 rounded border border-zinc-200 bg-zinc-50 px-2 py-0.5 text-[11px] hover:bg-zinc-100 cursor-pointer"
                            >
                              <span>{s.ahorro_cuenta}</span>
                              {copiadoId === s.id ? (
                                <Check size={11} className="text-emerald-600" />
                              ) : (
                                <Copy size={11} className="text-zinc-400" />
                              )}
                            </button>
                          ) : (
                            <span className="text-amber-600 text-[11px]">Falta cuenta</span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono font-semibold tnum text-zinc-900">
                          {formatUf(s.ahorro_monto)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tnum text-zinc-500">
                          {formatUf(s.ahorro_minimo)}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          {s.falta_ahorro ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700">
                              <StatusDot color="amber" /> Bajo mínimo
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700">
                              <StatusDot color="emerald" /> Cumple
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* PESTAÑA 4: CRUCE RUKAN PDF CON PADRÓN */}
          {tab === "rukan" && (
            <div className="space-y-4">
              <form
                onSubmit={handleCruzarRukan}
                className="rounded-lg border border-zinc-200/80 bg-white p-4 shadow-2xs flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="space-y-0.5">
                  <div className="text-xs font-semibold text-zinc-900">
                    Validación y Cruce Automático de Ficha RUKAN (PDF Oficial)
                  </div>
                  <div className="text-[11px] text-zinc-500">
                    Extrae titular y grupo familiar desde el PDF MINVU, lo compara con el socio en SIGEP y sincroniza su ficha en un clic.
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="file"
                    accept="application/pdf"
                    onChange={(e) => setArchivoRukan(e.target.files?.[0] || null)}
                    className="text-xs text-zinc-600 file:mr-2.5 file:rounded-md file:border file:border-zinc-200 file:bg-zinc-50 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-zinc-800 hover:file:bg-zinc-100"
                  />
                  <button
                    type="submit"
                    disabled={!archivoRukan || procesandoRukan}
                    className="inline-flex items-center gap-1.5 rounded-md bg-zinc-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50 cursor-pointer"
                  >
                    {procesandoRukan ? <Loader2 size={13} className="animate-spin" /> : <ScanLine size={13} />}
                    Analizar y cruzar PDF
                  </button>
                </div>
              </form>

              {resultadoRukan && (
                <div className="rounded-lg border border-zinc-200/80 bg-white p-4 shadow-2xs space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-100 pb-3">
                    <div className="flex items-center gap-2.5">
                      <FileCheck size={18} className="text-zinc-800" />
                      <div>
                        <div className="text-sm font-semibold text-zinc-900">
                          {resultadoRukan.extraccion?.socio?.nombre || "Titular RUKAN"} ·{" "}
                          <span className="font-mono">{resultadoRukan.extraccion?.socio?.rut}</span>
                        </div>
                        <div className="text-xs text-zinc-500">
                          {resultadoRukan.cruce?.encontrado
                            ? `Encontrado en SIGEP (${resultadoRukan.cruce.socio_actual.comite_nombre})`
                            : `No registrado aún · Se incorporará a ${comiteActivo?.nombre || "comité activo"}`}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={handleAplicarRukan}
                      disabled={aplicandoRukan}
                      className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                    >
                      {aplicandoRukan ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
                      Sincronizar y actualizar ficha en SIGEP
                    </button>
                  </div>

                  {resultadoRukan.cruce?.discrepancias?.length > 0 && (
                    <div className="rounded-md border border-amber-200 bg-amber-50/60 p-3 space-y-1.5">
                      <div className="text-xs font-semibold text-amber-900">
                        Diferencias detectadas entre SIGEP y PDF RUKAN ({resultadoRukan.cruce.discrepancias.length})
                      </div>
                      {resultadoRukan.cruce.discrepancias.map((d) => (
                        <div key={d.campo} className="text-xs text-amber-800 flex flex-wrap gap-2">
                          <strong>{d.etiqueta}:</strong>
                          <span>En SIGEP: {d.en_sigep}</span>
                          <span>&rarr;</span>
                          <span className="font-semibold">En RUKAN: {d.en_rukan}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="overflow-x-auto rounded-md border border-zinc-200">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-zinc-200 bg-zinc-50 text-[10px] uppercase tracking-wider text-zinc-500">
                        <tr>
                          <th className="px-3.5 py-2">RUT Integrante</th>
                          <th className="px-3.5 py-2">Nombre</th>
                          <th className="px-3.5 py-2">Parentesco</th>
                          <th className="px-3.5 py-2">Condición</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-100">
                        {(resultadoRukan.extraccion?.grupo_familiar || []).map((m, idx) => (
                          <tr key={idx}>
                            <td className="px-3.5 py-2 font-mono">{m.rut || "—"}</td>
                            <td className="px-3.5 py-2 font-medium text-zinc-900">{m.nombre}</td>
                            <td className="px-3.5 py-2 text-zinc-600">{m.parentesco || "Integrante"}</td>
                            <td className="px-3.5 py-2">
                              {m.discapacidad ? (
                                <span className="rounded bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-800">
                                  Discapacidad
                                </span>
                              ) : (
                                <span className="text-zinc-400">Regular</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* PESTAÑA 5: OFICIOS, SOLICITUDES Y COMUNICADOS */}
          {tab === "asistente" && (
            <div className="grid gap-4 lg:grid-cols-12">
              <form
                onSubmit={handleGenerarBorradorIa}
                className="lg:col-span-4 rounded-lg border border-zinc-200/80 bg-white p-4 shadow-2xs space-y-3 h-fit"
              >
                <div className="text-xs font-semibold text-zinc-900">
                  Generador Operativo de Oficios y Comunicados
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-zinc-600 mb-1">
                    Tipo de documento
                  </label>
                  <select
                    value={modoIa}
                    onChange={(e) => setModoIa(e.target.value)}
                    className="w-full rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-900"
                  >
                    <option value="oficio">Oficio formal SERVIU / SEREMI</option>
                    <option value="comunicado">Comunicado a familias (WhatsApp / Asamblea)</option>
                    <option value="diagnostico">Informe diagnóstico del comité</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-zinc-600 mb-1">
                    Grupo objetivo de familias
                  </label>
                  <select
                    value={segmentoIa}
                    onChange={(e) => setSegmentoIa(e.target.value)}
                    className="w-full rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-900"
                  >
                    <option value="falta_ahorro">Con brecha de ahorro o sin cuenta</option>
                    <option value="observados">Observadas o bloqueadas</option>
                    <option value="casos_especiales">Casos especiales (Adulto Mayor / Discapacidad / Etnia)</option>
                    <option value="todos">Nómina completa del comité</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-zinc-600 mb-1">
                    Contexto o solicitud específica (opcional)
                  </label>
                  <textarea
                    rows={3}
                    value={instruccionIa}
                    onChange={(e) => setInstruccionIa(e.target.value)}
                    placeholder="Ej: Solicitar exención de ahorro por familias de campamento catastrado o citar a entrega de cartolas este viernes."
                    className="w-full rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-900"
                  />
                </div>

                <button
                  type="submit"
                  disabled={generandoIa}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-md bg-zinc-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50 cursor-pointer"
                >
                  {generandoIa ? <Loader2 size={13} className="animate-spin" /> : <FileText size={13} />}
                  Redactar con datos del comité
                </button>
              </form>

              <div className="lg:col-span-8 rounded-lg border border-zinc-200/80 bg-white p-4 shadow-2xs space-y-3">
                {!borradorIa ? (
                  <div className="py-16 text-center text-xs text-zinc-500">
                    Selecciona el tipo de documento y segmento a la izquierda para redactar un oficio con anexo de RUTs o un comunicado listo para terreno.
                  </div>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 pb-2.5">
                      <div>
                        <div className="text-xs font-semibold text-zinc-900">
                          {borradorIa.titulo}
                        </div>
                        <div className="text-[11px] text-zinc-500">
                          Incluye {borradorIa.destinatarios_count} familias filtradas del padrón
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard.writeText(borradorIa.texto);
                            setAviso({ tipo: "ok", texto: "Texto copiado al portapapeles." });
                          }}
                          className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50 cursor-pointer"
                        >
                          <Copy size={12} />
                          Copiar texto
                        </button>
                        <button
                          type="button"
                          onClick={descargarOficioDoc}
                          className="inline-flex items-center gap-1 rounded-md bg-zinc-900 px-3 py-1 text-xs font-medium text-white hover:bg-zinc-800 cursor-pointer"
                        >
                          <Download size={12} />
                          Descargar Word (.doc)
                        </button>
                      </div>
                    </div>

                    <textarea
                      rows={13}
                      value={borradorIa.texto}
                      onChange={(e) => setBorradorIa((b) => ({ ...b, texto: e.target.value }))}
                      className="w-full rounded-md border border-zinc-200 bg-zinc-50/40 p-3 font-sans text-xs leading-relaxed text-zinc-900 focus:bg-white focus:outline-none"
                    />
                  </>
                )}
              </div>
            </div>
          )}

          {/* PESTAÑA 6: IMPORTAR EXCEL / CREAR Y ADMINISTRAR COMITÉS */}
          {tab === "importar" && (
            <div className="space-y-4">
              <div className="inline-flex rounded-lg border border-zinc-200/80 bg-zinc-100 p-0.5">
                <button
                  type="button"
                  onClick={() => setSubTabImportar("excel")}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer ${
                    subTabImportar === "excel"
                      ? "bg-white text-zinc-900 shadow-2xs"
                      : "text-zinc-600 hover:text-zinc-900"
                  }`}
                >
                  Subir nómina Excel (Crear / Actualizar Comité)
                </button>
                <button
                  type="button"
                  onClick={() => setSubTabImportar("comites")}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer ${
                    subTabImportar === "comites"
                      ? "bg-white text-zinc-900 shadow-2xs"
                      : "text-zinc-600 hover:text-zinc-900"
                  }`}
                >
                  Directorio de Comités ({comites.length})
                </button>
              </div>

              {subTabImportar === "excel" ? (
                <Importar
                  initialProyecto={proyectoActivo?.nombre || comiteActivo?.proyecto || ""}
                  onVerPadron={(destino) => {
                    cargarPanel(destino || comiteParam);
                    if (destino) cambiarComite(destino);
                    cambiarTab("embudo");
                  }}
                />
              ) : (
                <GestionComites
                  onSelectComite={(nombreCom) => {
                    if (nombreCom) cambiarComite(nombreCom);
                    cambiarTab("embudo");
                  }}
                />
              )}
            </div>
          )}
        </>
      )}

      {/* DRAWER LATERAL DE GESTIÓN RÁPIDA DEL SOCIO */}
      {socioActivo && formSocio && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div
            className="fixed inset-0 bg-zinc-950/25 backdrop-blur-[1px]"
            onClick={() => setSocioActivo(null)}
          />
          <form
            onSubmit={handleGuardarSocio}
            className="relative z-10 flex h-full w-full max-w-lg flex-col border-l border-zinc-200 bg-white shadow-2xl"
          >
            <div className="flex items-start justify-between border-b border-zinc-200 px-5 py-4">
              <div>
                <div className="font-mono text-xs text-zinc-500">
                  {socioActivo.rut} · {socioActivo.comite_nombre}
                </div>
                <h2 className="text-base font-semibold text-zinc-900">{socioActivo.nombre}</h2>
              </div>
              <div className="flex items-center gap-2">
                <Link
                  to={`/personas/${socioActivo.id}`}
                  className="inline-flex items-center gap-1 rounded border border-zinc-200 px-2 py-1 text-[11px] font-medium text-zinc-600 hover:bg-zinc-50"
                >
                  Ficha completa <ExternalLink size={11} />
                </Link>
                <button
                  type="button"
                  onClick={() => setSocioActivo(null)}
                  className="rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 cursor-pointer"
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
              {/* Alertas activas con botón Resolver */}
              {socioActivo.alertas?.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                    Alertas Activas ({socioActivo.alertas.length})
                  </div>
                  {socioActivo.alertas.map((al) => (
                    <div
                      key={al.id}
                      className="flex items-center justify-between gap-2 rounded-md border border-amber-200 bg-amber-50/60 px-3 py-2"
                    >
                      <div>
                        <div className="font-semibold text-amber-900">{al.titulo}</div>
                        {al.detalle && <div className="text-[11px] text-amber-800">{al.detalle}</div>}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleGuardarSocio(null, { resolver_alerta_id: al.id })}
                        className="shrink-0 rounded border border-amber-300 bg-white px-2 py-1 text-[11px] font-medium text-amber-900 hover:bg-amber-100 cursor-pointer"
                      >
                        Resolver
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {/* Evaluación Normativa del Socio */}
              <div className="rounded-md border border-zinc-200 bg-zinc-50/70 px-3 py-2 text-[11px] space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-zinc-900">
                    {socioActivo.vivienda_tipo || "Vivienda Tipo"}
                  </span>
                  <span className="font-mono text-zinc-600">
                    % efectivo:{" "}
                    <strong>
                      {socioActivo.pct_efectivo !== null && socioActivo.pct_efectivo !== undefined
                        ? `${socioActivo.pct_efectivo}% (${socioActivo.fuente_pct})`
                        : "Pendiente"}
                    </strong>
                    {" · "}Ahorro mín.: <strong>{formatUf(socioActivo.ahorro_minimo)}</strong>
                  </span>
                </div>
                {socioActivo.criterios_excepcion?.length > 0 && (
                  <div className="text-emerald-800">
                    Excepción legal: {socioActivo.criterios_excepcion.join(", ")}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-zinc-600 mb-1">
                    RUT {socioActivo.rut_pendiente && <span className="text-amber-600">(Pendiente)</span>}
                  </label>
                  <input
                    type="text"
                    placeholder="12.345.678-9"
                    value={formSocio.rut}
                    onChange={(e) => setFormSocio((f) => ({ ...f, rut: e.target.value }))}
                    className="w-full rounded-md border border-zinc-200 px-2.5 py-1.5 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-zinc-600 mb-1">
                    Estado habilitación
                  </label>
                  <select
                    value={formSocio.estado_general}
                    onChange={(e) =>
                      setFormSocio((f) => ({ ...f, estado_general: e.target.value }))
                    }
                    className="w-full rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 font-medium"
                  >
                    <option value="apta">Habilitada (Apta)</option>
                    <option value="observada">Observada</option>
                    <option value="bloqueada">Bloqueada</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-zinc-600 mb-1">
                    Teléfono
                  </label>
                  <input
                    type="text"
                    value={formSocio.telefono}
                    onChange={(e) => setFormSocio((f) => ({ ...f, telefono: e.target.value }))}
                    className="w-full rounded-md border border-zinc-200 px-2.5 py-1.5 font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-4 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-zinc-600 mb-1">
                    RSH (%)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    value={formSocio.rsh_porcentaje}
                    onChange={(e) =>
                      setFormSocio((f) => ({ ...f, rsh_porcentaje: e.target.value }))
                    }
                    className="w-full rounded-md border border-zinc-200 px-2.5 py-1.5 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-zinc-600 mb-1">
                    MINVU Conecta (%)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    value={formSocio.minvu_conecta}
                    onChange={(e) =>
                      setFormSocio((f) => ({ ...f, minvu_conecta: e.target.value }))
                    }
                    className="w-full rounded-md border border-zinc-200 px-2.5 py-1.5 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-zinc-600 mb-1">
                    Ahorro actual (UF)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={formSocio.ahorro_monto}
                    onChange={(e) => setFormSocio((f) => ({ ...f, ahorro_monto: e.target.value }))}
                    className="w-full rounded-md border border-zinc-200 px-2.5 py-1.5 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-zinc-600 mb-1">
                    Integrantes hogar
                  </label>
                  <input
                    type="number"
                    min="1"
                    value={formSocio.integrantes}
                    onChange={(e) => setFormSocio((f) => ({ ...f, integrantes: e.target.value }))}
                    className="w-full rounded-md border border-zinc-200 px-2.5 py-1.5 font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-zinc-600 mb-1">
                    Banco
                  </label>
                  <input
                    type="text"
                    value={formSocio.ahorro_banco}
                    onChange={(e) => setFormSocio((f) => ({ ...f, ahorro_banco: e.target.value }))}
                    className="w-full rounded-md border border-zinc-200 px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-zinc-600 mb-1">
                    N° Cuenta Ahorro
                  </label>
                  <input
                    type="text"
                    value={formSocio.ahorro_cuenta}
                    onChange={(e) => setFormSocio((f) => ({ ...f, ahorro_cuenta: e.target.value }))}
                    className="w-full rounded-md border border-zinc-200 px-2.5 py-1.5 font-mono"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-4 pt-1">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formSocio.persona_mayor}
                    onChange={(e) =>
                      setFormSocio((f) => ({ ...f, persona_mayor: e.target.checked }))
                    }
                  />
                  <span>Adulto Mayor</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formSocio.discapacidad}
                    onChange={(e) =>
                      setFormSocio((f) => ({ ...f, discapacidad: e.target.checked }))
                    }
                  />
                  <span>Discapacidad</span>
                </label>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-zinc-600 mb-1">
                  Observaciones permanentes de la carpeta
                </label>
                <textarea
                  rows={2}
                  value={formSocio.observacion_social}
                  onChange={(e) =>
                    setFormSocio((f) => ({ ...f, observacion_social: e.target.value }))
                  }
                  className="w-full rounded-md border border-zinc-200 px-2.5 py-1.5"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-zinc-600 mb-1">
                  Registrar nueva gestión en bitácora
                </label>
                <input
                  type="text"
                  placeholder="Ej: Envió comprobante de depósito por WhatsApp"
                  value={formSocio.nueva_observacion}
                  onChange={(e) =>
                    setFormSocio((f) => ({ ...f, nueva_observacion: e.target.value }))
                  }
                  className="w-full rounded-md border border-zinc-200 px-2.5 py-1.5"
                />
                {socioActivo.ultima_bitacora && (
                  <div className="mt-1 text-[11px] text-zinc-500">
                    Última gestión: {socioActivo.ultima_bitacora}
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-zinc-200 bg-zinc-50 px-5 py-3">
              <button
                type="button"
                onClick={() => setSocioActivo(null)}
                className="rounded-md border border-zinc-200 bg-white px-3.5 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 cursor-pointer"
              >
                Cerrar
              </button>
              <button
                type="submit"
                disabled={guardandoSocio}
                className="inline-flex items-center gap-1.5 rounded-md bg-zinc-900 px-4 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50 cursor-pointer"
              >
                {guardandoSocio && <Loader2 size={12} className="animate-spin" />}
                Guardar cambios
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
