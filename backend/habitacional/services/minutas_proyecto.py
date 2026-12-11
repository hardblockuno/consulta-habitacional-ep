# -*- coding: utf-8 -*-
from __future__ import annotations

import io
import json
import os
import urllib.error
import urllib.request
from datetime import date
from typing import Any

import docx
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import parse_xml
from docx.oxml.ns import nsdecls
from docx.shared import Inches, Pt, RGBColor


DEFAULT_GEMINI_MODEL = "gemini-2.5-flash"
GEMINI_API_URL_TEMPLATE = (
    "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}"
)


DIRECTIVAS_LA_HACIENDA = [
    {"comite": "LA HACIENDA", "presidenta": "Verónica Troncoso López", "contacto": "9-83480810"},
    {"comite": "JIRE", "presidenta": "Karen Toledo Toro", "contacto": "9-77279381"},
    {"comite": "JARDINES", "presidenta": "Margoth Contreras Poblete", "contacto": "9-33637649"},
    {"comite": "HACIENDA DE CASTILLA", "presidenta": "María Pavez", "contacto": "9-59280506"},
    {"comite": "NUEVO MIRADOR 2", "presidenta": "María José Garcés Muñoz", "contacto": "9-54584891"},
    {"comite": "UN FUTURO PARA MAÑANA", "presidenta": "Sergio Eloyza", "contacto": "9-67459483"},
]


def _defaults_la_hacienda() -> dict[str, Any]:
    return {
        "comuna": "Loncoche",
        "ubicacion": "Terreno urbano ubicado en Camino a Lumaco N° 760, Loncoche, Rol de avalúo 493-44 (Lote Área Reserva B, Fundo Lila, fs. 941 N° 1123 año 2024 CBR Loncoche), adquirido vía SUBDERE.",
        "programa": "D.S. N° 49 (V. y U.), de 2011.",
        "tipo_financiamiento": "Regular, suelo público.",
        "monto_financiar": "474.420 UF (330 viviendas seleccionadas según Contrato V4; total proyectado 380 viviendas).",
        "descripcion_tecnica": (
            "Proyecto habitacional DS49 concebido como Megaproyecto en cuatro etapas constructivas "
            "(114, 90, 77 y 99 viviendas, total 380 viviendas) sobre loteo DFL2 con construcción simultánea. "
            "Considera tipologías A1 (49,29 m²), A2 2 pisos (57,38 m²), B discapacidad/adulto mayor (44,30 + 10,09 m²), "
            "C movilidad reducida (55,58 + 9,27 m²) y 4 sedes sociales de 75,80 m², en zona urbana Z-3E del PRC de Loncoche."
        ),
        "resena_historica": (
            "El Megaproyecto La Hacienda surge como respuesta estructural al déficit habitacional de la comuna de Loncoche. "
            "El predio fue adquirido vía SUBDERE sobre la base del Informe Técnico N° 9811 (24-05-2023), ajustándose "
            "definitivamente a una cabida de 380 viviendas distribuidas en cuatro etapas constructivas."
        ),
        "ep_contacto": "Vanessa Schneider Martínez · Arquitecto, Representante Legal · 9-95450252 · Aldunate 719 of. 705, Temuco",
        "eecc_contacto": "Constructora Cimol SpA · Gabriel Moraga Almuna (Rep. Legal) · 9-85013535 · Colo Colo 1320, Temuco",
        "residente_contacto": "Jaime Alarcón Lizama · Constructor Civil · 9-56939705 · Colo Colo 1320, Temuco",
        "directivas": DIRECTIVAS_LA_HACIENDA,
    }


def construir_contexto_minuta(proyecto) -> dict[str, Any]:
    datos_base = proyecto.datos_base or {}
    semaforo = datos_base.get("semaforo_habilitacion") or {}
    radar = {r["id"]: r["total"] for r in (datos_base.get("radar_social") or [])}
    etapas = datos_base.get("matriz_etapas") or []
    total_viv = datos_base.get("total_filas") or 0

    seleccionados = sum(e.get("seleccionados", 0) for e in etapas) if etapas else semaforo.get("seleccionados", 0)
    oferta = sum(e.get("oferta", 0) for e in etapas) if etapas else semaforo.get("oferta_listos", 0)

    pendientes_activos = list(
        proyecto.pendientes.exclude(estado="resuelto").values("titulo", "prioridad", "fecha_limite", "responsable")
    )
    hitos_recientes = list(
        proyecto.hitos.all().values("titulo", "fecha", "tipo", "estado", "descripcion")
    )

    is_hacienda = "hacienda" in (proyecto.nombre or "").lower()
    base_fija = _defaults_la_hacienda() if is_hacienda else {
        "comuna": proyecto.comite.comuna if proyecto.comite else "",
        "ubicacion": "",
        "programa": "D.S. N° 49 (V. y U.), de 2011.",
        "tipo_financiamiento": "Regular.",
        "monto_financiar": "",
        "descripcion_tecnica": proyecto.descripcion or "",
        "resena_historica": "",
        "ep_contacto": "Consultora Plan Social Ltda.",
        "eecc_contacto": "",
        "residente_contacto": "",
        "directivas": [],
    }

    dias_obra = None
    if proyecto.fecha_inicio_obra:
        dias_obra = (date.today() - proyecto.fecha_inicio_obra).days

    return {
        "proyecto_nombre": proyecto.nombre,
        "fecha_inicio_obra": proyecto.fecha_inicio_obra.isoformat() if proyecto.fecha_inicio_obra else "",
        "dias_obra": dias_obra,
        "avance_fisico_pct": str(proyecto.avance_fisico_pct),
        "avance_financiero_pct": str(proyecto.avance_financiero_pct),
        "estado_proyecto": proyecto.get_estado_display(),
        "total_viviendas": total_viv,
        "seleccionados": seleccionados,
        "nomina_oferta": oferta,
        "con_bloqueo": semaforo.get("con_bloqueo", 0),
        "etapas": etapas,
        "radar": radar,
        "pendientes_activos": pendientes_activos,
        "hitos": hitos_recientes,
        **base_fija,
    }


def _sintetizar_borrador_local(ctx: dict[str, Any], titulo_hito: str, fecha_minuta: str, notas_terreno: str) -> dict[str, str]:
    total = ctx["total_viviendas"] or 380
    sel = ctx["seleccionados"] or 330
    ofe = ctx["nomina_oferta"] or 50

    numero_familias = (
        f"{total} viviendas totales ({sel} familias seleccionadas/beneficiadas, {ofe} familias en nómina de oferta)."
        if total
        else "Sin nómina cargada."
    )

    inicio_txt = ctx["fecha_inicio_obra"] or "por confirmar"
    situacion_actual = (
        f"Proyecto en estado '{ctx['estado_proyecto']}' con fecha de inicio de obra {inicio_txt}. "
        f"Avance físico registrado: {ctx['avance_fisico_pct']}% · Avance financiero: {ctx['avance_financiero_pct']}%. "
        f"Resolución de selección vigente N° 1843 (18-11-2026) con {sel} familias beneficiadas y {ofe} en nómina de oferta."
    )
    if notas_terreno.strip():
        situacion_actual += f"\nAntecedentes del hito ({fecha_minuta}): {notas_terreno.strip()}"

    radar = ctx.get("radar") or {}
    partes_social = []
    if radar.get("rsh_40"):
        partes_social.append(f"{radar['rsh_40']} familias en tramo RSH <= 40%")
    if radar.get("movilidad"):
        partes_social.append(f"{radar['movilidad']} casos con movilidad reducida")
    if radar.get("discapacidad"):
        partes_social.append(f"{radar['discapacidad']} registros con discapacidad")
    if radar.get("neurodivergencia"):
        partes_social.append(f"{radar['neurodivergencia']} casos de neurodivergencia")
    if radar.get("jire"):
        partes_social.append(f"{radar['jire']} familias vinculadas a Campamento Jiré")
    if radar.get("etnia"):
        partes_social.append(f"{radar['etnia']} familias con pertenencia indígena")

    situacion_social = (
        "Nómina social consolidada respaldada en SIGEP. "
        + (", ".join(partes_social) + "." if partes_social else "Familias habilitadas con cuentas de ahorro acreditadas.")
    )

    pendientes = ctx.get("pendientes_activos") or []
    if pendientes:
        nudos_lines = [
            f"{idx}. {p['titulo']}" + (f" (Resp.: {p['responsable']})" if p.get("responsable") else "")
            for idx, p in enumerate(pendientes[:8], 1)
        ]
        nudos_criticos = "\n".join(nudos_lines)
    else:
        nudos_criticos = (
            f"1. Seguimiento a la incorporación de {ofe} familias en nómina de oferta al sistema Umbral.\n"
            "2. Seguimiento a respuesta de SEREMI por exención de ahorro de 5 familias del Campamento Jiré.\n"
            "3. Tramitación de anexo de contrato por 9 subsidios complementarios de grupo familiar (70 UF c/u = 630 UF)."
        )

    alternativas_subsanacion = (
        "Continuar seguimiento coordinado entre Entidad Patrocinante Plan Social, SERVIU y Constructora Cimol SpA "
        "para cierre de nómina de oferta, formalización de anexo de contrato de grupos familiares (630 UF) y "
        "resolución de casos especiales de ahorro."
    )

    return {
        "numero_familias": numero_familias,
        "situacion_actual": situacion_actual,
        "situacion_social": situacion_social,
        "nudos_criticos": nudos_criticos,
        "alternativas_subsanacion": alternativas_subsanacion,
        "fuente": "motor_sigep",
    }


def asistir_redaccion_minuta(
    proyecto,
    titulo_hito: str,
    fecha_minuta: str,
    notas_terreno: str = "",
) -> dict[str, Any]:
    ctx = construir_contexto_minuta(proyecto)
    base_local = _sintetizar_borrador_local(ctx, titulo_hito, fecha_minuta, notas_terreno)

    api_key = (os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY") or "").strip()
    if not api_key:
        return {**ctx, **base_local, "titulo_hito": titulo_hito, "fecha_minuta": fecha_minuta}

    model = os.getenv("GEMINI_MODEL", DEFAULT_GEMINI_MODEL).strip() or DEFAULT_GEMINI_MODEL
    url = GEMINI_API_URL_TEMPLATE.format(model=model, api_key=api_key)

    prompt = f"""Eres el profesional líder del Área Social de la Entidad Patrocinante Plan Social Ltda.
Debes redactar las secciones narrativas de una Minuta Oficial MINVU / SERVIU (estilo sobrio, técnico y administrativo chileno) para el siguiente hito:

HITO DE LA MINUTA: {titulo_hito}
FECHA DE LA MINUTA: {fecha_minuta}
PROYECTO: {ctx['proyecto_nombre']} ({ctx['comuna']})
ESTADO Y AVANCE: {ctx['estado_proyecto']} | Inicio obra: {ctx['fecha_inicio_obra'] or 'Por definir'} | Avance físico: {ctx['avance_fisico_pct']}% | Financiero: {ctx['avance_financiero_pct']}%
FAMILIAS EN BASE ACTUAL: Total {ctx['total_viviendas']} | Seleccionadas: {ctx['seleccionados']} | Nómina de oferta: {ctx['nomina_oferta']} | Casos con bloqueo/observación: {ctx['con_bloqueo']}
RADAR SOCIAL: {json.dumps(ctx['radar'], ensure_ascii=False)}
PENDIENTES ACTIVOS EN SIGEP: {json.dumps(ctx['pendientes_activos'][:10], ensure_ascii=False)}
APUNTES / ACUERDOS DEL PROFESIONAL PARA ESTE HITO:
{notas_terreno or 'Sin apuntes adicionales; redactar con los antecedentes vigentes del proyecto.'}

Devuelve ÚNICAMENTE un JSON válido (sin markdown ni texto extra) con estas 5 claves:
{{
  "numero_familias": "resumen preciso de viviendas totales, beneficiadas y en oferta",
  "situacion_actual": "estado actual al hito, resoluciones, inicio de obra y avances",
  "situacion_social": "síntesis social de los comités, RSH y casos prioritarios (movilidad reducida, discapacidad, neurodivergencia, campamento Jiré)",
  "nudos_criticos": "lista numerada clara de los nudos críticos vigentes al hito",
  "alternativas_subsanacion": "acciones concretas de subsanación, plazos o anexos en gestión"
}}"""

    body = json.dumps(
        {
            "contents": [{"parts": [{"text": prompt}]}],
            "generationConfig": {"temperature": 0.25, "responseMimeType": "application/json"},
        }
    ).encode("utf-8")

    req = urllib.request.Request(
        url,
        data=body,
        headers={"Content-Type": "application/json"},
        method="POST",
    )

    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            raw = json.loads(resp.read().decode("utf-8"))
        text_out = (
            raw.get("candidates", [{}])[0]
            .get("content", {})
            .get("parts", [{}])[0]
            .get("text", "")
            .strip()
        )
        if text_out.startswith("```"):
            text_out = text_out.strip("`").lstrip("json").strip()
        parsed = json.loads(text_out)
        for key in ("numero_familias", "situacion_actual", "situacion_social", "nudos_criticos", "alternativas_subsanacion"):
            if parsed.get(key):
                base_local[key] = str(parsed[key]).strip()
        base_local["fuente"] = "gemini"
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, KeyError, IndexError, ValueError):
        pass

    return {**ctx, **base_local, "titulo_hito": titulo_hito, "fecha_minuta": fecha_minuta}


def _set_cell_borders(cell, color="D4D4D8"):
    tc_pr = cell._tc.get_or_add_tcPr()
    borders = parse_xml(
        f'<w:tcBorders {nsdecls("w")}>'
        f'<w:top w:val="single" w:sz="4" w:space="0" w:color="{color}"/>'
        f'<w:bottom w:val="single" w:sz="4" w:space="0" w:color="{color}"/>'
        f'<w:left w:val="single" w:sz="4" w:space="0" w:color="{color}"/>'
        f'<w:right w:val="single" w:sz="4" w:space="0" w:color="{color}"/>'
        "</w:tcBorders>"
    )
    tc_pr.append(borders)


def generar_minuta_docx_bytes(proyecto, data: dict[str, Any]) -> bytes:
    doc = docx.Document()
    for section in doc.sections:
        section.top_margin = Inches(0.65)
        section.bottom_margin = Inches(0.65)
        section.left_margin = Inches(0.75)
        section.right_margin = Inches(0.75)

    style_normal = doc.styles["Normal"]
    style_normal.font.name = "Calibri"
    style_normal.font.size = Pt(10)
    style_normal.font.color.rgb = RGBColor(0x18, 0x18, 0x1B)

    # Encabezado institucional estilo Minuta MINVU
    p_top = doc.add_paragraph()
    p_top.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p_top.paragraph_format.space_after = Pt(2)
    r_top = p_top.add_run(str(data.get("titulo_hito") or "MINUTA DE SEGUIMIENTO DE OBRA").upper())
    r_top.bold = True
    r_top.font.size = Pt(13)

    p_sub = doc.add_paragraph()
    p_sub.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p_sub.paragraph_format.space_after = Pt(8)
    r_sub = p_sub.add_run(
        f"Programa Fondo Solidario de Elección de Vivienda · {data.get('programa', 'D.S. N° 49 (V. y U.), de 2011')}\n"
        f"ENTIDAD PATROCINANTE PLAN SOCIAL LTDA. · Fecha: {data.get('fecha_minuta') or date.today().isoformat()}"
    )
    r_sub.font.size = Pt(9)
    r_sub.font.color.rgb = RGBColor(0x52, 0x52, 0x5B)

    campos_tabla = [
        ("Nombre del Proyecto:", data.get("proyecto_nombre") or proyecto.nombre),
        ("Número de Familias:", data.get("numero_familias", "")),
        ("Comuna / Localidad:", data.get("comuna", "")),
        ("Ubicación Terreno y Vía de Adquisición:", data.get("ubicacion", "")),
        ("Programa / Tipología:", data.get("programa", "")),
        ("Tipo Financiamiento:", data.get("tipo_financiamiento", "")),
        ("Monto Estimado / Contratado:", data.get("monto_financiar", "")),
        ("Características Técnicas:", data.get("descripcion_tecnica", "")),
        ("Situación Actual del Proyecto:", data.get("situacion_actual", "")),
        ("Reseña Histórica:", data.get("resena_historica", "")),
        ("Situación Social:", data.get("situacion_social", "")),
        ("Nudos Críticos:", data.get("nudos_criticos", "")),
        ("Alternativas de Subsanación / Acuerdos:", data.get("alternativas_subsanacion", "")),
        ("Entidad Patrocinante:", data.get("ep_contacto", "")),
        ("Empresa Constructora (EECC):", data.get("eecc_contacto", "")),
        ("Residente de Obra:", data.get("residente_contacto", "")),
    ]

    tbl = doc.add_table(rows=len(campos_tabla), cols=2)
    tbl.autofit = False
    for idx, (label, val) in enumerate(campos_tabla):
        c0 = tbl.cell(idx, 0)
        c1 = tbl.cell(idx, 1)
        c0.width = Inches(2.15)
        c1.width = Inches(4.85)
        _set_cell_borders(c0)
        _set_cell_borders(c1)
        c0._tc.get_or_add_tcPr().append(parse_xml(f'<w:shd {nsdecls("w")} w:fill="F4F4F5"/>'))

        p0 = c0.paragraphs[0]
        p0.paragraph_format.space_before = Pt(3)
        p0.paragraph_format.space_after = Pt(3)
        r0 = p0.add_run(label)
        r0.bold = True
        r0.font.size = Pt(9.5)

        p1 = c1.paragraphs[0]
        p1.paragraph_format.space_before = Pt(3)
        p1.paragraph_format.space_after = Pt(3)
        r1 = p1.add_run(str(val or "—"))
        r1.font.size = Pt(9.5)

    directivas = data.get("directivas") or []
    if directivas:
        p_dir = doc.add_paragraph()
        p_dir.paragraph_format.space_before = Pt(10)
        p_dir.paragraph_format.space_after = Pt(4)
        r_dir = p_dir.add_run("Directiva de Comités Agrupados")
        r_dir.bold = True
        r_dir.font.size = Pt(10.5)

        t_dir = doc.add_table(rows=len(directivas) + 1, cols=3)
        t_dir.autofit = False
        headers_d = ["COMITÉ", "PRESIDENTA / DIRIGENTE", "CONTACTO"]
        for ci, h in enumerate(headers_d):
            cell = t_dir.cell(0, ci)
            _set_cell_borders(cell)
            cell._tc.get_or_add_tcPr().append(parse_xml(f'<w:shd {nsdecls("w")} w:fill="18181B"/>'))
            r = cell.paragraphs[0].add_run(h)
            r.bold = True
            r.font.size = Pt(9)
            r.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)

        for ri, d in enumerate(directivas, 1):
            for ci, key in enumerate(("comite", "presidenta", "contacto")):
                cell = t_dir.cell(ri, ci)
                cell.width = Inches([2.5, 2.8, 1.7][ci])
                _set_cell_borders(cell)
                r = cell.paragraphs[0].add_run(str(d.get(key, "")))
                r.font.size = Pt(9)

    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()
