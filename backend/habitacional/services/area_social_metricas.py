# -*- coding: utf-8 -*-
from __future__ import annotations

import base64
import io
from collections import Counter
from datetime import date
from typing import Any

import docx
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement, parse_xml
from docx.oxml.ns import nsdecls, qn
from docx.shared import Inches, Pt, RGBColor


def _pct(parte: int, total: int) -> float:
    if total <= 0:
        return 0.0
    return round((parte / total) * 100.0, 1)


def calcular_metricas_sociales(
    nomina: list[dict[str, Any]],
    *,
    titulo_contexto: str = "Comité Habitacional",
    subtitulo_contexto: str = "",
    comites_resumen: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Calcula métricas exactas y análisis social completo sobre toda la nómina."""
    total = len(nomina)

    aptos = sum(1 for s in nomina if s.get("estado_general") == "apta")
    observados = sum(1 for s in nomina if s.get("estado_general") == "observada")
    bloqueados = sum(1 for s in nomina if s.get("estado_general") == "bloqueada")

    falta_ahorro = sum(1 for s in nomina if s.get("falta_ahorro"))
    sin_cuenta = sum(1 for s in nomina if s.get("sin_cuenta"))
    rsh_observado = sum(1 for s in nomina if s.get("rsh_observado"))
    rut_pendiente = sum(1 for s in nomina if s.get("rut_pendiente"))
    sobre_40 = sum(1 for s in nomina if s.get("sobre_40"))
    alertas_criticas = sum(1 for s in nomina if (s.get("alertas_criticas") or 0) > 0)

    # Ahorro UF exacto
    montos_ahorro = [float(s["ahorro_monto"]) for s in nomina if s.get("ahorro_monto") is not None]
    metas_ahorro = [float(s["ahorro_minimo"] or 0) for s in nomina]
    ahorro_total_uf = round(sum(montos_ahorro), 2)
    ahorro_promedio_uf = round(ahorro_total_uf / len(montos_ahorro), 2) if montos_ahorro else 0.0
    meta_total_uf = round(sum(metas_ahorro), 2)

    brecha_ahorro_uf = 0.0
    cumplen_ahorro = 0
    bajo_minimo_ahorro = 0
    sin_monto_ahorro = 0
    rangos_ahorro = Counter(
        {
            "0 UF": 0,
            "0,01 - 9,99 UF": 0,
            "10 - 19,99 UF": 0,
            "20 - 34,99 UF": 0,
            "35+ UF": 0,
            "Sin dato": 0,
        }
    )
    bancos_counter = Counter()

    for s in nomina:
        monto = s.get("ahorro_monto")
        minimo = float(s.get("ahorro_minimo") or 0)
        banco = (s.get("ahorro_banco") or "").strip() or "Sin banco registrado"
        bancos_counter[banco] += 1

        if monto is None:
            sin_monto_ahorro += 1
            rangos_ahorro["Sin dato"] += 1
            brecha_ahorro_uf += minimo
        else:
            m = float(monto)
            if m >= minimo:
                cumplen_ahorro += 1
            else:
                bajo_minimo_ahorro += 1
                brecha_ahorro_uf += max(0.0, minimo - m)

            if m == 0:
                rangos_ahorro["0 UF"] += 1
            elif m < 10:
                rangos_ahorro["0,01 - 9,99 UF"] += 1
            elif m < 20:
                rangos_ahorro["10 - 19,99 UF"] += 1
            elif m < 35:
                rangos_ahorro["20 - 34,99 UF"] += 1
            else:
                rangos_ahorro["35+ UF"] += 1

    brecha_ahorro_uf = round(brecha_ahorro_uf, 2)

    # Distribución RSH efectivo & MINVU Conecta
    tramos_rsh = {
        "<= 40%": 0,
        "41% - 50%": 0,
        "51% - 60%": 0,
        "61% - 70%": 0,
        "71% - 80%": 0,
        "> 80%": 0,
        "Sin RSH": 0,
    }
    rsh_valores = []
    minvu_prevalece = 0
    for s in nomina:
        pct = s.get("pct_efectivo")
        if s.get("fuente_pct") == "MINVU Conecta":
            minvu_prevalece += 1
        if pct is None:
            tramos_rsh["Sin RSH"] += 1
        else:
            v = float(pct)
            rsh_valores.append(v)
            if v <= 40:
                tramos_rsh["<= 40%"] += 1
            elif v <= 50:
                tramos_rsh["41% - 50%"] += 1
            elif v <= 60:
                tramos_rsh["51% - 60%"] += 1
            elif v <= 70:
                tramos_rsh["61% - 70%"] += 1
            elif v <= 80:
                tramos_rsh["71% - 80%"] += 1
            else:
                tramos_rsh["> 80%"] += 1

    rsh_promedio = round(sum(rsh_valores) / len(rsh_valores), 1) if rsh_valores else None
    rsh_preferente = tramos_rsh["<= 40%"]

    # Análisis Social de las Familias
    persona_mayor = sum(1 for s in nomina if s.get("persona_mayor"))
    discapacidad = sum(1 for s in nomina if s.get("discapacidad"))
    neurodivergencia = sum(1 for s in nomina if s.get("neurodivergencia"))
    etnia_count = sum(1 for s in nomina if (s.get("etnia") or "").strip())
    unipersonal = sum(1 for s in nomina if s.get("es_unipersonal"))
    unipersonal_con_excepcion = sum(
        1
        for s in nomina
        if s.get("es_unipersonal")
        and (s.get("persona_mayor") or s.get("discapacidad") or (s.get("etnia") or "").strip())
    )
    casos_especiales = sum(
        1
        for s in nomina
        if s.get("persona_mayor")
        or s.get("discapacidad")
        or s.get("neurodivergencia")
        or (s.get("etnia") or "").strip()
    )

    etnias_detalle = Counter()
    for s in nomina:
        et = (s.get("etnia") or "").strip()
        if et:
            etnias_detalle[et] += 1

    # Composición familiar (integrantes) y rango etario
    integrantes_dist = {
        "1 int.": 0,
        "2 int.": 0,
        "3 int.": 0,
        "4 int.": 0,
        "5+ int.": 0,
        "Sin dato": 0,
    }
    total_personas_nucleos = 0
    familias_con_integrantes = 0

    edades_dist = {
        "18 - 29": 0,
        "30 - 44": 0,
        "45 - 59": 0,
        "60+": 0,
        "Sin edad": 0,
    }
    edades_lista = []

    sexo_counter = Counter()
    tipo_familia_counter = Counter()

    for s in nomina:
        integ = s.get("integrantes")
        if integ is None or int(integ) <= 0:
            integrantes_dist["Sin dato"] += 1
        else:
            n_int = int(integ)
            total_personas_nucleos += n_int
            familias_con_integrantes += 1
            if n_int == 1:
                integrantes_dist["1 int."] += 1
            elif n_int == 2:
                integrantes_dist["2 int."] += 1
            elif n_int == 3:
                integrantes_dist["3 int."] += 1
            elif n_int == 4:
                integrantes_dist["4 int."] += 1
            else:
                integrantes_dist["5+ int."] += 1

        edad = s.get("edad")
        if edad is None:
            edades_dist["Sin edad"] += 1
        else:
            e_int = int(edad)
            edades_lista.append(e_int)
            if e_int < 30:
                edades_dist["18 - 29"] += 1
            elif e_int < 45:
                edades_dist["30 - 44"] += 1
            elif e_int < 60:
                edades_dist["45 - 59"] += 1
            else:
                edades_dist["60+"] += 1

        sx = (s.get("sexo") or "").strip() or "No informado"
        sexo_counter[sx] += 1

        gf = (s.get("grupo_familiar") or "").strip()
        if gf:
            tipo_familia_counter[gf] += 1

    promedio_integrantes = (
        round(total_personas_nucleos / familias_con_integrantes, 2)
        if familias_con_integrantes > 0
        else None
    )
    edad_promedio = round(sum(edades_lista) / len(edades_lista), 1) if edades_lista else None

    # Completitud de datos
    sin_telefono = sum(1 for s in nomina if not (s.get("telefono") or "").strip())
    sin_correo = sum(1 for s in nomina if not (s.get("correo") or "").strip())
    fichas_con_pendientes = sum(1 for s in nomina if len(s.get("datos_pendientes") or []) > 0)

    # Síntesis ejecutiva automática
    parrafos_analisis = []
    if total == 0:
        parrafos_analisis.append(
            "No hay familias registradas en la selección actual para generar el análisis social."
        )
    else:
        parrafos_analisis.append(
            f"El padrón analizado de {titulo_contexto} comprende {total} familias registradas, "
            f"de las cuales {aptos} ({_pct(aptos, total)}%) se encuentran habilitadas para postulación, "
            f"{observados} ({_pct(observados, total)}%) presentan observaciones operativas o normativas "
            f"y {bloqueados} ({_pct(bloqueados, total)}%) registran bloqueos críticos activos."
        )
        parrafos_analisis.append(
            f"En dimensión socioeconómica, {rsh_preferente} familias ({_pct(rsh_preferente, total)}%) "
            f"se ubican en el tramo preferente RSH ≤ 40%"
            + (f" (promedio efectivo del grupo: {rsh_promedio}%)." if rsh_promedio is not None else ".")
            + (
                f" En {minvu_prevalece} casos prevaleció un porcentaje menor informado por MINVU Conecta."
                if minvu_prevalece > 0
                else ""
            )
            + f" Respecto al ahorro habitacional, se acumulan {ahorro_total_uf:,.2f} UF "
            f"(promedio de {ahorro_promedio_uf:,.2f} UF por ficha con saldo), con {cumplen_ahorro} familias "
            f"cumpliendo su ahorro mínimo y una brecha total por cubrir de {brecha_ahorro_uf:,.2f} UF."
        )
        parrafos_analisis.append(
            f"En el perfil de vulnerabilidad e inclusión social, {casos_especiales} familias "
            f"({_pct(casos_especiales, total)}%) presentan al menos una condición prioritaria: "
            f"{persona_mayor} adulto(s) mayor(es), {discapacidad} con discapacidad, "
            f"{neurodivergencia} con neurodivergencia y {etnia_count} con acreditación de calidad indígena. "
            f"Se identifican además {unipersonal} postulaciones unipersonales ({unipersonal_con_excepcion} "
            f"respaldadas por causal normativa de excepción)."
        )
        if fichas_con_pendientes > 0:
            parrafos_analisis.append(
                f"En calidad de registro, {fichas_con_pendientes} fichas ({_pct(fichas_con_pendientes, total)}%) "
                f"mantienen al menos un dato pendiente de completar ({rut_pendiente} sin RUT definitivo, "
                f"{sin_cuenta} sin libreta/banco completo, {sin_telefono} sin teléfono de contacto)."
            )

    return {
        "contexto": {
            "titulo": titulo_contexto,
            "subtitulo": subtitulo_contexto,
            "fecha_corte": date.today().strftime("%d-%m-%Y"),
        },
        "kpis": {
            "total_familias": total,
            "aptos": aptos,
            "aptos_pct": _pct(aptos, total),
            "observados": observados,
            "observados_pct": _pct(observados, total),
            "bloqueados": bloqueados,
            "bloqueados_pct": _pct(bloqueados, total),
            "ahorro_total_uf": ahorro_total_uf,
            "ahorro_promedio_uf": ahorro_promedio_uf,
            "meta_total_uf": meta_total_uf,
            "brecha_ahorro_uf": brecha_ahorro_uf,
            "cumplen_ahorro": cumplen_ahorro,
            "cumplen_ahorro_pct": _pct(cumplen_ahorro, total),
            "rsh_preferente": rsh_preferente,
            "rsh_preferente_pct": _pct(rsh_preferente, total),
            "rsh_promedio": rsh_promedio,
            "minvu_prevalece": minvu_prevalece,
            "casos_especiales": casos_especiales,
            "casos_especiales_pct": _pct(casos_especiales, total),
            "total_personas_nucleos": total_personas_nucleos,
            "promedio_integrantes": promedio_integrantes,
            "edad_promedio": edad_promedio,
            "fichas_con_pendientes": fichas_con_pendientes,
            "completitud_pct": _pct(total - fichas_con_pendientes, total),
        },
        "habilitacion": [
            {"label": "Habilitadas", "key": "apta", "valor": aptos, "pct": _pct(aptos, total), "color": "#10b981"},
            {"label": "Observadas", "key": "observada", "valor": observados, "pct": _pct(observados, total), "color": "#f59e0b"},
            {"label": "Bloqueadas", "key": "bloqueada", "valor": bloqueados, "pct": _pct(bloqueados, total), "color": "#ef4444"},
        ],
        "brechas": [
            {"label": "Brecha de ahorro mínimo", "valor": falta_ahorro, "pct": _pct(falta_ahorro, total)},
            {"label": "Sin cuenta o banco", "valor": sin_cuenta, "pct": _pct(sin_cuenta, total)},
            {"label": "RSH observado (>40% / sin dato)", "valor": rsh_observado, "pct": _pct(rsh_observado, total)},
            {"label": "Sobre 40% (Vivienda Tipo 35 UF)", "valor": sobre_40, "pct": _pct(sobre_40, total)},
            {"label": "RUT pendiente de completar", "valor": rut_pendiente, "pct": _pct(rut_pendiente, total)},
            {"label": "Alertas críticas activas", "valor": alertas_criticas, "pct": _pct(alertas_criticas, total)},
        ],
        "rsh_tramos": [
            {"label": k, "valor": v, "pct": _pct(v, total)} for k, v in tramos_rsh.items()
        ],
        "ahorro": {
            "estado": [
                {"label": "Cumple ahorro mínimo", "valor": cumplen_ahorro, "pct": _pct(cumplen_ahorro, total), "color": "#10b981"},
                {"label": "Bajo mínimo exigido", "valor": bajo_minimo_ahorro, "pct": _pct(bajo_minimo_ahorro, total), "color": "#f59e0b"},
                {"label": "Sin monto informado", "valor": sin_monto_ahorro, "pct": _pct(sin_monto_ahorro, total), "color": "#94a3b8"},
            ],
            "rangos": [
                {"label": k, "valor": v, "pct": _pct(v, total)} for k, v in rangos_ahorro.items()
            ],
            "bancos": [
                {"label": k, "valor": v, "pct": _pct(v, total)}
                for k, v in bancos_counter.most_common(6)
            ],
        },
        "social": {
            "grupos_prioritarios": [
                {"label": "Adulto Mayor", "valor": persona_mayor, "pct": _pct(persona_mayor, total)},
                {"label": "Situación de Discapacidad", "valor": discapacidad, "pct": _pct(discapacidad, total)},
                {"label": "Calidad Indígena / PPOO", "valor": etnia_count, "pct": _pct(etnia_count, total)},
                {"label": "Neurodivergencia", "valor": neurodivergencia, "pct": _pct(neurodivergencia, total)},
                {"label": "Postulación Unipersonal", "valor": unipersonal, "pct": _pct(unipersonal, total)},
                {"label": "Unipersonal con Excepción", "valor": unipersonal_con_excepcion, "pct": _pct(unipersonal_con_excepcion, total)},
            ],
            "etnias": [
                {"label": k, "valor": v, "pct": _pct(v, total)}
                for k, v in etnias_detalle.most_common(6)
            ],
            "integrantes": [
                {"label": k, "valor": v, "pct": _pct(v, total)}
                for k, v in integrantes_dist.items()
            ],
            "edades": [
                {"label": k, "valor": v, "pct": _pct(v, total)}
                for k, v in edades_dist.items()
            ],
            "sexo": [
                {"label": k, "valor": v, "pct": _pct(v, total)}
                for k, v in sexo_counter.most_common(5)
            ],
            "tipos_familia": [
                {"label": k, "valor": v, "pct": _pct(v, total)}
                for k, v in tipo_familia_counter.most_common(6)
            ],
        },
        "completitud": [
            {"label": "RUT pendiente", "valor": rut_pendiente, "pct": _pct(rut_pendiente, total)},
            {"label": "Sin cuenta o banco", "valor": sin_cuenta, "pct": _pct(sin_cuenta, total)},
            {"label": "Sin monto de ahorro", "valor": sin_monto_ahorro, "pct": _pct(sin_monto_ahorro, total)},
            {"label": "Sin RSH informado", "valor": tramos_rsh["Sin RSH"], "pct": _pct(tramos_rsh["Sin RSH"], total)},
            {"label": "Sin teléfono de contacto", "valor": sin_telefono, "pct": _pct(sin_telefono, total)},
            {"label": "Sin correo electrónico", "valor": sin_correo, "pct": _pct(sin_correo, total)},
        ],
        "comites": comites_resumen or [],
        "analisis_texto": "\n\n".join(parrafos_analisis),
    }


def _set_cell_bg(cell, hex_color: str):
    tc_pr = cell._tc.get_or_add_tcPr()
    shd = parse_xml(f'<w:shd {nsdecls("w")} w:fill="{hex_color}"/>')
    tc_pr.append(shd)


def _set_cell_margins(cell, top=90, bottom=90, left=130, right=130):
    tc_pr = cell._tc.get_or_add_tcPr()
    tc_mar = OxmlElement("w:tcMar")
    for m, val in (("top", top), ("bottom", bottom), ("left", left), ("right", right)):
        node = OxmlElement(f"w:{m}")
        node.set(qn("w:w"), str(val))
        node.set(qn("w:type"), "dxa")
        tc_mar.append(node)
    tc_pr.append(tc_mar)


def _set_table_borders(table, color="E4E4E7"):
    tbl_pr = table._tbl.tblPr
    borders = parse_xml(
        f'<w:tblBorders {nsdecls("w")}>'
        f'<w:top w:val="single" w:sz="4" w:space="0" w:color="{color}"/>'
        f'<w:bottom w:val="single" w:sz="6" w:space="0" w:color="D4D4D8"/>'
        f'<w:insideH w:val="single" w:sz="4" w:space="0" w:color="{color}"/>'
        f'<w:left w:val="none"/><w:right w:val="none"/><w:insideV w:val="none"/>'
        f"</w:tblBorders>"
    )
    tbl_pr.append(borders)


def _add_section_heading(doc: docx.Document, numero: str, titulo: str):
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(14)
    p.paragraph_format.space_after = Pt(6)
    p.paragraph_format.keep_with_next = True
    r_num = p.add_run(f"{numero}  ")
    r_num.bold = True
    r_num.font.size = Pt(11)
    r_num.font.color.rgb = RGBColor(0x05, 0x96, 0x69)
    r_tit = p.add_run(titulo)
    r_tit.bold = True
    r_tit.font.size = Pt(12.5)
    r_tit.font.color.rgb = RGBColor(0x18, 0x18, 0x1B)


def _add_styled_table(
    doc: docx.Document,
    headers: list[str],
    rows: list[list[str]],
    col_widths_inches: list[float] | None = None,
):
    table = doc.add_table(rows=1 + len(rows), cols=len(headers))
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    _set_table_borders(table)

    hdr_cells = table.rows[0].cells
    for idx, text in enumerate(headers):
        cell = hdr_cells[idx]
        _set_cell_bg(cell, "18181B")
        _set_cell_margins(cell, top=100, bottom=100, left=130, right=130)
        if col_widths_inches and idx < len(col_widths_inches):
            cell.width = Inches(col_widths_inches[idx])
        p = cell.paragraphs[0]
        p.paragraph_format.space_before = Pt(0)
        p.paragraph_format.space_after = Pt(0)
        if idx > 0:
            p.alignment = WD_ALIGN_PARAGRAPH.RIGHT
        r = p.add_run(text)
        r.bold = True
        r.font.size = Pt(9)
        r.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)

    for r_idx, row_vals in enumerate(rows):
        row_cells = table.rows[r_idx + 1].cells
        bg = "FAFAFA" if r_idx % 2 == 1 else "FFFFFF"
        for c_idx, val in enumerate(row_vals):
            cell = row_cells[c_idx]
            _set_cell_bg(cell, bg)
            _set_cell_margins(cell, top=80, bottom=80, left=130, right=130)
            if col_widths_inches and c_idx < len(col_widths_inches):
                cell.width = Inches(col_widths_inches[c_idx])
            p = cell.paragraphs[0]
            p.paragraph_format.space_before = Pt(0)
            p.paragraph_format.space_after = Pt(0)
            if c_idx > 0:
                p.alignment = WD_ALIGN_PARAGRAPH.RIGHT
            r = p.add_run(str(val))
            r.font.size = Pt(9.5)
            r.font.color.rgb = RGBColor(0x27, 0x27, 0x2A)
            if c_idx == 0:
                r.bold = False

    return table


def _decode_chart_png(data_url: str | None) -> io.BytesIO | None:
    if not data_url or not isinstance(data_url, str):
        return None
    if "," in data_url:
        _, b64 = data_url.split(",", 1)
    else:
        b64 = data_url
    try:
        raw = base64.b64decode(b64)
        if len(raw) < 100:
            return None
        return io.BytesIO(raw)
    except Exception:
        return None


def generar_informe_metricas_docx(
    metricas: dict[str, Any],
    *,
    charts_png: dict[str, str] | None = None,
    notas_adicionales: str = "",
) -> bytes:
    """Genera un informe ejecutivo .docx de máxima calidad con gráficos embebidos y tablas exactas."""
    doc = docx.Document()

    # Configuración de página Carta / márgenes equilibrados
    for section in doc.sections:
        section.top_margin = Inches(0.65)
        section.bottom_margin = Inches(0.65)
        section.left_margin = Inches(0.7)
        section.right_margin = Inches(0.7)

    normal_style = doc.styles["Normal"]
    normal_style.font.name = "Calibri"
    normal_style.font.size = Pt(10)
    normal_style.font.color.rgb = RGBColor(0x27, 0x27, 0x2A)

    ctx = metricas["contexto"]
    kpis = metricas["kpis"]
    charts_png = charts_png or {}

    # Encabezado institucional limpio
    hdr_table = doc.add_table(rows=1, cols=2)
    hdr_table.alignment = WD_TABLE_ALIGNMENT.CENTER
    c_left, c_right = hdr_table.rows[0].cells
    _set_cell_bg(c_left, "18181B")
    _set_cell_bg(c_right, "18181B")
    _set_cell_margins(c_left, top=160, bottom=160, left=200, right=120)
    _set_cell_margins(c_right, top=160, bottom=160, left=120, right=200)
    c_left.width = Inches(4.8)
    c_right.width = Inches(2.3)

    p_l = c_left.paragraphs[0]
    p_l.paragraph_format.space_after = Pt(2)
    r_tag = p_l.add_run("PLAN SOCIAL · ÁREA SOCIAL SIGEP\n")
    r_tag.font.size = Pt(8.5)
    r_tag.bold = True
    r_tag.font.color.rgb = RGBColor(0x34, 0xD3, 0x99)

    r_title = p_l.add_run(f"Informe de Métricas y Análisis Social\n{ctx['titulo']}")
    r_title.font.size = Pt(15)
    r_title.bold = True
    r_title.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)

    p_r = c_right.paragraphs[0]
    p_r.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    p_r.paragraph_format.space_after = Pt(0)
    r_meta = p_r.add_run(
        f"Fecha de corte: {ctx['fecha_corte']}\n"
        f"{ctx['subtitulo'] or 'Padrón Operativo'}\n"
        f"Total familias: {kpis['total_familias']}"
    )
    r_meta.font.size = Pt(9)
    r_meta.font.color.rgb = RGBColor(0xD4, 0xD4, 0xD8)

    doc.add_paragraph().paragraph_format.space_after = Pt(4)

    # Tarjetas KPI en tabla 4 columnas
    kpi_table = doc.add_table(rows=2, cols=4)
    kpi_table.alignment = WD_TABLE_ALIGNMENT.CENTER
    _set_table_borders(kpi_table, color="E4E4E7")
    kpi_items = [
        ("TOTAL FAMILIAS", f"{kpis['total_familias']}", "Padrón analizado"),
        ("HABILITADAS", f"{kpis['aptos']} ({kpis['aptos_pct']}%)", "Listas para postular"),
        ("RSH PREFERENTE (≤40%)", f"{kpis['rsh_preferente']} ({kpis['rsh_preferente_pct']}%)", f"Promedio: {kpis['rsh_promedio'] or '—'}%"),
        ("AHORRO ACUMULADO", f"{kpis['ahorro_total_uf']:,.2f} UF", f"Brecha: {kpis['brecha_ahorro_uf']:,.2f} UF"),
        ("OBSERVADAS", f"{kpis['observados']} ({kpis['observados_pct']}%)", "Requieren subsanación"),
        ("BLOQUEADAS", f"{kpis['bloqueados']} ({kpis['bloqueados_pct']}%)", "Con alerta crítica"),
        ("GRUPOS PRIORITARIOS", f"{kpis['casos_especiales']} ({kpis['casos_especiales_pct']}%)", "AM / Disc. / PPOO / ND"),
        ("COMPLETITUD FICHA", f"{kpis['completitud_pct']}%", f"{kpis['fichas_con_pendientes']} con pendientes"),
    ]
    for idx, (lbl, val, sub) in enumerate(kpi_items):
        row_i = idx // 4
        col_i = idx % 4
        cell = kpi_table.rows[row_i].cells[col_i]
        _set_cell_bg(cell, "FAFAFA")
        _set_cell_margins(cell, top=100, bottom=100, left=120, right=120)
        p = cell.paragraphs[0]
        p.paragraph_format.space_before = Pt(0)
        p.paragraph_format.space_after = Pt(0)
        r1 = p.add_run(f"{lbl}\n")
        r1.font.size = Pt(7.5)
        r1.bold = True
        r1.font.color.rgb = RGBColor(0x71, 0x71, 0x7A)
        r2 = p.add_run(f"{val}\n")
        r2.font.size = Pt(12.5)
        r2.bold = True
        r2.font.color.rgb = RGBColor(0x18, 0x18, 0x1B)
        r3 = p.add_run(sub)
        r3.font.size = Pt(8)
        r3.font.color.rgb = RGBColor(0x52, 0x52, 0x5B)

    # 1. Síntesis y Análisis Social Ejecutivo
    _add_section_heading(doc, "01", "Síntesis Ejecutiva y Análisis Social")
    texto_final = metricas.get("analisis_texto", "")
    for parrafo in texto_final.split("\n\n"):
        if parrafo.strip():
            p = doc.add_paragraph(parrafo.strip())
            p.paragraph_format.space_after = Pt(5)
            p.paragraph_format.line_spacing = 1.15

    if (notas_adicionales or "").strip():
        p_note_lbl = doc.add_paragraph()
        p_note_lbl.paragraph_format.space_before = Pt(4)
        p_note_lbl.paragraph_format.space_after = Pt(2)
        r_nl = p_note_lbl.add_run("Observaciones del Equipo Social:")
        r_nl.bold = True
        r_nl.font.size = Pt(10)
        p_n = doc.add_paragraph(notas_adicionales.strip())
        p_n.paragraph_format.space_after = Pt(6)

    # Gráficos embebidos en alta resolución si vienen del cliente
    def _embed_chart_pair(left_key: str, left_title: str, right_key: str, right_title: str):
        b_left = _decode_chart_png(charts_png.get(left_key))
        b_right = _decode_chart_png(charts_png.get(right_key))
        if not b_left and not b_right:
            return
        if b_left and b_right:
            tbl = doc.add_table(rows=1, cols=2)
            tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
            for idx, (stream, title) in enumerate(((b_left, left_title), (b_right, right_title))):
                cell = tbl.rows[0].cells[idx]
                _set_cell_margins(cell, top=60, bottom=60, left=60, right=60)
                p_t = cell.paragraphs[0]
                p_t.paragraph_format.space_after = Pt(3)
                rt = p_t.add_run(title)
                rt.bold = True
                rt.font.size = Pt(9)
                rt.font.color.rgb = RGBColor(0x3F, 0x3F, 0x46)
                p_img = cell.add_paragraph()
                p_img.alignment = WD_ALIGN_PARAGRAPH.CENTER
                p_img.add_run().add_picture(stream, width=Inches(3.35))
        else:
            stream, title = (b_left, left_title) if b_left else (b_right, right_title)
            p_t = doc.add_paragraph()
            p_t.paragraph_format.space_after = Pt(3)
            rt = p_t.add_run(title)
            rt.bold = True
            rt.font.size = Pt(9.5)
            p_img = doc.add_paragraph()
            p_img.alignment = WD_ALIGN_PARAGRAPH.CENTER
            p_img.add_run().add_picture(stream, width=Inches(6.4))

    # 2. Habilitación y Brechas
    _add_section_heading(doc, "02", "Estado de Habilitación y Brechas Normativas")
    _embed_chart_pair(
        "habilitacion",
        "Gráfico 1 · Semáforo de Habilitación",
        "brechas",
        "Gráfico 2 · Brechas Normativas y Operativas",
    )
    _add_styled_table(
        doc,
        ["Indicador de Habilitación / Brecha", "Familias", "% del Padrón"],
        [
            [item["label"], str(item["valor"]), f"{item['pct']}%"]
            for item in (metricas["habilitacion"] + metricas["brechas"])
        ],
        [4.5, 1.3, 1.3],
    )

    # 3. Socioeconómico RSH y Ahorro UF
    _add_section_heading(doc, "03", "Análisis Socioeconómico (RSH) y Ahorro Habitacional (UF)")
    _embed_chart_pair(
        "rsh",
        "Gráfico 3 · Distribución por Tramo RSH Efectivo",
        "ahorro",
        "Gráfico 4 · Cumplimiento de Ahorro Habitacional",
    )
    _add_styled_table(
        doc,
        ["Tramo RSH Efectivo", "Familias", "% del Padrón"],
        [[r["label"], str(r["valor"]), f"{r['pct']}%"] for r in metricas["rsh_tramos"]],
        [4.5, 1.3, 1.3],
    )
    doc.add_paragraph().paragraph_format.space_after = Pt(4)
    _add_styled_table(
        doc,
        ["Rango de Ahorro (UF)", "Familias", "% del Padrón"],
        [[r["label"], str(r["valor"]), f"{r['pct']}%"] for r in metricas["ahorro"]["rangos"]],
        [4.5, 1.3, 1.3],
    )

    # 4. Análisis Social: Grupos Prioritarios y Composición Familiar
    _add_section_heading(doc, "04", "Análisis Social de las Familias y Vulnerabilidad")
    _embed_chart_pair(
        "social",
        "Gráfico 5 · Grupos Prioritarios y Excepciones",
        "demografia",
        "Gráfico 6 · Composición Familiar (Integrantes)",
    )
    _add_styled_table(
        doc,
        ["Dimensión Social / Prioritaria", "Familias", "% del Padrón"],
        [
            [g["label"], str(g["valor"]), f"{g['pct']}%"]
            for g in metricas["social"]["grupos_prioritarios"]
        ],
        [4.5, 1.3, 1.3],
    )
    doc.add_paragraph().paragraph_format.space_after = Pt(4)
    _add_styled_table(
        doc,
        ["Tamaño de Grupo Familiar", "Familias", "% del Padrón"],
        [
            [i["label"], str(i["valor"]), f"{i['pct']}%"]
            for i in metricas["social"]["integrantes"]
        ],
        [4.5, 1.3, 1.3],
    )

    # 5. Completitud de Ficha
    _add_section_heading(doc, "05", "Calidad de Registro y Datos Pendientes")
    _add_styled_table(
        doc,
        ["Campo Pendiente de Completar", "Familias", "% del Padrón"],
        [[c["label"], str(c["valor"]), f"{c['pct']}%"] for c in metricas["completitud"]],
        [4.5, 1.3, 1.3],
    )

    # Pie institucional
    p_foot = doc.add_paragraph()
    p_foot.paragraph_format.space_before = Pt(14)
    p_foot.alignment = WD_ALIGN_PARAGRAPH.CENTER
    r_f = p_foot.add_run(
        f"Documento generado por SIGEP · Entidad Patrocinante Plan Social · {ctx['fecha_corte']}"
    )
    r_f.font.size = Pt(8.5)
    r_f.font.color.rgb = RGBColor(0x71, 0x71, 0x7A)

    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()
