import {
  Calendar,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Database,
  Download,
  FileText,
  FolderOpen,
  ListChecks,
  Loader2,
  Maximize2,
  Milestone,
  Minimize2,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { useCallback, useEffect, useId, useMemo, useState } from "react";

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
  return (
    <span
      className={`inline-block h-1.5 w-1.5 shrink-0 rounded-full ${palette[color] || palette.zinc}`}
    />
  );
}

function diasEntre(fechaA, fechaB) {
  if (!fechaA || !fechaB) return null;
  const a = new Date(`${fechaA}T00:00:00`);
  const b = new Date(`${fechaB}T00:00:00`);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return null;
  return Math.floor((b - a) / (1000 * 60 * 60 * 24));
}

function diasDesdeHoy(fechaStr) {
  if (!fechaStr) return null;
  const hoy = new Date();
  hoy.setHours(0, 0, 0, 0);
  const target = new Date(`${fechaStr}T00:00:00`);
  if (Number.isNaN(target.getTime())) return null;
  return Math.floor((hoy - target) / (1000 * 60 * 60 * 24));
}

function formatMonthYear(fechaStr) {
  if (!fechaStr) return "Sin fecha";
  const d = new Date(`${fechaStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return fechaStr;
  return d.toLocaleDateString("es-CL", { month: "long", year: "numeric" });
}

function formatDayShort(fechaStr) {
  if (!fechaStr) return { day: "—", month: "" };
  const d = new Date(`${fechaStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return { day: "—", month: "" };
  return {
    day: String(d.getDate()).padStart(2, "0"),
    month: d.toLocaleDateString("es-CL", { month: "short" }).replace(".", "").toUpperCase(),
  };
}

function addDaysIso(fechaStr, days) {
  if (!fechaStr) return "";
  const d = new Date(`${fechaStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return "";
  d.setDate(d.getDate() + Number(days || 0));
  return d.toISOString().slice(0, 10);
}

function formatDateCl(fechaStr) {
  if (!fechaStr) return "—";
  const d = new Date(`${fechaStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return fechaStr;
  return d
    .toLocaleDateString("es-CL", { day: "2-digit", month: "short", year: "numeric" })
    .replace(/\./g, "");
}

function getMonthColumns(startIso, endIso) {
  const start = startIso ? new Date(`${startIso}T00:00:00`) : new Date();
  const end = endIso ? new Date(`${endIso}T00:00:00`) : new Date(start.getFullYear() + 2, start.getMonth(), 1);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return [];
  const cols = [];
  const cur = new Date(start.getFullYear(), start.getMonth(), 1);
  const limit = new Date(end.getFullYear(), end.getMonth(), 1);
  let guard = 0;
  while (cur <= limit && guard < 60) {
    const year = cur.getFullYear();
    const month = cur.getMonth();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    cols.push({
      key: `${year}-${String(month + 1).padStart(2, "0")}`,
      year,
      month,
      label: cur.toLocaleDateString("es-CL", { month: "short" }).replace(".", ""),
      startMs: new Date(year, month, 1).getTime(),
      endMs: new Date(year, month, daysInMonth, 23, 59, 59).getTime(),
    });
    cur.setMonth(cur.getMonth() + 1);
    guard += 1;
  }
  return cols;
}

function buildCalendarGrid(year, month) {
  const firstDay = new Date(year, month, 1);
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  // Lunes = 0 ... Domingo = 6
  const startOffset = (firstDay.getDay() + 6) % 7;
  const cells = [];
  for (let i = 0; i < startOffset; i++) {
    const prevDate = new Date(year, month, 1 - (startOffset - i));
    cells.push({
      iso: prevDate.toISOString().slice(0, 10),
      day: prevDate.getDate(),
      inMonth: false,
    });
  }
  for (let d = 1; d <= daysInMonth; d++) {
    const dt = new Date(year, month, d);
    cells.push({
      iso: dt.toISOString().slice(0, 10),
      day: d,
      inMonth: true,
    });
  }
  while (cells.length % 7 !== 0) {
    const nextIdx = cells.length - (startOffset + daysInMonth) + 1;
    const nextDate = new Date(year, month + 1, nextIdx);
    cells.push({
      iso: nextDate.toISOString().slice(0, 10),
      day: nextDate.getDate(),
      inMonth: false,
    });
  }
  return cells;
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function fitCanvasText(ctx, text, maxWidth) {
  const str = String(text || "");
  if (ctx.measureText(str).width <= maxWidth) return str;
  let end = str.length;
  while (end > 1 && ctx.measureText(`${str.slice(0, end)}…`).width > maxWidth) {
    end -= 1;
  }
  return `${str.slice(0, end)}…`;
}

function descargarBlob(blob, filename) {
  if (!blob) return;
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function escapeHtmlDoc(val) {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function createOficioCanvas(tituloFormato, opts) {
  const {
    proyecto,
    actividades,
    inicio,
    fechaPiloto,
    fechaFinObra,
    fechaFinEsc,
    realizadasCount,
    pasPct,
  } = opts;
  const W = 3300;
  const H = 2160;
  const PAD = 72;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const fontSans = 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  const fontMono = 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
  const hoyIso = new Date().toISOString().slice(0, 10);

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = "#71717a";
  ctx.font = `600 20px ${fontSans}`;
  ctx.fillText("PLAN SOCIAL · ENTIDAD PATROCINANTE · CRONOGRAMA MAESTRO", PAD, PAD + 18);

  ctx.fillStyle = "#09090b";
  ctx.font = `700 44px ${fontSans}`;
  ctx.fillText(`${tituloFormato} · ${proyecto?.nombre || "Proyecto"}`, PAD, PAD + 70);

  ctx.textAlign = "right";
  ctx.fillStyle = "#3f3f46";
  ctx.font = `500 22px ${fontMono}`;
  ctx.fillText(
    `Inicio: ${formatDateCl(inicio)}   Piloto: ${formatDateCl(fechaPiloto)}   Término: ${formatDateCl(fechaFinObra)}   CBR: ${formatDateCl(fechaFinEsc)}`,
    W - PAD,
    PAD + 36
  );

  ctx.fillStyle = "#18181b";
  ctx.font = `700 24px ${fontMono}`;
  ctx.fillText(
    `Cumplimiento PAS: ${realizadasCount}/${actividades.length} (${pasPct}%)`,
    W - PAD,
    PAD + 72
  );
  ctx.textAlign = "left";

  // Pie estándar
  const fy = H - PAD + 6;
  const legendItems = [
    { label: "Realizada", color: "#10b981" },
    { label: "Programada", color: "#2563eb" },
    { label: "Reprogramada", color: "#f59e0b" },
    { label: "Cancelada", color: "#f43f5e" },
    { label: "Hoy", color: "#2563eb", line: true },
  ];
  let lx = PAD;
  ctx.font = `500 20px ${fontSans}`;
  legendItems.forEach((item) => {
    if (item.line) {
      ctx.fillStyle = item.color;
      ctx.fillRect(lx, fy - 16, 4, 18);
    } else {
      ctx.fillStyle = item.color;
      ctx.beginPath();
      ctx.arc(lx + 7, fy - 7, 7, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = "#3f3f46";
    ctx.fillText(item.label, lx + 22, fy);
    lx += ctx.measureText(item.label).width + 58;
  });

  ctx.textAlign = "right";
  ctx.fillStyle = "#71717a";
  ctx.font = `500 19px ${fontSans}`;
  ctx.fillText(
    `Formato Oficio Horizontal (330 × 216 mm) · Emitido el ${formatDateCl(hoyIso)} · SIGEP`,
    W - PAD,
    fy
  );
  ctx.textAlign = "left";

  return {
    canvas,
    ctx,
    W,
    H,
    PAD,
    contentTop: PAD + 102,
    contentBottom: H - PAD - 56,
    fontSans,
    fontMono,
    hoyIso,
  };
}

function renderGanttCanvas(opts) {
  const base = createOficioCanvas("Carta Gantt", opts);
  if (!base) return null;
  const { canvas, ctx, W, PAD, contentTop, contentBottom, fontSans, fontMono, hoyIso } = base;
  const {
    actividades,
    inicio,
    fechaPiloto,
    fechaFinObra,
    fechaFinEsc,
    pilotoDias,
    totalObraDias,
    escDias,
  } = opts;

  const tableTop = contentTop;
  const leftW = 720;
  const timelineX = PAD + leftW;
  const timelineW = W - PAD - timelineX;
  const headerH = 88;
  const phaseRowH = inicio ? 50 : 0;
  const bodyTop = tableTop + headerH + phaseRowH;
  const availH = Math.max(contentBottom - bodyTop, 120);
  const rowCount = Math.max(actividades.length, 1);
  const rowH = Math.min(62, Math.max(28, Math.floor(availH / rowCount)));

  ctx.strokeStyle = "#d4d4d8";
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, PAD, tableTop, W - PAD * 2, headerH + phaseRowH + rowCount * rowH, 12);
  ctx.stroke();

  const fechasValidas = actividades.flatMap((a) => [a.fecha_inicio, a.fecha_fin]).filter(Boolean);
  const todasFechas = [inicio, fechaFinEsc, ...fechasValidas].filter(Boolean).sort();
  const minIso = todasFechas[0] || hoyIso;
  const maxIso = todasFechas[todasFechas.length - 1] || addDaysIso(minIso, 630);
  const monthCols = getMonthColumns(minIso, maxIso);
  const rangeStartMs = monthCols[0]?.startMs ?? new Date(`${minIso}T00:00:00`).getTime();
  const rangeEndMs =
    monthCols[monthCols.length - 1]?.endMs ?? new Date(`${maxIso}T23:59:59`).getTime();
  const totalMs = Math.max(rangeEndMs - rangeStartMs, 1);
  const toX = (isoStr) => {
    if (!isoStr) return null;
    const ms = new Date(`${isoStr}T12:00:00`).getTime();
    if (Number.isNaN(ms)) return null;
    return timelineX + Math.max(0, Math.min(1, (ms - rangeStartMs) / totalMs)) * timelineW;
  };

  ctx.fillStyle = "#f4f4f5";
  ctx.fillRect(PAD + 1, tableTop + 1, W - PAD * 2 - 2, headerH);
  ctx.fillStyle = "#52525b";
  ctx.font = `700 20px ${fontSans}`;
  ctx.fillText("PAS / ACTIVIDAD", PAD + 22, tableTop + 52);
  ctx.textAlign = "right";
  ctx.fillText("FECHA", timelineX - 22, tableTop + 52);
  ctx.textAlign = "left";

  const colW = timelineW / Math.max(monthCols.length, 1);
  const yearsMeta = [];
  for (const col of monthCols) {
    const last = yearsMeta[yearsMeta.length - 1];
    if (last && last.year === col.year) last.count += 1;
    else yearsMeta.push({ year: col.year, count: 1 });
  }

  let accCols = 0;
  ctx.strokeStyle = "#e4e4e7";
  ctx.lineWidth = 1.5;
  for (const ym of yearsMeta) {
    const xStart = timelineX + accCols * colW;
    ctx.fillStyle = "#27272a";
    ctx.font = `700 20px ${fontMono}`;
    ctx.fillText(String(ym.year), xStart + 12, tableTop + 30);
    ctx.beginPath();
    ctx.moveTo(xStart, tableTop);
    ctx.lineTo(xStart, tableTop + headerH);
    ctx.stroke();
    accCols += ym.count;
  }

  ctx.beginPath();
  ctx.moveTo(timelineX, tableTop + 44);
  ctx.lineTo(W - PAD, tableTop + 44);
  ctx.stroke();

  monthCols.forEach((col, i) => {
    const cx = timelineX + i * colW;
    ctx.strokeStyle = "#e4e4e7";
    ctx.beginPath();
    ctx.moveTo(cx, tableTop + 44);
    ctx.lineTo(cx, bodyTop + rowCount * rowH);
    ctx.stroke();

    ctx.fillStyle = "#52525b";
    ctx.font = `600 18px ${fontSans}`;
    ctx.textAlign = "center";
    ctx.fillText(col.label.toUpperCase(), cx + colW / 2, tableTop + 72);
    ctx.textAlign = "left";
  });

  ctx.strokeStyle = "#d4d4d8";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(timelineX, tableTop);
  ctx.lineTo(timelineX, tableTop + headerH + phaseRowH + rowCount * rowH);
  ctx.stroke();

  if (inicio) {
    const py = tableTop + headerH;
    ctx.fillStyle = "#fafafa";
    ctx.fillRect(PAD + 1, py, W - PAD * 2 - 2, phaseRowH);
    ctx.fillStyle = "#27272a";
    ctx.font = `700 20px ${fontSans}`;
    ctx.fillText("Fases Contractuales", PAD + 22, py + 32);

    const drawPhase = (x1, x2, bg, border, txtColor, label) => {
      if (x1 === null || x2 === null || x2 <= x1) return;
      const w = Math.max(x2 - x1, 8);
      ctx.fillStyle = bg;
      ctx.strokeStyle = border;
      ctx.lineWidth = 1.5;
      drawRoundedRect(ctx, x1, py + 9, w, phaseRowH - 18, 5);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = txtColor;
      ctx.font = `600 17px ${fontSans}`;
      if (w > 60) ctx.fillText(fitCanvasText(ctx, label, w - 16), x1 + 8, py + 31);
    };

    drawPhase(toX(inicio), toX(fechaPiloto), "#fef3c7", "#f59e0b", "#92400e", `Piloto (${pilotoDias}d)`);
    drawPhase(toX(fechaPiloto), toX(fechaFinObra), "#e4e4e7", "#a1a1aa", "#18181b", `Ejecución de Obras (${totalObraDias}d)`);
    drawPhase(toX(fechaFinObra), toX(fechaFinEsc), "#d1fae5", "#10b981", "#065f46", `CBR (${escDias}d)`);

    ctx.strokeStyle = "#d4d4d8";
    ctx.beginPath();
    ctx.moveTo(PAD, py + phaseRowH);
    ctx.lineTo(W - PAD, py + phaseRowH);
    ctx.stroke();
  }

  [
    { iso: inicio, color: "#71717a" },
    { iso: fechaPiloto, color: "#f59e0b" },
    { iso: fechaFinObra, color: "#52525b" },
    { iso: fechaFinEsc, color: "#10b981" },
    { iso: hoyIso, color: "#2563eb" },
  ].forEach((m) => {
    const mx = toX(m.iso);
    if (mx === null) return;
    ctx.save();
    ctx.setLineDash([6, 6]);
    ctx.strokeStyle = m.color;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(mx, bodyTop);
    ctx.lineTo(mx, bodyTop + rowCount * rowH);
    ctx.stroke();
    ctx.restore();
  });

  const fontSizeRow = rowH >= 46 ? 20 : 17;
  actividades.forEach((a, idx) => {
    const ry = bodyTop + idx * rowH;
    if (idx % 2 === 1) {
      ctx.fillStyle = "#fafafa";
      ctx.fillRect(PAD + 1, ry, leftW - 2, rowH);
    }
    ctx.strokeStyle = "#f4f4f5";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(PAD, ry + rowH);
    ctx.lineTo(W - PAD, ry + rowH);
    ctx.stroke();

    const tone =
      a.estado === "realizada"
        ? "#10b981"
        : a.estado === "reprogramada"
          ? "#f59e0b"
          : a.estado === "cancelada"
            ? "#f43f5e"
            : "#18181b";

    ctx.fillStyle = "#71717a";
    ctx.font = `600 ${fontSizeRow - 2}px ${fontMono}`;
    ctx.fillText(String(a.mes_numero || idx + 1).padStart(2, "0"), PAD + 20, ry + rowH * 0.62);

    ctx.fillStyle = tone === "#18181b" ? "#2563eb" : tone;
    ctx.beginPath();
    ctx.arc(PAD + 72, ry + rowH * 0.54, 6, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#09090b";
    ctx.font = `600 ${fontSizeRow}px ${fontSans}`;
    ctx.fillText(fitCanvasText(ctx, a.titulo, leftW - 245), PAD + 94, ry + rowH * 0.62);

    ctx.fillStyle = "#52525b";
    ctx.font = `500 ${fontSizeRow - 2}px ${fontMono}`;
    ctx.textAlign = "right";
    ctx.fillText(formatDateCl(a.fecha_inicio), timelineX - 20, ry + rowH * 0.62);
    ctx.textAlign = "left";

    const xStart = toX(a.fecha_inicio);
    const xEnd = a.fecha_fin ? toX(a.fecha_fin) : null;
    if (xStart !== null) {
      const barH = Math.max(Math.min(rowH - 14, 28), 16);
      const barY = ry + (rowH - barH) / 2;
      const barW = xEnd !== null && xEnd > xStart + 10 ? Math.max(xEnd - xStart, 22) : 22;
      ctx.fillStyle = tone;
      drawRoundedRect(ctx, xStart, barY, barW, barH, barH / 2);
      ctx.fill();

      const checks = [a.verificador_asistencia, a.verificador_acta, a.verificador_fotos].filter(Boolean).length;
      const barLabel = checks > 0 ? `${formatDateCl(a.fecha_inicio)} (${checks}/3)` : formatDateCl(a.fecha_inicio);
      ctx.fillStyle = "#52525b";
      ctx.font = `500 ${Math.max(fontSizeRow - 4, 14)}px ${fontMono}`;
      if (xStart + barW + 180 < W - PAD) {
        ctx.fillText(barLabel, xStart + barW + 10, ry + rowH * 0.6);
      }
    }
  });

  return canvas;
}

function renderCalendarioCanvas(opts) {
  const { calMes, actividades, inicio, fechaPiloto, fechaFinObra, fechaFinEsc } = opts;
  const mesTitulo = new Date(calMes.year, calMes.month, 1).toLocaleDateString("es-CL", {
    month: "long",
    year: "numeric",
  });
  const base = createOficioCanvas(`Calendario (${mesTitulo})`, opts);
  if (!base) return null;
  const { canvas, ctx, W, PAD, contentTop, contentBottom, fontSans, fontMono, hoyIso } = base;

  const cells = buildCalendarGrid(calMes.year, calMes.month);
  const rows = Math.ceil(cells.length / 7);
  const headerH = 54;
  const gridTop = contentTop + headerH;
  const colW = (W - PAD * 2) / 7;
  const cellH = Math.floor((contentBottom - gridTop) / rows);

  ctx.strokeStyle = "#d4d4d8";
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, PAD, contentTop, W - PAD * 2, headerH + rows * cellH, 12);
  ctx.stroke();

  ctx.fillStyle = "#f4f4f5";
  ctx.fillRect(PAD + 1, contentTop + 1, W - PAD * 2 - 2, headerH);
  ["LUNES", "MARTES", "MIÉRCOLES", "JUEVES", "VIERNES", "SÁBADO", "DOMINGO"].forEach((d, i) => {
    ctx.fillStyle = "#52525b";
    ctx.font = `700 19px ${fontSans}`;
    ctx.fillText(d, PAD + i * colW + 16, contentTop + 34);
  });

  const actsByDate = new Map();
  for (const a of actividades) {
    if (!a.fecha_inicio) continue;
    const list = actsByDate.get(a.fecha_inicio) || [];
    list.push(a);
    actsByDate.set(a.fecha_inicio, list);
  }
  const milestoneByDate = new Map();
  [
    { iso: inicio, label: "Inicio de Obra", bg: "#dbeafe", fg: "#1d4ed8" },
    { iso: fechaPiloto, label: "Vivienda Piloto", bg: "#fef3c7", fg: "#92400e" },
    { iso: fechaFinObra, label: "Término de Obras", bg: "#e4e4e7", fg: "#18181b" },
    { iso: fechaFinEsc, label: "Escrituración CBR", bg: "#d1fae5", fg: "#065f46" },
  ].forEach((m) => {
    if (!m.iso) return;
    const list = milestoneByDate.get(m.iso) || [];
    list.push(m);
    milestoneByDate.set(m.iso, list);
  });

  cells.forEach((cell, idx) => {
    const r = Math.floor(idx / 7);
    const c = idx % 7;
    const x = PAD + c * colW;
    const y = gridTop + r * cellH;
    if (!cell.inMonth) {
      ctx.fillStyle = "#fafafa";
      ctx.fillRect(x + 1, y + 1, colW - 2, cellH - 2);
    }
    ctx.strokeStyle = "#e4e4e7";
    ctx.lineWidth = 1;
    ctx.strokeRect(x, y, colW, cellH);

    const isToday = cell.iso === hoyIso;
    if (isToday) {
      ctx.fillStyle = "#18181b";
      ctx.beginPath();
      ctx.arc(x + 28, y + 26, 16, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
    } else {
      ctx.fillStyle = cell.inMonth ? "#18181b" : "#a1a1aa";
    }
    ctx.font = `700 20px ${fontMono}`;
    ctx.fillText(String(cell.day), x + (isToday ? 20 : 14), y + 33);

    let ey = y + 54;
    const milestones = milestoneByDate.get(cell.iso) || [];
    milestones.forEach((m) => {
      if (ey + 30 > y + cellH - 8) return;
      ctx.fillStyle = m.bg;
      drawRoundedRect(ctx, x + 10, ey, colW - 20, 28, 5);
      ctx.fill();
      ctx.fillStyle = m.fg;
      ctx.font = `700 15px ${fontSans}`;
      ctx.fillText(fitCanvasText(ctx, m.label, colW - 32), x + 16, ey + 19);
      ey += 34;
    });

    const dayActs = actsByDate.get(cell.iso) || [];
    dayActs.forEach((a) => {
      if (ey + 30 > y + cellH - 8) return;
      const dot =
        a.estado === "realizada"
          ? "#10b981"
          : a.estado === "reprogramada"
            ? "#f59e0b"
            : a.estado === "cancelada"
              ? "#f43f5e"
              : "#2563eb";
      ctx.fillStyle = "#f4f4f5";
      ctx.strokeStyle = "#d4d4d8";
      ctx.lineWidth = 1;
      drawRoundedRect(ctx, x + 10, ey, colW - 20, 28, 5);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = dot;
      ctx.beginPath();
      ctx.arc(x + 22, ey + 14, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#18181b";
      ctx.font = `600 15px ${fontSans}`;
      ctx.fillText(fitCanvasText(ctx, a.titulo, colW - 44), x + 32, ey + 19);
      ey += 34;
    });
  });

  return canvas;
}

function renderKanbanCanvas(opts) {
  const base = createOficioCanvas("Tablero Kanban", opts);
  if (!base) return null;
  const { canvas, ctx, W, PAD, contentTop, contentBottom, fontSans, fontMono } = base;
  const { actividades } = opts;

  const cols = [
    { id: "programada", label: "Programadas", dot: "#2563eb" },
    { id: "reprogramada", label: "Reprogramadas", dot: "#f59e0b" },
    { id: "realizada", label: "Realizadas", dot: "#10b981" },
    { id: "cancelada", label: "Canceladas", dot: "#f43f5e" },
  ];
  const gap = 28;
  const colW = (W - PAD * 2 - gap * 3) / 4;
  const colH = contentBottom - contentTop;

  cols.forEach((col, ci) => {
    const x = PAD + ci * (colW + gap);
    const items = actividades.filter((a) => a.estado === col.id);

    ctx.fillStyle = "#fafafa";
    ctx.strokeStyle = "#d4d4d8";
    ctx.lineWidth = 2;
    drawRoundedRect(ctx, x, contentTop, colW, colH, 12);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(x + 2, contentTop + 2, colW - 4, 60);
    ctx.strokeStyle = "#e4e4e7";
    ctx.beginPath();
    ctx.moveTo(x, contentTop + 62);
    ctx.lineTo(x + colW, contentTop + 62);
    ctx.stroke();

    ctx.fillStyle = col.dot;
    ctx.beginPath();
    ctx.arc(x + 26, contentTop + 32, 7, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#09090b";
    ctx.font = `700 22px ${fontSans}`;
    ctx.fillText(col.label, x + 44, contentTop + 40);

    ctx.textAlign = "right";
    ctx.fillStyle = "#52525b";
    ctx.font = `700 20px ${fontMono}`;
    ctx.fillText(String(items.length), x + colW - 22, contentTop + 40);
    ctx.textAlign = "left";

    let cy = contentTop + 80;
    const maxCards = Math.floor((colH - 96) / 118);
    items.slice(0, maxCards).forEach((a, idx) => {
      const cardH = 104;
      ctx.fillStyle = "#ffffff";
      ctx.strokeStyle = "#d4d4d8";
      ctx.lineWidth = 1.5;
      drawRoundedRect(ctx, x + 14, cy, colW - 28, cardH, 8);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#71717a";
      ctx.font = `600 16px ${fontMono}`;
      ctx.fillText(
        a.mes_numero ? `PAS ${String(a.mes_numero).padStart(2, "0")}` : `#${idx + 1}`,
        x + 28,
        cy + 26
      );
      ctx.textAlign = "right";
      ctx.fillText(formatDateCl(a.fecha_inicio), x + colW - 28, cy + 26);
      ctx.textAlign = "left";

      ctx.fillStyle = "#09090b";
      ctx.font = `600 19px ${fontSans}`;
      ctx.fillText(fitCanvasText(ctx, a.titulo, colW - 56), x + 28, cy + 56);

      const checks = [a.verificador_asistencia, a.verificador_acta, a.verificador_fotos].filter(Boolean).length;
      ctx.fillStyle = checks === 3 ? "#059669" : "#71717a";
      ctx.font = `600 15px ${fontMono}`;
      ctx.fillText(`Verificadores: ${checks}/3`, x + 28, cy + 86);
      cy += cardH + 14;
    });

    if (items.length > maxCards) {
      ctx.fillStyle = "#71717a";
      ctx.font = `600 17px ${fontSans}`;
      ctx.fillText(`+ ${items.length - maxCards} actividades adicionales`, x + 20, contentBottom - 18);
    }
  });

  return canvas;
}

function renderCurvaSCanvas(opts) {
  const base = createOficioCanvas("Curva S (Avance Programado vs. Realizado)", opts);
  if (!base) return null;
  const { canvas, ctx, W, PAD, contentTop, contentBottom, fontSans, fontMono, hoyIso } = base;
  const { actividades, inicio, fechaFinObra } = opts;

  const vigentes = actividades.filter((a) => a.estado !== "cancelada");
  const totalVigentes = vigentes.length;
  const fechasOrden = vigentes.map((a) => a.fecha_inicio).filter(Boolean).sort();
  const minIso = inicio || fechasOrden[0] || hoyIso;
  const maxIso = fechasOrden[fechasOrden.length - 1] || fechaFinObra || hoyIso;
  const cols = getMonthColumns(minIso, maxIso);

  let progAcum = 0;
  let realAcum = 0;
  const serie = cols.map((col) => {
    const delMes = vigentes.filter((a) => a.fecha_inicio && a.fecha_inicio.slice(0, 7) === col.key);
    const progMes = delMes.length;
    const realMes = delMes.filter((a) => a.estado === "realizada").length;
    progAcum += progMes;
    realAcum += realMes;
    return {
      ...col,
      progMes,
      realMes,
      progAcum,
      realAcum,
      progPct: totalVigentes > 0 ? Math.round((progAcum / totalVigentes) * 100) : 0,
      realPct: totalVigentes > 0 ? Math.round((realAcum / totalVigentes) * 100) : 0,
      esFuturo: col.key > hoyIso.slice(0, 7),
    };
  });

  const esperadasHoy = vigentes.filter((a) => a.fecha_inicio && a.fecha_inicio <= hoyIso).length;
  const realizadasHoy = vigentes.filter((a) => a.estado === "realizada").length;
  const desviacion = realizadasHoy - esperadasHoy;

  // 4 KPIs superiores
  const kpiH = 120;
  const kpiW = (W - PAD * 2) / 4;
  ctx.strokeStyle = "#d4d4d8";
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, PAD, contentTop, W - PAD * 2, kpiH, 12);
  ctx.stroke();

  [
    { lbl: "PROGRAMADAS TOTALES", val: String(totalVigentes), color: "#09090b" },
    { lbl: "ESPERADAS A HOY", val: String(esperadasHoy), color: "#09090b" },
    { lbl: "EJECUTADAS", val: String(realizadasHoy), color: "#059669" },
    {
      lbl: "DESVIACIÓN",
      val: desviacion >= 0 ? `+${desviacion} al día` : `${desviacion} atrasadas`,
      color: desviacion >= 0 ? "#059669" : "#d97706",
    },
  ].forEach((k, i) => {
    const kx = PAD + i * kpiW;
    if (i > 0) {
      ctx.strokeStyle = "#e4e4e7";
      ctx.beginPath();
      ctx.moveTo(kx, contentTop);
      ctx.lineTo(kx, contentTop + kpiH);
      ctx.stroke();
    }
    ctx.fillStyle = "#71717a";
    ctx.font = `700 18px ${fontSans}`;
    ctx.fillText(k.lbl, kx + 28, contentTop + 42);
    ctx.fillStyle = k.color;
    ctx.font = `700 38px ${fontMono}`;
    ctx.fillText(k.val, kx + 28, contentTop + 92);
  });

  // Caja del gráfico
  const boxTop = contentTop + kpiH + 28;
  const boxH = contentBottom - boxTop;
  ctx.strokeStyle = "#d4d4d8";
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, PAD, boxTop, W - PAD * 2, boxH, 12);
  ctx.stroke();

  const plotL = PAD + 110;
  const plotR = W - PAD - 60;
  const plotT = boxTop + 70;
  const plotB = boxTop + boxH - 80;
  const plotW = plotR - plotL;
  const plotH = plotB - plotT;

  const xAt = (i) => (serie.length <= 1 ? plotL + plotW / 2 : plotL + (i / (serie.length - 1)) * plotW);
  const yAt = (pct) => plotT + plotH - (Math.max(0, Math.min(100, pct)) / 100) * plotH;

  [0, 25, 50, 75, 100].forEach((tick) => {
    const y = yAt(tick);
    ctx.strokeStyle = "#e4e4e7";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(plotL, y);
    ctx.lineTo(plotR, y);
    ctx.stroke();
    ctx.fillStyle = "#52525b";
    ctx.font = `600 20px ${fontMono}`;
    ctx.textAlign = "right";
    ctx.fillText(`${tick}%`, plotL - 18, y + 7);
    ctx.textAlign = "left";
  });

  if (serie.length > 0) {
    // Línea programada
    ctx.save();
    ctx.setLineDash([12, 10]);
    ctx.strokeStyle = "#71717a";
    ctx.lineWidth = 5;
    ctx.beginPath();
    serie.forEach((p, i) => {
      if (i === 0) ctx.moveTo(xAt(i), yAt(p.progPct));
      else ctx.lineTo(xAt(i), yAt(p.progPct));
    });
    ctx.stroke();
    ctx.restore();

    // Línea realizada
    const realSerie = serie.filter((p) => !p.esFuturo || p.realMes > 0);
    if (realSerie.length > 0) {
      ctx.strokeStyle = "#059669";
      ctx.lineWidth = 6;
      ctx.beginPath();
      realSerie.forEach((p, i) => {
        const idx = serie.findIndex((s) => s.key === p.key);
        if (i === 0) ctx.moveTo(xAt(idx), yAt(p.realPct));
        else ctx.lineTo(xAt(idx), yAt(p.realPct));
      });
      ctx.stroke();
    }

    serie.forEach((p, i) => {
      const cx = xAt(i);
      ctx.fillStyle = "#71717a";
      ctx.beginPath();
      ctx.arc(cx, yAt(p.progPct), 7, 0, Math.PI * 2);
      ctx.fill();
      if (!p.esFuturo || p.realMes > 0) {
        ctx.fillStyle = "#059669";
        ctx.beginPath();
        ctx.arc(cx, yAt(p.realPct), 8, 0, Math.PI * 2);
        ctx.fill();
      }
      if (serie.length <= 16 || i % Math.ceil(serie.length / 14) === 0 || i === serie.length - 1) {
        ctx.fillStyle = "#52525b";
        ctx.font = `600 18px ${fontMono}`;
        ctx.textAlign = "center";
        ctx.fillText(`${p.label.toUpperCase()} ${String(p.year).slice(-2)}`, cx, plotB + 36);
        ctx.textAlign = "left";
      }
    });
  }

  return canvas;
}

function renderMatrizCanvas(opts) {
  const base = createOficioCanvas("Matriz de Cumplimiento PAS", opts);
  if (!base) return null;
  const { canvas, ctx, W, PAD, contentTop, contentBottom, fontSans, fontMono } = base;
  const { actividades } = opts;

  const headerH = 60;
  const rowCount = Math.max(actividades.length, 1);
  const rowH = Math.min(62, Math.max(28, Math.floor((contentBottom - contentTop - headerH) / rowCount)));

  ctx.strokeStyle = "#d4d4d8";
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, PAD, contentTop, W - PAD * 2, headerH + rowCount * rowH, 12);
  ctx.stroke();

  ctx.fillStyle = "#f4f4f5";
  ctx.fillRect(PAD + 1, contentTop + 1, W - PAD * 2 - 2, headerH);

  const colsX = [PAD + 24, PAD + 140, PAD + 1580, PAD + 1880, PAD + 2240, PAD + 2500, PAD + 2760, PAD + 3000];
  ctx.fillStyle = "#52525b";
  ctx.font = `700 19px ${fontSans}`;
  ["PAS", "ACTIVIDAD / HITO", "FECHA", "ESTADO", "ASIST.", "ACTA", "FOTOS", "CUMPL."].forEach((lbl, i) => {
    ctx.fillText(lbl, colsX[i], contentTop + 38);
  });

  const fontSize = rowH >= 46 ? 20 : 17;
  actividades.forEach((a, idx) => {
    const ry = contentTop + headerH + idx * rowH;
    if (idx % 2 === 1) {
      ctx.fillStyle = "#fafafa";
      ctx.fillRect(PAD + 1, ry, W - PAD * 2 - 2, rowH);
    }
    ctx.strokeStyle = "#e4e4e7";
    ctx.beginPath();
    ctx.moveTo(PAD, ry + rowH);
    ctx.lineTo(W - PAD, ry + rowH);
    ctx.stroke();

    const ty = ry + rowH * 0.62;
    ctx.fillStyle = "#71717a";
    ctx.font = `600 ${fontSize - 1}px ${fontMono}`;
    ctx.fillText(String(a.mes_numero || idx + 1).padStart(2, "0"), colsX[0], ty);

    ctx.fillStyle = "#09090b";
    ctx.font = `600 ${fontSize}px ${fontSans}`;
    ctx.fillText(fitCanvasText(ctx, a.titulo, colsX[2] - colsX[1] - 30), colsX[1], ty);

    ctx.fillStyle = "#52525b";
    ctx.font = `500 ${fontSize - 1}px ${fontMono}`;
    ctx.fillText(formatDateCl(a.fecha_inicio), colsX[2], ty);

    ctx.fillStyle = "#18181b";
    ctx.font = `600 ${fontSize - 1}px ${fontSans}`;
    ctx.fillText(a.estado_display || a.estado, colsX[3], ty);

    [a.verificador_asistencia, a.verificador_acta, a.verificador_fotos].forEach((ok, vi) => {
      ctx.fillStyle = ok ? "#059669" : "#a1a1aa";
      ctx.font = `700 ${fontSize}px ${fontMono}`;
      ctx.fillText(ok ? "✓" : "—", colsX[4 + vi] + 20, ty);
    });

    const checks = [a.verificador_asistencia, a.verificador_acta, a.verificador_fotos].filter(Boolean).length;
    ctx.fillStyle = checks === 3 ? "#059669" : checks > 0 ? "#d97706" : "#71717a";
    ctx.font = `700 ${fontSize - 1}px ${fontMono}`;
    ctx.fillText(`${checks}/3`, colsX[7], ty);
  });

  return canvas;
}

function renderPresentacionCanvas(opts) {
  const base = createOficioCanvas("Hoja de Ruta Ejecutiva", opts);
  if (!base) return null;
  const { canvas, ctx, W, PAD, contentTop, contentBottom, fontSans, fontMono } = base;
  const { actividades, inicio, fechaPiloto, fechaFinObra, fechaFinEsc, pilotoDias, totalObraDias, escDias } = opts;

  const cardH = 150;
  const gap = 24;
  const cardW = (W - PAD * 2 - gap * 3) / 4;
  [
    { etapa: "HITO 1 · INICIO", titulo: "Entrega de Terreno", fecha: formatDateCl(inicio), color: "#2563eb" },
    { etapa: `HITO 2 · DÍA ${pilotoDias}`, titulo: "Vivienda Piloto", fecha: formatDateCl(fechaPiloto), color: "#f59e0b" },
    { etapa: `HITO 3 · DÍA ${totalObraDias}`, titulo: "Término de Obras", fecha: formatDateCl(fechaFinObra), color: "#18181b" },
    { etapa: `HITO 4 · +${escDias}D`, titulo: "Escrituración CBR", fecha: formatDateCl(fechaFinEsc), color: "#10b981" },
  ].forEach((h, i) => {
    const hx = PAD + i * (cardW + gap);
    ctx.fillStyle = "#fafafa";
    ctx.strokeStyle = "#d4d4d8";
    ctx.lineWidth = 2;
    drawRoundedRect(ctx, hx, contentTop, cardW, cardH, 10);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = h.color;
    ctx.beginPath();
    ctx.arc(hx + 28, contentTop + 34, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#71717a";
    ctx.font = `700 18px ${fontSans}`;
    ctx.fillText(h.etapa, hx + 46, contentTop + 41);
    ctx.fillStyle = "#09090b";
    ctx.font = `700 26px ${fontSans}`;
    ctx.fillText(h.titulo, hx + 24, contentTop + 88);
    ctx.fillStyle = "#3f3f46";
    ctx.font = `600 22px ${fontMono}`;
    ctx.fillText(h.fecha, hx + 24, contentTop + 126);
  });

  const listTop = contentTop + cardH + 28;
  const headerH = 54;
  const rowCount = Math.max(actividades.length, 1);
  const rowH = Math.min(58, Math.max(28, Math.floor((contentBottom - listTop - headerH) / rowCount)));

  ctx.strokeStyle = "#d4d4d8";
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, PAD, listTop, W - PAD * 2, headerH + rowCount * rowH, 12);
  ctx.stroke();

  ctx.fillStyle = "#f4f4f5";
  ctx.fillRect(PAD + 1, listTop + 1, W - PAD * 2 - 2, headerH);
  ctx.fillStyle = "#52525b";
  ctx.font = `700 19px ${fontSans}`;
  ctx.fillText(`SECUENCIA CRONOLÓGICA PAS (${actividades.length} HITOS PROGRAMADOS)`, PAD + 24, listTop + 35);

  const fontSize = rowH >= 44 ? 20 : 17;
  actividades.forEach((a, idx) => {
    const ry = listTop + headerH + idx * rowH;
    ctx.strokeStyle = "#f4f4f5";
    ctx.beginPath();
    ctx.moveTo(PAD, ry + rowH);
    ctx.lineTo(W - PAD, ry + rowH);
    ctx.stroke();

    const ty = ry + rowH * 0.62;
    ctx.fillStyle = "#71717a";
    ctx.font = `600 ${fontSize - 1}px ${fontMono}`;
    ctx.fillText(String(a.mes_numero || idx + 1).padStart(2, "0"), PAD + 24, ty);
    ctx.fillText(formatDateCl(a.fecha_inicio), PAD + 90, ty);

    ctx.fillStyle = "#09090b";
    ctx.font = `600 ${fontSize}px ${fontSans}`;
    ctx.fillText(fitCanvasText(ctx, a.titulo, 1750), PAD + 310, ty);

    ctx.fillStyle = "#52525b";
    ctx.font = `500 ${fontSize - 1}px ${fontSans}`;
    ctx.fillText(a.tipo_display || "", PAD + 2120, ty);

    ctx.textAlign = "right";
    ctx.fillStyle = "#18181b";
    ctx.font = `600 ${fontSize - 1}px ${fontSans}`;
    ctx.fillText(a.estado_display || a.estado, W - PAD - 24, ty);
    ctx.textAlign = "left";
  });

  return canvas;
}

function buildCronogramaCanvas(vista, opts) {
  if (vista === "calendario") return renderCalendarioCanvas(opts);
  if (vista === "kanban") return renderKanbanCanvas(opts);
  if (vista === "curva_s") return renderCurvaSCanvas(opts);
  if (vista === "matriz") return renderMatrizCanvas(opts);
  if (vista === "presentacion" || vista === "agenda") return renderPresentacionCanvas(opts);
  return renderGanttCanvas(opts);
}

const VISTA_NOMBRES_EXPORT = {
  gantt: "CARTA_GANTT",
  calendario: "CALENDARIO",
  kanban: "TABLERO_KANBAN",
  curva_s: "CURVA_S",
  matriz: "MATRIZ_PAS",
  presentacion: "PRESENTACION_EJECUTIVA",
  agenda: "AGENDA_CRONOLOGICA",
};

function exportarVistaCronogramaPng(vista, opts) {
  const canvas = buildCronogramaCanvas(vista, opts);
  if (!canvas) return;
  const slug = (opts.proyecto?.nombre || "proyecto").replace(/[^a-zA-Z0-9_-]+/g, "_");
  const prefijo = VISTA_NOMBRES_EXPORT[vista] || "CRONOGRAMA";
  canvas.toBlob((blob) => {
    descargarBlob(blob, `${prefijo}_${slug}_OFICIO.png`);
  }, "image/png");
}

function exportarVistaCronogramaDoc(vista, opts) {
  const canvas = buildCronogramaCanvas(vista, opts);
  if (!canvas) return;
  const imgDataUrl = canvas.toDataURL("image/png");
  const {
    proyecto,
    actividades,
    inicio,
    fechaPiloto,
    fechaFinObra,
    fechaFinEsc,
    realizadasCount,
    pasPct,
  } = opts;
  const slug = (proyecto?.nombre || "proyecto").replace(/[^a-zA-Z0-9_-]+/g, "_");
  const prefijo = VISTA_NOMBRES_EXPORT[vista] || "CRONOGRAMA";
  const tituloLegible = prefijo.replace(/_/g, " ");

  const filasHtml = actividades
    .map((a, idx) => {
      const checks = [a.verificador_asistencia, a.verificador_acta, a.verificador_fotos].filter(Boolean).length;
      return `
        <tr>
          <td style="text-align:center;font-family:Consolas,monospace;">${String(a.mes_numero || idx + 1).padStart(2, "0")}</td>
          <td style="font-family:Consolas,monospace;">${escapeHtmlDoc(formatDateCl(a.fecha_inicio))}</td>
          <td><strong>${escapeHtmlDoc(a.titulo)}</strong></td>
          <td>${escapeHtmlDoc(a.tipo_display || "")}</td>
          <td>${escapeHtmlDoc(a.estado_display || a.estado)}</td>
          <td style="text-align:center;">${a.verificador_asistencia ? "✓" : "—"}</td>
          <td style="text-align:center;">${a.verificador_acta ? "✓" : "—"}</td>
          <td style="text-align:center;">${a.verificador_fotos ? "✓" : "—"}</td>
          <td style="text-align:center;font-family:Consolas,monospace;">${checks}/3</td>
        </tr>`;
    })
    .join("");

  const docHtml = `
  <html xmlns:o="urn:schemas-microsoft-com:office:office"
        xmlns:w="urn:schemas-microsoft-com:office:word"
        xmlns="http://www.w3.org/TR/REC-html40">
  <head>
    <meta charset="utf-8" />
    <title>${escapeHtmlDoc(tituloLegible)} · ${escapeHtmlDoc(proyecto?.nombre || "Proyecto")}</title>
    <style>
      @page WordSection1 {
        size: 330mm 216mm;
        mso-page-orientation: landscape;
        margin: 12mm 14mm 12mm 14mm;
      }
      div.WordSection1 { page: WordSection1; }
      body { font-family: Calibri, Arial, sans-serif; color: #09090b; font-size: 10pt; }
      h1 { font-size: 16pt; margin: 0 0 4pt 0; }
      .meta { color: #52525b; font-size: 9pt; margin-bottom: 10pt; }
      table { width: 100%; border-collapse: collapse; margin-top: 12pt; font-size: 9pt; }
      th, td { border: 1px solid #d4d4d8; padding: 5pt 6pt; text-align: left; }
      th { background-color: #f4f4f5; font-weight: bold; }
    </style>
  </head>
  <body>
    <div class="WordSection1">
      <div class="meta">PLAN SOCIAL · ENTIDAD PATROCINANTE · SIGEP</div>
      <h1>${escapeHtmlDoc(tituloLegible)} · ${escapeHtmlDoc(proyecto?.nombre || "Proyecto")}</h1>
      <div class="meta">
        Inicio: ${escapeHtmlDoc(formatDateCl(inicio))} |
        Piloto: ${escapeHtmlDoc(formatDateCl(fechaPiloto))} |
        Término: ${escapeHtmlDoc(formatDateCl(fechaFinObra))} |
        CBR: ${escapeHtmlDoc(formatDateCl(fechaFinEsc))} |
        Cumplimiento PAS: ${realizadasCount}/${actividades.length} (${pasPct}%)
      </div>
      <p style="margin:0 0 10pt 0;">
        <img src="${imgDataUrl}" style="width:100%;height:auto;border:1px solid #e4e4e7;" />
      </p>
      <table>
        <thead>
          <tr>
            <th style="width:38pt;text-align:center;">PAS</th>
            <th style="width:74pt;">Fecha</th>
            <th>Actividad / Hito</th>
            <th style="width:90pt;">Tipo</th>
            <th style="width:78pt;">Estado</th>
            <th style="width:45pt;text-align:center;">Asist.</th>
            <th style="width:42pt;text-align:center;">Acta</th>
            <th style="width:45pt;text-align:center;">Fotos</th>
            <th style="width:45pt;text-align:center;">Cumpl.</th>
          </tr>
        </thead>
        <tbody>
          ${filasHtml}
        </tbody>
      </table>
    </div>
  </body>
  </html>`;

  const blob = new Blob(["\ufeff", docHtml], { type: "application/msword;charset=utf-8" });
  descargarBlob(blob, `${prefijo}_${slug}_OFICIO.doc`);
}

export default function AdminProyectosEjecucion() {
  const tableCaptionId = useId();
  const [proyectos, setProyectos] = useState([]);
  const [proyectoId, setProyectoId] = useState("");
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState("base_datos");
  const [aviso, setAviso] = useState({ tipo: "", texto: "" });

  // Edición rápida de avances en cabecera
  const [avanceFisicoInput, setAvanceFisicoInput] = useState("0");
  const [avanceFinancieroInput, setAvanceFinancieroInput] = useState("0");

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
  const [filtroColumna, setFiltroColumna] = useState(null); // { columna, valor }
  const [filtroInteligente, setFiltroInteligente] = useState(null); // { tipo, id, label, extra }
  const [subTabBase, setSubTabBase] = useState("tabla"); // "tabla" | "radar" | "distribuciones"
  const [mostrarSubirBase, setMostrarSubirBase] = useState(false);
  const [mostrarFormPend, setMostrarFormPend] = useState(false);
  const [mostrarFormHito, setMostrarFormHito] = useState(false);
  const [mostrarFormDoc, setMostrarFormDoc] = useState(false);
  const [mostrarFormAct, setMostrarFormAct] = useState(false);
  const [vistaCrono, setVistaCrono] = useState("gantt"); // "gantt" | "calendario" | "presentacion" | "agenda"
  const [ganttEscala, setGanttEscala] = useState("mensual"); // "mensual" | "trimestral"
  const [ganttFiltro, setGanttFiltro] = useState("todos"); // "todos" | "programada" | "realizada" | "reprogramada"
  const [actividadActivaId, setActividadActivaId] = useState(null);
  const [mostrarAccionesCrono, setMostrarAccionesCrono] = useState(false);
  const [mostrarPlazosDetalle, setMostrarPlazosDetalle] = useState(false);
  const [cronoExpandido, setCronoExpandido] = useState(false);
  const [dragActId, setDragActId] = useState(null);
  const [dragOverEstado, setDragOverEstado] = useState(null);
  const [matrizFiltro, setMatrizFiltro] = useState("todas"); // "todas" | "incompletas" | "completas"
  const [calMes, setCalMes] = useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });
  const busquedaBaseDebounced = useDebounce(busquedaBase, 180);

  // Formularios rápidos
  const [formPend, setFormPend] = useState({
    titulo: "",
    prioridad: "alta",
    fecha_limite: "",
    responsable: "",
    detalle: "",
  });
  const [filtroPendiente, setFiltroPendiente] = useState("activos");
  const [guardandoPend, setGuardandoPend] = useState(false);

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
  const [busquedaDoc, setBusquedaDoc] = useState("");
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
  const [inicializandoPas, setInicializandoPas] = useState(false);
  const [exportandoCrono, setExportandoCrono] = useState(false);
  const [prorrogaInput, setProrrogaInput] = useState("0");

  // Asistente y generador de Minutas
  const [minutaForm, setMinutaForm] = useState({
    titulo_hito: "MINUTA CEREMONIA INICIO DE OBRA",
    fecha_minuta: "2026-12-18",
    notas_terreno: "",
    proyecto_nombre: "",
    numero_familias: "",
    comuna: "",
    ubicacion: "",
    programa: "D.S. N° 49 (V. y U.), de 2011.",
    tipo_financiamiento: "",
    monto_financiar: "",
    descripcion_tecnica: "",
    resena_historica: "",
    situacion_actual: "",
    situacion_social: "",
    nudos_criticos: "",
    alternativas_subsanacion: "",
    ep_contacto: "",
    eecc_contacto: "",
    residente_contacto: "",
    directivas: [],
    fuente: "",
  });
  const [redactandoMinuta, setRedactandoMinuta] = useState(false);
  const [exportandoMinuta, setExportandoMinuta] = useState(false);

  const proyectoActivo = useMemo(
    () => proyectos.find((p) => String(p.id) === String(proyectoId)) || null,
    [proyectos, proyectoId]
  );

  useEffect(() => {
    if (proyectoActivo) {
      setAvanceFisicoInput(String(proyectoActivo.avance_fisico_pct ?? "0"));
      setAvanceFinancieroInput(String(proyectoActivo.avance_financiero_pct ?? "0"));
      setProrrogaInput(String(proyectoActivo.dias_prorroga ?? "0"));
      setFiltroColumna(null);
      setFiltroInteligente(null);
      setBusquedaBase("");
    }
  }, [proyectoActivo?.id, proyectoActivo?.avance_fisico_pct, proyectoActivo?.avance_financiero_pct]);

  useEffect(() => {
    if (filtroColumna || filtroInteligente) {
      setSubTabBase("tabla");
    }
  }, [filtroColumna, filtroInteligente]);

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
      setFiltroColumna(null);
      setFiltroInteligente(null);
      setAviso({
        tipo: "ok",
        texto: `Base actualizada: ${res.data.datos_base?.total_filas ?? 0} registros procesados.`,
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

  async function handleActualizarActividadCampo(act, campos) {
    try {
      const res = await api.patch(`/admin/proyectos-ejecucion/actividades/${act.id}/`, campos);
      setActividades((prev) =>
        prev
          .map((a) => (a.id === act.id ? res.data : a))
          .sort((a, b) => a.fecha_inicio.localeCompare(b.fecha_inicio))
      );
    } catch {
      setAviso({ tipo: "error", texto: "No se pudo actualizar la actividad." });
    }
  }

  async function handleInicializarCronogramaPAS() {
    if (!proyectoActivo) return;
    setInicializandoPas(true);
    setAviso({ tipo: "", texto: "" });
    try {
      const res = await api.post(
        `/admin/proyectos-ejecucion/proyectos/${proyectoActivo.id}/inicializar-cronograma-pas/`
      );
      setActividades(res.data.actividades || []);
      setAviso({
        tipo: "ok",
        texto: `Cronograma PAS actualizado: ${res.data.creadas} actividades programadas automáticamente.`,
      });
    } catch {
      setAviso({ tipo: "error", texto: "No se pudo generar la plantilla PAS." });
    } finally {
      setInicializandoPas(false);
    }
  }

  async function handleExportarCronogramaXlsx() {
    if (!proyectoActivo) return;
    setExportandoCrono(true);
    try {
      const res = await api.get(
        `/admin/proyectos-ejecucion/proyectos/${proyectoActivo.id}/exportar-cronograma-xlsx/`,
        { responseType: "blob" }
      );
      const url = URL.createObjectURL(res.data);
      const a = document.createElement("a");
      a.href = url;
      const slug = (proyectoActivo.nombre || "proyecto").replace(/[^a-zA-Z0-9_-]+/g, "_");
      a.download = `CRONOGRAMA_MAESTRO_${slug}.xlsx`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch {
      setAviso({ tipo: "error", texto: "No se pudo exportar el cronograma a Excel." });
    } finally {
      setExportandoCrono(false);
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

  async function handleAsistirMinuta() {
    if (!proyectoActivo) return;
    setRedactandoMinuta(true);
    setAviso({ tipo: "", texto: "" });
    try {
      const res = await api.post(
        `/admin/proyectos-ejecucion/proyectos/${proyectoActivo.id}/asistir-minuta/`,
        {
          titulo_hito: minutaForm.titulo_hito,
          fecha_minuta: minutaForm.fecha_minuta,
          notas_terreno: minutaForm.notas_terreno,
        }
      );
      setMinutaForm((prev) => ({ ...prev, ...res.data }));
      setAviso({
        tipo: "ok",
        texto:
          res.data.fuente === "gemini"
            ? "Borrador redactado con asistente sobre los datos vigentes del proyecto."
            : "Borrador generado con los datos vigentes del proyecto.",
      });
    } catch {
      setAviso({ tipo: "error", texto: "No se pudo generar el borrador de la minuta." });
    } finally {
      setRedactandoMinuta(false);
    }
  }

  async function handleExportarMinutaDocx() {
    if (!proyectoActivo) return;
    setExportandoMinuta(true);
    try {
      const res = await api.post(
        `/admin/proyectos-ejecucion/proyectos/${proyectoActivo.id}/exportar-minuta-docx/`,
        minutaForm,
        { responseType: "blob" }
      );
      const url = URL.createObjectURL(res.data);
      const a = document.createElement("a");
      a.href = url;
      const slug = (minutaForm.titulo_hito || proyectoActivo.nombre)
        .replace(/[^a-zA-Z0-9_-]+/g, "_")
        .slice(0, 40);
      a.download = `${slug}_${minutaForm.fecha_minuta || "minuta"}.docx`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch {
      setAviso({ tipo: "error", texto: "No se pudo descargar el documento Word de la minuta." });
    } finally {
      setExportandoMinuta(false);
    }
  }

  const datosBase = proyectoActivo?.datos_base || {};
  const columnasBase = datosBase.columnas || [];
  const totalFilasBase = datosBase.total_filas || 0;
  const metaCols = datosBase.meta_columnas || {};

  const filasBase = useMemo(() => {
    let raw = datosBase.filas || [];
    if (filtroColumna) {
      raw = raw.filter(
        (row) => String(row[filtroColumna.columna] || "").trim() === filtroColumna.valor
      );
    }
    if (filtroInteligente) {
      const isOferta = (r) => {
        if (!metaCols.oferta) return false;
        const v = String(r[metaCols.oferta] || "").trim().toUpperCase();
        return v.includes("OFERTA") || v.includes("PEND");
      };
      const hasBloqueo = (r) => {
        for (const c of [metaCols.subir, metaCols.pendientes, metaCols.observaciones]) {
          if (!c) continue;
          const v = String(r[c] || "").trim();
          if (v && !["OK", "NO", "SI", "SÍ", "-"].includes(v.toUpperCase())) return true;
        }
        return false;
      };
      if (filtroInteligente.tipo === "etapa_estado") {
        raw = raw.filter((r) => {
          const et = String(r[metaCols.etapa] || "").trim() || "Sin etapa";
          if (et !== filtroInteligente.extra.etapa) return false;
          if (filtroInteligente.extra.estado === "seleccionados") return !isOferta(r);
          if (filtroInteligente.extra.estado === "oferta") return isOferta(r);
          return true;
        });
      } else if (filtroInteligente.tipo === "semaforo") {
        raw = raw.filter((r) => {
          const b = hasBloqueo(r);
          const o = isOferta(r);
          if (filtroInteligente.id === "con_bloqueo") return b;
          if (filtroInteligente.id === "oferta_listos") return !b && o;
          return !b && !o;
        });
      } else if (filtroInteligente.tipo === "radar") {
        raw = raw.filter((r) => {
          const id = filtroInteligente.id;
          if (id === "movilidad") {
            const txt = [metaCols.tipo_vivienda, metaCols.discapacidad, metaCols.observaciones]
              .filter(Boolean)
              .map((c) => String(r[c] || "").toUpperCase())
              .join(" ");
            return txt.includes("MOVILIDAD REDUCIDA");
          }
          if (id === "discapacidad") {
            const vd = String(r[metaCols.discapacidad] || "").trim().toUpperCase();
            const vt = String(r[metaCols.tipo_vivienda] || "").trim().toUpperCase();
            return vd.startsWith("SI") || vt.includes("DISCAPACIDAD") || vt.includes("DISC ");
          }
          if (id === "neurodivergencia") {
            const vn = String(r[metaCols.neurodivergencia] || "").trim().toUpperCase();
            const vt = String(r[metaCols.tipo_vivienda] || "").trim().toUpperCase();
            return vn.startsWith("SI") || vt.includes("NEURODIVERG");
          }
          if (id === "grupo_familiar") {
            const vt = String(r[metaCols.tipo_vivienda] || "").trim().toUpperCase();
            const ve = String(r[metaCols.excepcion] || "").trim().toUpperCase();
            return vt.includes("GRUPO FAMILIAR") || ve.includes("GRUPO FAMILIAR");
          }
          if (id === "jire") {
            const vj = String(r[metaCols.jire] || "").trim().toUpperCase();
            const vc = String(r[metaCols.comite] || "").trim().toUpperCase();
            return vj.startsWith("SI") || vc.includes("JIRE");
          }
          if (id === "rsh_40") {
            const rawRsh = String(r[metaCols.rsh] || "").replace(",", ".");
            const n = parseFloat(rawRsh);
            return !Number.isNaN(n) && n <= 40;
          }
          if (id === "etnia") {
            const vet = String(r[metaCols.etnia] || "").trim().toUpperCase();
            const vex = String(r[metaCols.excepcion] || "").trim().toUpperCase();
            return (
              (vet && !["NO", "NINGUNA", "NINGUNO", "-"].includes(vet)) ||
              vex.includes("INDIGENA") ||
              vex.includes("MAPUCHE")
            );
          }
          return true;
        });
      } else if (filtroInteligente.tipo === "higiene") {
        raw = raw.filter((r) => {
          const id = filtroInteligente.id;
          if (id === "bad_sexo") {
            const v = String(r[metaCols.sexo] || "").trim().toUpperCase();
            return v !== "" && v !== "F" && v !== "M";
          }
          if (id === "bad_banco") {
            const v = String(r[metaCols.banco] || "").trim().toUpperCase();
            return ["", "FALTA", "SIN DATO", "NO"].includes(v);
          }
          if (id === "bad_comuna") {
            const v = String(r[metaCols.comuna] || "").trim().toUpperCase();
            return v.includes("LONCHOCHE") || v.includes("LONCCCHE");
          }
          if (id === "bad_rut") {
            return !String(r[metaCols.rut] || "").trim();
          }
          return true;
        });
      }
    }
    const q = busquedaBaseDebounced.trim().toLowerCase();
    if (!q) return raw;
    return raw.filter((row) =>
      Object.values(row).some((v) => String(v || "").toLowerCase().includes(q))
    );
  }, [datosBase.filas, metaCols, filtroColumna, filtroInteligente, busquedaBaseDebounced]);

  const docsFiltrados = useMemo(() => {
    const q = busquedaDoc.trim().toLowerCase();
    return documentos.filter((d) => {
      if (filtroJerarquia !== "todas" && d.jerarquia !== filtroJerarquia) return false;
      if (!q) return true;
      return (
        String(d.titulo || "").toLowerCase().includes(q) ||
        String(d.categoria_display || "").toLowerCase().includes(q)
      );
    });
  }, [documentos, filtroJerarquia, busquedaDoc]);

  const pendientesActivosCount = useMemo(
    () => pendientes.filter((p) => p.estado !== "resuelto").length,
    [pendientes]
  );

  const pendientesFiltrados = useMemo(() => {
    if (filtroPendiente === "activos") return pendientes.filter((p) => p.estado !== "resuelto");
    if (filtroPendiente === "resueltos") return pendientes.filter((p) => p.estado === "resuelto");
    return pendientes;
  }, [pendientes, filtroPendiente]);

  const actividadesAgrupadas = useMemo(() => {
    const grupos = [];
    let currentKey = "";
    for (const act of actividades) {
      const key = formatMonthYear(act.fecha_inicio);
      if (key !== currentKey) {
        currentKey = key;
        grupos.push({ mes: key, items: [act] });
      } else {
        grupos[grupos.length - 1].items.push(act);
      }
    }
    return grupos;
  }, [actividades]);

  const diasTranscurridos = diasDesdeHoy(proyectoActivo?.fecha_inicio_obra);

  return (
    <div className="space-y-4">
      {/* Encabezado + Barra de Navegación estilo Stripe/Apple */}
      <div className="sticky top-0 z-20 -mx-4 sm:-mx-6 px-4 sm:px-6 pt-1 bg-[#f8fafc]/95 backdrop-blur-xs border-b border-zinc-200/80">
        <div className="flex flex-col gap-3 pb-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="text-[11px] font-medium tracking-wider uppercase text-zinc-500">
              SIGEP · Administración
            </div>
            <h1 className="mt-0.5 text-xl font-semibold tracking-tight text-zinc-900">
              Proyectos en Ejecución
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {proyectos.length > 0 && (
              <select
                value={proyectoId}
                onChange={(e) => setProyectoId(e.target.value)}
                className="bg-white border border-zinc-200 rounded-md px-3 py-1.5 text-[13px] font-medium text-zinc-900 shadow-2xs focus:outline-none focus:ring-1 focus:ring-zinc-900"
              >
                {proyectos.map((p) => (
                  <option key={p.id} value={String(p.id)}>
                    {p.nombre}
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

        {proyectoActivo && (
          <nav
            aria-label="Navegación del proyecto"
            className="flex items-center gap-5 overflow-x-auto scrollbar-none -mb-px"
          >
            {[
              { id: "base_datos", label: "Base de Datos y Métricas", icon: Database },
              {
                id: "pendientes",
                label: "Pendientes",
                count: pendientesActivosCount,
                icon: ListChecks,
              },
              { id: "hitos", label: "Hitos y Nodos", count: hitos.length, icon: Milestone },
              {
                id: "documentos",
                label: "Documentación",
                count: documentos.length,
                icon: FolderOpen,
              },
              {
                id: "calendario",
                label: "Cronograma Maestro",
                count: actividades.length,
                icon: Calendar,
              },
              { id: "minutas", label: "Minutas", icon: FileText },
            ].map((t) => {
              const Icon = t.icon;
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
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
                        active
                          ? "bg-zinc-900 text-white"
                          : "bg-zinc-200/70 text-zinc-600"
                      }`}
                    >
                      {t.count}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        )}
      </div>

      {aviso.texto && (
        <div
          role="status"
          className={`flex items-center justify-between rounded-md border px-3.5 py-2 text-[13px] ${
            aviso.tipo === "error"
              ? "border-rose-200 bg-rose-50/60 text-rose-800"
              : "border-emerald-200 bg-emerald-50/60 text-emerald-900"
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
          {/* Banda unificada de telemetría operativa (sin tarjetas sueltas) */}
          <div className="grid grid-cols-1 divide-y divide-zinc-200/80 rounded-lg border border-zinc-200/80 bg-white shadow-2xs sm:grid-cols-2 sm:divide-y-0 sm:divide-x lg:grid-cols-5">
            <div className="px-3.5 py-2.5">
              <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                Estado obra
              </div>
              <div className="mt-1 flex items-center gap-1.5">
                <StatusDot
                  color={
                    proyectoActivo.estado === "finalizado"
                      ? "emerald"
                      : proyectoActivo.estado === "pausado"
                        ? "rose"
                        : proyectoActivo.estado === "recepcion"
                          ? "amber"
                          : "blue"
                  }
                />
                <select
                  value={proyectoActivo.estado}
                  onChange={(e) => handleActualizarCabecera({ estado: e.target.value })}
                  className="w-full bg-transparent text-[13px] font-medium text-zinc-900 focus:outline-none cursor-pointer"
                >
                  <option value="en_ejecucion">En ejecución</option>
                  <option value="pausado">Pausado</option>
                  <option value="recepcion">En recepción</option>
                  <option value="finalizado">Finalizado</option>
                </select>
              </div>
            </div>

            <div className="px-3.5 py-2.5">
              <div className="flex items-center justify-between text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                <span>Inicio de obra</span>
                {diasTranscurridos !== null && (
                  <span className="font-mono text-[11px] text-zinc-600 tnum">
                    {diasTranscurridos >= 0 ? `Día ${diasTranscurridos}` : `En ${Math.abs(diasTranscurridos)}d`}
                  </span>
                )}
              </div>
              <input
                type="date"
                value={proyectoActivo.fecha_inicio_obra || ""}
                onChange={(e) =>
                  handleActualizarCabecera({ fecha_inicio_obra: e.target.value || null })
                }
                className="mt-1 w-full bg-transparent font-mono text-xs font-medium text-zinc-900 focus:outline-none"
              />
            </div>

            <div className="px-3.5 py-2.5">
              <div className="flex items-center justify-between text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                <span>Avance físico</span>
                <div className="flex items-center gap-0.5 font-mono text-xs font-semibold text-zinc-900 tnum">
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="0.5"
                    value={avanceFisicoInput}
                    onChange={(e) => setAvanceFisicoInput(e.target.value)}
                    onBlur={() =>
                      handleActualizarCabecera({ avance_fisico_pct: avanceFisicoInput || "0" })
                    }
                    className="w-12 bg-transparent text-right focus:outline-none focus:underline"
                  />
                  <span>%</span>
                </div>
              </div>
              <progress
                max={100}
                value={Math.min(100, Math.max(0, Number(avanceFisicoInput) || 0))}
                className="sigep-progress mt-2"
              />
            </div>

            <div className="px-3.5 py-2.5">
              <div className="flex items-center justify-between text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                <span>Avance financiero</span>
                <div className="flex items-center gap-0.5 font-mono text-xs font-semibold text-zinc-900 tnum">
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="0.5"
                    value={avanceFinancieroInput}
                    onChange={(e) => setAvanceFinancieroInput(e.target.value)}
                    onBlur={() =>
                      handleActualizarCabecera({
                        avance_financiero_pct: avanceFinancieroInput || "0",
                      })
                    }
                    className="w-12 bg-transparent text-right focus:outline-none focus:underline"
                  />
                  <span>%</span>
                </div>
              </div>
              <progress
                max={100}
                value={Math.min(100, Math.max(0, Number(avanceFinancieroInput) || 0))}
                className="sigep-progress mt-2"
              />
            </div>

            <div className="px-3.5 py-2.5">
              <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                Base · Pend. · Hitos · Docs
              </div>
              <div className="mt-1 font-mono text-xs font-semibold text-zinc-900 tnum">
                {totalFilasBase} · {pendientesActivosCount} · {hitos.length} · {documentos.length}
              </div>
            </div>
          </div>

          {/* PESTAÑA 1: BASE DE DATOS Y MÉTRICAS */}
          {tab === "base_datos" && (
            <div className="space-y-4">
              {/* Barra superior de sub-vistas y actualización de planilla */}
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="inline-flex flex-wrap bg-zinc-100 p-0.5 rounded-lg border border-zinc-200/70">
                  {[
                    { id: "tabla", label: `Nómina (${totalFilasBase})` },
                    { id: "radar", label: "Radar Social e Higiene" },
                    { id: "distribuciones", label: "Distribuciones y Bloqueos" },
                  ].map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setSubTabBase(st.id)}
                      className={`rounded-md px-3 py-1 text-xs font-medium transition-colors cursor-pointer ${
                        subTabBase === st.id
                          ? "bg-white text-zinc-900 shadow-2xs"
                          : "text-zinc-600 hover:text-zinc-900"
                      }`}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => setMostrarSubirBase((v) => !v)}
                  className="inline-flex items-center gap-1.5 bg-white border border-zinc-200 text-zinc-800 hover:bg-zinc-50 text-xs font-medium rounded-md px-3 py-1.5 shadow-2xs transition-colors cursor-pointer"
                >
                  <Upload size={13} />
                  {totalFilasBase === 0 ? "Subir planilla base" : "Actualizar planilla"}
                </button>
              </div>

              {(mostrarSubirBase || totalFilasBase === 0) && (
                <form
                  onSubmit={async (e) => {
                    await handleSubirBaseDatos(e);
                    setMostrarSubirBase(false);
                  }}
                  className="flex flex-col gap-2.5 rounded-lg border border-zinc-200/80 bg-white p-3.5 shadow-2xs sm:flex-row sm:items-center"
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
                    Procesar Excel/CSV
                  </button>
                </form>
              )}

              {/* Comparativo con carga anterior (Diff) */}
              {datosBase.comparativo_anterior && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-200/80 bg-zinc-50/70 px-3.5 py-2 text-xs text-zinc-600">
                  <span>
                    Comparativo vs{" "}
                    <strong className="text-zinc-900">
                      {datosBase.comparativo_anterior.archivo_anterior || "carga anterior"}
                    </strong>
                  </span>
                  <div className="flex flex-wrap items-center gap-4 font-mono text-xs tnum">
                    <span>
                      Diferencia:{" "}
                      <strong className="text-zinc-900">
                        {datosBase.comparativo_anterior.diferencia_filas >= 0 ? "+" : ""}
                        {datosBase.comparativo_anterior.diferencia_filas}
                      </strong>
                    </span>
                    <span>
                      Nuevos: <strong className="text-emerald-700">+{datosBase.comparativo_anterior.nuevos}</strong>
                    </span>
                    <span>
                      Retirados: <strong className="text-rose-700">-{datosBase.comparativo_anterior.retirados}</strong>
                    </span>
                    <span>
                      Pasaron a Seleccionados:{" "}
                      <strong className="text-zinc-900">
                        {datosBase.comparativo_anterior.pasaron_a_seleccionados}
                      </strong>
                    </span>
                  </div>
                </div>
              )}

              {/* Matriz Etapa x Selección + Semáforo de Habilitación */}
              {(datosBase.matriz_etapas?.length > 0 || datosBase.semaforo_habilitacion) && (
                <div className="grid gap-3 lg:grid-cols-3">
                  {datosBase.matriz_etapas?.length > 0 && (
                    <div className="lg:col-span-2 rounded-lg border border-zinc-200/80 bg-white shadow-2xs overflow-hidden">
                      <div className="border-b border-zinc-100 px-3.5 py-2 text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                        Matriz Etapa × Estado de Selección (clic para filtrar)
                      </div>
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-zinc-100 bg-zinc-50/60 text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                            <th className="px-3.5 py-2">Etapa</th>
                            <th className="px-3.5 py-2 text-right">Seleccionados</th>
                            <th className="px-3.5 py-2 text-right">Nómina Oferta</th>
                            <th className="px-3.5 py-2 text-right">Total</th>
                            <th className="px-3.5 py-2 text-right">Completitud</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-zinc-100 font-mono tnum">
                          {datosBase.matriz_etapas.map((row) => (
                            <tr key={row.etapa} className="hover:bg-zinc-50/70">
                              <td className="px-3.5 py-2 font-sans font-medium text-zinc-900">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setFiltroInteligente({
                                      tipo: "etapa_estado",
                                      id: `et_${row.etapa}_all`,
                                      label: `Etapa ${row.etapa}`,
                                      extra: { etapa: row.etapa, estado: "todos" },
                                    })
                                  }
                                  className="hover:underline cursor-pointer"
                                >
                                  Etapa {row.etapa}
                                </button>
                              </td>
                              <td className="px-3.5 py-2 text-right">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setFiltroInteligente({
                                      tipo: "etapa_estado",
                                      id: `et_${row.etapa}_ok`,
                                      label: `Etapa ${row.etapa} · Seleccionados`,
                                      extra: { etapa: row.etapa, estado: "seleccionados" },
                                    })
                                  }
                                  className="text-emerald-700 hover:underline cursor-pointer"
                                >
                                  {row.seleccionados}
                                </button>
                              </td>
                              <td className="px-3.5 py-2 text-right">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setFiltroInteligente({
                                      tipo: "etapa_estado",
                                      id: `et_${row.etapa}_of`,
                                      label: `Etapa ${row.etapa} · Oferta`,
                                      extra: { etapa: row.etapa, estado: "oferta" },
                                    })
                                  }
                                  className="text-amber-700 hover:underline cursor-pointer"
                                >
                                  {row.oferta}
                                </button>
                              </td>
                              <td className="px-3.5 py-2 text-right font-semibold text-zinc-900">
                                {row.total}
                              </td>
                              <td className="px-3.5 py-2 text-right text-zinc-600">
                                {row.pct_seleccionado}%
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {datosBase.semaforo_habilitacion && (
                    <div className="rounded-lg border border-zinc-200/80 bg-white p-3.5 shadow-2xs space-y-2">
                      <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                        Semáforo de Habilitación
                      </div>
                      <div className="space-y-1.5">
                        {[
                          {
                            id: "seleccionados",
                            label: "Seleccionados sin bloqueo",
                            dot: "emerald",
                            val: datosBase.semaforo_habilitacion.seleccionados,
                          },
                          {
                            id: "oferta_listos",
                            label: "En Oferta listos para carga",
                            dot: "amber",
                            val: datosBase.semaforo_habilitacion.oferta_listos,
                          },
                          {
                            id: "con_bloqueo",
                            label: "Con observación o bloqueo",
                            dot: "rose",
                            val: datosBase.semaforo_habilitacion.con_bloqueo,
                          },
                        ].map((s) => {
                          const active =
                            filtroInteligente?.tipo === "semaforo" && filtroInteligente?.id === s.id;
                          return (
                            <button
                              key={s.id}
                              type="button"
                              onClick={() =>
                                setFiltroInteligente(
                                  active ? null : { tipo: "semaforo", id: s.id, label: s.label }
                                )
                              }
                              className={`flex w-full items-center justify-between rounded-md border px-3 py-2 text-xs transition-colors cursor-pointer ${
                                active
                                  ? "border-zinc-900 bg-zinc-900 text-white"
                                  : "border-zinc-200/70 bg-zinc-50/50 text-zinc-700 hover:bg-zinc-50"
                              }`}
                            >
                              <span className="inline-flex items-center gap-2">
                                <StatusDot color={s.dot} />
                                {s.label}
                              </span>
                              <span className="font-mono font-semibold tnum">{s.val}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Radar Social y Higiene de Datos */}
              {subTabBase === "radar" && (datosBase.radar_social?.length > 0 || datosBase.higiene_datos?.length > 0) && (
                <div className="grid gap-3 lg:grid-cols-3">
                  {datosBase.radar_social?.length > 0 && (
                    <div className="lg:col-span-2 rounded-lg border border-zinc-200/80 bg-white p-3.5 shadow-2xs space-y-2">
                      <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                        Radar Social y Subsidios Especiales (clic para filtrar)
                      </div>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                        {datosBase.radar_social.map((item) => {
                          const active =
                            filtroInteligente?.tipo === "radar" && filtroInteligente?.id === item.id;
                          return (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() =>
                                setFiltroInteligente(
                                  active
                                    ? null
                                    : { tipo: "radar", id: item.id, label: item.label }
                                )
                              }
                              className={`rounded-md border px-2.5 py-2 text-left transition-colors cursor-pointer ${
                                active
                                  ? "border-zinc-900 bg-zinc-900 text-white"
                                  : "border-zinc-200/70 bg-zinc-50/50 hover:bg-zinc-50"
                              }`}
                            >
                              <div
                                className={`text-[11px] truncate ${
                                  active ? "text-zinc-300" : "text-zinc-500"
                                }`}
                              >
                                {item.label}
                              </div>
                              <div className="mt-0.5 font-mono text-sm font-semibold tnum">
                                {item.total}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {datosBase.higiene_datos?.length > 0 && (
                    <div className="rounded-lg border border-zinc-200/80 bg-white p-3.5 shadow-2xs space-y-2">
                      <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                        Higiene de Datos (Pre-Umbral)
                      </div>
                      <div className="space-y-1.5">
                        {datosBase.higiene_datos.map((h) => {
                          const active =
                            filtroInteligente?.tipo === "higiene" && filtroInteligente?.id === h.id;
                          return (
                            <button
                              key={h.id}
                              type="button"
                              onClick={() =>
                                setFiltroInteligente(
                                  active
                                    ? null
                                    : { tipo: "higiene", id: h.id, label: `Higiene: ${h.columna}` }
                                )
                              }
                              className={`flex w-full items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-left text-xs transition-colors cursor-pointer ${
                                active
                                  ? "border-zinc-900 bg-zinc-900 text-white"
                                  : "border-zinc-200/70 bg-white hover:bg-zinc-50"
                              }`}
                            >
                              <span className="truncate" title={h.descripcion}>
                                {h.descripcion}
                              </span>
                              <span className="shrink-0 font-mono font-semibold tnum">
                                {h.total}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Distribuciones interactivas con barras proporcionales */}
              {subTabBase === "distribuciones" && datosBase.distribuciones?.length > 0 && (
                <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
                  {datosBase.distribuciones.map((d) => (
                    <div
                      key={d.columna}
                      className="rounded-lg border border-zinc-200/80 bg-white p-3.5 shadow-2xs space-y-2"
                    >
                      <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500 truncate">
                        {d.columna}
                      </div>
                      <div className="space-y-1.5">
                        {d.valores.slice(0, 6).map((v) => {
                          const pct =
                            totalFilasBase > 0 ? Math.round((v.total / totalFilasBase) * 100) : 0;
                          const isSelected =
                            filtroColumna?.columna === d.columna &&
                            filtroColumna?.valor === v.etiqueta;
                          return (
                            <button
                              key={v.etiqueta}
                              type="button"
                              onClick={() =>
                                setFiltroColumna(
                                  isSelected ? null : { columna: d.columna, valor: v.etiqueta }
                                )
                              }
                              className={`w-full text-left rounded px-1.5 py-0.5 transition-colors cursor-pointer ${
                                isSelected ? "bg-zinc-900 text-white" : "hover:bg-zinc-50"
                              }`}
                            >
                              <div className="flex items-center justify-between text-xs gap-2">
                                <span className="truncate">{v.etiqueta}</span>
                                <span className="shrink-0 font-mono font-medium tnum">
                                  {v.total}
                                </span>
                              </div>
                              <div
                                className={`mt-1 h-1 w-full rounded-full overflow-hidden ${
                                  isSelected ? "bg-zinc-700" : "bg-zinc-100"
                                }`}
                              >
                                <div
                                  className={`h-full rounded-full ${
                                    isSelected ? "bg-white" : "bg-zinc-400"
                                  }`}
                                  style={{ width: `${Math.max(3, pct)}%` }}
                                />
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Observaciones / bloqueos detectados */}
              {subTabBase === "distribuciones" && datosBase.alertas_observaciones?.length > 0 && (
                <div className="grid gap-3 md:grid-cols-3">
                  {datosBase.alertas_observaciones.map((alerta) => (
                    <div
                      key={alerta.columna}
                      className="rounded-lg border border-zinc-200/80 bg-white p-3.5 shadow-2xs"
                    >
                      <div className="flex items-center justify-between gap-2 border-b border-zinc-100 pb-2">
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-zinc-700">
                          <StatusDot color="amber" />
                          {alerta.columna}
                        </span>
                        <span className="font-mono text-xs font-semibold text-zinc-900 tnum">
                          {alerta.total_casos}
                        </span>
                      </div>
                      <ul className="mt-2 space-y-1 text-xs text-zinc-600">
                        {alerta.detalle.slice(0, 6).map((d, i) => (
                          <li key={i}>
                            <button
                              type="button"
                              onClick={() =>
                                setFiltroColumna({ columna: alerta.columna, valor: d.texto })
                              }
                              className="flex w-full items-start justify-between gap-2 rounded px-1 py-0.5 text-left hover:bg-zinc-50 cursor-pointer"
                            >
                              <span className="truncate" title={d.texto}>
                                {d.texto}
                              </span>
                              <span className="shrink-0 font-mono font-medium text-zinc-900 tnum">
                                {d.total}
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              )}

              {subTabBase === "tabla" && columnasBase.length > 0 && (
                <div className="rounded-lg border border-zinc-200/80 bg-white shadow-2xs overflow-hidden">
                  <div className="flex flex-col gap-2 border-b border-zinc-200/80 p-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500">
                      <span>
                        <strong className="text-zinc-900">{filasBase.length}</strong> de{" "}
                        {totalFilasBase} registros
                      </span>
                      {filtroColumna && (
                        <button
                          type="button"
                          onClick={() => setFiltroColumna(null)}
                          className="inline-flex items-center gap-1 rounded bg-zinc-900 px-2 py-0.5 text-[11px] font-medium text-white cursor-pointer"
                        >
                          {filtroColumna.columna}: {filtroColumna.valor}
                          <X size={11} />
                        </button>
                      )}
                      {filtroInteligente && (
                        <button
                          type="button"
                          onClick={() => setFiltroInteligente(null)}
                          className="inline-flex items-center gap-1 rounded bg-zinc-900 px-2 py-0.5 text-[11px] font-medium text-white cursor-pointer"
                        >
                          {filtroInteligente.label}
                          <X size={11} />
                        </button>
                      )}
                    </div>
                    <div className="relative w-full sm:w-64">
                      <Search
                        size={13}
                        className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-400"
                      />
                      <input
                        type="search"
                        value={busquedaBase}
                        onChange={(e) => setBusquedaBase(e.target.value)}
                        placeholder="Buscar nombre, RUT, etapa..."
                        className="w-full bg-white border border-zinc-200 rounded-md pl-8 pr-3 py-1 text-xs text-zinc-900 focus:outline-none focus:ring-1 focus:ring-zinc-900"
                      />
                    </div>
                  </div>
                  <div
                    tabIndex={0}
                    role="region"
                    aria-labelledby={tableCaptionId}
                    className="max-h-[460px] overflow-auto"
                  >
                    <table className="w-full border-separate border-spacing-0 text-left">
                      <caption id={tableCaptionId} className="sr-only">
                        Nómina del proyecto {proyectoActivo.nombre}
                      </caption>
                      <thead className="sticky top-0 z-10 bg-zinc-50">
                        <tr>
                          {columnasBase.map((c) => (
                            <th
                              key={c}
                              scope="col"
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
                              <td
                                key={c}
                                className="border-b border-zinc-100 px-3 py-1.5 text-xs text-zinc-700 whitespace-nowrap"
                              >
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
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex bg-zinc-100 p-0.5 rounded-lg border border-zinc-200/70">
                  {[
                    ["activos", `Activos (${pendientesActivosCount})`],
                    ["resueltos", `Resueltos (${pendientes.length - pendientesActivosCount})`],
                    ["todos", `Todos (${pendientes.length})`],
                  ].map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setFiltroPendiente(val)}
                      className={`rounded-md px-3 py-1 text-xs font-medium cursor-pointer ${
                        filtroPendiente === val
                          ? "bg-white text-zinc-900 shadow-2xs"
                          : "text-zinc-600 hover:text-zinc-900"
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => setMostrarFormPend((v) => !v)}
                  className="inline-flex items-center gap-1.5 bg-zinc-900 text-white hover:bg-zinc-800 text-xs font-medium rounded-md px-3 py-1.5 shadow-2xs cursor-pointer"
                >
                  <Plus size={13} />
                  Nuevo pendiente
                </button>
              </div>

              {(mostrarFormPend || pendientes.length === 0) && (
                <form
                  onSubmit={async (e) => {
                    await handleCrearPendiente(e);
                    setMostrarFormPend(false);
                  }}
                  className="grid gap-2.5 rounded-lg border border-zinc-200/80 bg-white p-3.5 shadow-2xs sm:grid-cols-6"
                >
                  <input
                    type="text"
                    required
                    placeholder="Tarea o pendiente operativo"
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
                    placeholder="Responsable"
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
                    Guardar
                  </button>
                </form>
              )}

              <div className="divide-y divide-zinc-100 rounded-lg border border-zinc-200/80 bg-white shadow-2xs">
                {pendientesFiltrados.length === 0 ? (
                  <div className="p-8 text-center text-xs text-zinc-500">
                    Sin pendientes en esta vista.
                  </div>
                ) : (
                  pendientesFiltrados.map((p) => {
                    const atrasado =
                      p.estado !== "resuelto" &&
                      p.fecha_limite &&
                      (diasDesdeHoy(p.fecha_limite) || 0) > 0;
                    return (
                      <div
                        key={p.id}
                        className="flex flex-col gap-2 px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between hover:bg-zinc-50/60"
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
                              <span
                                className={`font-mono text-xs ${
                                  atrasado ? "text-rose-700 font-medium" : "text-zinc-500"
                                }`}
                              >
                                · {p.fecha_limite}
                              </span>
                            )}
                            {p.responsable && (
                              <span className="text-xs text-zinc-500">· {p.responsable}</span>
                            )}
                          </div>
                          <div
                            className={`text-[13px] font-medium ${
                              p.estado === "resuelto"
                                ? "line-through text-zinc-400"
                                : "text-zinc-900"
                            }`}
                          >
                            {p.titulo}
                          </div>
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
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* PESTAÑA 3: HITOS Y NODOS (LÍNEA DE TIEMPO) */}
          {tab === "hitos" && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-xs text-zinc-500">
                  Línea de tiempo ordenada cronológicamente desde el inicio de obra
                </span>
                <button
                  type="button"
                  onClick={() => setMostrarFormHito((v) => !v)}
                  className="inline-flex items-center gap-1.5 bg-zinc-900 text-white hover:bg-zinc-800 text-xs font-medium rounded-md px-3 py-1.5 shadow-2xs cursor-pointer"
                >
                  <Plus size={13} />
                  Nuevo hito
                </button>
              </div>

              {(mostrarFormHito || hitos.length === 0) && (
                <form
                  onSubmit={async (e) => {
                    await handleCrearHito(e);
                    setMostrarFormHito(false);
                  }}
                  className="grid gap-2.5 rounded-lg border border-zinc-200/80 bg-white p-3.5 shadow-2xs sm:grid-cols-6"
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
                    placeholder="Detalle breve"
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
                    Guardar
                  </button>
                </form>
              )}

              <div className="rounded-lg border border-zinc-200/80 bg-white p-4 shadow-2xs">
                {hitos.length === 0 ? (
                  <div className="py-6 text-center text-xs text-zinc-500">
                    Sin hitos registrados para este proyecto.
                  </div>
                ) : (
                  <div className="relative ml-2 border-l border-zinc-200 pl-5 space-y-4">
                    {hitos.map((h) => {
                      const relDays = diasEntre(proyectoActivo.fecha_inicio_obra, h.fecha);
                      const dotColor =
                        h.estado === "completado"
                          ? "bg-emerald-500"
                          : h.estado === "retrasado"
                            ? "bg-rose-500"
                            : h.estado === "en_curso"
                              ? "bg-blue-500"
                              : "bg-amber-500";
                      return (
                        <div key={h.id} className="relative flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                          <span
                            className={`absolute -left-[25px] top-1.5 h-2 w-2 rounded-full ring-4 ring-white ${dotColor}`}
                          />
                          <div className="space-y-0.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono text-xs text-zinc-600">{h.fecha}</span>
                              {relDays !== null && (
                                <span className="font-mono text-[11px] text-zinc-400">
                                  ({relDays >= 0 ? `Día +${relDays}` : `Día ${relDays}`})
                                </span>
                              )}
                              <span
                                className={`text-[11px] font-medium uppercase tracking-wider ${
                                  h.tipo === "nodo_critico" ? "text-rose-700" : "text-zinc-400"
                                }`}
                              >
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
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* PESTAÑA 4: DOCUMENTACIÓN */}
          {tab === "documentos" && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-xs text-zinc-500">
                  Repositorio clasificado por importancia y fecha de documento
                </span>
                <button
                  type="button"
                  onClick={() => setMostrarFormDoc((v) => !v)}
                  className="inline-flex items-center gap-1.5 bg-zinc-900 text-white hover:bg-zinc-800 text-xs font-medium rounded-md px-3 py-1.5 shadow-2xs cursor-pointer"
                >
                  <Upload size={13} />
                  Subir documento
                </button>
              </div>

              {(mostrarFormDoc || documentos.length === 0) && (
                <form
                  onSubmit={async (e) => {
                    await handleSubirDocumento(e);
                    setMostrarFormDoc(false);
                  }}
                  className="grid gap-2.5 rounded-lg border border-zinc-200/80 bg-white p-3.5 shadow-2xs sm:grid-cols-6"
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
              )}

              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="inline-flex flex-wrap bg-zinc-100 p-0.5 rounded-lg border border-zinc-200/70">
                  {[
                    ["todas", "Todas"],
                    ["critico", "1 · Crítico"],
                    ["alto", "2 · Alto"],
                    ["medio", "3 · Medio"],
                    ["respaldo", "4 · Respaldo"],
                  ].map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setFiltroJerarquia(val)}
                      className={`rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer ${
                        filtroJerarquia === val
                          ? "bg-white text-zinc-900 shadow-2xs"
                          : "text-zinc-600 hover:text-zinc-900"
                      }`}
                    >
                      {lbl}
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
                    value={busquedaDoc}
                    onChange={(e) => setBusquedaDoc(e.target.value)}
                    placeholder="Buscar documento..."
                    className="w-full bg-white border border-zinc-200 rounded-md pl-8 pr-3 py-1 text-xs text-zinc-900"
                  />
                </div>
              </div>

              <div className="divide-y divide-zinc-100 rounded-lg border border-zinc-200/80 bg-white shadow-2xs">
                {docsFiltrados.length === 0 ? (
                  <div className="p-8 text-center text-xs text-zinc-500">
                    No hay documentos en esta categoría.
                  </div>
                ) : (
                  docsFiltrados.map((d) => (
                    <div
                      key={d.id}
                      className="flex items-center justify-between gap-3 px-4 py-2.5 hover:bg-zinc-50/60"
                    >
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <StatusDot
                            color={
                              d.jerarquia === "critico"
                                ? "rose"
                                : d.jerarquia === "alto"
                                  ? "amber"
                                  : d.jerarquia === "medio"
                                    ? "blue"
                                    : "zinc"
                            }
                          />
                          <span className="font-mono text-xs text-zinc-500">{d.fecha_documento}</span>
                          <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-600">
                            {d.jerarquia_display}
                          </span>
                          <span className="text-[11px] text-zinc-400">· {d.categoria_display}</span>
                        </div>
                        <div className="flex items-center gap-1.5 text-[13px] font-medium text-zinc-900">
                          <FileText size={13} className="text-zinc-400 shrink-0" />
                          <span>{d.titulo}</span>
                        </div>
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

          {/* PESTAÑA 5: CRONOGRAMA MAESTRO AUTOMÁTICO */}
          {tab === "calendario" && (() => {
            const inicio = proyectoActivo.fecha_inicio_obra;
            const pilotoDias = Number(proyectoActivo.plazo_piloto_dias || 120);
            const execDias = Number(proyectoActivo.plazo_ejecucion_dias || 630);
            const prorrogaDias = Number(prorrogaInput || 0);
            const escDias = Number(proyectoActivo.plazo_escrituracion_dias || 90);
            const fechaPiloto = addDaysIso(inicio, pilotoDias);
            const fechaFinObra = addDaysIso(inicio, execDias + prorrogaDias);
            const fechaFinEsc = addDaysIso(fechaFinObra, escDias);
            const realizadasCount = actividades.filter((a) => a.estado === "realizada").length;
            const pasPct = actividades.length > 0 ? Math.round((realizadasCount / actividades.length) * 100) : 0;

            // Avance temporal transcurrido respecto al total de obra
            const diasObraTrans = inicio ? Math.max(0, diasDesdeHoy(inicio) || 0) : 0;
            const totalObraDias = execDias + prorrogaDias;
            const tiempoPct =
              inicio && totalObraDias > 0
                ? Math.min(100, Math.round((diasObraTrans / totalObraDias) * 100))
                : 0;

            const cronoExportOpts = {
              proyecto: proyectoActivo,
              actividades:
                vistaCrono === "gantt"
                  ? actividades.filter((a) =>
                      ganttFiltro === "todos" ? true : a.estado === ganttFiltro
                    )
                  : actividades,
              inicio,
              fechaPiloto,
              fechaFinObra,
              fechaFinEsc,
              pilotoDias,
              totalObraDias,
              escDias,
              realizadasCount,
              pasPct,
              calMes,
            };

            return (
              <div
                className={
                  cronoExpandido
                    ? "fixed inset-3 z-50 flex flex-col gap-3 overflow-y-auto rounded-xl border border-zinc-300 bg-zinc-50 p-4 shadow-2xl"
                    : "space-y-3"
                }
              >
                {/* Barra superior de control del Cronograma Maestro */}
                <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="inline-flex max-w-full overflow-x-auto bg-zinc-100/90 p-1 rounded-lg border border-zinc-200/80">
                    {[
                      ["gantt", "Carta Gantt"],
                      ["calendario", "Calendario"],
                      ["kanban", "Kanban"],
                      ["curva_s", "Curva S"],
                      ["matriz", "Matriz PAS"],
                      ["presentacion", "Presentación"],
                      ["agenda", `Agenda (${actividades.length})`],
                    ].map(([id, lbl]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setVistaCrono(id)}
                        className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs transition-all cursor-pointer ${
                          vistaCrono === id
                            ? "bg-white text-zinc-900 font-semibold shadow-2xs"
                            : "text-zinc-600 font-medium hover:text-zinc-900"
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 relative">
                    <button
                      type="button"
                      onClick={() => setMostrarFormAct((v) => !v)}
                      className="inline-flex items-center gap-1.5 bg-zinc-900 text-white hover:bg-zinc-800 text-xs font-medium rounded-md px-3 py-1.5 shadow-2xs cursor-pointer"
                    >
                      <Plus size={13} />
                      Agendar actividad
                    </button>

                    <div className="inline-flex rounded-md border border-zinc-200 bg-white shadow-2xs divide-x divide-zinc-200">
                      <button
                        type="button"
                        onClick={() => exportarVistaCronogramaPng(vistaCrono, cronoExportOpts)}
                        title="Exportar vista actual en PNG alta resolución (Oficio 330 × 216 mm)"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 rounded-l-md cursor-pointer"
                      >
                        <Download size={12} />
                        PNG
                      </button>
                      <button
                        type="button"
                        onClick={() => exportarVistaCronogramaDoc(vistaCrono, cronoExportOpts)}
                        title="Exportar vista actual en Word (.doc) formato Oficio horizontal"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 rounded-r-md cursor-pointer"
                      >
                        <FileText size={12} />
                        .doc
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => setCronoExpandido((v) => !v)}
                      title={cronoExpandido ? "Salir de pantalla completa" : "Expandir a pantalla completa"}
                      className="inline-flex items-center gap-1.5 bg-white border border-zinc-200 text-zinc-700 hover:bg-zinc-50 text-xs font-medium rounded-md px-2.5 py-1.5 shadow-2xs cursor-pointer"
                    >
                      {cronoExpandido ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
                      <span className="hidden sm:inline">
                        {cronoExpandido ? "Contraer" : "Expandir"}
                      </span>
                    </button>

                    <div className="relative">
                      <button
                        type="button"
                        onClick={() => setMostrarAccionesCrono((v) => !v)}
                        title="Opciones del cronograma"
                        className="inline-flex items-center gap-1 bg-white border border-zinc-200 text-zinc-700 hover:bg-zinc-50 text-xs font-medium rounded-md px-2.5 py-1.5 shadow-2xs cursor-pointer"
                      >
                        <MoreHorizontal size={14} />
                        <span className="hidden sm:inline">Opciones</span>
                      </button>

                      {mostrarAccionesCrono && (
                        <>
                          <div
                            className="fixed inset-0 z-30"
                            onClick={() => setMostrarAccionesCrono(false)}
                          />
                          <div className="absolute right-0 mt-1.5 w-60 rounded-lg border border-zinc-200 bg-white py-1 shadow-lg z-40">
                            <button
                              type="button"
                              onClick={() => {
                                setMostrarAccionesCrono(false);
                                handleInicializarCronogramaPAS();
                              }}
                              disabled={inicializandoPas}
                              className="w-full flex items-center gap-2 px-3 py-2 text-left text-xs font-medium text-zinc-800 hover:bg-zinc-50 disabled:opacity-50 cursor-pointer"
                            >
                              {inicializandoPas ? (
                                <Loader2 size={13} className="animate-spin text-zinc-500" />
                              ) : (
                                <Calendar size={13} className="text-zinc-500" />
                              )}
                              Generar plantilla 21 meses PAS
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setMostrarAccionesCrono(false);
                                handleExportarCronogramaXlsx();
                              }}
                              disabled={exportandoCrono}
                              className="w-full flex items-center gap-2 px-3 py-2 text-left text-xs font-medium text-zinc-800 hover:bg-zinc-50 disabled:opacity-50 cursor-pointer"
                            >
                              <Download size={13} className="text-zinc-500" />
                              Exportar cronograma (.xlsx)
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                {/* Franja compacta de Plazos Contractuales Automáticos */}
                <div className="rounded-lg border border-zinc-200/80 bg-white shadow-2xs overflow-hidden">
                  <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2 px-4 py-2 text-xs">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                      <span className="text-zinc-500">
                        Inicio{" "}
                        <strong className="font-mono font-semibold text-zinc-900">
                          {formatDateCl(inicio)}
                        </strong>
                      </span>
                      <span className="text-zinc-300">·</span>
                      <span className="text-zinc-500">
                        Piloto{" "}
                        <strong className="font-mono font-semibold text-zinc-900">
                          {formatDateCl(fechaPiloto)}
                        </strong>
                      </span>
                      <span className="text-zinc-300">·</span>
                      <span className="text-zinc-500">
                        Término{" "}
                        <strong className="font-mono font-semibold text-zinc-900">
                          {formatDateCl(fechaFinObra)}
                        </strong>
                      </span>
                      <span className="text-zinc-300">·</span>
                      <span className="text-zinc-500">
                        CBR{" "}
                        <strong className="font-mono font-semibold text-zinc-900">
                          {formatDateCl(fechaFinEsc)}
                        </strong>
                      </span>
                      <span className="text-zinc-300">·</span>
                      <label className="inline-flex items-center gap-1 text-zinc-500">
                        <span>Prórroga</span>
                        <input
                          type="number"
                          min="0"
                          value={prorrogaInput}
                          onChange={(e) => setProrrogaInput(e.target.value)}
                          onBlur={() =>
                            handleActualizarCabecera({
                              dias_prorroga: Math.max(0, parseInt(prorrogaInput || "0", 10) || 0),
                            })
                          }
                          className="w-12 rounded border border-zinc-200 bg-zinc-50 px-1.5 py-0.5 text-center font-mono text-[11px] font-semibold text-zinc-900 focus:outline-none focus:border-zinc-400"
                        />
                        <span>d</span>
                      </label>
                    </div>

                    <div className="flex items-center gap-3">
                      <span className="font-mono text-[11px] text-zinc-600 tnum">
                        PAS <strong className="text-zinc-900">{realizadasCount}/{actividades.length}</strong> ({pasPct}%)
                      </span>
                      <span className="font-mono text-[11px] text-zinc-600 tnum">
                        Plazo <strong className="text-zinc-900">{tiempoPct}%</strong>
                      </span>
                      <button
                        type="button"
                        onClick={() => setMostrarPlazosDetalle((v) => !v)}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-500 hover:text-zinc-900 cursor-pointer"
                      >
                        <span>{mostrarPlazosDetalle ? "Ocultar" : "Detalle"}</span>
                        <ChevronDown
                          size={12}
                          className={`transition-transform ${mostrarPlazosDetalle ? "rotate-180" : ""}`}
                        />
                      </button>
                    </div>
                  </div>

                  {mostrarPlazosDetalle && (
                    <div className="grid gap-3 border-t border-zinc-100 bg-zinc-50/50 px-4 py-2.5 sm:grid-cols-2">
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[11px] text-zinc-600">
                          <span>Cumplimiento PAS</span>
                          <span className="font-mono font-medium text-zinc-900 tnum">
                            {realizadasCount}/{actividades.length} ({pasPct}%)
                          </span>
                        </div>
                        <progress
                          max={Math.max(actividades.length, 1)}
                          value={realizadasCount}
                          className={`sigep-progress ${
                            actividades.length > 0 && realizadasCount === actividades.length
                              ? "sigep-progress-done"
                              : ""
                          }`}
                        />
                      </div>
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[11px] text-zinc-600">
                          <span>Tiempo transcurrido de obra</span>
                          <span className="font-mono font-medium text-zinc-900 tnum">
                            {diasObraTrans} / {totalObraDias} días ({tiempoPct}%)
                          </span>
                        </div>
                        <progress max={100} value={tiempoPct} className="sigep-progress" />
                      </div>
                    </div>
                  )}
                </div>

                {/* FORMULARIO RÁPIDO COMPARTIDO (GANTT / CALENDARIO / AGENDA) */}
                {(mostrarFormAct || (vistaCrono === "agenda" && actividades.length === 0)) && (
                  <form
                    onSubmit={async (e) => {
                      await handleCrearActividad(e);
                      setMostrarFormAct(false);
                    }}
                    className="grid gap-2.5 rounded-lg border border-zinc-200/80 bg-white p-3.5 shadow-2xs sm:grid-cols-6"
                  >
                    <input
                      type="text"
                      required
                      placeholder="Nueva actividad o hito PAS"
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
                      <option value="reunion">Reunión / Mesa PAS</option>
                      <option value="inspeccion">Inspección / F1</option>
                      <option value="hito">Hito programado</option>
                      <option value="vencimiento">Vencimiento / Plazo</option>
                      <option value="otro">Otro</option>
                    </select>
                    <button
                      type="submit"
                      disabled={guardandoAct}
                      className="bg-zinc-900 text-white hover:bg-zinc-800 text-[13px] font-medium rounded-md px-3 py-1.5 cursor-pointer"
                    >
                      {guardandoAct ? "Guardando..." : "Guardar"}
                    </button>
                  </form>
                )}

                {/* INSPECTOR RÁPIDO DE ACTIVIDAD SELECCIONADA (GANTT / CALENDARIO) */}
                {(vistaCrono === "gantt" || vistaCrono === "calendario") &&
                  (() => {
                    const actSel = actividades.find((x) => x.id === actividadActivaId);
                    if (!actSel) return null;
                    return (
                      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-zinc-300 bg-white px-4 py-2.5 shadow-2xs">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <StatusDot
                            color={
                              actSel.estado === "realizada"
                                ? "emerald"
                                : actSel.estado === "cancelada"
                                  ? "rose"
                                  : actSel.estado === "reprogramada"
                                    ? "amber"
                                    : "blue"
                            }
                          />
                          <div className="min-w-0">
                            <div className="truncate text-[13px] font-semibold text-zinc-900">
                              {actSel.mes_numero ? `PAS ${String(actSel.mes_numero).padStart(2, "0")} · ` : ""}
                              {actSel.titulo}
                            </div>
                            <div className="text-[11px] text-zinc-500">
                              {actSel.tipo_display}
                              {actSel.lugar ? ` · ${actSel.lugar}` : ""}
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="date"
                            value={actSel.fecha_inicio || ""}
                            onChange={(e) =>
                              handleActualizarActividadCampos(actSel.id, {
                                fecha_inicio: e.target.value,
                              })
                            }
                            className="bg-zinc-50 border border-zinc-200 rounded px-2 py-1 font-mono text-[11px] text-zinc-800"
                          />
                          <select
                            value={actSel.estado}
                            onChange={(e) =>
                              handleActualizarActividadCampos(actSel.id, { estado: e.target.value })
                            }
                            className="bg-zinc-50 border border-zinc-200 rounded px-2 py-1 text-[11px] font-medium text-zinc-800 cursor-pointer"
                          >
                            <option value="programada">Programada</option>
                            <option value="realizada">Realizada</option>
                            <option value="reprogramada">Reprogramada</option>
                            <option value="cancelada">Cancelada</option>
                          </select>
                          <div className="flex items-center gap-1 border-l border-zinc-200 pl-2">
                            {[
                              ["verificador_asistencia", "Asist."],
                              ["verificador_acta", "Acta"],
                              ["verificador_fotos", "Fotos"],
                            ].map(([campo, lbl]) => {
                              const activo = Boolean(actSel[campo]);
                              return (
                                <button
                                  key={campo}
                                  type="button"
                                  onClick={() =>
                                    handleActualizarActividadCampos(actSel.id, { [campo]: !activo })
                                  }
                                  className={`rounded border px-2 py-0.5 text-[11px] font-medium cursor-pointer transition-colors ${
                                    activo
                                      ? "border-emerald-300 bg-emerald-50 text-emerald-700"
                                      : "border-zinc-200 bg-white text-zinc-500 hover:bg-zinc-50"
                                  }`}
                                >
                                  {activo ? `✓ ${lbl}` : lbl}
                                </button>
                              );
                            })}
                          </div>
                          <button
                            type="button"
                            onClick={() => setActividadActivaId(null)}
                            className="ml-1 rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 cursor-pointer"
                            title="Cerrar inspector"
                          >
                            <X size={14} />
                          </button>
                        </div>
                      </div>
                    );
                  })()}

                {/* VISTA CARTA GANTT DINÁMICA */}
                {vistaCrono === "gantt" &&
                  (() => {
                    const hoyIso = new Date().toISOString().slice(0, 10);
                    const fechasValidas = actividades
                      .flatMap((a) => [a.fecha_inicio, a.fecha_fin])
                      .filter(Boolean);
                    const todasFechas = [inicio, fechaFinEsc, ...fechasValidas].filter(Boolean).sort();
                    const minIso = todasFechas[0] || hoyIso;
                    const maxIso = todasFechas[todasFechas.length - 1] || addDaysIso(minIso, 630);
                    const monthCols = getMonthColumns(minIso, maxIso);
                    const rangeStartMs = monthCols[0]?.startMs ?? new Date(`${minIso}T00:00:00`).getTime();
                    const rangeEndMs =
                      monthCols[monthCols.length - 1]?.endMs ?? new Date(`${maxIso}T23:59:59`).getTime();
                    const totalMs = Math.max(rangeEndMs - rangeStartMs, 1);

                    const toPct = (isoStr) => {
                      if (!isoStr) return null;
                      const ms = new Date(`${isoStr}T12:00:00`).getTime();
                      if (Number.isNaN(ms)) return null;
                      return Math.max(0, Math.min(100, ((ms - rangeStartMs) / totalMs) * 100));
                    };

                    const actividadesFiltradas = actividades.filter((a) =>
                      ganttFiltro === "todos" ? true : a.estado === ganttFiltro
                    );

                    // Agrupación de columnas por año
                    const yearsMeta = [];
                    for (const col of monthCols) {
                      const last = yearsMeta[yearsMeta.length - 1];
                      if (last && last.year === col.year) {
                        last.count += 1;
                      } else {
                        yearsMeta.push({ year: col.year, count: 1 });
                      }
                    }

                    // Agrupación trimestral si escala === "trimestral"
                    const quarterCols = [];
                    if (ganttEscala === "trimestral") {
                      for (const col of monthCols) {
                        const q = Math.floor(col.month / 3) + 1;
                        const qKey = `${col.year}-T${q}`;
                        const last = quarterCols[quarterCols.length - 1];
                        if (last && last.key === qKey) {
                          last.endMs = col.endMs;
                        } else {
                          quarterCols.push({
                            key: qKey,
                            label: `T${q} ${String(col.year).slice(-2)}`,
                            startMs: col.startMs,
                            endMs: col.endMs,
                          });
                        }
                      }
                    }

                    const timelineMinWidth =
                      ganttEscala === "mensual"
                        ? `${Math.max(monthCols.length * 76, 840)}px`
                        : "100%";

                    const markers = [
                      { label: "Inicio", iso: inicio, cls: "border-zinc-400 text-zinc-600" },
                      { label: "Piloto", iso: fechaPiloto, cls: "border-amber-400 text-amber-700" },
                      { label: "Término", iso: fechaFinObra, cls: "border-zinc-500 text-zinc-700" },
                      { label: "CBR", iso: fechaFinEsc, cls: "border-zinc-400 text-zinc-500" },
                      { label: "Hoy", iso: hoyIso, cls: "border-blue-500 text-blue-700 font-semibold" },
                    ]
                      .map((m) => ({ ...m, pct: toPct(m.iso) }))
                      .filter((m) => m.pct !== null);

                    const pInicio = toPct(inicio);
                    const pPiloto = toPct(fechaPiloto);
                    const pFinObra = toPct(fechaFinObra);
                    const pFinEsc = toPct(fechaFinEsc);

                    return (
                      <div className="rounded-lg border border-zinc-200/80 bg-white shadow-2xs overflow-hidden">
                        {/* Barra de herramientas Gantt */}
                        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200/80 bg-zinc-50/60 px-4 py-2">
                          <div className="flex flex-wrap items-center gap-2.5">
                            <div className="inline-flex rounded-md border border-zinc-200 bg-zinc-100/80 p-0.5">
                              {[
                                ["mensual", "Mensual"],
                                ["trimestral", "Trimestral"],
                              ].map(([esc, lbl]) => (
                                <button
                                  key={esc}
                                  type="button"
                                  onClick={() => setGanttEscala(esc)}
                                  className={`rounded px-2.5 py-0.5 text-[11px] font-medium cursor-pointer transition-colors ${
                                    ganttEscala === esc
                                      ? "bg-white text-zinc-900 shadow-2xs"
                                      : "text-zinc-600 hover:text-zinc-900"
                                  }`}
                                >
                                  {lbl}
                                </button>
                              ))}
                            </div>

                            <select
                              value={ganttFiltro}
                              onChange={(e) => setGanttFiltro(e.target.value)}
                              className="rounded-md border border-zinc-200 bg-white px-2.5 py-1 text-[11px] font-medium text-zinc-700 focus:outline-none cursor-pointer"
                            >
                              <option value="todos">Estado: Todos</option>
                              <option value="programada">Estado: Programadas</option>
                              <option value="realizada">Estado: Realizadas</option>
                              <option value="reprogramada">Estado: Reprogramadas</option>
                            </select>
                          </div>

                          <div className="flex flex-wrap items-center gap-3 text-[11px] text-zinc-500">
                            <span className="inline-flex items-center gap-1.5">
                              <StatusDot color="emerald" /> Realizada
                            </span>
                            <span className="inline-flex items-center gap-1.5">
                              <StatusDot color="blue" /> Programada
                            </span>
                            <span className="inline-flex items-center gap-1.5">
                              <StatusDot color="amber" /> Reprogramada
                            </span>
                            <span className="inline-flex items-center gap-1.5">
                              <span className="inline-block h-2.5 w-0.5 bg-blue-500" /> Hoy
                            </span>
                          </div>
                        </div>

                        {/* Cuerpo scrollable de Carta Gantt */}
                        <div className="w-full overflow-x-auto min-h-[380px]">
                          <div style={{ minWidth: ganttEscala === "mensual" ? `calc(272px + ${timelineMinWidth})` : "100%" }}>
                            {/* Cabecera de Años y Meses/Trimestres */}
                            <div className="flex border-b border-zinc-200/80 bg-zinc-50/40">
                              <div className="sticky left-0 z-20 w-64 sm:w-72 shrink-0 border-r border-zinc-200/80 bg-zinc-50 px-3.5 py-2 flex items-end justify-between">
                                <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                                  Actividad / Hito PAS
                                </span>
                                <span className="font-mono text-[10px] text-zinc-400 tnum">
                                  {actividadesFiltradas.length} items
                                </span>
                              </div>

                              <div className="flex-1 min-w-0">
                                {ganttEscala === "mensual" ? (
                                  <>
                                    <div
                                      className="grid border-b border-zinc-200/60"
                                      style={{
                                        gridTemplateColumns: `repeat(${monthCols.length}, minmax(76px, 1fr))`,
                                      }}
                                    >
                                      {yearsMeta.map((ym) => (
                                        <div
                                          key={ym.year}
                                          style={{ gridColumn: `span ${ym.count}` }}
                                          className="border-r border-zinc-200/70 px-2 py-1 text-[11px] font-semibold text-zinc-700 font-mono"
                                        >
                                          {ym.year}
                                        </div>
                                      ))}
                                    </div>
                                    <div
                                      className="grid"
                                      style={{
                                        gridTemplateColumns: `repeat(${monthCols.length}, minmax(76px, 1fr))`,
                                      }}
                                    >
                                      {monthCols.map((col) => (
                                        <div
                                          key={col.key}
                                          className="border-r border-zinc-100 px-1.5 py-1 text-center text-[10px] font-medium uppercase tracking-wider text-zinc-500"
                                        >
                                          {col.label}
                                        </div>
                                      ))}
                                    </div>
                                  </>
                                ) : (
                                  <div
                                    className="grid h-full"
                                    style={{
                                      gridTemplateColumns: `repeat(${Math.max(quarterCols.length, 1)}, minmax(0, 1fr))`,
                                    }}
                                  >
                                    {quarterCols.map((qc) => (
                                      <div
                                        key={qc.key}
                                        className="border-r border-zinc-200/60 px-2 py-2.5 text-center font-mono text-[11px] font-semibold text-zinc-600"
                                      >
                                        {qc.label}
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            </div>

                            {/* Fila resumen: Fases Contractuales */}
                            {inicio && (
                              <div className="flex border-b border-zinc-200/80 bg-zinc-50/30">
                                <div className="sticky left-0 z-20 w-64 sm:w-72 shrink-0 border-r border-zinc-200/80 bg-zinc-50/95 px-3.5 py-2 flex items-center justify-between">
                                  <span className="text-[11px] font-semibold text-zinc-700">
                                    Fases Contractuales
                                  </span>
                                  <span className="font-mono text-[10px] text-zinc-500 tnum">
                                    {totalObraDias + escDias}d
                                  </span>
                                </div>
                                <div className="relative flex-1 min-w-0 h-8">
                                  {pInicio !== null && pPiloto !== null && (
                                    <div
                                      style={{
                                        left: `${pInicio}%`,
                                        width: `${Math.max(pPiloto - pInicio, 1)}%`,
                                      }}
                                      title={`Piloto: ${formatDateCl(inicio)} → ${formatDateCl(fechaPiloto)}`}
                                      className="absolute top-1.5 h-5 rounded-l bg-amber-100 border border-amber-300/80 px-1.5 flex items-center overflow-hidden text-[10px] font-medium text-amber-800 whitespace-nowrap"
                                    >
                                      Piloto ({pilotoDias}d)
                                    </div>
                                  )}
                                  {pPiloto !== null && pFinObra !== null && (
                                    <div
                                      style={{
                                        left: `${pPiloto}%`,
                                        width: `${Math.max(pFinObra - pPiloto, 1)}%`,
                                      }}
                                      title={`Ejecución Obra: ${formatDateCl(inicio)} → ${formatDateCl(fechaFinObra)}`}
                                      className="absolute top-1.5 h-5 bg-zinc-200/80 border border-zinc-300 px-2 flex items-center overflow-hidden text-[10px] font-medium text-zinc-800 whitespace-nowrap"
                                    >
                                      Ejecución de Obras ({totalObraDias}d)
                                    </div>
                                  )}
                                  {pFinObra !== null && pFinEsc !== null && (
                                    <div
                                      style={{
                                        left: `${pFinObra}%`,
                                        width: `${Math.max(pFinEsc - pFinObra, 1)}%`,
                                      }}
                                      title={`Escrituración CBR: ${formatDateCl(fechaFinObra)} → ${formatDateCl(fechaFinEsc)}`}
                                      className="absolute top-1.5 h-5 rounded-r bg-emerald-100 border border-emerald-300/80 px-1.5 flex items-center overflow-hidden text-[10px] font-medium text-emerald-800 whitespace-nowrap"
                                    >
                                      CBR ({escDias}d)
                                    </div>
                                  )}
                                </div>
                              </div>
                            )}

                            {/* Filas de Actividades PAS */}
                            {actividadesFiltradas.length === 0 ? (
                              <div className="p-10 text-center text-xs text-zinc-500">
                                {actividades.length === 0
                                  ? 'Pulsa "Generar plantilla 21 meses PAS" o "Agendar actividad" para visualizar la Carta Gantt.'
                                  : "No hay actividades que coincidan con el filtro seleccionado."}
                              </div>
                            ) : (
                              <div className="divide-y divide-zinc-100">
                                {actividadesFiltradas.map((a, idx) => {
                                  const startPct = toPct(a.fecha_inicio);
                                  const endPct = a.fecha_fin ? toPct(a.fecha_fin) : null;
                                  const hasSpan = endPct !== null && endPct > startPct + 0.6;
                                  const widthPct = hasSpan ? Math.max(endPct - startPct, 1.4) : 1.4;
                                  const isSel = actividadActivaId === a.id;
                                  const checks = [
                                    a.verificador_asistencia,
                                    a.verificador_acta,
                                    a.verificador_fotos,
                                  ].filter(Boolean).length;

                                  const barTone =
                                    a.estado === "realizada"
                                      ? "bg-emerald-500 border-emerald-600"
                                      : a.estado === "reprogramada"
                                        ? "bg-amber-500 border-amber-600"
                                        : a.estado === "cancelada"
                                          ? "bg-rose-400 border-rose-500 opacity-70"
                                          : "bg-zinc-900 border-zinc-900";

                                  return (
                                    <div
                                      key={a.id}
                                      onClick={() =>
                                        setActividadActivaId((prev) => (prev === a.id ? null : a.id))
                                      }
                                      className={`flex cursor-pointer transition-colors ${
                                        isSel ? "bg-zinc-100/80" : "hover:bg-zinc-50/70"
                                      }`}
                                    >
                                      {/* Columna izquierda fija */}
                                      <div
                                        className={`sticky left-0 z-10 w-64 sm:w-72 shrink-0 border-r border-zinc-200/80 px-3.5 py-2 flex items-center justify-between gap-2 ${
                                          isSel ? "bg-zinc-100" : "bg-white"
                                        }`}
                                      >
                                        <div className="flex items-center gap-2 min-w-0">
                                          <span className="font-mono text-[10px] text-zinc-400 w-5 shrink-0 tnum">
                                            {String(a.mes_numero || idx + 1).padStart(2, "0")}
                                          </span>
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
                                          <span
                                            title={a.titulo}
                                            className="truncate text-xs font-medium text-zinc-900"
                                          >
                                            {a.titulo}
                                          </span>
                                        </div>
                                        <span className="shrink-0 font-mono text-[10px] text-zinc-500 tnum">
                                          {formatDateCl(a.fecha_inicio).slice(0, 6)}
                                        </span>
                                      </div>

                                      {/* Pista de tiempo */}
                                      <div className="relative flex-1 min-w-0 h-11">
                                        {/* Líneas guía verticales de columnas */}
                                        <div
                                          className="absolute inset-0 grid pointer-events-none"
                                          style={{
                                            gridTemplateColumns:
                                              ganttEscala === "mensual"
                                                ? `repeat(${monthCols.length}, minmax(76px, 1fr))`
                                                : `repeat(${Math.max(quarterCols.length, 1)}, minmax(0, 1fr))`,
                                          }}
                                        >
                                          {(ganttEscala === "mensual" ? monthCols : quarterCols).map(
                                            (c) => (
                                              <div
                                                key={c.key}
                                                className="border-r border-zinc-100/80 h-full"
                                              />
                                            )
                                          )}
                                        </div>

                                        {/* Marcadores verticales de hitos y hoy */}
                                        {markers.map((m) => (
                                          <div
                                            key={m.label}
                                            style={{ left: `${m.pct}%` }}
                                            className={`pointer-events-none absolute top-0 bottom-0 border-l border-dashed ${
                                              m.label === "Hoy" ? "border-blue-400" : "border-zinc-300/70"
                                            }`}
                                          />
                                        ))}

                                        {/* Barra o hito de la actividad */}
                                        {startPct !== null && (
                                          <div
                                            style={{ left: `${startPct}%` }}
                                            className="absolute top-2.5 flex items-center gap-1.5"
                                          >
                                            <div
                                              style={
                                                hasSpan
                                                  ? { width: `${Math.max(widthPct * 4, 24)}px` }
                                                  : undefined
                                              }
                                              title={`${a.titulo} · ${formatDateCl(a.fecha_inicio)} (${a.estado_display})`}
                                              className={`h-5 rounded-full border transition-transform hover:scale-y-110 flex items-center justify-center px-2 text-[10px] font-medium text-white shadow-2xs ${barTone} ${
                                                hasSpan ? "min-w-[28px]" : "min-w-[14px]"
                                              }`}
                                            >
                                              {checks > 0 ? `${checks}/3` : ""}
                                            </div>
                                            <span className="whitespace-nowrap text-[10px] font-medium text-zinc-600 pointer-events-none">
                                              {formatDateCl(a.fecha_inicio)}
                                            </span>
                                          </div>
                                        )}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })()}

                {/* VISTA CALENDARIO MENSUAL DINÁMICO */}
                {vistaCrono === "calendario" &&
                  (() => {
                    const gridCells = buildCalendarGrid(calMes.year, calMes.month);
                    const hoyIso = new Date().toISOString().slice(0, 10);
                    const monthLabel = new Date(calMes.year, calMes.month, 1).toLocaleDateString(
                      "es-CL",
                      { month: "long", year: "numeric" }
                    );

                    // Agrupar actividades por fecha ISO
                    const actsByDate = new Map();
                    const activeMonthsMap = new Map();
                    for (const a of actividades) {
                      if (!a.fecha_inicio) continue;
                      const list = actsByDate.get(a.fecha_inicio) || [];
                      list.push(a);
                      actsByDate.set(a.fecha_inicio, list);
                      const ymKey = a.fecha_inicio.slice(0, 7);
                      activeMonthsMap.set(ymKey, (activeMonthsMap.get(ymKey) || 0) + 1);
                    }
                    const activeMonths = Array.from(activeMonthsMap.entries()).sort((a, b) =>
                      a[0].localeCompare(b[0])
                    );

                    const milestoneByDate = new Map();
                    [
                      { iso: inicio, label: "Inicio de Obra", tone: "bg-blue-50 text-blue-700 border-blue-200" },
                      { iso: fechaPiloto, label: "Vivienda Piloto", tone: "bg-amber-50 text-amber-800 border-amber-200" },
                      { iso: fechaFinObra, label: "Término de Obras", tone: "bg-zinc-100 text-zinc-800 border-zinc-300" },
                      { iso: fechaFinEsc, label: "Escrituración CBR", tone: "bg-emerald-50 text-emerald-800 border-emerald-200" },
                    ].forEach((m) => {
                      if (!m.iso) return;
                      const list = milestoneByDate.get(m.iso) || [];
                      list.push(m);
                      milestoneByDate.set(m.iso, list);
                    });

                    const moveMonth = (delta) => {
                      setCalMes((prev) => {
                        const d = new Date(prev.year, prev.month + delta, 1);
                        return { year: d.getFullYear(), month: d.getMonth() };
                      });
                    };

                    const jumpToIso = (isoStr) => {
                      if (!isoStr) return;
                      const d = new Date(`${isoStr}T00:00:00`);
                      if (!Number.isNaN(d.getTime())) {
                        setCalMes({ year: d.getFullYear(), month: d.getMonth() });
                      }
                    };

                    return (
                      <div className="space-y-3">
                        <div className="rounded-lg border border-zinc-200/80 bg-white shadow-2xs overflow-hidden">
                          {/* Cabecera del Calendario */}
                          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200/80 bg-zinc-50/60 px-4 py-2.5">
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => moveMonth(-1)}
                                className="rounded-md border border-zinc-200 bg-white p-1.5 text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900 cursor-pointer"
                                title="Mes anterior"
                              >
                                <ChevronLeft size={14} />
                              </button>
                              <div className="min-w-[160px] text-center text-sm font-semibold capitalize text-zinc-900">
                                {monthLabel}
                              </div>
                              <button
                                type="button"
                                onClick={() => moveMonth(1)}
                                className="rounded-md border border-zinc-200 bg-white p-1.5 text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900 cursor-pointer"
                                title="Mes siguiente"
                              >
                                <ChevronRight size={14} />
                              </button>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => jumpToIso(hoyIso)}
                                className="rounded-md border border-zinc-200 bg-white px-2.5 py-1 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50 cursor-pointer"
                              >
                                Hoy
                              </button>
                              {inicio && (
                                <button
                                  type="button"
                                  onClick={() => jumpToIso(inicio)}
                                  className="rounded-md border border-zinc-200 bg-white px-2.5 py-1 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50 cursor-pointer"
                                >
                                  Inicio ({formatDateCl(inicio)})
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Franja de acceso rápido a meses con hitos PAS */}
                          {activeMonths.length > 0 && (
                            <div className="flex items-center gap-1.5 overflow-x-auto border-b border-zinc-100 bg-white px-4 py-2">
                              <span className="shrink-0 text-[10px] font-medium uppercase tracking-wider text-zinc-400 mr-1">
                                Meses PAS:
                              </span>
                              {activeMonths.map(([ym, count]) => {
                                const [yy, mm] = ym.split("-").map(Number);
                                const isCurrent = calMes.year === yy && calMes.month === mm - 1;
                                const shortLbl = new Date(yy, mm - 1, 1)
                                  .toLocaleDateString("es-CL", { month: "short", year: "2-digit" })
                                  .replace(".", "");
                                return (
                                  <button
                                    key={ym}
                                    type="button"
                                    onClick={() => setCalMes({ year: yy, month: mm - 1 })}
                                    className={`shrink-0 rounded-md border px-2 py-0.5 text-[11px] font-medium cursor-pointer transition-colors ${
                                      isCurrent
                                        ? "border-zinc-900 bg-zinc-900 text-white"
                                        : "border-zinc-200 bg-zinc-50 text-zinc-600 hover:bg-zinc-100"
                                    }`}
                                  >
                                    {shortLbl} ({count})
                                  </button>
                                );
                              })}
                            </div>
                          )}

                          {/* Días de la semana */}
                          <div className="grid grid-cols-7 border-b border-zinc-200/80 bg-zinc-50/40">
                            {["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"].map((d) => (
                              <div
                                key={d}
                                className="px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-500 border-r last:border-r-0 border-zinc-100"
                              >
                                {d}
                              </div>
                            ))}
                          </div>

                          {/* Celdas del mes */}
                          <div className="grid grid-cols-7 divide-x divide-y divide-zinc-100">
                            {gridCells.map((cell) => {
                              const dayActs = actsByDate.get(cell.iso) || [];
                              const dayMilestones = milestoneByDate.get(cell.iso) || [];
                              const isToday = cell.iso === hoyIso;
                              return (
                                <div
                                  key={cell.iso}
                                  className={`group min-h-[126px] p-2.5 transition-colors ${
                                    cell.inMonth ? "bg-white" : "bg-zinc-50/60 text-zinc-400"
                                  }`}
                                >
                                  <div className="flex items-center justify-between mb-1.5">
                                    <span
                                      className={`inline-flex h-5 w-5 items-center justify-center rounded-full font-mono text-[11px] tnum ${
                                        isToday
                                          ? "bg-zinc-900 font-semibold text-white"
                                          : cell.inMonth
                                            ? "font-medium text-zinc-700"
                                            : "text-zinc-400"
                                      }`}
                                    >
                                      {cell.day}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setFormAct((f) => ({ ...f, fecha_inicio: cell.iso }));
                                        setMostrarFormAct(true);
                                      }}
                                      title={`Agendar el ${formatDateCl(cell.iso)}`}
                                      className="opacity-0 group-hover:opacity-100 rounded p-0.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-800 cursor-pointer transition-opacity"
                                    >
                                      <Plus size={12} />
                                    </button>
                                  </div>

                                  <div className="space-y-1">
                                    {dayMilestones.map((m) => (
                                      <div
                                        key={m.label}
                                        className={`truncate rounded border px-1.5 py-0.5 text-[10px] font-semibold ${m.tone}`}
                                      >
                                        {m.label}
                                      </div>
                                    ))}
                                    {dayActs.map((a) => {
                                      const isSel = actividadActivaId === a.id;
                                      return (
                                        <button
                                          key={a.id}
                                          type="button"
                                          onClick={() =>
                                            setActividadActivaId((prev) =>
                                              prev === a.id ? null : a.id
                                            )
                                          }
                                          title={`${a.titulo} · ${a.estado_display}`}
                                          className={`w-full text-left flex items-center gap-1.5 rounded border px-1.5 py-0.5 text-[11px] font-medium cursor-pointer transition-colors ${
                                            isSel
                                              ? "border-zinc-900 bg-zinc-900 text-white"
                                              : "border-zinc-200/80 bg-zinc-50/70 text-zinc-800 hover:bg-zinc-100"
                                          }`}
                                        >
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
                                          <span className="truncate">{a.titulo}</span>
                                        </button>
                                      );
                                    })}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    );
                  })()}

                {/* VISTA TABLERO KANBAN */}
                {vistaCrono === "kanban" && (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    {[
                      { id: "programada", label: "Programadas", dot: "blue" },
                      { id: "reprogramada", label: "Reprogramadas", dot: "amber" },
                      { id: "realizada", label: "Realizadas", dot: "emerald" },
                      { id: "cancelada", label: "Canceladas", dot: "rose" },
                    ].map((col) => {
                      const colItems = actividades.filter((a) => a.estado === col.id);
                      const isOver = dragOverEstado === col.id;
                      return (
                        <div
                          key={col.id}
                          onDragOver={(e) => {
                            e.preventDefault();
                            if (dragOverEstado !== col.id) setDragOverEstado(col.id);
                          }}
                          onDragLeave={() => {
                            if (dragOverEstado === col.id) setDragOverEstado(null);
                          }}
                          onDrop={(e) => {
                            e.preventDefault();
                            setDragOverEstado(null);
                            if (dragActId) {
                              const act = actividades.find((x) => x.id === dragActId);
                              if (act && act.estado !== col.id) {
                                handleActualizarActividadCampos(act.id, { estado: col.id });
                              }
                            }
                            setDragActId(null);
                          }}
                          className={`flex flex-col rounded-lg border bg-zinc-50/70 transition-colors min-h-[340px] ${
                            isOver ? "border-zinc-900 bg-zinc-100/80" : "border-zinc-200/80"
                          }`}
                        >
                          <div className="flex items-center justify-between border-b border-zinc-200/70 bg-white px-3.5 py-2.5 rounded-t-lg">
                            <div className="flex items-center gap-2 text-xs font-semibold text-zinc-900">
                              <StatusDot color={col.dot} />
                              <span>{col.label}</span>
                            </div>
                            <span className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-[11px] font-medium text-zinc-600 tnum">
                              {colItems.length}
                            </span>
                          </div>

                          <div className="flex-1 space-y-2 p-2.5">
                            {colItems.length === 0 ? (
                              <div className="rounded-md border border-dashed border-zinc-200 px-3 py-6 text-center text-[11px] text-zinc-400">
                                Arrastra una actividad aquí
                              </div>
                            ) : (
                              colItems.map((a, idx) => (
                                <div
                                  key={a.id}
                                  draggable
                                  onDragStart={() => setDragActId(a.id)}
                                  onDragEnd={() => {
                                    setDragActId(null);
                                    setDragOverEstado(null);
                                  }}
                                  className="group rounded-md border border-zinc-200/90 bg-white p-2.5 shadow-2xs hover:border-zinc-300 cursor-grab active:cursor-grabbing space-y-2"
                                >
                                  <div className="flex items-center justify-between gap-2 text-[10px] text-zinc-500">
                                    <span className="font-mono font-semibold text-zinc-600 tnum">
                                      {a.mes_numero
                                        ? `PAS ${String(a.mes_numero).padStart(2, "0")}`
                                        : `#${idx + 1}`}
                                    </span>
                                    <span className="font-mono tnum">
                                      {formatDateCl(a.fecha_inicio)}
                                    </span>
                                  </div>

                                  <div className="text-[13px] font-medium text-zinc-900 leading-snug">
                                    {a.titulo}
                                  </div>

                                  <div className="flex items-center justify-between gap-1 pt-1 border-t border-zinc-100">
                                    <div className="flex items-center gap-1">
                                      {[
                                        ["verificador_asistencia", "Asist."],
                                        ["verificador_acta", "Acta"],
                                        ["verificador_fotos", "Fotos"],
                                      ].map(([campo, lbl]) => {
                                        const ok = Boolean(a[campo]);
                                        return (
                                          <button
                                            key={campo}
                                            type="button"
                                            onClick={() =>
                                              handleActualizarActividadCampos(a.id, {
                                                [campo]: !ok,
                                              })
                                            }
                                            className={`rounded border px-1.5 py-0.5 text-[10px] font-medium cursor-pointer transition-colors ${
                                              ok
                                                ? "border-emerald-300 bg-emerald-50 text-emerald-700"
                                                : "border-zinc-200 bg-white text-zinc-500 hover:bg-zinc-50"
                                            }`}
                                          >
                                            {ok ? `✓ ${lbl}` : lbl}
                                          </button>
                                        );
                                      })}
                                    </div>
                                    <select
                                      value={a.estado}
                                      onChange={(e) =>
                                        handleActualizarActividadCampos(a.id, {
                                          estado: e.target.value,
                                        })
                                      }
                                      className="rounded border border-zinc-200 bg-zinc-50 px-1.5 py-0.5 text-[10px] text-zinc-700 cursor-pointer focus:outline-none"
                                    >
                                      <option value="programada">Prog.</option>
                                      <option value="reprogramada">Reprog.</option>
                                      <option value="realizada">Realiz.</option>
                                      <option value="cancelada">Cancel.</option>
                                    </select>
                                  </div>
                                </div>
                              ))
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* VISTA CURVA S (PROGRAMADO VS REALIZADO) */}
                {vistaCrono === "curva_s" &&
                  (() => {
                    const hoyIso = new Date().toISOString().slice(0, 10);
                    const vigentes = actividades.filter((a) => a.estado !== "cancelada");
                    const totalVigentes = vigentes.length;
                    const fechasOrden = vigentes
                      .map((a) => a.fecha_inicio)
                      .filter(Boolean)
                      .sort();
                    const minIso = inicio || fechasOrden[0] || hoyIso;
                    const maxIso =
                      fechasOrden[fechasOrden.length - 1] || fechaFinObra || hoyIso;
                    const cols = getMonthColumns(minIso, maxIso);

                    let progAcum = 0;
                    let realAcum = 0;
                    const serie = cols.map((col) => {
                      const ym = col.key;
                      const delMes = vigentes.filter(
                        (a) => a.fecha_inicio && a.fecha_inicio.slice(0, 7) === ym
                      );
                      const progMes = delMes.length;
                      const realMes = delMes.filter((a) => a.estado === "realizada").length;
                      progAcum += progMes;
                      realAcum += realMes;
                      const progPct =
                        totalVigentes > 0 ? Math.round((progAcum / totalVigentes) * 100) : 0;
                      const realPct =
                        totalVigentes > 0 ? Math.round((realAcum / totalVigentes) * 100) : 0;
                      return {
                        ...col,
                        progMes,
                        realMes,
                        progAcum,
                        realAcum,
                        progPct,
                        realPct,
                        esFuturo: ym > hoyIso.slice(0, 7),
                      };
                    });

                    const esperadasHoy = vigentes.filter(
                      (a) => a.fecha_inicio && a.fecha_inicio <= hoyIso
                    ).length;
                    const realizadasHoy = vigentes.filter((a) => a.estado === "realizada").length;
                    const desviacion = realizadasHoy - esperadasHoy;

                    // Geometría SVG
                    const svgW = 920;
                    const svgH = 300;
                    const padL = 46;
                    const padR = 24;
                    const padT = 20;
                    const padB = 34;
                    const plotW = svgW - padL - padR;
                    const plotH = svgH - padT - padB;
                    const xAt = (i) =>
                      serie.length <= 1
                        ? padL + plotW / 2
                        : padL + (i / (serie.length - 1)) * plotW;
                    const yAt = (pct) => padT + plotH - (Math.max(0, Math.min(100, pct)) / 100) * plotH;

                    const pathProg = serie
                      .map((p, i) => `${i === 0 ? "M" : "L"} ${xAt(i).toFixed(1)} ${yAt(p.progPct).toFixed(1)}`)
                      .join(" ");
                    const serieRealVisible = serie.filter((p) => !p.esFuturo || p.realMes > 0);
                    const pathReal = serieRealVisible
                      .map((p, i) => {
                        const idxReal = serie.findIndex((s) => s.key === p.key);
                        return `${i === 0 ? "M" : "L"} ${xAt(idxReal).toFixed(1)} ${yAt(p.realPct).toFixed(1)}`;
                      })
                      .join(" ");
                    const hoyYmIdx = serie.findIndex((s) => s.key === hoyIso.slice(0, 7));

                    return (
                      <div className="space-y-3">
                        {/* KPIs Curva S */}
                        <div className="grid grid-cols-2 divide-y divide-zinc-100 rounded-lg border border-zinc-200/80 bg-white shadow-2xs sm:grid-cols-4 sm:divide-y-0 sm:divide-x">
                          <div className="px-4 py-2.5">
                            <div className="text-[10px] font-medium uppercase tracking-wider text-zinc-500">
                              Programadas Totales
                            </div>
                            <div className="mt-0.5 font-mono text-base font-semibold text-zinc-900 tnum">
                              {totalVigentes}
                            </div>
                          </div>
                          <div className="px-4 py-2.5">
                            <div className="text-[10px] font-medium uppercase tracking-wider text-zinc-500">
                              Esperadas a Hoy
                            </div>
                            <div className="mt-0.5 font-mono text-base font-semibold text-zinc-900 tnum">
                              {esperadasHoy}
                            </div>
                          </div>
                          <div className="px-4 py-2.5">
                            <div className="text-[10px] font-medium uppercase tracking-wider text-zinc-500">
                              Ejecutadas
                            </div>
                            <div className="mt-0.5 font-mono text-base font-semibold text-emerald-700 tnum">
                              {realizadasHoy}
                            </div>
                          </div>
                          <div className="px-4 py-2.5">
                            <div className="text-[10px] font-medium uppercase tracking-wider text-zinc-500">
                              Desviación
                            </div>
                            <div
                              className={`mt-0.5 font-mono text-base font-semibold tnum ${
                                desviacion >= 0 ? "text-emerald-700" : "text-amber-600"
                              }`}
                            >
                              {desviacion >= 0 ? `+${desviacion} al día` : `${desviacion} atrasadas`}
                            </div>
                          </div>
                        </div>

                        {/* Gráfico SVG Curva S */}
                        <div className="rounded-lg border border-zinc-200/80 bg-white p-4 shadow-2xs">
                          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                            <div className="text-xs font-semibold text-zinc-900">
                              Curva S de Avance Acumulado (%)
                            </div>
                            <div className="flex items-center gap-4 text-[11px] text-zinc-600">
                              <span className="inline-flex items-center gap-1.5">
                                <span className="inline-block w-4 border-t-2 border-dashed border-zinc-500" />
                                Programado
                              </span>
                              <span className="inline-flex items-center gap-1.5">
                                <span className="inline-block w-4 border-t-2 border-emerald-600" />
                                Realizado
                              </span>
                            </div>
                          </div>

                          {serie.length === 0 ? (
                            <div className="py-12 text-center text-xs text-zinc-500">
                              Sin actividades para graficar la Curva S.
                            </div>
                          ) : (
                            <div className="w-full overflow-x-auto">
                              <svg viewBox={`0 0 ${svgW} ${svgH}`} className="w-full min-w-[640px] h-auto">
                                {[0, 25, 50, 75, 100].map((tick) => {
                                  const y = yAt(tick);
                                  return (
                                    <g key={tick}>
                                      <line
                                        x1={padL}
                                        y1={y}
                                        x2={svgW - padR}
                                        y2={y}
                                        stroke="#f4f4f5"
                                        strokeWidth="1"
                                      />
                                      <text
                                        x={padL - 8}
                                        y={y + 4}
                                        textAnchor="end"
                                        className="fill-zinc-400 text-[10px] font-mono"
                                      >
                                        {tick}%
                                      </text>
                                    </g>
                                  );
                                })}

                                {hoyYmIdx >= 0 && (
                                  <line
                                    x1={xAt(hoyYmIdx)}
                                    y1={padT}
                                    x2={xAt(hoyYmIdx)}
                                    y2={svgH - padB}
                                    stroke="#3b82f6"
                                    strokeWidth="1.2"
                                    strokeDasharray="4 4"
                                  />
                                )}

                                <path
                                  d={pathProg}
                                  fill="none"
                                  stroke="#71717a"
                                  strokeWidth="2"
                                  strokeDasharray="5 4"
                                />
                                {pathReal && (
                                  <path
                                    d={pathReal}
                                    fill="none"
                                    stroke="#059669"
                                    strokeWidth="2.5"
                                  />
                                )}

                                {serie.map((p, i) => {
                                  const cx = xAt(i);
                                  const showLabel =
                                    serie.length <= 14 || i % Math.ceil(serie.length / 12) === 0 || i === serie.length - 1;
                                  return (
                                    <g key={p.key}>
                                      <circle cx={cx} cy={yAt(p.progPct)} r="3" fill="#71717a">
                                        <title>{`${p.label} ${p.year}: Prog. ${p.progAcum}/${totalVigentes} (${p.progPct}%)`}</title>
                                      </circle>
                                      {(!p.esFuturo || p.realMes > 0) && (
                                        <circle cx={cx} cy={yAt(p.realPct)} r="3.5" fill="#059669">
                                          <title>{`${p.label} ${p.year}: Real. ${p.realAcum}/${totalVigentes} (${p.realPct}%)`}</title>
                                        </circle>
                                      )}
                                      {showLabel && (
                                        <text
                                          x={cx}
                                          y={svgH - 10}
                                          textAnchor="middle"
                                          className="fill-zinc-500 text-[10px] font-mono"
                                        >
                                          {`${p.label} ${String(p.year).slice(-2)}`}
                                        </text>
                                      )}
                                    </g>
                                  );
                                })}
                              </svg>
                            </div>
                          )}
                        </div>

                        {/* Tabla mensual de respaldo */}
                        {serie.length > 0 && (
                          <div className="rounded-lg border border-zinc-200/80 bg-white shadow-2xs overflow-x-auto">
                            <table className="w-full text-left text-xs">
                              <thead className="border-b border-zinc-200 bg-zinc-50/70 text-[10px] uppercase tracking-wider text-zinc-500">
                                <tr>
                                  <th className="px-3.5 py-2">Mes</th>
                                  <th className="px-3.5 py-2 text-right">Prog. Mes</th>
                                  <th className="px-3.5 py-2 text-right">Real. Mes</th>
                                  <th className="px-3.5 py-2 text-right">Prog. Acum.</th>
                                  <th className="px-3.5 py-2 text-right">Real. Acum.</th>
                                  <th className="px-3.5 py-2 text-right">Brecha</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-zinc-100 font-mono tnum">
                                {serie.map((r) => {
                                  const brecha = r.realAcum - r.progAcum;
                                  return (
                                    <tr key={r.key} className="hover:bg-zinc-50/60">
                                      <td className="px-3.5 py-1.5 font-sans font-medium text-zinc-900 capitalize">
                                        {r.label} {r.year}
                                      </td>
                                      <td className="px-3.5 py-1.5 text-right text-zinc-600">{r.progMes}</td>
                                      <td className="px-3.5 py-1.5 text-right text-zinc-900">{r.realMes}</td>
                                      <td className="px-3.5 py-1.5 text-right text-zinc-600">
                                        {r.progAcum} ({r.progPct}%)
                                      </td>
                                      <td className="px-3.5 py-1.5 text-right font-semibold text-emerald-700">
                                        {r.realAcum} ({r.realPct}%)
                                      </td>
                                      <td
                                        className={`px-3.5 py-1.5 text-right font-medium ${
                                          brecha >= 0 ? "text-emerald-700" : "text-amber-600"
                                        }`}
                                      >
                                        {brecha >= 0 ? `+${brecha}` : brecha}
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    );
                  })()}

                {/* VISTA MATRIZ DE CUMPLIMIENTO PAS (FISCALIZACIÓN SERVIU) */}
                {vistaCrono === "matriz" &&
                  (() => {
                    const totalAsist = actividades.filter((a) => a.verificador_asistencia).length;
                    const totalActa = actividades.filter((a) => a.verificador_acta).length;
                    const totalFotos = actividades.filter((a) => a.verificador_fotos).length;
                    const filas = actividades.filter((a) => {
                      const c = [
                        a.verificador_asistencia,
                        a.verificador_acta,
                        a.verificador_fotos,
                      ].filter(Boolean).length;
                      if (matrizFiltro === "completas") return c === 3;
                      if (matrizFiltro === "incompletas") return c < 3;
                      return true;
                    });

                    return (
                      <div className="rounded-lg border border-zinc-200/80 bg-white shadow-2xs overflow-hidden">
                        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200/80 bg-zinc-50/60 px-4 py-2.5">
                          <div className="inline-flex rounded-md border border-zinc-200 bg-zinc-100/80 p-0.5">
                            {[
                              ["todas", `Todas (${actividades.length})`],
                              ["incompletas", "Verificadores pendientes"],
                              ["completas", "Completas (3/3)"],
                            ].map(([id, lbl]) => (
                              <button
                                key={id}
                                type="button"
                                onClick={() => setMatrizFiltro(id)}
                                className={`rounded px-2.5 py-0.5 text-[11px] font-medium cursor-pointer transition-colors ${
                                  matrizFiltro === id
                                    ? "bg-white text-zinc-900 shadow-2xs"
                                    : "text-zinc-600 hover:text-zinc-900"
                                }`}
                              >
                                {lbl}
                              </button>
                            ))}
                          </div>

                          <div className="flex flex-wrap items-center gap-4 font-mono text-[11px] text-zinc-600 tnum">
                            <span>Asistencias: <strong className="text-zinc-900">{totalAsist}/{actividades.length}</strong></span>
                            <span>Actas: <strong className="text-zinc-900">{totalActa}/{actividades.length}</strong></span>
                            <span>Fotos: <strong className="text-zinc-900">{totalFotos}/{actividades.length}</strong></span>
                          </div>
                        </div>

                        {filas.length === 0 ? (
                          <div className="p-8 text-center text-xs text-zinc-500">
                            No hay actividades para mostrar con este filtro.
                          </div>
                        ) : (
                          <div className="overflow-x-auto">
                            <table className="w-full text-left text-xs">
                              <thead className="border-b border-zinc-200 bg-zinc-50/40 text-[10px] uppercase tracking-wider text-zinc-500">
                                <tr>
                                  <th className="px-3.5 py-2.5 w-20">PAS</th>
                                  <th className="px-3.5 py-2.5">Actividad / Hito</th>
                                  <th className="px-3.5 py-2.5 w-32">Fecha</th>
                                  <th className="px-3.5 py-2.5 w-36">Estado</th>
                                  <th className="px-3 py-2.5 text-center w-24">Asist.</th>
                                  <th className="px-3 py-2.5 text-center w-24">Acta</th>
                                  <th className="px-3 py-2.5 text-center w-24">Fotos</th>
                                  <th className="px-3.5 py-2.5 text-right w-24">Cumpl.</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-zinc-100">
                                {filas.map((a, idx) => {
                                  const checks = [
                                    a.verificador_asistencia,
                                    a.verificador_acta,
                                    a.verificador_fotos,
                                  ].filter(Boolean).length;
                                  return (
                                    <tr key={a.id} className="hover:bg-zinc-50/60">
                                      <td className="px-3.5 py-2 font-mono text-[11px] font-semibold text-zinc-500 tnum">
                                        {String(a.mes_numero || idx + 1).padStart(2, "0")}
                                      </td>
                                      <td className="px-3.5 py-2">
                                        <div className="font-medium text-zinc-900">{a.titulo}</div>
                                        <div className="text-[11px] text-zinc-500">{a.tipo_display}</div>
                                      </td>
                                      <td className="px-3.5 py-2 font-mono text-[11px] text-zinc-700 tnum">
                                        {formatDateCl(a.fecha_inicio)}
                                      </td>
                                      <td className="px-3.5 py-2">
                                        <select
                                          value={a.estado}
                                          onChange={(e) =>
                                            handleActualizarActividadCampos(a.id, {
                                              estado: e.target.value,
                                            })
                                          }
                                          className="w-full rounded border border-zinc-200 bg-white px-2 py-1 text-[11px] font-medium text-zinc-800 cursor-pointer focus:outline-none"
                                        >
                                          <option value="programada">Programada</option>
                                          <option value="realizada">Realizada</option>
                                          <option value="reprogramada">Reprogramada</option>
                                          <option value="cancelada">Cancelada</option>
                                        </select>
                                      </td>
                                      {[
                                        "verificador_asistencia",
                                        "verificador_acta",
                                        "verificador_fotos",
                                      ].map((campo) => {
                                        const activo = Boolean(a[campo]);
                                        return (
                                          <td key={campo} className="px-3 py-2 text-center">
                                            <button
                                              type="button"
                                              onClick={() =>
                                                handleActualizarActividadCampos(a.id, {
                                                  [campo]: !activo,
                                                })
                                              }
                                              className={`inline-flex h-6 w-10 items-center justify-center rounded border text-[11px] font-semibold cursor-pointer transition-colors ${
                                                activo
                                                  ? "border-emerald-300 bg-emerald-50 text-emerald-700"
                                                  : "border-zinc-200 bg-white text-zinc-400 hover:bg-zinc-50"
                                              }`}
                                            >
                                              {activo ? "✓" : "—"}
                                            </button>
                                          </td>
                                        );
                                      })}
                                      <td className="px-3.5 py-2 text-right font-mono text-[11px] font-semibold tnum">
                                        <span
                                          className={`inline-block rounded px-2 py-0.5 ${
                                            checks === 3
                                              ? "bg-emerald-50 text-emerald-700"
                                              : checks > 0
                                                ? "bg-amber-50 text-amber-700"
                                                : "bg-zinc-100 text-zinc-500"
                                          }`}
                                        >
                                          {checks}/3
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
                    );
                  })()}

                {/* VISTA PRESENTACIÓN: LÍNEA DE TIEMPO EJECUTIVA */}
                {vistaCrono === "presentacion" && (
                  <div className="space-y-4">
                    {/* Hitos Clave Horizontales */}
                    <div className="rounded-lg border border-zinc-200/80 bg-white p-4 shadow-2xs">
                      <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500 mb-3">
                        Hoja de Ruta Contractual · {proyectoActivo.nombre}
                      </div>
                      <div className="grid gap-3 sm:grid-cols-4">
                        {[
                          {
                            etapa: "Hito 1 · Inicio",
                            titulo: "Entrega de Terreno",
                            fecha: formatDateCl(inicio),
                            dot: diasObraTrans > 0 ? "emerald" : "blue",
                          },
                          {
                            etapa: `Hito 2 · Día ${pilotoDias}`,
                            titulo: "Vivienda Piloto",
                            fecha: formatDateCl(fechaPiloto),
                            dot: diasObraTrans >= pilotoDias ? "emerald" : "amber",
                          },
                          {
                            etapa: `Hito 3 · Día ${totalObraDias}`,
                            titulo: "Término de Obras",
                            fecha: formatDateCl(fechaFinObra),
                            dot: diasObraTrans >= totalObraDias ? "emerald" : "zinc",
                          },
                          {
                            etapa: `Hito 4 · +${escDias}d`,
                            titulo: "Escrituración CBR",
                            fecha: formatDateCl(fechaFinEsc),
                            dot: "zinc",
                          },
                        ].map((h) => (
                          <div
                            key={h.etapa}
                            className="rounded-md border border-zinc-200/80 bg-zinc-50/40 p-3"
                          >
                            <div className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-500">
                              <StatusDot color={h.dot} />
                              <span>{h.etapa}</span>
                            </div>
                            <div className="mt-1 text-[13px] font-semibold text-zinc-900">
                              {h.titulo}
                            </div>
                            <div className="mt-0.5 font-mono text-xs text-zinc-600">{h.fecha}</div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Cronograma Visual de Actividades PAS */}
                    <div className="rounded-lg border border-zinc-200/80 bg-white shadow-2xs overflow-hidden">
                      <div className="border-b border-zinc-100 px-4 py-2.5 text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                        Secuencia Cronológica PAS ({actividades.length} hitos programados)
                      </div>
                      {actividades.length === 0 ? (
                        <div className="p-8 text-center text-xs text-zinc-500">
                          Pulsa &ldquo;Generar plantilla 21 meses PAS&rdquo; para poblar la hoja de ruta completa del proyecto.
                        </div>
                      ) : (
                        <div className="divide-y divide-zinc-100">
                          {actividades.map((a, idx) => {
                            const checks = [
                              a.verificador_asistencia,
                              a.verificador_acta,
                              a.verificador_fotos,
                            ].filter(Boolean).length;
                            return (
                              <div
                                key={a.id}
                                className="grid grid-cols-1 gap-2 px-4 py-2.5 sm:grid-cols-12 sm:items-center hover:bg-zinc-50/50"
                              >
                                <div className="sm:col-span-2 flex items-center gap-2 font-mono text-xs text-zinc-600 tnum">
                                  <span className="w-6 text-zinc-400">
                                    {String(a.mes_numero || idx + 1).padStart(2, "0")}
                                  </span>
                                  <span>{formatDateCl(a.fecha_inicio)}</span>
                                </div>
                                <div className="sm:col-span-6 text-[13px] font-medium text-zinc-900">
                                  {a.titulo}
                                </div>
                                <div className="sm:col-span-2 text-xs text-zinc-500">
                                  {a.tipo_display}
                                </div>
                                <div className="sm:col-span-2 flex items-center justify-between sm:justify-end gap-3">
                                  <span className="font-mono text-[11px] text-zinc-500 tnum">
                                    {checks}/3 verif.
                                  </span>
                                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-700">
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
                                    {a.estado_display}
                                  </span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* VISTA AGENDA EDITABLE */}
                {vistaCrono === "agenda" && (
                  <div className="space-y-4">
                    {actividadesAgrupadas.length === 0 ? (
                      <div className="rounded-lg border border-zinc-200/80 bg-white p-8 text-center text-xs text-zinc-500">
                        Sin actividades agendadas. Pulsa &ldquo;Generar plantilla 21 meses PAS&rdquo; o agenda una fecha arriba.
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {actividadesAgrupadas.map((grupo) => (
                          <div
                            key={grupo.mes}
                            className="rounded-lg border border-zinc-200/80 bg-white shadow-2xs overflow-hidden"
                          >
                            <div className="border-b border-zinc-100 bg-zinc-50/70 px-4 py-2 text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                              {grupo.mes}
                            </div>
                            <div className="divide-y divide-zinc-100">
                              {grupo.items.map((a) => {
                                const { day, month } = formatDayShort(a.fecha_inicio);
                                return (
                                  <div
                                    key={a.id}
                                    className="flex flex-col gap-2.5 px-4 py-2.5 lg:flex-row lg:items-center lg:justify-between hover:bg-zinc-50/60"
                                  >
                                    <div className="flex items-center gap-3.5 min-w-0">
                                      <div className="flex h-10 w-10 shrink-0 flex-col items-center justify-center rounded border border-zinc-200 bg-zinc-50">
                                        <span className="font-mono text-sm font-semibold leading-none text-zinc-900 tnum">
                                          {day}
                                        </span>
                                        <span className="mt-0.5 text-[9px] font-medium text-zinc-500">
                                          {month}
                                        </span>
                                      </div>
                                      <div className="min-w-0 space-y-0.5">
                                        <div className="flex flex-wrap items-center gap-2">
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
                                          {a.mes_numero && (
                                            <span className="font-mono text-[11px] font-medium text-zinc-500">
                                              Mes {a.mes_numero} ·
                                            </span>
                                          )}
                                          <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-400">
                                            {a.tipo_display} {a.hora ? `· ${a.hora}` : ""}
                                          </span>
                                        </div>
                                        <div className="text-[13px] font-medium text-zinc-900 truncate">
                                          {a.titulo}
                                        </div>
                                      </div>
                                    </div>

                                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                                      {[
                                        ["verificador_asistencia", "Asist."],
                                        ["verificador_acta", "Acta"],
                                        ["verificador_fotos", "Fotos"],
                                      ].map(([field, lbl]) => {
                                        const ok = Boolean(a[field]);
                                        return (
                                          <button
                                            key={field}
                                            type="button"
                                            onClick={() =>
                                              handleActualizarActividadCampo(a, { [field]: !ok })
                                            }
                                            className={`rounded border px-2 py-0.5 text-[11px] font-medium transition-colors cursor-pointer ${
                                              ok
                                                ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                                                : "border-zinc-200 bg-white text-zinc-400 hover:text-zinc-700"
                                            }`}
                                          >
                                            {lbl}
                                          </button>
                                        );
                                      })}

                                      <input
                                        type="date"
                                        value={a.fecha_inicio || ""}
                                        onChange={(e) =>
                                          e.target.value &&
                                          handleActualizarActividadCampo(a, {
                                            fecha_inicio: e.target.value,
                                          })
                                        }
                                        className="bg-white border border-zinc-200 rounded-md px-2 py-1 font-mono text-xs text-zinc-700"
                                      />

                                      <select
                                        value={a.estado}
                                        onChange={(e) =>
                                          handleCambiarEstadoActividad(a, e.target.value)
                                        }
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
                                );
                              })}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })()}
          {/* PESTAÑA 6: ASISTENTE Y GENERADOR DE MINUTAS */}
          {tab === "minutas" && (
            <div className="space-y-4">
              <div className="rounded-lg border border-zinc-200/80 bg-white p-4 shadow-2xs space-y-3">
                <div className="grid gap-2.5 sm:grid-cols-3">
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-medium uppercase tracking-wider text-zinc-500 mb-1">
                      Título del hito / Minuta
                    </label>
                    <input
                      type="text"
                      value={minutaForm.titulo_hito}
                      onChange={(e) =>
                        setMinutaForm((m) => ({ ...m, titulo_hito: e.target.value }))
                      }
                      placeholder="Ej. MINUTA CEREMONIA INICIO DE OBRA"
                      className="w-full bg-white border border-zinc-200 rounded-md px-3 py-1.5 text-[13px]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium uppercase tracking-wider text-zinc-500 mb-1">
                      Fecha del hito
                    </label>
                    <input
                      type="date"
                      value={minutaForm.fecha_minuta}
                      onChange={(e) =>
                        setMinutaForm((m) => ({ ...m, fecha_minuta: e.target.value }))
                      }
                      className="w-full bg-white border border-zinc-200 rounded-md px-3 py-1.5 text-[13px]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-medium uppercase tracking-wider text-zinc-500 mb-1">
                    Apuntes o acuerdos del hito (opcional, para que el asistente los incorpore)
                  </label>
                  <textarea
                    rows={2}
                    value={minutaForm.notas_terreno}
                    onChange={(e) =>
                      setMinutaForm((m) => ({ ...m, notas_terreno: e.target.value }))
                    }
                    placeholder="Ej. Entrega material de terreno el 18-12-2026 con presencia de SERVIU, EP y Constructora Cimol. Se mantiene seguimiento a 50 familias de oferta y anexo 630 UF..."
                    className="w-full bg-white border border-zinc-200 rounded-md px-3 py-1.5 text-[13px]"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleAsistirMinuta}
                    disabled={redactandoMinuta}
                    className="inline-flex items-center gap-1.5 bg-zinc-900 text-white hover:bg-zinc-800 text-[13px] font-medium rounded-md px-3.5 py-1.5 shadow-2xs cursor-pointer disabled:opacity-50"
                  >
                    {redactandoMinuta ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <Pencil size={14} />
                    )}
                    Redactar borrador con asistente
                  </button>

                  <button
                    type="button"
                    onClick={handleExportarMinutaDocx}
                    disabled={exportandoMinuta || !minutaForm.situacion_actual}
                    className="inline-flex items-center gap-1.5 bg-white border border-zinc-300 text-zinc-900 hover:bg-zinc-50 text-[13px] font-medium rounded-md px-3.5 py-1.5 shadow-2xs cursor-pointer disabled:opacity-40"
                  >
                    {exportandoMinuta ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <Download size={14} />
                    )}
                    Descargar Minuta (.docx)
                  </button>
                </div>
              </div>

              <div className="rounded-lg border border-zinc-200/80 bg-white p-4 shadow-2xs space-y-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-[11px] font-medium uppercase tracking-wider text-zinc-500 mb-1">
                      Número de Familias
                    </label>
                    <input
                      type="text"
                      value={minutaForm.numero_familias}
                      onChange={(e) =>
                        setMinutaForm((m) => ({ ...m, numero_familias: e.target.value }))
                      }
                      className="w-full bg-white border border-zinc-200 rounded-md px-3 py-1.5 text-[13px]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium uppercase tracking-wider text-zinc-500 mb-1">
                      Monto a Financiar / Contratado
                    </label>
                    <input
                      type="text"
                      value={minutaForm.monto_financiar}
                      onChange={(e) =>
                        setMinutaForm((m) => ({ ...m, monto_financiar: e.target.value }))
                      }
                      className="w-full bg-white border border-zinc-200 rounded-md px-3 py-1.5 text-[13px]"
                    />
                  </div>
                </div>

                {[
                  ["situacion_actual", "Situación actual del proyecto", 3],
                  ["situacion_social", "Situación social", 3],
                  ["nudos_criticos", "Nudos críticos vigentes", 4],
                  ["alternativas_subsanacion", "Alternativas de subsanación / Acuerdos", 3],
                ].map(([field, label, rows]) => (
                  <div key={field}>
                    <label className="block text-[11px] font-medium uppercase tracking-wider text-zinc-500 mb-1">
                      {label}
                    </label>
                    <textarea
                      rows={rows}
                      value={minutaForm[field]}
                      onChange={(e) =>
                        setMinutaForm((m) => ({ ...m, [field]: e.target.value }))
                      }
                      className="w-full bg-white border border-zinc-200 rounded-md px-3 py-1.5 text-[13px]"
                    />
                  </div>
                ))}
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
              <button
                type="button"
                onClick={() => setModalProyecto(false)}
                className="text-zinc-400 hover:text-zinc-700 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>
            <div className="p-4 space-y-3">
              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1">
                  Nombre del comité / proyecto
                </label>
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
                  <label className="block text-xs font-medium text-zinc-700 mb-1">
                    Fecha inicio de obra
                  </label>
                  <input
                    type="date"
                    value={formProyecto.fecha_inicio_obra}
                    onChange={(e) =>
                      setFormProyecto((f) => ({ ...f, fecha_inicio_obra: e.target.value }))
                    }
                    className="w-full bg-white border border-zinc-200 rounded-md px-3 py-1.5 text-[13px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1">
                    Término estimado
                  </label>
                  <input
                    type="date"
                    value={formProyecto.fecha_termino_estimada}
                    onChange={(e) =>
                      setFormProyecto((f) => ({ ...f, fecha_termino_estimada: e.target.value }))
                    }
                    className="w-full bg-white border border-zinc-200 rounded-md px-3 py-1.5 text-[13px]"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1">
                    Avance físico (%)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    max="100"
                    value={formProyecto.avance_fisico_pct}
                    onChange={(e) =>
                      setFormProyecto((f) => ({ ...f, avance_fisico_pct: e.target.value }))
                    }
                    className="w-full bg-white border border-zinc-200 rounded-md px-3 py-1.5 text-[13px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1">
                    Avance financiero (%)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    max="100"
                    value={formProyecto.avance_financiero_pct}
                    onChange={(e) =>
                      setFormProyecto((f) => ({ ...f, avance_financiero_pct: e.target.value }))
                    }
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
