import {
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Layers,
  Loader2,
  Maximize2,
  Minimize2,
  MonitorPlay,
  Presentation,
  Users,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api/client.js";

function formatUf(val) {
  if (val === null || val === undefined || Number.isNaN(Number(val))) return "0,00 UF";
  return `${Number(val).toLocaleString("es-CL", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} UF`;
}

/**
 * Serializa un nodo <svg> a PNG en alta resolución (3x) para embeber en .docx.
 */
async function svgToHighResPng(svgEl, scale = 3) {
  if (!svgEl) return null;
  try {
    const clone = svgEl.cloneNode(true);
    const vb = svgEl.viewBox?.baseVal;
    const width = vb && vb.width ? vb.width : svgEl.clientWidth || 560;
    const height = vb && vb.height ? vb.height : svgEl.clientHeight || 280;
    clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    clone.setAttribute("width", String(width));
    clone.setAttribute("height", String(height));

    const xml = new XMLSerializer().serializeToString(clone);
    const svgBlob = new Blob([xml], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(svgBlob);

    const img = new Image();
    const dataUrl = await new Promise((resolve) => {
      img.onload = () => {
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(width * scale);
        canvas.height = Math.round(height * scale);
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.scale(scale, scale);
        ctx.drawImage(img, 0, 0, width, height);
        URL.revokeObjectURL(url);
        resolve(canvas.toDataURL("image/png"));
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        resolve(null);
      };
      img.src = url;
    });
    return dataUrl;
  } catch {
    return null;
  }
}

/* ============================================================================
 * GRÁFICOS SVG VECTORIALES DE ALTA PRECISIÓN
 * ==========================================================================*/

function DonutHabilitacionChart({
  items,
  total,
  aptosPct,
  centerLabel = "Habilitadas",
  svgRef,
}) {
  const size = 210;
  const cx = 105;
  const cy = 105;
  const r = 74;
  const circ = 2 * Math.PI * r;

  let offset = 0;
  const segments = (items || []).map((item) => {
    const frac = total > 0 ? item.valor / total : 0;
    const len = frac * circ;
    const seg = { ...item, len, offset };
    offset += len;
    return seg;
  });

  return (
    <div className="flex flex-col sm:flex-row items-center gap-6">
      <svg
        ref={svgRef}
        viewBox="0 0 210 210"
        className="w-48 h-48 shrink-0 select-none"
        role="img"
        aria-label="Distribución de habilitación"
      >
        <circle cx={cx} cy={cy} r={r} fill="none" stroke="#f4f4f5" strokeWidth="24" />
        {total > 0 &&
          segments.map(
            (s) =>
              s.len > 0 && (
                <circle
                  key={s.key}
                  cx={cx}
                  cy={cy}
                  r={r}
                  fill="none"
                  stroke={s.color}
                  strokeWidth="24"
                  strokeDasharray={`${s.len} ${circ - s.len}`}
                  strokeDashoffset={-s.offset}
                  transform={`rotate(-90 ${cx} ${cy})`}
                />
              )
          )}
        <text
          x={cx}
          y={cy - 4}
          textAnchor="middle"
          fontSize="28"
          fontWeight="700"
          fill="#18181b"
          fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
        >
          {aptosPct}%
        </text>
        <text
          x={cx}
          y={cy + 16}
          textAnchor="middle"
          fontSize="11"
          fontWeight="500"
          fill="#71717a"
          fontFamily="system-ui, -apple-system, sans-serif"
        >
          {centerLabel} ({total})
        </text>
      </svg>

      <div className="flex-1 w-full space-y-2.5">
        {(items || []).map((item) => (
          <div key={item.key} className="space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span className="inline-flex items-center gap-2 font-medium text-zinc-800">
                <span
                  className="inline-block h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: item.color }}
                />
                {item.label}
              </span>
              <span className="font-mono font-semibold text-zinc-900 tnum">
                {item.valor}{" "}
                <span className="text-zinc-400 font-normal">({item.pct}%)</span>
              </span>
            </div>
            <div className="h-2 w-full rounded-full bg-zinc-100 overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-500"
                style={{
                  width: `${Math.max(item.pct, item.valor > 0 ? 3 : 0)}%`,
                  backgroundColor: item.color,
                }}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function HorizontalBarSvgChart({ items, barColor = "#18181b", svgRef, emptyText = "Sin datos" }) {
  const list = items || [];
  const maxVal = Math.max(1, ...list.map((i) => i.valor || 0));
  const rowH = 38;
  const width = 540;
  const height = Math.max(120, list.length * rowH + 16);
  const labelW = 215;
  const barAreaW = 225;

  if (list.length === 0) {
    return <div className="py-10 text-center text-xs text-zinc-400">{emptyText}</div>;
  }

  return (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${width} ${height}`}
      className="w-full h-auto select-none"
      role="img"
    >
      {list.map((item, idx) => {
        const y = 10 + idx * rowH;
        const bw = item.valor > 0 ? Math.max(6, (item.valor / maxVal) * barAreaW) : 0;
        const fill = item.color || barColor;
        const label =
          item.label.length > 30 ? `${item.label.slice(0, 29)}…` : item.label;
        return (
          <g key={item.label}>
            <text
              x={0}
              y={y + 17}
              fontSize="12"
              fontWeight="500"
              fill="#27272a"
              fontFamily="system-ui, -apple-system, sans-serif"
            >
              {label}
            </text>
            <rect
              x={labelW}
              y={y + 5}
              width={barAreaW}
              height={16}
              rx={4}
              fill="#f4f4f5"
            />
            {bw > 0 && (
              <rect
                x={labelW}
                y={y + 5}
                width={bw}
                height={16}
                rx={4}
                fill={fill}
              />
            )}
            <text
              x={width - 4}
              y={y + 17}
              textAnchor="end"
              fontSize="12"
              fontWeight="600"
              fill="#18181b"
              fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
            >
              {item.valor} ({item.pct}%)
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function VerticalColumnSvgChart({
  items,
  colorResolver,
  svgRef,
  height = 240,
}) {
  const list = items || [];
  const width = 540;
  const padTop = 28;
  const padBottom = 42;
  const padLeft = 18;
  const padRight = 18;
  const plotH = height - padTop - padBottom;
  const plotW = width - padLeft - padRight;
  const maxVal = Math.max(1, ...list.map((i) => i.valor || 0));
  const colStep = list.length > 0 ? plotW / list.length : plotW;
  const barW = Math.min(46, Math.max(20, colStep * 0.56));

  return (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${width} ${height}`}
      className="w-full h-auto select-none"
      role="img"
    >
      {/* Líneas guía horizontales */}
      {[0.25, 0.5, 0.75, 1].map((frac) => {
        const y = padTop + plotH * (1 - frac);
        return (
          <line
            key={frac}
            x1={padLeft}
            x2={width - padRight}
            y1={y}
            y2={y}
            stroke="#f4f4f5"
            strokeWidth="1"
          />
        );
      })}
      <line
        x1={padLeft}
        x2={width - padRight}
        y1={padTop + plotH}
        y2={padTop + plotH}
        stroke="#e4e4e7"
        strokeWidth="1"
      />

      {list.map((item, idx) => {
        const cx = padLeft + colStep * idx + colStep / 2;
        const bh = item.valor > 0 ? Math.max(4, (item.valor / maxVal) * plotH) : 0;
        const by = padTop + plotH - bh;
        const fill = colorResolver ? colorResolver(item, idx) : "#18181b";

        return (
          <g key={item.label}>
            {bh > 0 && (
              <rect
                x={cx - barW / 2}
                y={by}
                width={barW}
                height={bh}
                rx={5}
                fill={fill}
              />
            )}
            <text
              x={cx}
              y={by - 6}
              textAnchor="middle"
              fontSize="11.5"
              fontWeight="700"
              fill="#18181b"
              fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
            >
              {item.valor}
            </text>
            <text
              x={cx}
              y={padTop + plotH + 16}
              textAnchor="middle"
              fontSize="10.5"
              fontWeight="500"
              fill="#52525b"
              fontFamily="system-ui, -apple-system, sans-serif"
            >
              {item.label}
            </text>
            <text
              x={cx}
              y={padTop + plotH + 30}
              textAnchor="middle"
              fontSize="9.5"
              fill="#a1a1aa"
              fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
            >
              {item.pct}%
            </text>
          </g>
        );
      })}
    </svg>
  );
}

/* ============================================================================
 * COMPONENTE PRINCIPAL DE MÉTRICAS Y PRESENTACIÓN
 * ==========================================================================*/

export default function AreaSocialMetricas({
  metricas,
  comiteParam,
  subcomiteId,
  onIrANomina,
}) {
  const containerRef = useRef(null);
  const svgGeneroRef = useRef(null);
  const svgEdadesRef = useRef(null);
  const svgRshRef = useRef(null);
  const svgAhorroRef = useRef(null);
  const svgSocialRef = useRef(null);
  const svgDemografiaRef = useRef(null);

  const [isFullscreen, setIsFullscreen] = useState(false);
  const [modoSlides, setModoSlides] = useState(false);
  const [slideIdx, setSlideIdx] = useState(0);
  const [exportandoDocx, setExportandoDocx] = useState(false);
  const [notasPresentador, setNotasPresentador] = useState("");
  const [mostrarNotas, setMostrarNotas] = useState(false);
  const [avisoLocal, setAvisoLocal] = useState("");

  const slides = useMemo(
    () => [
      { id: "perfil", titulo: "Perfil Sociodemográfico" },
      { id: "composicion", titulo: "Composición Familiar y Hogares" },
      { id: "inclusion", titulo: "Inclusión Social y Grupos Prioritarios" },
      { id: "territorio", titulo: "Estratificación RSH, Territorio y Ahorro" },
    ],
    []
  );

  // Sincroniza estado de pantalla completa nativa
  useEffect(() => {
    const onFsChange = () => {
      const activo = Boolean(document.fullscreenElement);
      setIsFullscreen(activo);
      if (activo) {
        setModoSlides(true);
      }
    };
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  // Navegación por teclado en modo presentación / diapositivas
  useEffect(() => {
    if (!isFullscreen && !modoSlides) return;
    const onKey = (e) => {
      if (e.key === "ArrowRight" || e.key === "PageDown") {
        setSlideIdx((prev) => Math.min(slides.length - 1, prev + 1));
      } else if (e.key === "ArrowLeft" || e.key === "PageUp") {
        setSlideIdx((prev) => Math.max(0, prev - 1));
      } else if (e.key === "Escape" && !document.fullscreenElement) {
        setIsFullscreen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isFullscreen, modoSlides, slides.length]);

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
    setModoSlides(true);
    setSlideIdx(0);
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

  async function handleExportarDocx() {
    setExportandoDocx(true);
    setAvisoLocal("");
    try {
      const [
        pngGenero,
        pngEdades,
        pngDemo,
        pngSocial,
        pngRsh,
        pngAhorro,
      ] = await Promise.all([
        svgToHighResPng(svgGeneroRef.current, 3),
        svgToHighResPng(svgEdadesRef.current, 3),
        svgToHighResPng(svgDemografiaRef.current, 3),
        svgToHighResPng(svgSocialRef.current, 3),
        svgToHighResPng(svgRshRef.current, 3),
        svgToHighResPng(svgAhorroRef.current, 3),
      ]);

      const charts = {};
      if (pngGenero) charts.genero = pngGenero;
      if (pngEdades) charts.edades = pngEdades;
      if (pngDemo) charts.demografia = pngDemo;
      if (pngSocial) charts.social = pngSocial;
      if (pngRsh) charts.rsh = pngRsh;
      if (pngAhorro) charts.ahorro = pngAhorro;

      const res = await api.post(
        "/area-social/exportar-metricas-docx/",
        {
          comite: comiteParam || "__all__",
          subcomite: subcomiteId || "",
          charts,
          notas_adicionales: notasPresentador,
        },
        { responseType: "blob" }
      );

      const disposition = res.headers?.["content-disposition"] || "";
      const match = disposition.match(/filename="?([^"]+)"?/i);
      const filename = match ? match[1] : "Informe_Social_Comite.docx";

      const url = URL.createObjectURL(res.data);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setAvisoLocal("Informe Word (.docx) exportado en alta resolución.");
    } catch (err) {
      console.error(err);
      setAvisoLocal("No se pudo generar el informe .docx. Reintenta en unos segundos.");
    } finally {
      setExportandoDocx(false);
    }
  }

  if (!metricas) {
    return (
      <div className="rounded-lg border border-zinc-200 bg-white p-10 text-center text-xs text-zinc-500">
        Cargando métricas exactas y análisis social...
      </div>
    );
  }

  const { contexto, kpis, habilitacion, brechas, rsh_tramos, ahorro, social, cobertura = {}, completitud, analisis_texto } =
    metricas;

  const fmtCobertura = (key, fallbackTotal) => {
    const c = cobertura?.[key];
    if (!c) return `Base: ${fallbackTotal ?? 0} registros`;
    if (c.sin_dato > 0) {
      return `Base: ${c.con_dato} con dato (${c.pct}%) · ${c.sin_dato} sin registro`;
    }
    return `Base: ${c.con_dato} con dato (100%)`;
  };

  const mostrarSlide = (idx) => !modoSlides || slideIdx === idx;

  return (
    <div
      ref={containerRef}
      className={
        isFullscreen && !document.fullscreenElement
          ? "fixed inset-0 z-50 overflow-y-auto bg-zinc-50 p-6 sm:p-8"
          : isFullscreen
            ? "min-h-screen overflow-y-auto bg-zinc-50 p-6 sm:p-8"
            : "space-y-4"
      }
    >
      {/* Barra mínima estilo Stripe/Apple (en pantalla completa muestra el título del comité) */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        {isFullscreen ? (
          <div className="min-w-0">
            <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
              {contexto.subtitulo} · Corte al {contexto.fecha_corte}
            </div>
            <h2 className="text-lg font-semibold tracking-tight text-zinc-900 truncate">
              {contexto.titulo}
            </h2>
          </div>
        ) : (
          <div className="flex items-center gap-3">
            <div className="inline-flex rounded-lg bg-zinc-100 p-0.5 border border-zinc-200/60">
              <button
                type="button"
                onClick={() => setModoSlides(false)}
                className={`rounded-md px-3 py-1 text-xs font-medium transition-all cursor-pointer ${
                  !modoSlides
                    ? "bg-white text-zinc-900 shadow-2xs"
                    : "text-zinc-500 hover:text-zinc-900"
                }`}
              >
                Panel
              </button>
              <button
                type="button"
                onClick={() => {
                  setModoSlides(true);
                  setSlideIdx(0);
                }}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium transition-all cursor-pointer ${
                  modoSlides
                    ? "bg-white text-zinc-900 shadow-2xs"
                    : "text-zinc-500 hover:text-zinc-900"
                }`}
              >
                <Presentation size={12} />
                Diapositivas
              </button>
            </div>
            <span className="hidden sm:inline text-[11px] text-zinc-400">
              Corte {contexto.fecha_corte}
            </span>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          {isFullscreen && (
            <div className="inline-flex rounded-lg bg-zinc-100 p-0.5 border border-zinc-200/60 mr-1">
              <button
                type="button"
                onClick={() => setModoSlides(false)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer ${
                  !modoSlides ? "bg-white text-zinc-900 shadow-2xs" : "text-zinc-500"
                }`}
              >
                Panel
              </button>
              <button
                type="button"
                onClick={() => {
                  setModoSlides(true);
                  setSlideIdx(0);
                }}
                className={`rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer ${
                  modoSlides ? "bg-white text-zinc-900 shadow-2xs" : "text-zinc-500"
                }`}
              >
                Diapositivas
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => setMostrarNotas((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
              mostrarNotas
                ? "border-zinc-900 bg-zinc-50 text-zinc-900"
                : "border-zinc-200/80 bg-white text-zinc-600 hover:text-zinc-900 hover:bg-zinc-50"
            }`}
          >
            <FileText size={13} />
            Notas
          </button>

          <button
            type="button"
            onClick={toggleFullscreen}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200/80 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:text-zinc-900 hover:bg-zinc-50 transition-colors cursor-pointer"
          >
            {isFullscreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
            {isFullscreen ? "Salir" : "Pantalla completa"}
          </button>

          <button
            type="button"
            onClick={handleExportarDocx}
            disabled={exportandoDocx}
            className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-60 transition-colors cursor-pointer shadow-2xs"
          >
            {exportandoDocx ? (
              <Loader2 size={13} className="animate-spin" />
            ) : (
              <Download size={13} />
            )}
            {exportandoDocx ? "Generando .docx..." : "Exportar .docx"}
          </button>
        </div>
      </div>

      {avisoLocal && (
        <div className="rounded-md border border-emerald-200 bg-emerald-50/70 px-3.5 py-2 text-xs text-emerald-900">
          {avisoLocal}
        </div>
      )}

      {mostrarNotas && (
        <div className="rounded-lg border border-zinc-200 bg-white p-3.5 shadow-2xs space-y-2">
          <div className="flex items-center justify-between">
            <label className="text-xs font-semibold text-zinc-900">
              Observaciones del Equipo Social (se incluirán en el .docx exportado)
            </label>
            <span className="text-[11px] text-zinc-400">Opcional</span>
          </div>
          <textarea
            rows={3}
            value={notasPresentador}
            onChange={(e) => setNotasPresentador(e.target.value)}
            placeholder="Ej: Acuerdos de asamblea Ecobarrio, plazos de ahorro acordados con directiva, requerimientos SERVIU..."
            className="w-full rounded-md border border-zinc-200 px-3 py-2 text-xs text-zinc-800 focus:border-zinc-900 focus:outline-none"
          />
        </div>
      )}

      {/* Navegador de diapositivas */}
      {modoSlides && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-200 bg-white px-4 py-2.5 shadow-2xs">
          <div className="flex items-center gap-1.5 overflow-x-auto">
            {slides.map((s, idx) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setSlideIdx(idx)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                  slideIdx === idx
                    ? "bg-zinc-900 text-white"
                    : "text-zinc-600 hover:bg-zinc-100"
                }`}
              >
                {idx + 1}. {s.titulo}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={slideIdx === 0}
              onClick={() => setSlideIdx((p) => Math.max(0, p - 1))}
              className="rounded-md border border-zinc-200 p-1.5 text-zinc-700 hover:bg-zinc-50 disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft size={14} />
            </button>
            <span className="font-mono text-xs text-zinc-600 px-1 tnum">
              {slideIdx + 1} / {slides.length}
            </span>
            <button
              type="button"
              disabled={slideIdx === slides.length - 1}
              onClick={() => setSlideIdx((p) => Math.min(slides.length - 1, p + 1))}
              className="rounded-md border border-zinc-200 p-1.5 text-zinc-700 hover:bg-zinc-50 disabled:opacity-40 cursor-pointer"
            >
              <ChevronRight size={14} />
            </button>
          </div>
        </div>
      )}

      {/* ====================================================================
          BLOQUE 1: PERFIL SOCIODEMOGRÁFICO (KPIs + GÉNERO + ESTRUCTURA ETARIA)
         ==================================================================== */}
      <div className={mostrarSlide(0) ? "space-y-4" : "sr-only"}>
        <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-zinc-200/70 rounded-xl border border-zinc-200/80 bg-white shadow-2xs">
          {[
            {
              label: "Familias",
              value: kpis.total_familias,
              sub: kpis.total_personas_nucleos
                ? `${kpis.total_personas_nucleos} personas · prom. ${kpis.promedio_integrantes}`
                : "Padrón operativo activo",
              accent: "text-zinc-900",
            },
            {
              label: "Jefatura Femenina",
              value: `${kpis.jefatura_femenina ?? 0}`,
              badge: `${kpis.jefatura_femenina_pct ?? 0}%`,
              sub: `De ${kpis.total_familias} familias del comité`,
              accent: "text-zinc-900",
            },
            {
              label: "Edad Promedio",
              value: kpis.edad_promedio ? `${kpis.edad_promedio} años` : "—",
              sub: `${kpis.persona_mayor ?? 0} personas mayores (60+)`,
              accent: "text-zinc-900",
            },
            {
              label: "Familias con Hijos",
              value: `${kpis.familias_con_hijos ?? 0}`,
              badge: `${kpis.familias_con_hijos_pct ?? 0}%`,
              sub: `${kpis.total_hijos ?? 0} hijos declarados en núcleos`,
              accent: "text-zinc-900",
            },
          ].map((k) => (
            <div key={k.label} className="px-5 py-4">
              <div className="flex items-center justify-between text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                <span>{k.label}</span>
                {k.badge && (
                  <span className="font-mono text-[11px] font-semibold text-zinc-700 tnum">
                    {k.badge}
                  </span>
                )}
              </div>
              <div className={`mt-1 font-mono text-2xl font-semibold tracking-tight tnum ${k.accent}`}>
                {k.value}
              </div>
              <div className="mt-0.5 text-[11px] text-zinc-500">{k.sub}</div>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-lg border border-zinc-200/80 bg-white p-5 shadow-2xs space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-zinc-900">
                  Distribución por Género y Jefatura
                </h3>
                <p className="text-[11px] text-zinc-500">
                  {fmtCobertura("genero", kpis.total_familias)}
                </p>
              </div>
              {onIrANomina && (
                <button
                  type="button"
                  onClick={() => onIrANomina("todos")}
                  className="text-[11px] font-medium text-zinc-600 hover:text-zinc-900 cursor-pointer"
                >
                  Ver nómina →
                </button>
              )}
            </div>
            <DonutHabilitacionChart
              items={social.genero_donut}
              total={cobertura?.genero?.con_dato ?? kpis.total_familias}
              aptosPct={kpis.jefatura_femenina_pct ?? 0}
              centerLabel="Jefatura Fem."
              svgRef={svgGeneroRef}
            />
          </div>

          <div className="rounded-lg border border-zinc-200/80 bg-white p-5 shadow-2xs space-y-3">
            <div>
              <h3 className="text-sm font-semibold text-zinc-900">
                Estructura Etaria de Postulantes
              </h3>
              <p className="text-[11px] text-zinc-500">
                Promedio {kpis.edad_promedio ? `${kpis.edad_promedio} años` : "—"} · {fmtCobertura("edad", kpis.total_familias)}
              </p>
            </div>
            <HorizontalBarSvgChart
              items={social.edades}
              barColor="#18181b"
              svgRef={svgEdadesRef}
            />
          </div>
        </div>
      </div>

      {/* ====================================================================
          BLOQUE 2: COMPOSICIÓN FAMILIAR Y HOGARES
         ==================================================================== */}
      <div className={mostrarSlide(1) ? "space-y-4" : "sr-only"}>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-lg border border-zinc-200/80 bg-white p-5 shadow-2xs space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-zinc-900">
                  Tamaño del Grupo Familiar (Integrantes)
                </h3>
                <p className="text-[11px] text-zinc-500">
                  {kpis.total_personas_nucleos} personas · Promedio:{" "}
                  {kpis.promedio_integrantes ?? "—"} int./familia · {fmtCobertura("integrantes", kpis.total_familias)}
                </p>
              </div>
              <Users size={16} className="text-zinc-400" />
            </div>
            <VerticalColumnSvgChart
              items={social.integrantes}
              svgRef={svgDemografiaRef}
              colorResolver={(item) =>
                item.label === "Sin dato" ? "#a1a1aa" : "#18181b"
              }
            />
          </div>

          <div className="rounded-lg border border-zinc-200/80 bg-white p-5 shadow-2xs space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-zinc-900">
                  Estado Civil y Tipología de Hogar
                </h3>
                <p className="text-[11px] text-zinc-500">
                  {kpis.familias_con_hijos ?? 0} familias con hijos ({kpis.familias_con_hijos_pct ?? 0}%) · {kpis.total_hijos ?? 0} hijos
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 mb-2">
                  Estado Civil
                </div>
                <div className="space-y-1.5">
                  {(social.estado_civil || []).length === 0 ? (
                    <div className="text-xs text-zinc-400">Sin datos registrados</div>
                  ) : (
                    social.estado_civil.slice(0, 6).map((ec) => (
                      <div key={ec.label} className="flex justify-between text-xs py-0.5 border-b border-zinc-100 last:border-0">
                        <span className="text-zinc-700 truncate pr-2">{ec.label}</span>
                        <span className="font-mono font-semibold text-zinc-900 tnum">
                          {ec.valor} ({ec.pct}%)
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 mb-2">
                  Tipología Familiar
                </div>
                <div className="space-y-1.5">
                  {(social.tipos_familia || []).length === 0 ? (
                    <div className="text-xs text-zinc-400">Sin tipología declarada</div>
                  ) : (
                    social.tipos_familia.slice(0, 6).map((tf) => (
                      <div key={tf.label} className="flex justify-between text-xs py-0.5 border-b border-zinc-100 last:border-0">
                        <span className="text-zinc-700 truncate pr-2">{tf.label}</span>
                        <span className="font-mono font-semibold text-zinc-900 tnum">
                          {tf.valor} ({tf.pct}%)
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ====================================================================
          BLOQUE 3: INCLUSIÓN SOCIAL, VULNERABILIDAD Y SÍNTESIS
         ==================================================================== */}
      <div className={mostrarSlide(2) ? "space-y-4" : "sr-only"}>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-lg border border-zinc-200/80 bg-white p-5 shadow-2xs space-y-3">
            <div>
              <h3 className="text-sm font-semibold text-zinc-900">
                Grupos Prioritarios y Condiciones de Vulnerabilidad
              </h3>
              <p className="text-[11px] text-zinc-500">
                {kpis.casos_especiales} familias ({kpis.casos_especiales_pct}%) con al menos una condición prioritaria
              </p>
            </div>
            <HorizontalBarSvgChart
              items={social.grupos_prioritarios}
              barColor="#2563eb"
              svgRef={svgSocialRef}
            />
          </div>

          <div className="rounded-lg border border-zinc-200/80 bg-white p-5 shadow-2xs space-y-3">
            <div>
              <h3 className="text-sm font-semibold text-zinc-900">
                Síntesis Sociodemográfica del Comité
              </h3>
              <p className="text-[11px] text-zinc-500">
                Lectura ejecutiva con cifras reales para asambleas y presentaciones
              </p>
            </div>
            <div className="rounded-md border border-zinc-200/70 bg-zinc-50/70 p-4 text-xs text-zinc-800 leading-relaxed whitespace-pre-line">
              {analisis_texto}
            </div>
            {social.etnias?.length > 0 && (
              <div className="pt-1">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 mb-1.5">
                  Pueblos Originarios ({kpis.etnia_count ?? 0} familias · {kpis.etnia_pct ?? 0}%)
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {social.etnias.map((et) => (
                    <span
                      key={et.label}
                      className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-white px-2.5 py-1 text-[11px] font-medium text-zinc-800"
                    >
                      {et.label}:{" "}
                      <span className="font-mono font-semibold tnum">{et.valor}</span>
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ====================================================================
          BLOQUE 4: ESTRATIFICACIÓN RSH, TERRITORIO Y AHORRO UF
         ==================================================================== */}
      <div className={mostrarSlide(3) ? "space-y-4" : "sr-only"}>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-lg border border-zinc-200/80 bg-white p-5 shadow-2xs space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-zinc-900">
                  Estratificación Socioeconómica (RSH Efectivo)
                </h3>
                <p className="text-[11px] text-zinc-500">
                  Promedio: {kpis.rsh_promedio ?? "—"}% · {fmtCobertura("rsh", kpis.total_familias)}
                </p>
              </div>
              <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-emerald-800 tnum">
                ≤40%: {kpis.rsh_preferente_pct}%
              </span>
            </div>
            <VerticalColumnSvgChart
              items={rsh_tramos}
              svgRef={svgRshRef}
              colorResolver={(item) => {
                if (item.label === "<= 40%") return "#10b981";
                if (item.label === "Sin RSH") return "#a1a1aa";
                if (item.label === "> 80%" || item.label === "71% - 80%") return "#ef4444";
                return "#f59e0b";
              }}
            />
          </div>

          <div className="rounded-lg border border-zinc-200/80 bg-white p-5 shadow-2xs space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-zinc-900">
                  Ahorro Habitacional Declarado (UF)
                </h3>
                <p className="text-[11px] text-zinc-500">
                  Acumulado: {formatUf(kpis.ahorro_total_uf)} · {fmtCobertura("ahorro", kpis.total_familias)}
                </p>
              </div>
              <span className="rounded-full bg-zinc-100 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-zinc-800 tnum">
                Meta: {formatUf(kpis.meta_total_uf)}
              </span>
            </div>
            <VerticalColumnSvgChart
              items={ahorro.rangos}
              svgRef={svgAhorroRef}
              colorResolver={(item) => {
                if (item.label === "Sin dato" || item.label === "0 UF") return "#a1a1aa";
                if (item.label === "35+ UF" || item.label === "20 - 34,99 UF") return "#10b981";
                if (item.label === "10 - 19,99 UF") return "#3b82f6";
                return "#f59e0b";
              }}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="rounded-lg border border-zinc-200/80 bg-white p-4 shadow-2xs space-y-3">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
              Territorio y Nacionalidad
            </h4>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <div className="text-[11px] font-semibold text-zinc-500 mb-1.5">
                  Comunas {cobertura?.comuna?.sin_dato > 0 ? `(${cobertura.comuna.con_dato} c/dato)` : ""}
                </div>
                <div className="space-y-1">
                  {(social.comunas || []).length === 0 ? (
                    <div className="text-xs text-zinc-400">Sin comuna</div>
                  ) : (
                    social.comunas.slice(0, 5).map((c) => (
                      <div key={c.label} className="flex justify-between text-xs">
                        <span className="text-zinc-700 truncate pr-2">{c.label}</span>
                        <span className="font-mono font-semibold text-zinc-900 tnum">
                          {c.valor} ({c.pct}%)
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
              <div>
                <div className="text-[11px] font-semibold text-zinc-500 mb-1.5">
                  Nacionalidad {cobertura?.nacionalidad?.sin_dato > 0 ? `(${cobertura.nacionalidad.con_dato} c/dato)` : ""}
                </div>
                <div className="space-y-1">
                  {(social.nacionalidad || []).length === 0 ? (
                    <div className="text-xs text-zinc-400">Sin dato</div>
                  ) : (
                    social.nacionalidad.slice(0, 5).map((n) => (
                      <div key={n.label} className="flex justify-between text-xs">
                        <span className="text-zinc-700 truncate pr-2">{n.label}</span>
                        <span className="font-mono font-semibold text-zinc-900 tnum">
                          {n.valor} ({n.pct}%)
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-zinc-200/80 bg-white p-4 shadow-2xs space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                Estado Operativo y Completitud ({kpis.completitud_pct}%)
              </h4>
              <span className="text-[11px] text-zinc-500">
                Brecha ahorro: <strong className="font-mono text-zinc-800 tnum">{formatUf(kpis.brecha_ahorro_uf)}</strong>
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {habilitacion.map((h) => (
                <div key={h.label} className="rounded-md border border-zinc-200/70 bg-zinc-50/70 px-3 py-2">
                  <div className="text-[11px] text-zinc-500">{h.label}</div>
                  <div className="font-mono text-base font-semibold text-zinc-900 tnum">
                    {h.valor} <span className="text-xs font-normal text-zinc-500">({h.pct}%)</span>
                  </div>
                </div>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-x-4 gap-y-1 pt-1 border-t border-zinc-100">
              {completitud.slice(0, 4).map((c) => (
                <div key={c.label} className="flex justify-between text-xs">
                  <span className="text-zinc-600 truncate pr-2">{c.label}</span>
                  <span className="font-mono font-semibold text-zinc-900 tnum">{c.valor}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
