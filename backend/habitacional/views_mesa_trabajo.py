# -*- coding: utf-8 -*-
from __future__ import annotations

from datetime import timedelta

from django.db.models import Q
from django.utils import timezone
from rest_framework import permissions, serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from .models import TareaMesaTrabajo


class TareaMesaTrabajoSerializer(serializers.ModelSerializer):
    estado_display = serializers.CharField(source="get_estado_display", read_only=True)
    prioridad_display = serializers.CharField(source="get_prioridad_display", read_only=True)
    categoria_display = serializers.CharField(source="get_categoria_display", read_only=True)
    vencida = serializers.SerializerMethodField()

    class Meta:
        model = TareaMesaTrabajo
        fields = [
            "id",
            "titulo",
            "descripcion",
            "estado",
            "estado_display",
            "prioridad",
            "prioridad_display",
            "categoria",
            "categoria_display",
            "fecha_programada",
            "hora_inicio",
            "hora_fin",
            "etiqueta_proyecto",
            "checklist",
            "orden",
            "completada_en",
            "vencida",
            "creado_en",
            "actualizado_en",
        ]
        read_only_fields = ["id", "completada_en", "creado_en", "actualizado_en"]

    def get_vencida(self, obj: TareaMesaTrabajo) -> bool:
        if not obj.fecha_programada or obj.estado == TareaMesaTrabajo.ESTADO_COMPLETADA:
            return False
        return obj.fecha_programada < timezone.localdate()

    def validate_checklist(self, value):
        if value is None:
            return []
        if not isinstance(value, list):
            raise serializers.ValidationError("El checklist debe ser una lista de ítems.")
        limpio = []
        for item in value:
            if not isinstance(item, dict):
                continue
            texto = str(item.get("texto", "")).strip()
            if not texto:
                continue
            limpio.append({
                "texto": texto[:240],
                "hecho": bool(item.get("hecho", False)),
            })
        return limpio


class TareaMesaTrabajoViewSet(viewsets.ModelViewSet):
    """
    Mesa de Trabajo personal del profesional autenticado:
    gestiona sus propias tareas, agenda en calendario y tablero Kanban.
    """

    serializer_class = TareaMesaTrabajoSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        qs = TareaMesaTrabajo.objects.filter(usuario=self.request.user)
        params = self.request.query_params

        estado = params.get("estado", "").strip()
        if estado:
            qs = qs.filter(estado=estado)

        prioridad = params.get("prioridad", "").strip()
        if prioridad:
            qs = qs.filter(prioridad=prioridad)

        categoria = params.get("categoria", "").strip()
        if categoria:
            qs = qs.filter(categoria=categoria)

        mes = params.get("mes", "").strip()
        if mes and len(mes) == 7 and "-" in mes:
            try:
                anio_s, mes_s = mes.split("-")
                qs = qs.filter(fecha_programada__year=int(anio_s), fecha_programada__month=int(mes_s))
            except ValueError:
                pass

        q = params.get("q", "").strip()
        if q:
            qs = qs.filter(
                Q(titulo__icontains=q)
                | Q(descripcion__icontains=q)
                | Q(etiqueta_proyecto__icontains=q)
            )

        return qs

    def perform_create(self, serializer):
        estado = serializer.validated_data.get("estado", TareaMesaTrabajo.ESTADO_PENDIENTE)
        completada_en = timezone.now() if estado == TareaMesaTrabajo.ESTADO_COMPLETADA else None
        serializer.save(usuario=self.request.user, completada_en=completada_en)

    def perform_update(self, serializer):
        instancia = self.get_object()
        nuevo_estado = serializer.validated_data.get("estado", instancia.estado)
        completada_en = instancia.completada_en
        if nuevo_estado == TareaMesaTrabajo.ESTADO_COMPLETADA and not completada_en:
            completada_en = timezone.now()
        elif nuevo_estado != TareaMesaTrabajo.ESTADO_COMPLETADA:
            completada_en = None
        serializer.save(completada_en=completada_en)

    @action(detail=True, methods=["post"])
    def mover(self, request, pk=None):
        """
        Movimiento rápido para drag & drop entre columnas Kanban o reprogramación en Calendario.
        """
        tarea = self.get_object()
        estado = request.data.get("estado")
        orden = request.data.get("orden")
        fecha_programada = request.data.get("fecha_programada", "__OMIT__")

        campos = ["actualizado_en"]
        if estado is not None:
            valid_estados = {c[0] for c in TareaMesaTrabajo.ESTADO_CHOICES}
            if estado not in valid_estados:
                return Response(
                    {"detail": "Estado inválido."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            tarea.estado = estado
            campos.append("estado")
            if estado == TareaMesaTrabajo.ESTADO_COMPLETADA and not tarea.completada_en:
                tarea.completada_en = timezone.now()
                campos.append("completada_en")
            elif estado != TareaMesaTrabajo.ESTADO_COMPLETADA and tarea.completada_en is not None:
                tarea.completada_en = None
                campos.append("completada_en")

        if orden is not None:
            try:
                tarea.orden = max(0, int(orden))
                campos.append("orden")
            except (TypeError, ValueError):
                pass

        if fecha_programada != "__OMIT__":
            if fecha_programada in (None, ""):
                tarea.fecha_programada = None
            else:
                tarea.fecha_programada = fecha_programada
            campos.append("fecha_programada")

        tarea.save(update_fields=campos)
        return Response(self.get_serializer(tarea).data)

    @action(detail=False, methods=["get"])
    def resumen(self, request):
        hoy = timezone.localdate()
        fin_semana = hoy + timedelta(days=7)
        qs = TareaMesaTrabajo.objects.filter(usuario=request.user)
        return Response(
            {
                "total": qs.count(),
                "pendiente": qs.filter(estado=TareaMesaTrabajo.ESTADO_PENDIENTE).count(),
                "en_progreso": qs.filter(estado=TareaMesaTrabajo.ESTADO_EN_PROGRESO).count(),
                "en_revision": qs.filter(estado=TareaMesaTrabajo.ESTADO_EN_REVISION).count(),
                "completada": qs.filter(estado=TareaMesaTrabajo.ESTADO_COMPLETADA).count(),
                "activas": qs.exclude(estado=TareaMesaTrabajo.ESTADO_COMPLETADA).count(),
                "hoy": qs.filter(fecha_programada=hoy).exclude(estado=TareaMesaTrabajo.ESTADO_COMPLETADA).count(),
                "vencidas": qs.filter(fecha_programada__lt=hoy).exclude(estado=TareaMesaTrabajo.ESTADO_COMPLETADA).count(),
                "esta_semana": qs.filter(fecha_programada__gte=hoy, fecha_programada__lte=fin_semana)
                .exclude(estado=TareaMesaTrabajo.ESTADO_COMPLETADA)
                .count(),
            }
        )
