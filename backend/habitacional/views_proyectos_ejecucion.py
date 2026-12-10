# -*- coding: utf-8 -*-
from __future__ import annotations

import csv
import io
from collections import Counter
from pathlib import Path
from typing import Any

from django.db.models import Count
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
    ProyectoEnEjecucion,
)
from .serializers import (
    ActividadCalendarioProyectoSerializer,
    DocumentoProyectoEjecucionSerializer,
    HitoProyectoEjecucionSerializer,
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


def analizar_base_datos_proyecto(raw_bytes: bytes, filename: str) -> dict:
    ext = Path(filename or "").suffix.lower()
    headers: list[str] = []
    rows_clean: list[list[str]] = []

    if ext in {".xlsx", ".xlsm", ".xltx", ".xltm"}:
        wb = load_workbook(io.BytesIO(raw_bytes), read_only=True, data_only=True)
        ws = wb.active
        all_rows = list(ws.iter_rows(values_only=True))
        wb.close()
        non_empty = [r for r in all_rows if r and any(_cell_str(c) for c in r)]
        if not non_empty:
            raise ValueError("La planilla está vacía.")
        headers = [_cell_str(c) or f"Columna_{i + 1}" for i, c in enumerate(non_empty[0])]
        for r in non_empty[1:]:
            rows_clean.append([_cell_str(r[i]) if i < len(r) else "" for i in range(len(headers))])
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
        parsed = list(csv.reader(lines, dialect))
        headers = [_cell_str(c) or f"Columna_{i + 1}" for i, c in enumerate(parsed[0])]
        for r in parsed[1:]:
            if not r or not any(_cell_str(c) for c in r):
                continue
            rows_clean.append([_cell_str(r[i]) if i < len(r) else "" for i in range(len(headers))])

    total_filas = len(rows_clean)
    total_columnas = len(headers)

    # Detectar columnas categóricas (ej. estado, etapa, tipología, comuna) y numéricas (avance, monto, uf)
    distribuciones: list[dict] = []
    metricas_numericas: list[dict] = []

    for col_idx, col_name in enumerate(headers):
        valores = [r[col_idx] for r in rows_clean if r[col_idx]]
        if not valores:
            continue

        nums = [_parse_number(v) for v in valores]
        valid_nums = [n for n in nums if n is not None]

        if len(valid_nums) >= max(1, int(len(valores) * 0.7)) and len(valid_nums) > 0:
            # Ignorar columnas que parecen RUT/teléfono/folio por promedio gigante sin decimales si hay muchas
            if any(k in col_name.lower() for k in ("rut", "run", "folio", "cuenta", "telefono", "id")):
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
            if 1 < len(unicos) <= 12:
                distribuciones.append(
                    {
                        "columna": col_name,
                        "valores": [
                            {"etiqueta": k, "total": v}
                            for k, v in unicos.most_common(8)
                        ],
                    }
                )

    preview_limit = 200
    preview_rows = [
        dict(zip(headers, row))
        for row in rows_clean[:preview_limit]
    ]

    return {
        "nombre_archivo": filename,
        "actualizado_en": timezone.now().isoformat(),
        "total_filas": total_filas,
        "total_columnas": total_columnas,
        "columnas": headers,
        "distribuciones": distribuciones[:4],
        "metricas_numericas": metricas_numericas[:4],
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
