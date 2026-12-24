// Exportador vectorial Canvas 3x de alta definición para impresión horizontal (Oficio/Carta)

const COLUMNAS = [
  { id: "pendiente", label: "Por hacer", dot: "#a1a1aa", badgeBg: "#f4f4f5", badgeText: "#3f3f46" },
  { id: "en_progreso", label: "En curso", dot: "#3b82f6", badgeBg: "#eff6ff", badgeText: "#1d4ed8" },
  { id: "en_revision", label: "En revisión", dot: "#f59e0b", badgeBg: "#fffbeb", badgeText: "#b45309" },
  { id: "completada", label: "Completada", dot: "#10b981", badgeBg: "#ecfdf5", badgeText: "#047857" },
];

const PRIORIDAD_META = {
  alta: { label: "Alta", dot: "#f43f5e" },
  media: { label: "Media", dot: "#f59e0b" },
  baja: { label: "Baja", dot: "#a1a1aa" },
};

const CATEGORIA_META = {
  terreno: { label: "Terreno / Visita", bg: "#ecfdf5", fg: "#047857" },
  reunion: { label: "Reunión / Asamblea", bg: "#eef2ff", fg: "#4338ca" },
  serviu: { label: "Gestión SERVIU / RUKAN", bg: "#f0f9ff", fg: "#0369a1" },
  informe: { label: "Informe / Minuta", bg: "#f5f3ff", fg: "#6d28d9" },
  seguimiento: { label: "Seguimiento Comité", bg: "#fffbeb", fg: "#b45309" },
  general: { label: "General", bg: "#f4f4f5", fg: "#3f3f46" },
};

function roundRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function wrapText(ctx, text, maxWidth, maxLines = 3) {
  if (!text) return [];
  const words = String(text).trim().split(/\s+/);
  const lines = [];
  let current = "";
  for (const w of words) {
    const test = current ? `${current} ${w}` : w;
    if (ctx.measureText(test).width <= maxWidth) {
      current = test;
    } else {
      if (current) lines.push(current);
      current = w;
      if (lines.length >= maxLines) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  if (lines.length === maxLines && words.join(" ").length > lines.join(" ").length) {
    lines[maxLines - 1] = lines[maxLines - 1].replace(/\s*\S*$/, "…");
  }
  return lines;
}

function formatShortDate(iso) {
  if (!iso) return "";
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y.slice(2)}`;
}

export function exportarKanbanHorizontalPng({
  tareas,
  kpis,
  hoyIso,
  filtrosTexto = "",
}) {
  const scale = 3; // 3x Retina/Print (~4680px ancho)
  const logicalWidth = 1560;
  const padX = 36;
  const padTop = 32;
  const headerH = 88;
  const colGap = 16;
  const colW = (logicalWidth - padX * 2 - colGap * 3) / 4;
  const cardPad = 12;
  const cardGap = 10;

  // Pre-medición de tarjetas para calcular altura total exacta sin recortes
  const measureCanvas = document.createElement("canvas");
  const mctx = measureCanvas.getContext("2d");

  const colLayouts = COLUMNAS.map((col) => {
    const items = tareas.filter((t) => t.estado === col.id);
    const cards = items.map((t) => {
      mctx.font = "600 12.5px system-ui, -apple-system, Segoe UI, sans-serif";
      const titleLines = wrapText(mctx, t.titulo || "", colW - 24 - cardPad * 2, 3);
      mctx.font = "400 11px system-ui, -apple-system, Segoe UI, sans-serif";
      const descLines = t.descripcion
        ? wrapText(mctx, t.descripcion, colW - 24 - cardPad * 2, 2)
        : [];
      const h =
        12 + // top pad
        18 + // category/project row
        8 +
        titleLines.length * 16 +
        (descLines.length ? 4 + descLines.length * 14 : 0) +
        10 +
        22 + // footer row
        10;
      return { tarea: t, titleLines, descLines, h };
    });
    const totalCardsH = cards.reduce((acc, c) => acc + c.h + cardGap, 0);
    const colH = Math.max(460, 44 + totalCardsH + 16);
    return { col, cards, colH };
  });

  const maxColH = Math.max(...colLayouts.map((c) => c.colH));
  const logicalHeight = Math.max(920, padTop + headerH + maxColH + 44);

  const canvas = document.createElement("canvas");
  canvas.width = logicalWidth * scale;
  canvas.height = logicalHeight * scale;
  const ctx = canvas.getContext("2d");
  ctx.scale(scale, scale);

  // Fondo blanco limpio para impresión
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, logicalWidth, logicalHeight);

  // Cabecera
  ctx.fillStyle = "#71717a";
  ctx.font = "600 10.5px system-ui, -apple-system, Segoe UI, sans-serif";
  ctx.fillText("SIGEP · MESA DE TRABAJO DEL PROFESIONAL", padX, padTop + 10);

  ctx.fillStyle = "#18181b";
  ctx.font = "700 22px system-ui, -apple-system, Segoe UI, sans-serif";
  ctx.fillText("Tablero Kanban de Actividades", padX, padTop + 36);

  const subText = `Fecha de corte: ${formatShortDate(hoyIso)}${
    filtrosTexto ? ` · ${filtrosTexto}` : ""
  }`;
  ctx.fillStyle = "#52525b";
  ctx.font = "400 12px system-ui, -apple-system, Segoe UI, sans-serif";
  ctx.fillText(subText, padX, padTop + 56);

  // Resumen KPIs compacto a la derecha
  const kpiItems = [
    { label: "ACTIVAS", val: String(kpis.activas), color: "#18181b" },
    { label: "HOY", val: String(kpis.paraHoy), color: "#1d4ed8" },
    { label: "VENCIDAS", val: String(kpis.vencidas), color: kpis.vencidas > 0 ? "#e11d48" : "#18181b" },
    { label: "COMPLETADAS", val: String(kpis.completadas), color: "#047857" },
  ];
  const kpiBoxW = 420;
  const kpiBoxX = logicalWidth - padX - kpiBoxW;
  const kpiBoxY = padTop + 4;
  roundRect(ctx, kpiBoxX, kpiBoxY, kpiBoxW, 56, 10);
  ctx.fillStyle = "#fafafa";
  ctx.fill();
  ctx.strokeStyle = "#e4e4e7";
  ctx.lineWidth = 1;
  ctx.stroke();

  kpiItems.forEach((k, idx) => {
    const cellW = kpiBoxW / 4;
    const cx = kpiBoxX + idx * cellW;
    if (idx > 0) {
      ctx.beginPath();
      ctx.moveTo(cx, kpiBoxY + 10);
      ctx.lineTo(cx, kpiBoxY + 46);
      ctx.strokeStyle = "#e4e4e7";
      ctx.stroke();
    }
    ctx.fillStyle = "#71717a";
    ctx.font = "600 9.5px system-ui, -apple-system, Segoe UI, sans-serif";
    ctx.fillText(k.label, cx + 12, kpiBoxY + 20);
    ctx.fillStyle = k.color;
    ctx.font = "700 18px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.fillText(k.val, cx + 12, kpiBoxY + 42);
  });

  // Línea separadora
  const boardY = padTop + headerH;
  ctx.beginPath();
  ctx.moveTo(padX, boardY - 12);
  ctx.lineTo(logicalWidth - padX, boardY - 12);
  ctx.strokeStyle = "#e4e4e7";
  ctx.stroke();

  // Dibujar 4 columnas estiradas a maxColH
  colLayouts.forEach(({ col, cards }, colIdx) => {
    const x = padX + colIdx * (colW + colGap);
    const y = boardY;

    roundRect(ctx, x, y, colW, maxColH, 12);
    ctx.fillStyle = "#f9fafb";
    ctx.fill();
    ctx.strokeStyle = "#e4e4e7";
    ctx.lineWidth = 1;
    ctx.stroke();

    // Header de columna
    ctx.beginPath();
    ctx.arc(x + 18, y + 22, 4, 0, Math.PI * 2);
    ctx.fillStyle = col.dot;
    ctx.fill();

    ctx.fillStyle = "#18181b";
    ctx.font = "700 13px system-ui, -apple-system, Segoe UI, sans-serif";
    ctx.fillText(col.label, x + 28, y + 26);

    // Badge contador
    const countText = String(cards.length);
    roundRect(ctx, x + colW - 40, y + 12, 28, 20, 10);
    ctx.fillStyle = col.badgeBg;
    ctx.fill();
    ctx.fillStyle = col.badgeText;
    ctx.font = "700 11px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.textAlign = "center";
    ctx.fillText(countText, x + colW - 26, y + 26);
    ctx.textAlign = "left";

    // Tarjetas
    let curY = y + 44;
    const innerPad = 12;
    const cardW = colW - innerPad * 2;

    if (cards.length === 0) {
      ctx.fillStyle = "#a1a1aa";
      ctx.font = "400 11.5px system-ui, -apple-system, Segoe UI, sans-serif";
      ctx.fillText("Sin actividades en esta columna", x + 16, curY + 20);
    }

    cards.forEach(({ tarea: t, titleLines, descLines, h }) => {
      const cx = x + innerPad;
      roundRect(ctx, cx, curY, cardW, h, 8);
      ctx.fillStyle = "#ffffff";
      ctx.fill();
      ctx.strokeStyle = "#e4e4e7";
      ctx.lineWidth = 1;
      ctx.stroke();

      // Categoría chip
      const cat = CATEGORIA_META[t.categoria] || CATEGORIA_META.general;
      ctx.font = "600 9.5px system-ui, -apple-system, Segoe UI, sans-serif";
      const catW = Math.min(cardW - 24, ctx.measureText(cat.label).width + 12);
      roundRect(ctx, cx + cardPad, curY + 10, catW, 17, 4);
      ctx.fillStyle = cat.bg;
      ctx.fill();
      ctx.fillStyle = cat.fg;
      ctx.fillText(cat.label, cx + cardPad + 6, curY + 22);

      // Etiqueta proyecto si cabe
      if (t.etiqueta_proyecto) {
        const projX = cx + cardPad + catW + 6;
        const availW = cx + cardW - cardPad - projX;
        if (availW > 45) {
          const projLabel =
            ctx.measureText(t.etiqueta_proyecto).width + 10 > availW
              ? t.etiqueta_proyecto.slice(0, 14) + "…"
              : t.etiqueta_proyecto;
          const projW = ctx.measureText(projLabel).width + 10;
          roundRect(ctx, projX, curY + 10, projW, 17, 4);
          ctx.fillStyle = "#f4f4f5";
          ctx.fill();
          ctx.fillStyle = "#3f3f46";
          ctx.fillText(projLabel, projX + 5, curY + 22);
        }
      }

      // Título
      let ty = curY + 42;
      ctx.fillStyle = t.estado === "completada" ? "#a1a1aa" : "#18181b";
      ctx.font = "600 12.5px system-ui, -apple-system, Segoe UI, sans-serif";
      titleLines.forEach((line) => {
        ctx.fillText(line, cx + cardPad, ty);
        ty += 16;
      });

      // Descripción
      if (descLines.length > 0) {
        ty += 2;
        ctx.fillStyle = "#71717a";
        ctx.font = "400 11px system-ui, -apple-system, Segoe UI, sans-serif";
        descLines.forEach((line) => {
          ctx.fillText(line, cx + cardPad, ty);
          ty += 14;
        });
      }

      // Footer separador
      const footY = curY + h - 22;
      ctx.beginPath();
      ctx.moveTo(cx + cardPad, footY - 4);
      ctx.lineTo(cx + cardW - cardPad, footY - 4);
      ctx.strokeStyle = "#f4f4f5";
      ctx.stroke();

      // Prioridad
      const pri = PRIORIDAD_META[t.prioridad] || PRIORIDAD_META.media;
      ctx.beginPath();
      ctx.arc(cx + cardPad + 4, footY + 7, 3, 0, Math.PI * 2);
      ctx.fillStyle = pri.dot;
      ctx.fill();

      ctx.fillStyle = "#52525b";
      ctx.font = "500 10.5px system-ui, -apple-system, Segoe UI, sans-serif";
      ctx.fillText(pri.label, cx + cardPad + 11, footY + 10);

      // Subtareas
      const totalCheck = Array.isArray(t.checklist) ? t.checklist.length : 0;
      if (totalCheck > 0) {
        const doneCheck = t.checklist.filter((c) => c.hecho).length;
        ctx.fillStyle = "#71717a";
        ctx.font = "500 10.5px ui-monospace, SFMono-Regular, Menlo, monospace";
        ctx.fillText(`☑ ${doneCheck}/${totalCheck}`, cx + cardPad + 54, footY + 10);
      }

      // Fecha programada
      if (t.fecha_programada) {
        const isVencida = t.estado !== "completada" && t.fecha_programada < hoyIso;
        const fechaTxt = `${formatShortDate(t.fecha_programada)}${
          t.hora_inicio ? ` ${t.hora_inicio.slice(0, 5)}` : ""
        }`;
        ctx.fillStyle = isVencida
          ? "#e11d48"
          : t.fecha_programada === hoyIso
          ? "#2563eb"
          : "#71717a";
        ctx.font = "600 10.5px ui-monospace, SFMono-Regular, Menlo, monospace";
        ctx.textAlign = "right";
        ctx.fillText(fechaTxt, cx + cardW - cardPad, footY + 10);
        ctx.textAlign = "left";
      }

      curY += h + cardGap;
    });
  });

  // Pie de página para impresión
  ctx.fillStyle = "#a1a1aa";
  ctx.font = "400 10.5px system-ui, -apple-system, Segoe UI, sans-serif";
  ctx.fillText(
    "SIGEP · Plan Social — Formato horizontal alta definición (Oficio / Carta)",
    padX,
    logicalHeight - 16
  );

  // Descargar PNG
  const url = canvas.toDataURL("image/png", 1.0);
  const a = document.createElement("a");
  a.href = url;
  a.download = `SIGEP_MesaTrabajo_Kanban_${hoyIso}.png`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}
