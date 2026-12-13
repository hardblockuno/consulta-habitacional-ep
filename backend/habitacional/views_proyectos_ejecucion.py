# -*- coding: utf-8 -*-
from __future__ import annotations

import csv
import io
import re
from collections import Counter
from datetime import date, timedelta
from pathlib import Path
from typing import Any

from django.db.models import Count, Q
from django.http import HttpResponse
from django.utils import timezone
from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from rest_framework import parsers, status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from .models import (
    ActividadCalendarioProyecto,
    Comite,
    DocumentoProyectoEjecucion,
    HitoProyectoEjecucion,
    PendienteProyectoEjecucion,
    ProyectoEnEjecucion,
)
from .serializers import (
    ActividadCalendarioProyectoSerializer,
    DocumentoProyectoEjecucionSerializer,
    HitoProyectoEjecucionSerializer,
    PendienteProyectoEjecucionSerializer,
    ProyectoEnEjecucionSerializer,
)
from .services.minutas_proyecto import (
    asistir_redaccion_minuta,
    generar_minuta_docx_bytes,
)
from .views import IsAdminOrDev


def _cell_str(v: Any) -> str:
    if v is None:
        return ""
    if isinstance(v, float) and v.is_integer():
        return str(int(v))
    return str(v).strip()


def _parse_number(val: str) -> float | None:
    s = val.replace("%", "").replace("$", "").strip()
    if not s:
        return None
    if "," in s and "." in s:
        s = s.replace(".", "").replace(",", ".")
    elif "," in s:
        s = s.replace(",", ".")
    try:
        return float(s)
    except ValueError:
        return None


def _detectar_fila_encabezado(non_empty_rows: list[tuple]) -> int:
    """Elige la fila con mayor densidad de encabezados reales en las primeras 10 filas."""
    best_idx = 0
    best_score = -1
    for idx, row in enumerate(non_empty_rows[:10]):
        filled = [i for i, c in enumerate(row) if _cell_str(c)]
        if not filled:
            continue
        score = len(filled)
        # Penalizar si parece fila de título único o datos puramente numéricos
        if len(filled) == 1:
            score -= 10
        if score > best_score:
            best_score = score
            best_idx = idx
    return best_idx


def _normalizar_encabezados(raw_headers: list[Any], sample_rows: list[list[str]]) -> tuple[list[str], list[int]]:
    """
    Elimina columnas completamente vacías al final y asigna nombres legibles
    a columnas sin título (ej. DV tras RUT o CÓNYUGE antes de RUT CONYUGE).
    """
    max_cols = len(raw_headers)
    active_indices: list[int] = []
    for i in range(max_cols):
        h = _cell_str(raw_headers[i])
        has_data = any(i < len(r) and _cell_str(r[i]) != "" for r in sample_rows)
        if h or has_data:
            active_indices.append(i)

    headers: list[str] = []
    seen: dict[str, int] = {}
    for pos, orig_idx in enumerate(active_indices):
        raw_name = _cell_str(raw_headers[orig_idx])
        if not raw_name:
            prev_name = headers[-1].upper() if headers else ""
            next_raw = (
                _cell_str(raw_headers[active_indices[pos + 1]]).upper()
                if pos + 1 < len(active_indices)
                else ""
            )
            if "RUT" in prev_name and "CONYUGE" not in prev_name:
                raw_name = "DV"
            elif "RUT CONYUGE" in next_raw or "RUT CÓNYUGE" in next_raw:
                raw_name = "CONYUGE"
            else:
                raw_name = f"Columna_{orig_idx + 1}"

        base = raw_name
        if base in seen:
            seen[base] += 1
            raw_name = f"{base} ({seen[base]})"
        else:
            seen[base] = 1
        headers.append(raw_name)

    return headers, active_indices


def analizar_base_datos_proyecto(raw_bytes: bytes, filename: str) -> dict:
    ext = Path(filename or "").suffix.lower()
    raw_non_empty: list[list[str]] = []

    if ext in {".xlsx", ".xlsm", ".xltx", ".xltm"}:
        wb = load_workbook(io.BytesIO(raw_bytes), read_only=True, data_only=True)
        # Priorizar hoja principal ("BASE...") sobre hojas auxiliares como ANEXO A/C o ELIMINADOS
        sheet_name = wb.active.title
        for name in wb.sheetnames:
            up = name.upper()
            if "BASE" in up and "ELIMINAD" not in up:
                sheet_name = name
                break
        ws = wb[sheet_name]
        for r in ws.iter_rows(values_only=True):
            if r and any(_cell_str(c) for c in r):
                raw_non_empty.append([_cell_str(c) for c in r])
        wb.close()
        if not raw_non_empty:
            raise ValueError("La planilla está vacía.")
    else:
        text = raw_bytes.decode("utf-8-sig", errors="replace")
        lines = [ln for ln in text.splitlines() if ln.strip()]
        if not lines:
            raise ValueError("El archivo CSV/TXT está vacío.")
        try:
            dialect = csv.Sniffer().sniff("\n".join(lines[:5]), delimiters=";,\t|")
        except Exception:
            class _Semi(csv.excel):
                delimiter = ";" if ";" in lines[0] else ","
            dialect = _Semi
        for r in csv.reader(lines, dialect):
            if r and any(_cell_str(c) for c in r):
                raw_non_empty.append([_cell_str(c) for c in r])

    header_idx = _detectar_fila_encabezado(raw_non_empty)
    raw_header_row = raw_non_empty[header_idx]
    body_raw = raw_non_empty[header_idx + 1 :]
    headers, active_indices = _normalizar_encabezados(raw_header_row, body_raw[:50])

    rows_clean: list[list[str]] = []
    for r in body_raw:
        row_vals = [r[i] if i < len(r) else "" for i in active_indices]
        if any(row_vals):
            rows_clean.append(row_vals)

    total_filas = len(rows_clean)
    total_columnas = len(headers)

    # Detectar columnas categóricas (ej. etapa, comité, nómina de oferta, RSH, tipo vivienda) y numéricas
    distribuciones: list[dict] = []
    metricas_numericas: list[dict] = []
    alertas_observaciones: list[dict] = []

    priority_keywords = (
        "nomina",
        "oferta",
        "etapa",
        "comite",
        "comité",
        "estado",
        "tipo de vivienda",
        "rsh",
        "banco",
        "tipo fam",
        "subir",
        "pendiente",
    )

    for col_idx, col_name in enumerate(headers):
        valores = [r[col_idx] for r in rows_clean if r[col_idx]]
        if not valores:
            continue

        col_low = col_name.lower()

        # Capturar observaciones o bloqueos distintos de OK/NO para resumen ejecutivo
        if any(k in col_low for k in ("observacion", "observación", "subir al sistema", "pendientes")):
            especiales = [
                v for v in valores if v.strip().upper() not in {"OK", "NO", "SI", "SÍ", "-"}
            ]
            if especiales:
                top_obs = Counter(especiales).most_common(10)
                alertas_observaciones.append(
                    {
                        "columna": col_name,
                        "total_casos": len(especiales),
                        "detalle": [{"texto": k, "total": v} for k, v in top_obs],
                    }
                )

        nums = [_parse_number(v) for v in valores]
        valid_nums = [n for n in nums if n is not None]

        # Tratar RSH, ETAPA, GRUP FAM como categorías aunque sean numéricas
        es_categorica_forzada = any(
            k in col_low for k in ("rsh", "etapa", "grup fam", "minvu conecta")
        )

        if (
            not es_categorica_forzada
            and len(valid_nums) >= max(1, int(len(valores) * 0.7))
            and len(valid_nums) > 0
        ):
            if any(
                k in col_low
                for k in (
                    "rut",
                    "run",
                    "dv",
                    "digito",
                    "dígito",
                    "folio",
                    "cuenta",
                    "telefono",
                    "fono",
                    "id",
                    "n°",
                    "nº",
                    "edad",
                    "año",
                    "codigo",
                    "código",
                    "rol",
                )
            ):
                continue
            metricas_numericas.append(
                {
                    "columna": col_name,
                    "cantidad": len(valid_nums),
                    "suma": round(sum(valid_nums), 2),
                    "promedio": round(sum(valid_nums) / len(valid_nums), 2),
                    "min": round(min(valid_nums), 2),
                    "max": round(max(valid_nums), 2),
                }
            )
        else:
            unicos = Counter(valores)
            if 1 < len(unicos) <= 18:
                prioridad = 0 if any(k in col_low for k in priority_keywords) else 1
                distribuciones.append(
                    {
                        "columna": col_name,
                        "_prioridad": prioridad,
                        "valores": [
                            {"etiqueta": k, "total": v}
                            for k, v in unicos.most_common(10)
                        ],
                    }
                )

    distribuciones.sort(key=lambda d: d["_prioridad"])
    for d in distribuciones:
        d.pop("_prioridad", None)

    # --- INTELIGENCIA OPERATIVA DEL PROYECTO ---
    def _find_col(*keywords: str) -> str | None:
        for h in headers:
            hl = h.lower()
            if any(k in hl for k in keywords):
                return h
        return None

    col_etapa = _find_col("etapa")
    col_oferta = _find_col("nomina de oferta", "nómina de oferta", "oferta")
    col_subir = _find_col("subir al sistema")
    col_pend_doc = _find_col("pendientes documentos", "pendientes")
    col_obs = _find_col("observaciones", "observación")
    col_tipo_viv = _find_col("tipo de vivienda", "tipo vivienda")
    col_disc = _find_col("discapacidad")
    col_neuro = _find_col("neurodivergencia")
    col_jire = _find_col("jire", "jjire", "campamento")
    col_comite = _find_col("comité procedencia", "comite procedencia", "comite")
    col_rsh = _find_col("rsh")
    col_etnia = _find_col("etnia")
    col_excepcion = _find_col("excepcion", "excepción")
    col_sexo = _find_col("sexo")
    col_banco = _find_col("banco")
    col_comuna = _find_col("comuna")
    col_rut = _find_col("rut")
    col_nombre = _find_col("nombre")

    row_dicts = [dict(zip(headers, row)) for row in rows_clean]

    def _is_oferta(rd: dict) -> bool:
        if not col_oferta:
            return False
        v = str(rd.get(col_oferta, "")).strip().upper()
        return "OFERTA" in v or "PEND" in v

    def _has_bloqueo(rd: dict) -> bool:
        for c in (col_subir, col_pend_doc, col_obs):
            if not c:
                continue
            val = str(rd.get(c, "")).strip()
            if val and val.upper() not in {"OK", "NO", "SI", "SÍ", "-"}:
                return True
        return False

    # 1. Matriz Etapa x Estado de Selección
    matriz_etapas: list[dict] = []
    if col_etapa:
        etapas_map: dict[str, dict] = {}
        for rd in row_dicts:
            et = str(rd.get(col_etapa, "")).strip() or "Sin etapa"
            if et not in etapas_map:
                etapas_map[et] = {"etapa": et, "seleccionados": 0, "oferta": 0, "total": 0}
            etapas_map[et]["total"] += 1
            if _is_oferta(rd):
                etapas_map[et]["oferta"] += 1
            else:
                etapas_map[et]["seleccionados"] += 1
        for item in sorted(etapas_map.values(), key=lambda x: (len(x["etapa"]), x["etapa"])):
            t = item["total"]
            item["pct_seleccionado"] = round((item["seleccionados"] / t) * 100, 1) if t else 0
            matriz_etapas.append(item)

    # 2. Semáforo de Habilitación
    semaforo = {
        "seleccionados": 0,
        "oferta_listos": 0,
        "con_bloqueo": 0,
    }
    for rd in row_dicts:
        bloqueo = _has_bloqueo(rd)
        oferta = _is_oferta(rd)
        if bloqueo:
            semaforo["con_bloqueo"] += 1
        elif oferta:
            semaforo["oferta_listos"] += 1
        else:
            semaforo["seleccionados"] += 1

    # 3. Radar Social y Subsidios Especiales
    def _match_movilidad(rd: dict) -> bool:
        txt = " ".join(
            str(rd.get(c, "")).upper() for c in (col_tipo_viv, col_disc, col_obs) if c
        )
        return "MOVILIDAD REDUCIDA" in txt

    def _match_disc(rd: dict) -> bool:
        v_d = str(rd.get(col_disc, "")).strip().upper() if col_disc else ""
        v_t = str(rd.get(col_tipo_viv, "")).strip().upper() if col_tipo_viv else ""
        return v_d.startswith("SI") or "DISCAPACIDAD" in v_t or "DISC " in v_t

    def _match_neuro(rd: dict) -> bool:
        v_n = str(rd.get(col_neuro, "")).strip().upper() if col_neuro else ""
        v_t = str(rd.get(col_tipo_viv, "")).strip().upper() if col_tipo_viv else ""
        return v_n.startswith("SI") or "NEURODIVERG" in v_t

    def _match_grupo_fam(rd: dict) -> bool:
        v_t = str(rd.get(col_tipo_viv, "")).strip().upper() if col_tipo_viv else ""
        v_e = str(rd.get(col_excepcion, "")).strip().upper() if col_excepcion else ""
        return "GRUPO FAMILIAR" in v_t or "GRUPO FAMILIAR" in v_e

    def _match_jire(rd: dict) -> bool:
        v_j = str(rd.get(col_jire, "")).strip().upper() if col_jire else ""
        v_c = str(rd.get(col_comite, "")).strip().upper() if col_comite else ""
        return v_j.startswith("SI") or "JIRE" in v_c

    def _match_rsh_40(rd: dict) -> bool:
        if not col_rsh:
            return False
        n = _parse_number(str(rd.get(col_rsh, "")))
        return n is not None and n <= 40

    def _match_etnia(rd: dict) -> bool:
        v_et = str(rd.get(col_etnia, "")).strip().upper() if col_etnia else ""
        v_ex = str(rd.get(col_excepcion, "")).strip().upper() if col_excepcion else ""
        return (bool(v_et) and v_et not in {"NO", "NINGUNA", "NINGUNO", "-"}) or (
            "INDIGENA" in v_ex or "MAPUCHE" in v_ex
        )

    radar_social = [
        {"id": "movilidad", "label": "Movilidad reducida", "total": sum(1 for r in row_dicts if _match_movilidad(r))},
        {"id": "discapacidad", "label": "Discapacidad", "total": sum(1 for r in row_dicts if _match_disc(r))},
        {"id": "neurodivergencia", "label": "Neurodivergencia", "total": sum(1 for r in row_dicts if _match_neuro(r))},
        {"id": "grupo_familiar", "label": "Grupo Familiar", "total": sum(1 for r in row_dicts if _match_grupo_fam(r))},
        {"id": "jire", "label": "Campamento Jiré", "total": sum(1 for r in row_dicts if _match_jire(r))},
        {"id": "rsh_40", "label": "RSH <= 40%", "total": sum(1 for r in row_dicts if _match_rsh_40(r))},
        {"id": "etnia", "label": "Pueblos Originarios", "total": sum(1 for r in row_dicts if _match_etnia(r))},
    ]
    radar_social = [r for r in radar_social if r["total"] > 0]

    # 4. Detector de Higiene de Datos
    higiene_datos: list[dict] = []
    if col_sexo:
        bad_sexo = sum(
            1 for r in row_dicts
            if str(r.get(col_sexo, "")).strip().upper() not in {"F", "M", ""}
        )
        if bad_sexo:
            higiene_datos.append({
                "id": "bad_sexo",
                "columna": col_sexo,
                "descripcion": "Valores no estándar en Sexo (distintos de F/M)",
                "total": bad_sexo,
            })
    if col_banco:
        bad_banco = sum(
            1 for r in row_dicts
            if str(r.get(col_banco, "")).strip().upper() in {"", "FALTA", "SIN DATO", "NO"}
        )
        if bad_banco:
            higiene_datos.append({
                "id": "bad_banco",
                "columna": col_banco,
                "descripcion": "Registros sin banco o marcados como FALTA",
                "total": bad_banco,
            })
    if col_comuna:
        bad_comuna = sum(
            1 for r in row_dicts
            if any(err in str(r.get(col_comuna, "")).strip().upper() for err in ("LONCHOCHE", "LONCCCHE"))
        )
        if bad_comuna:
            higiene_datos.append({
                "id": "bad_comuna",
                "columna": col_comuna,
                "descripcion": "Errores tipográficos en Comuna (ej. LONCHOCHE)",
                "total": bad_comuna,
            })
    if col_rut:
        bad_rut = sum(1 for r in row_dicts if not str(r.get(col_rut, "")).strip())
        if bad_rut:
            higiene_datos.append({
                "id": "bad_rut",
                "columna": col_rut,
                "descripcion": "Registros sin RUT informado",
                "total": bad_rut,
            })

    preview_limit = 450
    preview_rows = row_dicts[:preview_limit]

    return {
        "nombre_archivo": filename,
        "actualizado_en": timezone.now().isoformat(),
        "fila_encabezado": header_idx + 1,
        "total_filas": total_filas,
        "total_columnas": total_columnas,
        "columnas": headers,
        "meta_columnas": {
            "etapa": col_etapa,
            "oferta": col_oferta,
            "subir": col_subir,
            "pendientes": col_pend_doc,
            "observaciones": col_obs,
            "tipo_vivienda": col_tipo_viv,
            "discapacidad": col_disc,
            "neurodivergencia": col_neuro,
            "jire": col_jire,
            "comite": col_comite,
            "rsh": col_rsh,
            "etnia": col_etnia,
            "excepcion": col_excepcion,
            "sexo": col_sexo,
            "banco": col_banco,
            "comuna": col_comuna,
            "rut": col_rut,
            "nombre": col_nombre,
        },
        "matriz_etapas": matriz_etapas,
        "semaforo_habilitacion": semaforo,
        "radar_social": radar_social,
        "higiene_datos": higiene_datos,
        "distribuciones": distribuciones[:8],
        "metricas_numericas": metricas_numericas[:4],
        "alertas_observaciones": alertas_observaciones[:4],
        "preview_truncado": total_filas > preview_limit,
        "filas": preview_rows,
    }


def _calcular_comparativo_bases(anterior: dict | None, nueva: dict) -> dict | None:
    if not anterior or not anterior.get("filas"):
        return None
    meta_prev = anterior.get("meta_columnas") or {}
    meta_new = nueva.get("meta_columnas") or {}

    def _key_for(rd: dict, meta: dict) -> str:
        c_rut = meta.get("rut") or "RUT"
        c_nom = meta.get("nombre") or "NOMBRE"
        rut_val = str(rd.get(c_rut, "")).strip().upper()
        if rut_val:
            return f"R:{rut_val}"
        return f"N:{str(rd.get(c_nom, '')).strip().upper()}"

    prev_map = {_key_for(r, meta_prev): r for r in anterior.get("filas", []) if _key_for(r, meta_prev) not in {"R:", "N:"}}
    new_map = {_key_for(r, meta_new): r for r in nueva.get("filas", []) if _key_for(r, meta_new) not in {"R:", "N:"}}

    nuevos = len(set(new_map.keys()) - set(prev_map.keys()))
    retirados = len(set(prev_map.keys()) - set(new_map.keys()))

    col_of_prev = meta_prev.get("oferta")
    col_of_new = meta_new.get("oferta")
    pasaron_a_ok = 0
    if col_of_prev and col_of_new:
        for k in set(prev_map.keys()) & set(new_map.keys()):
            was_of = "OFERTA" in str(prev_map[k].get(col_of_prev, "")).upper()
            now_of = "OFERTA" in str(new_map[k].get(col_of_new, "")).upper()
            if was_of and not now_of:
                pasaron_a_ok += 1

    return {
        "archivo_anterior": anterior.get("nombre_archivo", ""),
        "fecha_anterior": anterior.get("actualizado_en", ""),
        "total_anterior": anterior.get("total_filas", 0),
        "total_actual": nueva.get("total_filas", 0),
        "diferencia_filas": (nueva.get("total_filas", 0) or 0) - (anterior.get("total_filas", 0) or 0),
        "nuevos": nuevos,
        "retirados": retirados,
        "pasaron_a_seleccionados": pasaron_a_ok,
    }


class ProyectoEnEjecucionViewSet(viewsets.ModelViewSet):
    permission_classes = [IsAdminOrDev]
    pagination_class = None
    serializer_class = ProyectoEnEjecucionSerializer

    def get_queryset(self):
        return (
            ProyectoEnEjecucion.objects.select_related("comite")
            .annotate(
                total_hitos=Count("hitos", distinct=True),
                total_documentos=Count("documentos", distinct=True),
                total_actividades=Count("actividades", distinct=True),
                total_pendientes=Count(
                    "pendientes",
                    filter=~Q(pendientes__estado=PendienteProyectoEjecucion.ESTADO_RESUELTO),
                    distinct=True,
                ),
            )
            .order_by("nombre")
        )

    def perform_create(self, serializer):
        comite = serializer.validated_data.get("comite")
        nombre = serializer.validated_data.get("nombre", "").strip()
        if not comite and nombre:
            comite = Comite.objects.filter(nombre__iexact=nombre).first()
        serializer.save(creado_por=self.request.user, comite=comite)

    @action(
        detail=True,
        methods=["post"],
        url_path="subir-base-datos",
        parser_classes=[parsers.MultiPartParser, parsers.FormParser],
    )
    def subir_base_datos(self, request, pk=None):
        proyecto = self.get_object()
        archivo = request.FILES.get("archivo")
        if not archivo:
            return Response(
                {"detail": "Adjunta una planilla Excel (.xlsx) o CSV en el campo 'archivo'."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        try:
            datos_base = analizar_base_datos_proyecto(archivo.read(), archivo.name)
            comparativo = _calcular_comparativo_bases(proyecto.datos_base, datos_base)
            if comparativo:
                datos_base["comparativo_anterior"] = comparativo
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        except Exception as exc:
            return Response(
                {"detail": f"No se pudo procesar la planilla: {exc}"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        proyecto.datos_base = datos_base
        proyecto.save(update_fields=["datos_base", "actualizado_en"])
        return Response(ProyectoEnEjecucionSerializer(self.get_queryset().get(pk=proyecto.pk)).data)

    @action(detail=True, methods=["post"], url_path="asistir-minuta")
    def asistir_minuta(self, request, pk=None):
        proyecto = self.get_object()
        titulo_hito = str(request.data.get("titulo_hito") or "MINUTA CEREMONIA INICIO DE OBRA").strip()
        fecha_minuta = str(request.data.get("fecha_minuta") or date.today().isoformat()).strip()
        notas_terreno = str(request.data.get("notas_terreno") or "").strip()
        borrador = asistir_redaccion_minuta(
            proyecto=proyecto,
            titulo_hito=titulo_hito,
            fecha_minuta=fecha_minuta,
            notas_terreno=notas_terreno,
        )
        return Response(borrador)

    @action(detail=True, methods=["post"], url_path="exportar-minuta-docx")
    def exportar_minuta_docx(self, request, pk=None):
        proyecto = self.get_object()
        data = request.data if isinstance(request.data, dict) else {}
        payload = generar_minuta_docx_bytes(proyecto, data)
        slug = re.sub(r"[^a-zA-Z0-9_-]+", "_", str(data.get("titulo_hito") or proyecto.nombre)).strip("_")[:45] or "minuta"
        resp = HttpResponse(
            payload,
            content_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        )
        resp["Content-Disposition"] = f'attachment; filename="{slug}.docx"'
        return resp

    @action(detail=True, methods=["post"], url_path="inicializar-cronograma-pas")
    def inicializar_cronograma_pas(self, request, pk=None):
        proyecto = self.get_object()
        inicio = proyecto.fecha_inicio_obra or date(2026, 12, 18)
        if not proyecto.fecha_inicio_obra:
            proyecto.fecha_inicio_obra = inicio
            proyecto.save(update_fields=["fecha_inicio_obra", "actualizado_en"])

        def _tercer_jueves(year: int, month: int) -> date:
            d = date(year, month, 1)
            # weekday(): lunes=0 ... jueves=3
            offset = (3 - d.weekday()) % 7
            return d + timedelta(days=offset + 14)

        def _add_months(base: date, offset_months: int) -> date:
            total_m = (base.month - 1) + offset_months
            y = base.year + (total_m // 12)
            m = (total_m % 12) + 1
            return _tercer_jueves(y, m)

        plantilla_pas = [
            (1, "Inicio de Obra / Firma Acta Entrega de Terreno", "hito"),
            (2, "Taller de Socialización Técnico-Social y Elección de Colores", "reunion"),
            (3, "Charla Legal Art. 150 CC (Patrimonio Reservado) y Deberes/Derechos", "reunion"),
            (4, "1ª Mesa Trimestral (Cruce Avance Obra vs PAS)", "reunion"),
            (5, "Hito Vivienda Piloto + Visitas Guiadas por Comité/Etapa", "visita_obra"),
            (6, "Taller de Obra Gruesa", "visita_obra"),
            (7, "Charla Prevención de Incendios, Calefacción y Cuidado Equipamiento", "reunion"),
            (8, "2ª Mesa Trimestral (Avance Obra vs PAS)", "reunion"),
            (9, "Taller Uso, Cuidado de la Vivienda y Garantías DS49", "reunion"),
            (10, "Definición y Votación de Criterios de Asignación de Viviendas", "reunion"),
            (11, "Asignación Prioritaria de Viviendas Especiales (Mov. Reducida / Disc.)", "hito"),
            (12, "3ª Mesa Trimestral + Validación de Reemplazos", "reunion"),
            (13, "Taller de Redes Sociales y Servicios Comunales", "reunion"),
            (14, "Taller de Terminaciones", "visita_obra"),
            (15, "Votación Nombre de Villa, Calles y Pasajes", "reunion"),
            (16, "4ª Mesa Trimestral + Asignación Formal de Viviendas (Manzana/Lote)", "hito"),
            (17, "Elección de Líderes por Sector y Consulta Nuevo Barrio (CNB)", "reunion"),
            (18, "Taller de Mudanza, Ampliaciones y Procedimiento Postventa SIGEP", "reunion"),
            (19, "5ª Mesa Trimestral + Inicio Carpeta Antecedentes Escrituración", "reunion"),
            (20, "Revisión Final Vivienda a Vivienda (Cartilla F1 Social/Técnico)", "inspeccion"),
            (21, "Cierre de Obras, Recepción y Ceremonia Entrega de Llaves", "hito"),
        ]

        existentes = set(
            proyecto.actividades.filter(mes_numero__isnull=False).values_list("mes_numero", flat=True)
        )
        creadas = []
        for mes_num, titulo, tipo in plantilla_pas:
            if mes_num in existentes:
                continue
            fecha_act = inicio if mes_num == 1 else _add_months(inicio, mes_num - 1)
            creadas.append(
                ActividadCalendarioProyecto(
                    proyecto=proyecto,
                    titulo=titulo,
                    fecha_inicio=fecha_act,
                    tipo=tipo,
                    estado=(
                        ActividadCalendarioProyecto.ESTADO_PROGRAMADA
                    ),
                    mes_numero=mes_num,
                    es_hito_pas=True,
                )
            )

        if creadas:
            ActividadCalendarioProyecto.objects.bulk_create(creadas)

        actividades = ActividadCalendarioProyectoSerializer(
            proyecto.actividades.all().order_by("fecha_inicio", "mes_numero", "id"),
            many=True,
        ).data
        return Response({"creadas": len(creadas), "actividades": actividades})

    @action(detail=True, methods=["get"], url_path="exportar-cronograma-xlsx")
    def exportar_cronograma_xlsx(self, request, pk=None):
        proyecto = self.get_object()
        wb = Workbook()
        ws = wb.active
        ws.title = "CRONOGRAMA"

        fill_dark = PatternFill("solid", fgColor="18181B")
        fill_sub = PatternFill("solid", fgColor="F4F4F5")
        font_white = Font(color="FFFFFF", bold=True, size=10)
        font_bold = Font(bold=True, size=10)
        thin = Side(style="thin", color="D4D4D8")
        b_all = Border(top=thin, bottom=thin, left=thin, right=thin)

        inicio = proyecto.fecha_inicio_obra
        res_sel = proyecto.fecha_resolucion_seleccion
        piloto_date = (inicio + timedelta(days=proyecto.plazo_piloto_dias)) if inicio else None
        exec_total_dias = proyecto.plazo_ejecucion_dias + proyecto.dias_prorroga
        fin_obra = (inicio + timedelta(days=exec_total_dias)) if inicio else None
        fin_esc = (fin_obra + timedelta(days=proyecto.plazo_escrituracion_dias)) if fin_obra else None

        ws["A1"] = f"{proyecto.nombre.upper()} · CRONOGRAMA MAESTRO DE EJECUCIÓN"
        ws["A1"].font = Font(bold=True, size=12)

        plazos_rows = [
            ["INICIO DE OBRA", inicio.strftime("%d-%m-%Y") if inicio else "Por definir", "Días prórroga:", proyecto.dias_prorroga],
            ["PLAZO INICIO OBRA SELECCIÓN (90d)", (res_sel + timedelta(days=90)).strftime("%d-%m-%Y") if res_sel else "—", "Avance físico:", f"{proyecto.avance_fisico_pct}%"],
            [f"VIVIENDA PILOTO ({proyecto.plazo_piloto_dias}d)", piloto_date.strftime("%d-%m-%Y") if piloto_date else "—", "Avance financiero:", f"{proyecto.avance_financiero_pct}%"],
            [f"TÉRMINO EJECUCIÓN ({exec_total_dias}d)", fin_obra.strftime("%d-%m-%Y") if fin_obra else "—", "Estado:", proyecto.get_estado_display()],
            [f"ESCRITURACIÓN CBR (+{proyecto.plazo_escrituracion_dias}d)", fin_esc.strftime("%d-%m-%Y") if fin_esc else "—", "", ""],
        ]
        for r in plazos_rows:
            ws.append(r)
        for row in ws.iter_rows(min_row=2, max_row=6):
            row[0].font = font_bold
            row[0].fill = fill_sub
            for c in row[:4]:
                c.border = b_all

        ws.append([])
        headers_t = ["Mes / N°", "Fecha", "Tipo", "Actividad / Hito", "Estado", "Asistencia", "Acta", "Fotos", "Responsable"]
        ws.append(headers_t)
        header_row_idx = ws.max_row
        for c in ws[header_row_idx]:
            c.fill = fill_dark
            c.font = font_white
            c.alignment = Alignment(horizontal="center", vertical="center")

        for idx, act in enumerate(proyecto.actividades.all().order_by("fecha_inicio", "mes_numero", "id"), 1):
            ws.append([
                act.mes_numero or idx,
                act.fecha_inicio.strftime("%d-%m-%Y") if act.fecha_inicio else "",
                act.get_tipo_display(),
                act.titulo,
                act.get_estado_display(),
                "SI" if act.verificador_asistencia else "NO",
                "SI" if act.verificador_acta else "NO",
                "SI" if act.verificador_fotos else "NO",
                act.responsable or "",
            ])

        for row in ws.iter_rows(min_row=header_row_idx, max_row=ws.max_row):
            for c in row:
                c.border = b_all
                c.alignment = Alignment(vertical="center", wrap_text=True)

        for col, w in [("A", 10), ("B", 14), ("C", 20), ("D", 46), ("E", 16), ("F", 11), ("G", 10), ("H", 10), ("I", 20)]:
            ws.column_dimensions[col].width = w

        out = io.BytesIO()
        wb.save(out)
        slug = re.sub(r"[^a-zA-Z0-9_-]+", "_", proyecto.nombre).strip("_")[:40] or "proyecto"
        resp = HttpResponse(
            out.getvalue(),
            content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        )
        resp["Content-Disposition"] = f'attachment; filename="CRONOGRAMA_MAESTRO_{slug}.xlsx"'
        return resp


class HitoProyectoEjecucionViewSet(viewsets.ModelViewSet):
    permission_classes = [IsAdminOrDev]
    pagination_class = None
    serializer_class = HitoProyectoEjecucionSerializer

    def get_queryset(self):
        qs = HitoProyectoEjecucion.objects.all().order_by("fecha", "id")
        proyecto_id = self.request.query_params.get("proyecto")
        if proyecto_id:
            qs = qs.filter(proyecto_id=proyecto_id)
        return qs


class DocumentoProyectoEjecucionViewSet(viewsets.ModelViewSet):
    permission_classes = [IsAdminOrDev]
    pagination_class = None
    serializer_class = DocumentoProyectoEjecucionSerializer
    parser_classes = [parsers.MultiPartParser, parsers.FormParser, parsers.JSONParser]

    def get_queryset(self):
        qs = DocumentoProyectoEjecucion.objects.all().order_by("-fecha_documento", "-creado_en")
        proyecto_id = self.request.query_params.get("proyecto")
        jerarquia = self.request.query_params.get("jerarquia")
        if proyecto_id:
            qs = qs.filter(proyecto_id=proyecto_id)
        if jerarquia and jerarquia != "todas":
            qs = qs.filter(jerarquia=jerarquia)
        return qs

    def perform_create(self, serializer):
        archivo = self.request.FILES.get("archivo")
        nombre_archivo = archivo.name if archivo else serializer.validated_data.get("nombre_archivo", "")
        serializer.save(subido_por=self.request.user, nombre_archivo=nombre_archivo[:255])


class ActividadCalendarioProyectoViewSet(viewsets.ModelViewSet):
    permission_classes = [IsAdminOrDev]
    pagination_class = None
    serializer_class = ActividadCalendarioProyectoSerializer

    def get_queryset(self):
        qs = ActividadCalendarioProyecto.objects.all().order_by("fecha_inicio", "hora", "id")
        proyecto_id = self.request.query_params.get("proyecto")
        if proyecto_id:
            qs = qs.filter(proyecto_id=proyecto_id)
        return qs


class PendienteProyectoEjecucionViewSet(viewsets.ModelViewSet):
    permission_classes = [IsAdminOrDev]
    pagination_class = None
    serializer_class = PendienteProyectoEjecucionSerializer

    def get_queryset(self):
        qs = PendienteProyectoEjecucion.objects.all().order_by("estado", "fecha_limite", "-creado_en")
        proyecto_id = self.request.query_params.get("proyecto")
        if proyecto_id:
            qs = qs.filter(proyecto_id=proyecto_id)
        return qs
