# -*- coding: utf-8 -*-
from __future__ import annotations

from decimal import Decimal
import re

from django.db import transaction
from django.http import HttpResponse
from django.utils import timezone
from rest_framework import parsers, status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import (
    Ahorro,
    Comite,
    ItemLoteRukanAhorro,
    LoteRukanAhorro,
    Persona,
)
from .serializers import (
    ItemLoteRukanAhorroSerializer,
    LoteRukanAhorroDetailSerializer,
    LoteRukanAhorroListSerializer,
)
from .services.rukan_ahorro_nomina import (
    MAXIMO_REGISTROS_POR_LOTE,
    RegistroNominaRukan,
    deduplicate,
    generar_conector_chrome_zip_bytes,
    generar_csv_bytes,
    generar_xlsx_bytes,
    normalizar_rut_busqueda,
    parse_registro,
    parse_uf_decimal,
    read_nomina_uploaded,
)
from .views import IsAdminOrDev


def _mapa_personas_por_rut() -> dict[str, Persona]:
    mapa: dict[str, Persona] = {}
    for p in Persona.objects.select_related("ahorro", "comite").only(
        "id", "rut", "nombre", "comite__nombre", "ahorro__numero_cuenta"
    ):
        key = normalizar_rut_busqueda(p.rut)
        if key:
            mapa[key] = p
    return mapa


def _crear_lote_desde_registros(
    *,
    nombre: str,
    origen: str,
    usuario,
    registros: list[RegistroNominaRukan],
    comite: Comite | None = None,
    mapa_personas: dict[str, Persona] | None = None,
) -> LoteRukanAhorro:
    if not registros:
        raise ValueError("La nómina no contiene registros para procesar.")
    if len(registros) > MAXIMO_REGISTROS_POR_LOTE:
        raise ValueError(
            f"La nómina contiene {len(registros)} registros y supera el máximo permitido ({MAXIMO_REGISTROS_POR_LOTE})."
        )

    if mapa_personas is None:
        mapa_personas = _mapa_personas_por_rut()

    with transaction.atomic():
        lote = LoteRukanAhorro.objects.create(
            nombre=nombre[:255],
            origen=origen,
            comite=comite,
            creado_por=usuario if getattr(usuario, "is_authenticated", False) else None,
            estado=LoteRukanAhorro.ESTADO_PENDIENTE,
        )

        items_bulk: list[ItemLoteRukanAhorro] = []
        for reg in registros:
            persona = mapa_personas.get(normalizar_rut_busqueda(reg.normalizado))
            nombre_socio = reg.nombre_socio or (persona.nombre if persona else "")
            items_bulk.append(
                ItemLoteRukanAhorro(
                    lote=lote,
                    persona=persona,
                    fila_nomina=max(int(reg.fila or 1), 1),
                    nombre_socio=nombre_socio[:255],
                    rut_original=(reg.rut_original or "")[:40],
                    rut_cuerpo=(reg.cuerpo or "")[:16],
                    dv=(reg.dv or "")[:4],
                    rut_normalizado=(reg.normalizado or "")[:20],
                    cuenta_ahorro=(reg.cuenta_ahorro or "")[:60],
                    valido=bool(reg.valido),
                    estado=(
                        ItemLoteRukanAhorro.ESTADO_PENDIENTE
                        if reg.valido
                        else ItemLoteRukanAhorro.ESTADO_OMITIDO
                    ),
                    error=reg.error or "",
                )
            )
        ItemLoteRukanAhorro.objects.bulk_create(items_bulk)
        lote.recalcular_contadores()
    return lote


def _rows_para_exportar(lote: LoteRukanAhorro) -> list[dict]:
    rows = []
    for it in lote.items.all().order_by("fila_nomina", "id"):
        rows.append(
            {
                "fila_nomina": str(it.fila_nomina),
                "rut": it.rut_cuerpo,
                "dv": it.dv,
                "rut_normalizado": it.rut_normalizado,
                "cuenta_ahorro": it.cuenta_ahorro,
                "saldo_uf_mes": it.saldo_uf_mes,
                "saldo_uf_dia": it.saldo_uf_dia,
                "estado": it.estado,
                "error": it.error,
            }
        )
    return rows


class LoteRukanAhorroViewSet(viewsets.ModelViewSet):
    """
    Gestión exclusiva de Administrador SIGEP para lotes de consulta de Saldos UF en RUKAN.
    """

    permission_classes = [IsAdminOrDev]
    pagination_class = None

    def get_queryset(self):
        qs = LoteRukanAhorro.objects.select_related("comite", "creado_por").order_by("-creado_en")
        if self.action == "retrieve":
            return qs.prefetch_related("items")
        return qs

    def list(self, request, *args, **kwargs):
        queryset = self.filter_queryset(self.get_queryset())[:40]
        serializer = self.get_serializer(queryset, many=True)
        return Response(serializer.data)

    def get_serializer_class(self):
        if self.action == "retrieve":
            return LoteRukanAhorroDetailSerializer
        return LoteRukanAhorroListSerializer

    @action(
        detail=False,
        methods=["post"],
        url_path="desde-archivo",
        parser_classes=[parsers.MultiPartParser, parsers.FormParser],
    )
    def desde_archivo(self, request):
        archivo = request.FILES.get("archivo")
        if not archivo:
            return Response(
                {"detail": "Adjunta un archivo Excel (.xlsx), CSV o TXT en el campo 'archivo'."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            raw_bytes = archivo.read()
            registros = read_nomina_uploaded(raw_bytes, archivo.name)
            nombre_lote = (request.data.get("nombre") or "").strip() or archivo.name
            lote = _crear_lote_desde_registros(
                nombre=nombre_lote,
                origen=LoteRukanAhorro.ORIGEN_ARCHIVO,
                usuario=request.user,
                registros=registros,
            )
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        except Exception as exc:
            return Response(
                {"detail": f"No se pudo leer la nómina cargada: {exc}"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        lote_full = LoteRukanAhorro.objects.prefetch_related("items").select_related("comite").get(pk=lote.pk)
        return Response(LoteRukanAhorroDetailSerializer(lote_full).data, status=status.HTTP_201_CREATED)

    @action(detail=False, methods=["post"], url_path="desde-comite")
    def desde_comite(self, request):
        comite_id = request.data.get("comite_id")
        solo_con_cuenta = bool(request.data.get("solo_con_cuenta", False))

        comite_obj = None
        personas_qs = Persona.objects.select_related("ahorro", "comite").order_by("nombre")

        if str(comite_id).strip().lower() not in {"", "todos", "none", "null"}:
            try:
                comite_obj = Comite.objects.get(pk=int(comite_id))
            except (ValueError, TypeError, Comite.DoesNotExist):
                return Response(
                    {"detail": "El comité seleccionado no existe."},
                    status=status.HTTP_404_NOT_FOUND,
                )
            personas_qs = personas_qs.filter(comite=comite_obj)

        mapa_personas: dict[str, Persona] = {}
        registros_raw: list[RegistroNominaRukan] = []

        for idx, p in enumerate(personas_qs, start=1):
            ahorro_obj = getattr(p, "ahorro", None)
            cuenta = (ahorro_obj.numero_cuenta or "").strip() if ahorro_obj else ""
            if solo_con_cuenta and not cuenta:
                continue
            reg = parse_registro(idx, p.rut, None, cuenta, p.nombre)
            registros_raw.append(reg)
            key = normalizar_rut_busqueda(reg.normalizado or p.rut)
            if key:
                mapa_personas[key] = p

        registros = deduplicate(registros_raw)
        if not registros:
            return Response(
                {"detail": "El comité seleccionado no tiene socios con los criterios indicados."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        nombre_base = comite_obj.nombre if comite_obj else "Consolidado Comités SIGEP"
        try:
            lote = _crear_lote_desde_registros(
                nombre=f"Comité · {nombre_base}",
                origen=LoteRukanAhorro.ORIGEN_COMITE,
                usuario=request.user,
                registros=registros,
                comite=comite_obj,
                mapa_personas=mapa_personas,
            )
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        lote_full = LoteRukanAhorro.objects.prefetch_related("items").select_related("comite").get(pk=lote.pk)
        return Response(LoteRukanAhorroDetailSerializer(lote_full).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["patch"], url_path="actualizar-resultados")
    def actualizar_resultados(self, request, pk=None):
        lote = self.get_object()
        resultados = request.data.get("resultados") or []
        estado_lote = request.data.get("estado_lote")

        if not isinstance(resultados, list):
            return Response(
                {"detail": "El campo 'resultados' debe ser una lista."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        valid_states = dict(ItemLoteRukanAhorro.ESTADO_CHOICES)
        now = timezone.now()

        with transaction.atomic():
            items_by_id = {
                it.id: it
                for it in ItemLoteRukanAhorro.objects.filter(
                    lote=lote,
                    id__in=[r.get("id") for r in resultados if isinstance(r, dict) and r.get("id")],
                )
            }
            to_update: list[ItemLoteRukanAhorro] = []
            for entry in resultados:
                if not isinstance(entry, dict):
                    continue
                item = items_by_id.get(entry.get("id"))
                if not item:
                    continue
                nuevo_estado = str(entry.get("estado") or "").strip()
                if nuevo_estado in valid_states:
                    item.estado = nuevo_estado
                if "saldo_uf_mes" in entry:
                    item.saldo_uf_mes = str(entry.get("saldo_uf_mes") or "").strip()[:40]
                if "saldo_uf_dia" in entry:
                    item.saldo_uf_dia = str(entry.get("saldo_uf_dia") or "").strip()[:40]
                if "error" in entry:
                    item.error = str(entry.get("error") or "").strip()
                item.consultado_en = now
                item.actualizado_en = now
                to_update.append(item)

            if to_update:
                ItemLoteRukanAhorro.objects.bulk_update(
                    to_update,
                    ["estado", "saldo_uf_mes", "saldo_uf_dia", "error", "consultado_en", "actualizado_en"],
                )
            lote.recalcular_contadores(estado_forzado=estado_lote)

        return Response(LoteRukanAhorroListSerializer(lote).data)

    @action(detail=True, methods=["patch"], url_path="editar-item")
    def editar_item(self, request, pk=None):
        lote = self.get_object()
        item_id = request.data.get("item_id")
        try:
            item = ItemLoteRukanAhorro.objects.get(lote=lote, pk=int(item_id))
        except (TypeError, ValueError, ItemLoteRukanAhorro.DoesNotExist):
            return Response({"detail": "Registro no encontrado en este lote."}, status=status.HTTP_404_NOT_FOUND)

        rut_val = request.data.get("rut", item.rut_normalizado or item.rut_original)
        dv_val = request.data.get("dv", None)
        cuenta_val = request.data.get("cuenta_ahorro", item.cuenta_ahorro)

        reg = parse_registro(item.fila_nomina, rut_val, dv_val, cuenta_val, item.nombre_socio)
        item.rut_original = (reg.rut_original or "")[:40]
        item.rut_cuerpo = (reg.cuerpo or "")[:16]
        item.dv = (reg.dv or "")[:4]
        item.rut_normalizado = (reg.normalizado or "")[:20]
        item.cuenta_ahorro = (reg.cuenta_ahorro or "")[:60]
        item.valido = reg.valido
        item.error = reg.error
        item.saldo_uf_mes = ""
        item.saldo_uf_dia = ""
        item.estado = (
            ItemLoteRukanAhorro.ESTADO_PENDIENTE
            if reg.valido
            else ItemLoteRukanAhorro.ESTADO_OMITIDO
        )
        if not item.persona_id and reg.normalizado:
            mapa = _mapa_personas_por_rut()
            persona = mapa.get(normalizar_rut_busqueda(reg.normalizado))
            if persona:
                item.persona = persona
                if not item.nombre_socio:
                    item.nombre_socio = persona.nombre[:255]
        item.save()
        lote.recalcular_contadores()

        return Response(
            {
                "lote": LoteRukanAhorroListSerializer(lote).data,
                "item": ItemLoteRukanAhorroSerializer(item).data,
            }
        )

    @action(detail=True, methods=["post"], url_path="reiniciar-pendientes")
    def reiniciar_pendientes(self, request, pk=None):
        lote = self.get_object()
        modo = str(request.data.get("modo") or "fallidos").strip().lower()

        qs = lote.items.filter(valido=True)
        if modo == "fallidos":
            qs = qs.filter(
                estado__in=[
                    ItemLoteRukanAhorro.ESTADO_ERROR,
                    ItemLoteRukanAhorro.ESTADO_SIN_RESULTADO,
                ]
            )

        afectados = qs.update(
            estado=ItemLoteRukanAhorro.ESTADO_PENDIENTE,
            error="",
            saldo_uf_mes="" if modo == "todos" else models_keep_empty(),
            saldo_uf_dia="" if modo == "todos" else models_keep_empty(),
            consultado_en=None,
        ) if modo == "todos" else qs.update(
            estado=ItemLoteRukanAhorro.ESTADO_PENDIENTE,
            error="",
            consultado_en=None,
        )
        lote.recalcular_contadores(estado_forzado=LoteRukanAhorro.ESTADO_PENDIENTE)
        lote_full = LoteRukanAhorro.objects.prefetch_related("items").select_related("comite").get(pk=lote.pk)
        return Response(
            {
                "reiniciados": afectados,
                "lote": LoteRukanAhorroDetailSerializer(lote_full).data,
            }
        )

    @action(detail=True, methods=["post"], url_path="sincronizar-sigep")
    def sincronizar_sigep(self, request, pk=None):
        lote = self.get_object()
        campo_fuente = str(request.data.get("campo_saldo") or "saldo_uf_dia").strip()
        if campo_fuente not in {"saldo_uf_dia", "saldo_uf_mes"}:
            campo_fuente = "saldo_uf_dia"

        mapa_personas = _mapa_personas_por_rut()
        hoy = timezone.localdate()
        actualizados = 0
        sin_coincidencia = 0

        with transaction.atomic():
            for item in lote.items.filter(estado=ItemLoteRukanAhorro.ESTADO_OK):
                raw_primario = getattr(item, campo_fuente) or ""
                raw_secundario = (
                    item.saldo_uf_mes if campo_fuente == "saldo_uf_dia" else item.saldo_uf_dia
                )
                monto_uf = parse_uf_decimal(raw_primario)
                if monto_uf is None:
                    monto_uf = parse_uf_decimal(raw_secundario)
                if monto_uf is None:
                    continue

                persona = item.persona or mapa_personas.get(normalizar_rut_busqueda(item.rut_normalizado))
                if not persona:
                    sin_coincidencia += 1
                    continue

                ahorro_obj, _ = Ahorro.objects.get_or_create(
                    persona=persona,
                    defaults={"ahorro_minimo": Decimal("10.00")},
                )
                if item.cuenta_ahorro:
                    ahorro_obj.numero_cuenta = item.cuenta_ahorro
                if not ahorro_obj.banco:
                    ahorro_obj.banco = "BancoEstado"
                ahorro_obj.monto_actual = monto_uf
                ahorro_obj.fecha_corte = hoy
                minimo = ahorro_obj.ahorro_minimo if ahorro_obj.ahorro_minimo is not None else Decimal("10.00")
                ahorro_obj.insuficiente = monto_uf < minimo
                ahorro_obj.save()

                if not item.persona_id:
                    item.persona = persona
                    item.save(update_fields=["persona"])
                actualizados += 1

            lote.sincronizado_en = timezone.now()
            lote.estado = LoteRukanAhorro.ESTADO_SINCRONIZADO
            lote.save(update_fields=["sincronizado_en", "estado", "actualizado_en"])

        return Response(
            {
                "actualizados": actualizados,
                "sin_coincidencia_sigep": sin_coincidencia,
                "campo_utilizado": campo_fuente,
                "sincronizado_en": lote.sincronizado_en.isoformat(),
                "lote": LoteRukanAhorroListSerializer(lote).data,
            }
        )

    @action(detail=True, methods=["get"], url_path="exportar-csv")
    def exportar_csv(self, request, pk=None):
        lote = self.get_object()
        payload = generar_csv_bytes(_rows_para_exportar(lote))
        slug = re.sub(r"[^a-zA-Z0-9_-]+", "_", lote.nombre).strip("_")[:45] or f"lote_{lote.id}"
        resp = HttpResponse(payload, content_type="text/csv; charset=utf-8")
        resp["Content-Disposition"] = f'attachment; filename="saldos_uf_rukan_{slug}.csv"'
        return resp

    @action(detail=True, methods=["get"], url_path="exportar-xlsx")
    def exportar_xlsx(self, request, pk=None):
        lote = self.get_object()
        payload = generar_xlsx_bytes(_rows_para_exportar(lote))
        slug = re.sub(r"[^a-zA-Z0-9_-]+", "_", lote.nombre).strip("_")[:45] or f"lote_{lote.id}"
        resp = HttpResponse(
            payload,
            content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        )
        resp["Content-Disposition"] = f'attachment; filename="saldos_uf_rukan_{slug}.xlsx"'
        return resp


def models_keep_empty():
    return ""


class DescargarConectorChromeRukanAPIView(APIView):
    """
    Entrega el paquete ZIP de la extensión Chrome Manifest V3 únicamente al Administrador SIGEP.
    """

    permission_classes = [IsAdminOrDev]

    def get(self, request):
        try:
            zip_bytes = generar_conector_chrome_zip_bytes()
        except FileNotFoundError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

        resp = HttpResponse(zip_bytes, content_type="application/zip")
        resp["Content-Disposition"] = 'attachment; filename="sigep-rukan-conector-chrome.zip"'
        return resp
