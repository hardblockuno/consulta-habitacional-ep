# -*- coding: utf-8 -*-
from __future__ import annotations

from datetime import timedelta

from django.utils import timezone
from rest_framework import permissions, serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from .models import ProyectoEnEjecucion, SeguimientoProyectoMatriz


def _usuario_es_admin(user) -> bool:
    if not user or not user.is_authenticated:
        return False
    if user.is_superuser or user.is_staff:
        return True
    perfil = getattr(user, "perfil", None)
    if perfil:
        return bool(getattr(perfil, "es_admin", False) or getattr(perfil, "rol", "") == "admin")
    return False


class IsAdminOrReadOnly(permissions.BasePermission):
    def has_permission(self, request, view):
        if not request.user or not request.user.is_authenticated:
            return False
        if request.method in permissions.SAFE_METHODS:
            return True
        return _usuario_es_admin(request.user)


def _calcular_campos_matriz(obj: SeguimientoProyectoMatriz) -> dict:
    hoy = timezone.localdate()

    fecha_inicio = obj.fecha_inicio_obra
    plazo_total = (obj.plazo_ejecucion_dias or 630) + (obj.dias_prorroga or 0)

    fecha_piloto_ef = obj.fecha_vivienda_piloto
    if not fecha_piloto_ef and fecha_inicio:
        piloto_dias = 120
        if obj.proyecto_ejecucion and obj.proyecto_ejecucion.plazo_piloto_dias:
            piloto_dias = obj.proyecto_ejecucion.plazo_piloto_dias
        fecha_piloto_ef = fecha_inicio + timedelta(days=piloto_dias)

    fecha_termino_ef = obj.fecha_termino_real or obj.fecha_termino_estimada
    if not fecha_termino_ef and fecha_inicio:
        fecha_termino_ef = fecha_inicio + timedelta(days=plazo_total)

    fecha_escrituracion_ef = obj.fecha_escrituracion
    if not fecha_escrituracion_ef and fecha_termino_ef:
        esc_dias = 90
        if obj.proyecto_ejecucion and obj.proyecto_ejecucion.plazo_escrituracion_dias:
            esc_dias = obj.proyecto_ejecucion.plazo_escrituracion_dias
        fecha_escrituracion_ef = fecha_termino_ef + timedelta(days=esc_dias)

    fecha_postventa_ef = obj.fecha_cierre_postventa
    base_postventa = obj.fecha_recepcion_dom or obj.fecha_termino_real or fecha_termino_ef
    if not fecha_postventa_ef and base_postventa:
        fecha_postventa_ef = base_postventa + timedelta(days=120)

    plazo_transcurrido_pct = 0
    if fecha_inicio and fecha_termino_ef and fecha_termino_ef > fecha_inicio:
        total_dias = (fecha_termino_ef - fecha_inicio).days
        trans = max(0, (hoy - fecha_inicio).days)
        plazo_transcurrido_pct = min(100, round((trans / total_dias) * 100))

    # Determinar próximo hito relevante
    hitos_candidatos = []
    if obj.estado in (SeguimientoProyectoMatriz.ESTADO_PREPARACION, SeguimientoProyectoMatriz.ESTADO_POSTULACION):
        if obj.fecha_resolucion_seleccion:
            hitos_candidatos.append(("Selección", obj.fecha_resolucion_seleccion))
        if fecha_inicio:
            hitos_candidatos.append(("Inicio de Obra", fecha_inicio))
    elif obj.estado == SeguimientoProyectoMatriz.ESTADO_EN_EJECUCION:
        if fecha_inicio and hoy < fecha_inicio:
            hitos_candidatos.append(("Inicio de Obra", fecha_inicio))
        if fecha_piloto_ef and hoy <= fecha_piloto_ef:
            hitos_candidatos.append(("Vivienda Piloto", fecha_piloto_ef))
        if fecha_termino_ef:
            hitos_candidatos.append(("Término de Obra", fecha_termino_ef))
    elif obj.estado == SeguimientoProyectoMatriz.ESTADO_RECEPCION:
        if obj.fecha_recepcion_dom:
            hitos_candidatos.append(("Recepción DOM", obj.fecha_recepcion_dom))
        if fecha_escrituracion_ef:
            hitos_candidatos.append(("Escrituración CBR", fecha_escrituracion_ef))
    elif obj.estado == SeguimientoProyectoMatriz.ESTADO_POSTVENTA:
        if fecha_postventa_ef:
            hitos_candidatos.append(("Cierre Postventa", fecha_postventa_ef))

    if (
        obj.fecha_vencimiento_subsidio
        and obj.estado
        not in (
            SeguimientoProyectoMatriz.ESTADO_FINALIZADO,
            SeguimientoProyectoMatriz.ESTADO_PAUSADO,
        )
    ):
        hitos_candidatos.append(("Vencimiento Subsidio", obj.fecha_vencimiento_subsidio))

    proximo_hito = ""
    dias_restantes_hito = None
    if hitos_candidatos:
        hitos_candidatos.sort(key=lambda h: h[1])
        # Prioriza el primer hito futuro, o el último si ya venció
        futuros = [h for h in hitos_candidatos if h[1] >= hoy]
        elegido = futuros[0] if futuros else hitos_candidatos[-1]
        proximo_hito = elegido[0]
        dias_restantes_hito = (elegido[1] - hoy).days

    dias_vencimiento_subsidio = (
        (obj.fecha_vencimiento_subsidio - hoy).days
        if obj.fecha_vencimiento_subsidio
        else None
    )

    return {
        "fecha_piloto_ef": fecha_piloto_ef.isoformat() if fecha_piloto_ef else None,
        "fecha_termino_ef": fecha_termino_ef.isoformat() if fecha_termino_ef else None,
        "fecha_escrituracion_ef": fecha_escrituracion_ef.isoformat() if fecha_escrituracion_ef else None,
        "fecha_postventa_ef": fecha_postventa_ef.isoformat() if fecha_postventa_ef else None,
        "plazo_transcurrido_pct": plazo_transcurrido_pct,
        "proximo_hito": proximo_hito,
        "dias_restantes_hito": dias_restantes_hito,
        "dias_vencimiento_subsidio": dias_vencimiento_subsidio,
    }


class SeguimientoProyectoMatrizSerializer(serializers.ModelSerializer):
    estado_display = serializers.CharField(source="get_estado_display", read_only=True)
    decreto_display = serializers.CharField(source="get_decreto_display", read_only=True)
    calculados = serializers.SerializerMethodField()

    class Meta:
        model = SeguimientoProyectoMatriz
        fields = [
            "id",
            "nombre",
            "codigo",
            "comuna",
            "decreto",
            "decreto_display",
            "viviendas",
            "entidad_constructora",
            "estado",
            "estado_display",
            "fecha_ingreso_banco",
            "fecha_resolucion_seleccion",
            "fecha_inicio_subsidio",
            "fecha_vencimiento_subsidio",
            "fecha_inicio_obra",
            "fecha_vivienda_piloto",
            "fecha_termino_estimada",
            "fecha_termino_real",
            "fecha_recepcion_dom",
            "fecha_escrituracion",
            "fecha_cierre_postventa",
            "plazo_ejecucion_dias",
            "dias_prorroga",
            "avance_fisico_pct",
            "observaciones",
            "proyecto_ejecucion",
            "comite",
            "orden",
            "calculados",
            "actualizado_en",
        ]

    def get_calculados(self, obj):
        return _calcular_campos_matriz(obj)


def _sincronizar_desde_ejecucion() -> dict:
    creados = 0
    actualizados = 0
    for proy in ProyectoEnEjecucion.objects.select_related("comite").all():
        datos_base = proy.datos_base or {}
        viviendas = int(datos_base.get("total_filas") or 0)
        comuna = proy.comite.comuna if proy.comite else ""
        decreto = proy.comite.decreto if proy.comite else "DS49"

        existente = SeguimientoProyectoMatriz.objects.filter(proyecto_ejecucion=proy).first()
        if not existente:
            existente = SeguimientoProyectoMatriz.objects.filter(nombre__iexact=proy.nombre).first()

        if not existente:
            SeguimientoProyectoMatriz.objects.create(
                nombre=proy.nombre,
                codigo=proy.codigo or "",
                comuna=comuna,
                decreto=decreto,
                viviendas=viviendas,
                estado=proy.estado if proy.estado in dict(SeguimientoProyectoMatriz.ESTADO_CHOICES) else SeguimientoProyectoMatriz.ESTADO_EN_EJECUCION,
                fecha_resolucion_seleccion=proy.fecha_resolucion_seleccion,
                fecha_inicio_obra=proy.fecha_inicio_obra,
                fecha_termino_estimada=proy.fecha_termino_estimada,
                plazo_ejecucion_dias=proy.plazo_ejecucion_dias or 630,
                dias_prorroga=proy.dias_prorroga or 0,
                avance_fisico_pct=proy.avance_fisico_pct or 0,
                proyecto_ejecucion=proy,
                comite=proy.comite,
            )
            creados += 1
        else:
            changed = False
            if not existente.proyecto_ejecucion_id:
                existente.proyecto_ejecucion = proy
                changed = True
            if proy.fecha_inicio_obra and not existente.fecha_inicio_obra:
                existente.fecha_inicio_obra = proy.fecha_inicio_obra
                changed = True
            if proy.fecha_resolucion_seleccion and not existente.fecha_resolucion_seleccion:
                existente.fecha_resolucion_seleccion = proy.fecha_resolucion_seleccion
                changed = True
            if proy.fecha_termino_estimada and not existente.fecha_termino_estimada:
                existente.fecha_termino_estimada = proy.fecha_termino_estimada
                changed = True
            if viviendas and not existente.viviendas:
                existente.viviendas = viviendas
                changed = True
            if float(proy.avance_fisico_pct or 0) > float(existente.avance_fisico_pct or 0):
                existente.avance_fisico_pct = proy.avance_fisico_pct
                changed = True
            if changed:
                existente.save()
                actualizados += 1
    return {"creados": creados, "actualizados": actualizados}


class MatrizProyectosViewSet(viewsets.ModelViewSet):
    queryset = SeguimientoProyectoMatriz.objects.select_related("proyecto_ejecucion", "comite").all()
    serializer_class = SeguimientoProyectoMatrizSerializer
    permission_classes = [IsAdminOrReadOnly]

    def list(self, request, *args, **kwargs):
        if SeguimientoProyectoMatriz.objects.count() == 0 and ProyectoEnEjecucion.objects.exists():
            _sincronizar_desde_ejecucion()
        return super().list(request, *args, **kwargs)

    @action(detail=False, methods=["post"], url_path="sincronizar")
    def sincronizar(self, request):
        if not _usuario_es_admin(request.user):
            return Response(
                {"detail": "Solo el administrador puede sincronizar proyectos."},
                status=status.HTTP_403_FORBIDDEN,
            )
        resumen = _sincronizar_desde_ejecucion()
        return Response(resumen, status=status.HTTP_200_OK)
