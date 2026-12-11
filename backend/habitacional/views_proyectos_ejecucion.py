# -*- coding: utf-8 -*-
from __future__ import annotations

import csv
import io
from collections import Counter
from pathlib import Path
from typing import Any

from django.db.models import Count, Q
from django.utils import timezone
from openpyxl import load_workbook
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

    preview_limit = 450
    preview_rows = [dict(zip(headers, row)) for row in rows_clean[:preview_limit]]

    return {
        "nombre_archivo": filename,
        "actualizado_en": timezone.now().isoformat(),
        "fila_encabezado": header_idx + 1,
        "total_filas": total_filas,
        "total_columnas": total_columnas,
        "columnas": headers,
        "distribuciones": distribuciones[:8],
        "metricas_numericas": metricas_numericas[:4],
        "alertas_observaciones": alertas_observaciones[:4],
        "preview_truncado": total_filas > preview_limit,
        "filas": preview_rows,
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
