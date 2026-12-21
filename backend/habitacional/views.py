import logging
import os
import tempfile
from contextlib import contextmanager
from decimal import Decimal, InvalidOperation

from django.contrib.auth import authenticate
from django.contrib.auth.models import User
from django.db import transaction
from django.db.models import Avg, Count, Prefetch, Q
from django.utils import timezone
from rest_framework import mixins, parsers, permissions, status, viewsets
from rest_framework.authtoken.models import Token
from rest_framework.decorators import action
from rest_framework.pagination import PageNumberPagination
from rest_framework.response import Response
from rest_framework.views import APIView

logger = logging.getLogger(__name__)

from .models import (
    Ahorro,
    Alerta,
    CaracterizacionSocial,
    Comite,
    CorreoConstructora,
    Documento,
    ImportacionExcel,
    PerfilUsuario,
    Persona,
    TicketPostventa,
    ItemTicketPostventa,
    SugerenciaFeedback,
)
from .serializers import (
    AlertaSerializer,
    ComiteSerializer,
    CorreoConstructoraSerializer,
    ImportacionExcelSerializer,
    PerfilUsuarioSerializer,
    PersonaDetailSerializer,
    PersonaListSerializer,
    TicketPostventaSerializer,
    UsuarioRegistroSerializer,
    SugerenciaFeedbackSerializer,
)
from .services.excel_importer import (
    ImportacionError,
    importar_excel,
    importar_observaciones_excel,
    preanalizar_excel,
)
from .services.rukan_ai import (
    RukanAIConfigurationError,
    RukanAIError,
    RukanAIQuotaError,
    extraer_rukan_con_ia,
    rukan_ai_status,
)


@contextmanager
def _archivo_local_temporal(field_file, uploaded_file=None):
    """Devuelve una ruta local legible por pandas, compatible con disco local y Cloudinary/S3."""
    try:
        local_path = field_file.path
        if local_path and os.path.exists(local_path):
            yield local_path
            return
    except (NotImplementedError, AttributeError, ValueError):
        pass

    nombre = getattr(field_file, "name", "") or getattr(uploaded_file, "name", "") or "planilla.xlsx"
    _, ext = os.path.splitext(nombre)
    ext = ext if ext.lower() in {".xlsx", ".xls"} else ".xlsx"

    tmp = tempfile.NamedTemporaryFile(suffix=ext, delete=False)
    tmp_path = tmp.name
    try:
        if uploaded_file is not None:
            try:
                uploaded_file.seek(0)
            except Exception:
                pass
            for chunk in uploaded_file.chunks() if hasattr(uploaded_file, "chunks") else [uploaded_file.read()]:
                tmp.write(chunk)
        else:
            with field_file.open("rb") as src:
                while True:
                    bloque = src.read(65536)
                    if not bloque:
                        break
                    tmp.write(bloque)
        tmp.close()
        yield tmp_path
    finally:
        try:
            tmp.close()
        except Exception:
            pass
        if os.path.exists(tmp_path):
            try:
                os.remove(tmp_path)
            except OSError:
                pass


class ComiteViewSet(viewsets.ModelViewSet):
    permission_classes = [permissions.IsAuthenticated]
    serializer_class = ComiteSerializer
    pagination_class = None

    def get_queryset(self):
        queryset = (
            Comite.objects.annotate(total_personas=Count("personas"))
            .order_by("nombre")
        )
        q = self.request.query_params.get("q", "").strip()
        comuna = self.request.query_params.get("comuna", "").strip()
        decreto = self.request.query_params.get("decreto", "").strip()
        if q:
            queryset = queryset.filter(Q(nombre__icontains=q) | Q(comuna__icontains=q))
        if comuna:
            queryset = queryset.filter(comuna__icontains=comuna)
        if decreto:
            queryset = queryset.filter(decreto__iexact=decreto)
        return queryset

    @transaction.atomic
    def destroy(self, request, *args, **kwargs):
        comite = self.get_object()
        personas_count = comite.personas.count()
        nombre_comite = comite.nombre
        comite.personas.all().delete()
        comite.delete()
        return Response(
            {
                "detail": f"Comité '{nombre_comite}' y {personas_count} registros de socios asociados han sido eliminados correctamente.",
                "comite_eliminado": nombre_comite,
                "personas_eliminadas": personas_count,
            },
            status=status.HTTP_200_OK,
        )


class PersonaViewSet(viewsets.ReadOnlyModelViewSet):
    def get_serializer_class(self):
        if self.action == "retrieve":
            return PersonaDetailSerializer
        return PersonaListSerializer

    def get_queryset(self):
        base_qs = (
            Persona.objects.select_related(
                "comite",
                "caracterizacion_social",
                "rsh",
                "ahorro",
                "postulacion",
            )
            .annotate(alertas_activas=Count("alertas", filter=Q(alertas__activa=True)))
        )

        if self.action == "retrieve":
            return base_qs.prefetch_related(
                "documentos",
                "observaciones",
                Prefetch(
                    "alertas",
                    queryset=Alerta.objects.select_related("persona__comite"),
                ),
            )

        queryset = base_qs
        q = self.request.query_params.get("q", "").strip()
        estado = self.request.query_params.get("estado", "").strip()
        comite = self.request.query_params.get("comite", "").strip()
        filtro = self.request.query_params.get("filtro", "").strip()
        if q:
            queryset = queryset.filter(
                Q(rut__icontains=q)
                | Q(nombre__icontains=q)
                | Q(telefono__icontains=q)
                | Q(comite__nombre__icontains=q)
            )
        if estado:
            queryset = queryset.filter(estado_general=estado)
        if comite:
            queryset = queryset.filter(comite__nombre__icontains=comite)
        if filtro == "cedulas_revision":
            queryset = queryset.filter(
                documentos__tipo=Documento.TIPO_CEDULA,
                documentos__estado__in=[
                    Documento.ESTADO_VENCIDO,
                    Documento.ESTADO_POR_VENCER,
                ],
            ).distinct()
        elif filtro == "adultos_mayores":
            queryset = queryset.filter(persona_mayor=True)
        elif filtro == "discapacidad":
            queryset = queryset.filter(discapacidad=True)
        elif filtro == "etnia":
            queryset = filter_personas_con_etnia(queryset)
        elif filtro == "unipersonal":
            queryset = filter_personas_unipersonales(queryset)
        return queryset

    @action(detail=False, methods=["get"], url_path="buscar")
    def buscar(self, request):
        queryset = self.get_queryset()
        page = self.paginate_queryset(queryset)
        if page is not None:
            serializer = self.get_serializer(page, many=True)
            return self.get_paginated_response(serializer.data)
        serializer = self.get_serializer(queryset, many=True)
        return Response(serializer.data)


class ImportarExcelAPIView(APIView):
    parser_classes = [parsers.MultiPartParser, parsers.FormParser]

    def post(self, request):
        archivo = request.FILES.get("archivo")
        if not archivo:
            return Response(
                {"detail": "Debes adjuntar un archivo Excel en el campo 'archivo'."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            ahorro_minimo = Decimal(request.data.get("ahorro_minimo") or "10")
        except (InvalidOperation, TypeError):
            return Response(
                {"detail": "ahorro_minimo debe ser un número válido."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        decreto = str(request.data.get("decreto") or "DS49").strip().upper()
        if decreto not in dict(Comite.DECRETO_CHOICES):
            decreto = Comite.DECRETO_DS49

        try:
            importacion = ImportacionExcel.objects.create(
                archivo=archivo,
                nombre_archivo=archivo.name,
                decreto=decreto,
            )
        except Exception as exc:
            logger.exception("Error al inicializar registro de importación: %s", exc)
            return Response(
                {"detail": f"No se pudo guardar el archivo adjunto: {str(exc)}"},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )

        todas_las_hojas = str(request.data.get("todas_las_hojas") or "").strip().lower() in {
            "1",
            "true",
            "si",
            "yes",
        }
        usar_columna_comite = str(
            request.data.get("usar_columna_comite") or ""
        ).strip().lower() in {"1", "true", "si", "yes"}
        proyecto_nombre = str(request.data.get("proyecto_nombre") or "").strip()

        try:
            with _archivo_local_temporal(importacion.archivo, archivo) as archivo_path:
                resultado = importar_excel(
                    importacion=importacion,
                    archivo_path=archivo_path,
                    comite_nombre=request.data.get("comite_nombre", "").strip(),
                    proyecto_nombre=proyecto_nombre,
                    comuna=request.data.get("comuna", "").strip(),
                    ahorro_minimo=ahorro_minimo,
                    decreto=decreto,
                    todas_las_hojas=todas_las_hojas,
                    usar_columna_comite=usar_columna_comite,
                )
        except ImportacionError as exc:
            importacion.estado = ImportacionExcel.ESTADO_ERROR
            importacion.errores = [{"fila": None, "error": str(exc)}]
            importacion.finalizado_en = timezone.now()
            importacion.save(
                update_fields=["estado", "errores", "finalizado_en", "actualizado_en"]
            )
            return Response(
                ImportacionExcelSerializer(importacion).data,
                status=status.HTTP_400_BAD_REQUEST,
            )
        except Exception as exc:
            logger.exception("Error inesperado al importar planilla Excel %s: %s", importacion.nombre_archivo, exc)
            importacion.estado = ImportacionExcel.ESTADO_ERROR
            importacion.errores = [{"fila": None, "error": f"Error inesperado al procesar la planilla: {str(exc)}"}]
            importacion.finalizado_en = timezone.now()
            importacion.save(
                update_fields=["estado", "errores", "finalizado_en", "actualizado_en"]
            )
            return Response(
                ImportacionExcelSerializer(importacion).data,
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )

        serializer = ImportacionExcelSerializer(resultado)
        return Response(serializer.data, status=status.HTTP_201_CREATED)


class PreanalizarExcelAPIView(APIView):
    permission_classes = [permissions.IsAuthenticated]
    parser_classes = [parsers.MultiPartParser, parsers.FormParser]

    def post(self, request):
        archivo = request.FILES.get("archivo")
        if not archivo:
            return Response(
                {"detail": "Debes adjuntar un archivo Excel en el campo 'archivo'."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        decreto = str(request.data.get("decreto") or "DS49").strip().upper()
        todas_las_hojas = str(request.data.get("todas_las_hojas") or "").strip().lower() in {
            "1",
            "true",
            "si",
            "yes",
        }

        try:
            with _archivo_local_temporal(archivo, archivo) as archivo_path:
                resultado = preanalizar_excel(
                    archivo_path=archivo_path,
                    nombre_archivo=archivo.name,
                    decreto=decreto,
                    todas_las_hojas=todas_las_hojas,
                )
            return Response(resultado, status=status.HTTP_200_OK)
        except ImportacionError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        except Exception as exc:
            logger.exception("Error preanalizando Excel %s: %s", archivo.name, exc)
            return Response(
                {"detail": f"No se pudo pre-analizar la planilla: {str(exc)}"},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )


class ImportarObservacionesExcelAPIView(APIView):
    parser_classes = [parsers.MultiPartParser, parsers.FormParser]

    def post(self, request):
        archivo = request.FILES.get("archivo")
        if not archivo:
            return Response(
                {"detail": "Debes adjuntar un archivo Excel en el campo 'archivo'."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            importacion = ImportacionExcel.objects.create(
                archivo=archivo,
                nombre_archivo=archivo.name,
            )
        except Exception as exc:
            logger.exception("Error al inicializar registro de observaciones: %s", exc)
            return Response(
                {"detail": f"No se pudo guardar el archivo adjunto: {str(exc)}"},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )

        try:
            with _archivo_local_temporal(importacion.archivo, archivo) as archivo_path:
                resultado = importar_observaciones_excel(
                    importacion=importacion,
                    archivo_path=archivo_path,
                    comite_nombre=request.data.get("comite_nombre", "").strip(),
                )
        except ImportacionError as exc:
            importacion.estado = ImportacionExcel.ESTADO_ERROR
            importacion.errores = [{"fila": None, "error": str(exc)}]
            importacion.finalizado_en = timezone.now()
            importacion.save(
                update_fields=["estado", "errores", "finalizado_en", "actualizado_en"]
            )
            return Response(
                ImportacionExcelSerializer(importacion).data,
                status=status.HTTP_400_BAD_REQUEST,
            )
        except Exception as exc:
            logger.exception("Error inesperado en observaciones Excel %s: %s", importacion.nombre_archivo, exc)
            importacion.estado = ImportacionExcel.ESTADO_ERROR
            importacion.errores = [{"fila": None, "error": f"Error inesperado al procesar observaciones: {str(exc)}"}]
            importacion.finalizado_en = timezone.now()
            importacion.save(
                update_fields=["estado", "errores", "finalizado_en", "actualizado_en"]
            )
            return Response(
                ImportacionExcelSerializer(importacion).data,
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )

        serializer = ImportacionExcelSerializer(resultado)
        return Response(serializer.data, status=status.HTTP_201_CREATED)


class RukanAIExtractionAPIView(APIView):
    parser_classes = [parsers.MultiPartParser, parsers.FormParser]

    def post(self, request):
        archivo = request.FILES.get("archivo")
        if not archivo:
            return Response(
                {"detail": "Debes adjuntar un PDF Rukan en el campo 'archivo'."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            resultado = extraer_rukan_con_ia(archivo, archivo.name)
        except RukanAIConfigurationError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
        except RukanAIQuotaError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_429_TOO_MANY_REQUESTS)
        except RukanAIError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        return Response(resultado, status=status.HTTP_200_OK)


class RukanAIStatusAPIView(APIView):
    def get(self, request):
        try:
            return Response(rukan_ai_status())
        except RukanAIConfigurationError as exc:
            return Response(
                {"provider": "unknown", "available": False, "message": str(exc)},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )


class DashboardResumenAPIView(APIView):
    def get(self, request):
        comite = request.query_params.get("comite", "").strip()
        return Response(dashboard_resumen_data(comite=comite))


class AlertaViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    serializer_class = AlertaSerializer

    def get_queryset(self):
        queryset = Alerta.objects.select_related("persona", "persona__comite")
        activa = self.request.query_params.get("activa", "1")
        severidad = self.request.query_params.get("severidad", "").strip()
        tipo = self.request.query_params.get("tipo", "").strip()
        q = self.request.query_params.get("q", "").strip()
        comite = self.request.query_params.get("comite", "").strip()
        if activa in {"1", "true", "True"}:
            queryset = queryset.filter(activa=True)
        if severidad:
            queryset = queryset.filter(severidad=severidad)
        if tipo:
            queryset = queryset.filter(tipo=tipo)
        if comite:
            queryset = queryset.filter(persona__comite__nombre__icontains=comite)
        if q:
            queryset = queryset.filter(
                Q(titulo__icontains=q)
                | Q(detalle__icontains=q)
                | Q(persona__nombre__icontains=q)
                | Q(persona__rut__icontains=q)
                | Q(persona__comite__nombre__icontains=q)
            )
        return queryset


class ReportesResumenAPIView(APIView):
    def get(self, request):
        comite = request.query_params.get("comite", "").strip()
        resumen = dashboard_resumen_data(comite=comite)
        resumen["documentos"] = list(
            Documento.objects.values("tipo", "estado")
            .annotate(total=Count("id"))
            .order_by("tipo", "estado")
        )
        resumen["alertas_por_tipo"] = list(
            Alerta.objects.filter(activa=True)
            .values("tipo", "severidad")
            .annotate(total=Count("id"))
            .order_by("tipo", "severidad")
        )
        return Response(resumen)


def dashboard_resumen_data(comite=None):
    personas = Persona.objects.all()
    alertas_activas = Alerta.objects.filter(activa=True)
    if comite:
        personas = personas.filter(comite__nombre__iexact=comite)
        alertas_activas = alertas_activas.filter(persona__comite__nombre__iexact=comite)

    # 1. MÉTRICAS GLOBALES: 1 sola consulta SQL agregada
    metricas = personas.aggregate(
        total_personas=Count("id"),
        personas_aptas=Count("id", filter=Q(estado_general=Persona.ESTADO_APTA)),
        observadas=Count("id", filter=Q(estado_general=Persona.ESTADO_OBSERVADA)),
        bloqueadas=Count("id", filter=Q(estado_general=Persona.ESTADO_BLOQUEADA)),
        personas_mayores=Count("id", filter=Q(persona_mayor=True)),
        discapacidad=Count("id", filter=Q(discapacidad=True)),
        rsh_sobre_40=Count("id", filter=Q(rsh__porcentaje__gt=40)),
        ahorro_insuficiente=Count("id", filter=Q(ahorro__insuficiente=True)),
        cedulas_vencidas=Count(
            "documentos",
            filter=Q(
                documentos__tipo=Documento.TIPO_CEDULA,
                documentos__estado=Documento.ESTADO_VENCIDO,
            ),
        ),
        cedulas_revision=Count(
            "documentos",
            filter=Q(
                documentos__tipo=Documento.TIPO_CEDULA,
                documentos__estado__in=[
                    Documento.ESTADO_VENCIDO,
                    Documento.ESTADO_POR_VENCER,
                ],
            ),
        ),
    )

    alertas_metricas = alertas_activas.aggregate(
        criticas=Count("id", filter=Q(severidad=Alerta.SEVERIDAD_CRITICA)),
        preventivas=Count("id", filter=Q(severidad=Alerta.SEVERIDAD_PREVENTIVA)),
    )

    # 2. Precálculos agrupados por comité en 2 consultas únicas (Etnia y Unipersonal)
    etnias_por_comite = dict(
        filter_personas_con_etnia(Persona.objects.all())
        .values("comite_id")
        .annotate(c=Count("id"))
        .values_list("comite_id", "c")
    )
    unip_por_comite = dict(
        filter_personas_unipersonales(Persona.objects.all())
        .values("comite_id")
        .annotate(c=Count("id"))
        .values_list("comite_id", "c")
    )

    # 3. Resumen por comité: 1 sola consulta SQL con agregaciones
    comites_qs = (
        Comite.objects.annotate(
            total_personas=Count("personas"),
            aptas=Count("personas", filter=Q(personas__estado_general=Persona.ESTADO_APTA)),
            observadas=Count("personas", filter=Q(personas__estado_general=Persona.ESTADO_OBSERVADA)),
            bloqueadas=Count("personas", filter=Q(personas__estado_general=Persona.ESTADO_BLOQUEADA)),
            personas_mayores=Count("personas", filter=Q(personas__persona_mayor=True)),
            discapacidad=Count("personas", filter=Q(personas__discapacidad=True)),
            rsh_preferente=Count("personas", filter=Q(personas__rsh__porcentaje__lte=40)),
            ahorro_promedio=Avg(
                "personas__ahorro__monto_actual",
                filter=Q(personas__ahorro__monto_actual__gt=0),
            ),
            cedulas_revision=Count(
                "personas__documentos",
                filter=Q(
                    personas__documentos__tipo=Documento.TIPO_CEDULA,
                    personas__documentos__estado__in=[
                        Documento.ESTADO_VENCIDO,
                        Documento.ESTADO_POR_VENCER,
                    ],
                ),
            ),
        )
        .order_by("nombre")
    )

    comites_resumen = []
    for c in comites_qs:
        c_total = c.total_personas
        if c_total == 0:
            continue
        comites_resumen.append(
            {
                "id": c.id,
                "nombre": c.nombre,
                "comuna": c.comuna,
                "decreto": getattr(c, "decreto", "DS49") or "DS49",
                "decreto_display": c.get_decreto_display() if hasattr(c, "get_decreto_display") else "DS49",
                "total_personas": c_total,
                "aptas": c.aptas,
                "observadas": c.observadas,
                "bloqueadas": c.bloqueadas,
                "porcentaje_aptos": round((c.aptas / c_total) * 100) if c_total > 0 else 0,
                "personas_mayores": c.personas_mayores,
                "discapacidad": c.discapacidad,
                "etnia": etnias_por_comite.get(c.id, 0),
                "unipersonales": unip_por_comite.get(c.id, 0),
                "rsh_preferente": c.rsh_preferente,
                "ahorro_promedio_uf": round(float(c.ahorro_promedio or 0), 1),
                "cedulas_revision": c.cedulas_revision,
            }
        )

    return {
        "comite_filtrado": comite or None,
        "total_personas": metricas["total_personas"] or 0,
        "personas_aptas": metricas["personas_aptas"] or 0,
        "observadas": metricas["observadas"] or 0,
        "bloqueadas": metricas["bloqueadas"] or 0,
        "personas_mayores": metricas["personas_mayores"] or 0,
        "discapacidad": metricas["discapacidad"] or 0,
        "etnia": filter_personas_con_etnia(personas).count(),
        "unipersonales": filter_personas_unipersonales(personas).count(),
        "hijos_revision_18": count_personas_con_hijos_revision(personas),
        "cedulas_revision": metricas["cedulas_revision"] or 0,
        "rsh_sobre_40": metricas["rsh_sobre_40"] or 0,
        "ahorro_insuficiente": metricas["ahorro_insuficiente"] or 0,
        "cedulas_vencidas": metricas["cedulas_vencidas"] or 0,
        "alertas_criticas": alertas_metricas["criticas"] or 0,
        "alertas_preventivas": alertas_metricas["preventivas"] or 0,
        "por_comite": list(
            personas.values("comite__nombre")
            .annotate(total=Count("id"))
            .order_by("-total")[:10]
        ),
        "por_estado": list(
            personas.values("estado_general")
            .annotate(total=Count("id"))
            .order_by("estado_general")
        ),
        "comites_resumen": comites_resumen,
    }


def filter_personas_con_etnia(queryset):
    return (
        queryset.exclude(etnia__isnull=True)
        .exclude(etnia__exact="")
        .exclude(etnia__iexact="no")
        .exclude(etnia__iexact="ninguna")
        .exclude(etnia__iexact="ninguno")
        .exclude(etnia__iexact="sin dato")
        .exclude(etnia__iexact="no aplica")
        .exclude(etnia__iexact="no informado")
        .exclude(etnia__iexact="no informada")
    )


def filter_personas_unipersonales(queryset):
    return queryset.filter(
        Q(caracterizacion_social__integrantes=1)
        | Q(caracterizacion_social__grupo_familiar__icontains="unipersonal")
        | Q(caracterizacion_social__tipo_familia__icontains="unipersonal")
        | Q(caracterizacion_social__grupo_familiar__icontains="persona sola")
        | Q(caracterizacion_social__tipo_familia__icontains="persona sola")
    ).distinct()


def count_personas_con_hijos_revision(personas):
    # Consulta liviana: solo descarga la columna JSON hijos evitando instanciar modelos completos
    return sum(
        1
        for hijos in CaracterizacionSocial.objects.filter(persona__in=personas).values_list("hijos", flat=True)
        if hijos and any(h.get("requiere_revision_documental") for h in hijos if isinstance(h, dict))
    )



class PostventaPagination(PageNumberPagination):
    page_size = 24
    page_size_query_param = "page_size"
    max_page_size = 300


class TicketPostventaViewSet(viewsets.ModelViewSet):
    queryset = TicketPostventa.objects.all().prefetch_related("items")
    serializer_class = TicketPostventaSerializer
    pagination_class = PostventaPagination
    parser_classes = [parsers.MultiPartParser, parsers.FormParser, parsers.JSONParser]

    def get_permissions(self):
        if self.action in {"destroy", "despachar_constructora"}:
            return [permissions.IsAuthenticated()]
        return [permissions.AllowAny()]

    def destroy(self, request, *args, **kwargs):
        ticket = TicketPostventa.objects.prefetch_related("items").get(pk=self.get_object().pk)
        archivos = []
        for it in ticket.items.all():
            if it.foto:
                archivos.append(it.foto)
        if ticket.foto:
            archivos.append(ticket.foto)

        ticket.delete()

        for archivo in archivos:
            try:
                archivo.storage.delete(archivo.name)
            except Exception as exc:
                logger.warning("No se pudo limpiar archivo %s al eliminar ticket: %s", archivo.name, exc)

        return Response(status=status.HTTP_204_NO_CONTENT)

    def get_queryset(self):
        queryset = super().get_queryset().prefetch_related("items")
        estado = self.request.query_params.get("estado", "").strip()
        urgencia = self.request.query_params.get("urgencia", "").strip()
        despachado = self.request.query_params.get("despachado", "").strip().lower()
        q = self.request.query_params.get("q", "").strip()

        if estado:
            queryset = queryset.filter(estado=estado)
        if urgencia:
            queryset = queryset.filter(urgencia=urgencia)
        if despachado in {"1", "true", "si"}:
            queryset = queryset.filter(despachado_constructora=True)
        elif despachado in {"0", "false", "no"}:
            queryset = queryset.filter(despachado_constructora=False)
        if q:
            queryset = queryset.filter(
                Q(codigo__icontains=q)
                | Q(rut__icontains=q)
                | Q(nombre__icontains=q)
                | Q(telefono__icontains=q)
                | Q(email__icontains=q)
                | Q(comite_nombre__icontains=q)
                | Q(vivienda_direccion__icontains=q)
                | Q(recinto__icontains=q)
                | Q(descripcion__icontains=q)
            )
        return queryset

    @transaction.atomic
    def create(self, request, *args, **kwargs):
        import json
        import uuid
        from django.core.files.base import ContentFile
        from django.db import IntegrityError
        from .services.image_optimizer import optimizar_imagen_postventa

        if hasattr(request.data, "dict"):
            data = request.data.dict()
        else:
            data = dict(request.data)

        # Optimizar todas las fotografías entrantes antes de guardarlas (máx 1400px, JPEG progresivo)
        fotos_optimizadas = {}
        for k, v in request.FILES.items():
            optimizada = optimizar_imagen_postventa(v)
            fotos_optimizadas[k] = optimizada
            data[k] = optimizada

        def clonar_para_campo(archivo):
            if not archivo:
                return None
            if hasattr(archivo, "seek"):
                archivo.seek(0)
            contenido = archivo.read()
            if hasattr(archivo, "seek"):
                archivo.seek(0)
            return ContentFile(contenido, name=getattr(archivo, "name", "foto.jpg"))

        raw_items = data.get("items")
        parsed_items = []
        if isinstance(raw_items, str):
            try:
                parsed_items = json.loads(raw_items)
            except Exception:
                parsed_items = []
        elif isinstance(raw_items, list):
            parsed_items = raw_items

        if parsed_items:
            recintos_nombres = []
            descripciones_partes = []
            for idx, it in enumerate(parsed_items):
                r_nom = (it.get("recinto") or "").strip() or f"Recinto {idx + 1}"
                recintos_nombres.append(r_nom)
                obs = (it.get("observaciones") or it.get("descripcion") or "").strip()
                if obs:
                    descripciones_partes.append(f"[{r_nom}]: {obs}")

            data["recintos"] = recintos_nombres
            data["recinto"] = ", ".join(recintos_nombres)
            if not data.get("descripcion") or not str(data.get("descripcion")).strip():
                data["descripcion"] = "\n\n".join(descripciones_partes) or "Solicitud con múltiples recintos"

            if not data.get("foto"):
                foto_0 = fotos_optimizadas.get("item_foto_0") or fotos_optimizadas.get(
                    parsed_items[0].get("foto_key", "")
                )
                if foto_0:
                    data["foto"] = clonar_para_campo(foto_0)

        serializer = self.get_serializer(data=data)
        serializer.is_valid(raise_exception=True)

        # Guardar con reintento ante eventuales envíos simultáneos que colisionen en el código único
        ticket = None
        for intento in range(5):
            codigo_candidato = TicketPostventa.generar_siguiente_codigo()
            if intento == 4:
                codigo_candidato = f"{codigo_candidato}-{uuid.uuid4().hex[:4].upper()}"
            try:
                with transaction.atomic():
                    if "foto" in serializer.validated_data and fotos_optimizadas:
                        foto_principal = fotos_optimizadas.get("item_foto_0") or fotos_optimizadas.get("foto")
                        if foto_principal:
                            serializer.validated_data["foto"] = clonar_para_campo(foto_principal)
                    ticket = serializer.save(codigo=codigo_candidato)
                break
            except IntegrityError:
                if intento == 4:
                    raise

        # Crear registros ItemTicketPostventa para cada recinto
        if parsed_items:
            for idx, it in enumerate(parsed_items):
                foto_key = it.get("foto_key") or f"item_foto_{idx}"
                item_foto = clonar_para_campo(fotos_optimizadas.get(foto_key))
                obs = (it.get("observaciones") or it.get("descripcion") or "").strip()
                ItemTicketPostventa.objects.create(
                    ticket=ticket,
                    recinto=(it.get("recinto") or "").strip() or f"Recinto {idx + 1}",
                    observaciones=obs,
                    foto=item_foto,
                )
        else:
            if ticket.recinto or ticket.descripcion or ticket.foto:
                ItemTicketPostventa.objects.create(
                    ticket=ticket,
                    recinto=ticket.recinto or "General",
                    observaciones=ticket.descripcion or "",
                    foto=clonar_para_campo(fotos_optimizadas.get("foto")) or ticket.foto,
                )

        # Al crear el ticket ciudadano solo se envía comprobante al beneficiario (si dejó correo).
        # El despacho oficial a la constructora queda sujeto al visto bueno del equipo profesional.
        try:
            from .services.postventa_mailer import despachar_comprobante_beneficiario_async
            transaction.on_commit(lambda: despachar_comprobante_beneficiario_async(ticket.id))
        except Exception as mail_err:
            logger.warning(f"No fue posible encolar comprobante para ticket {ticket.codigo}: {mail_err}")

        # Retornar la representación fresca con prefetch de items
        ticket_refrescado = TicketPostventa.objects.prefetch_related("items").get(id=ticket.id)
        headers = self.get_success_headers(serializer.data)
        return Response(
            self.get_serializer(ticket_refrescado).data,
            status=status.HTTP_201_CREATED,
            headers=headers,
        )

    @action(detail=False, methods=["get"])
    def consultar(self, request):
        rut = request.query_params.get("rut", "").strip()
        codigo = request.query_params.get("codigo", "").strip()
        q_param = request.query_params.get("q", "").strip()
        termino = rut or codigo or q_param

        if not termino:
            return Response(
                {"detail": "Debe indicar su RUT o Código de solicitud para consultar."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        queryset = self.get_queryset()
        if termino.upper().startswith("PV-"):
            queryset = queryset.filter(codigo__iexact=termino)
        else:
            # Buscar por RUT en todas sus variantes (con puntos, sin puntos, con o sin guion)
            clean = "".join(c for c in termino.upper() if c.isalnum())
            variantes = {termino, clean}
            if len(clean) >= 2:
                cuerpo = clean[:-1]
                dv = clean[-1]
                try:
                    cuerpo_num = int(cuerpo)
                    variantes.add(f"{cuerpo_num:,}".replace(",", ".") + f"-{dv}")
                except ValueError:
                    pass
                variantes.add(f"{cuerpo}-{dv}")

            q_filtro = Q()
            for v in variantes:
                q_filtro |= Q(rut__iexact=v)
            if len(clean) >= 6:
                cuerpo_solo = clean[:-1] if not clean.isdigit() else clean
                q_filtro |= Q(rut__icontains=cuerpo_solo)

            queryset = queryset.filter(q_filtro)

        serializer = self.get_serializer(queryset, many=True)
        return Response(serializer.data)

    @action(detail=True, methods=["post"])
    def resolver(self, request, pk=None):
        ticket = self.get_object()
        respuesta = request.data.get("respuesta_tecnica", "").strip()
        tecnico = request.data.get("tecnico_responsable", "").strip()

        if not respuesta:
            return Response(
                {"detail": "Debe ingresar una respuesta o solución técnica."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        ticket.respuesta_tecnica = respuesta
        if tecnico:
            ticket.tecnico_responsable = tecnico
        ticket.estado = TicketPostventa.ESTADO_RESUELTA
        ticket.save()

        serializer = self.get_serializer(ticket)
        return Response(serializer.data)

    @action(detail=True, methods=["post"], permission_classes=[permissions.IsAuthenticated])
    def despachar_constructora(self, request, pk=None):
        from .services.postventa_mailer import enviar_ticket_a_constructora

        ticket = TicketPostventa.objects.prefetch_related("items").get(pk=self.get_object().pk)
        raw_forzar = request.data.get("forzar", False)
        forzar = str(raw_forzar).strip().lower() in {"1", "true", "si", "yes"} if isinstance(raw_forzar, str) else bool(raw_forzar)
        if ticket.despachado_constructora and not forzar:
            return Response(
                {"detail": "Este ticket ya fue despachado a la constructora. Confirma el reenvío si deseas enviarlo nuevamente."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        destinatarios = request.data.get("destinatarios")
        destinatario = request.data.get("destinatario")
        if hasattr(request.data, "getlist") and "cc" in request.data:
            cc_vals = request.data.getlist("cc")
            cc = cc_vals if len(cc_vals) > 1 else cc_vals[0]
        else:
            cc = request.data.get("cc")
        destino_final = destinatarios if destinatarios else (str(destinatario or "").strip() or None)
        comentario_ep = str(request.data.get("comentario_ep") or "").strip()
        perfil = getattr(request.user, "perfil", None)
        profesional = (
            (perfil.nombre_completo if perfil else "")
            or request.user.get_full_name()
            or request.user.username
        )

        adjuntos_extra = []
        archivos = list(request.FILES.getlist("adjuntos"))
        if not archivos and "adjunto" in request.FILES:
            archivos = [request.FILES["adjunto"]]
        total_bytes = 0
        for f in archivos:
            total_bytes += getattr(f, "size", 0) or 0
            if total_bytes > 18 * 1024 * 1024:
                return Response(
                    {"detail": "Los archivos adjuntos superan el límite máximo permitido (18 MB en total)."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            nombre = os.path.basename(getattr(f, "name", "Documento_Adjunto") or "Documento_Adjunto")
            mime = getattr(f, "content_type", None) or "application/octet-stream"
            adjuntos_extra.append((nombre, f.read(), mime))

        try:
            enviar_ticket_a_constructora(
                ticket,
                destinatario=destino_final,
                cc=cc,
                comentario_ep=comentario_ep,
                profesional=profesional,
                adjuntos_extra=adjuntos_extra,
            )
        except Exception as exc:
            logger.exception("Error despachando ticket %s a constructora: %s", ticket.codigo, exc)
            return Response(
                {"detail": f"No se pudo enviar el correo a la constructora: {exc}"},
                status=status.HTTP_502_BAD_GATEWAY,
            )

        ticket_actualizado = TicketPostventa.objects.prefetch_related("items").get(pk=ticket.pk)
        return Response(self.get_serializer(ticket_actualizado).data)

    @action(detail=False, methods=["get"])
    def resumen(self, request):
        total = TicketPostventa.objects.count()
        recibidas = TicketPostventa.objects.filter(estado=TicketPostventa.ESTADO_RECIBIDA).count()
        en_gestion = TicketPostventa.objects.filter(estado=TicketPostventa.ESTADO_EN_GESTION).count()
        resueltas = TicketPostventa.objects.filter(estado=TicketPostventa.ESTADO_RESUELTA).count()
        urgentes = TicketPostventa.objects.filter(urgencia=TicketPostventa.URGENCIA_URGENTE).count()
        pendientes_despacho = TicketPostventa.objects.filter(despachado_constructora=False).count()
        despachados = TicketPostventa.objects.filter(despachado_constructora=True).count()

        return Response({
            "total": total,
            "recibidas": recibidas,
            "en_gestion": en_gestion,
            "resueltas": resueltas,
            "urgentes": urgentes,
            "pendientes_despacho": pendientes_despacho,
            "despachados": despachados,
        })


class CorreoConstructoraViewSet(viewsets.ModelViewSet):
    queryset = CorreoConstructora.objects.all()
    serializer_class = CorreoConstructoraSerializer
    pagination_class = None

    def get_permissions(self):
        if self.action in {"list", "retrieve"}:
            return [permissions.IsAuthenticated()]
        return [IsAdminOrDev()]

    def get_queryset(self):
        qs = super().get_queryset()
        if self.request.query_params.get("todos") == "1":
            return qs
        return qs.filter(activo=True)


class IsAdminOrDev(permissions.BasePermission):
    def has_permission(self, request, view):
        if not (request.user and request.user.is_authenticated):
            return False
        if request.user.is_superuser:
            return True
        perfil = getattr(request.user, "perfil", None)
        return bool(perfil and perfil.rol == PerfilUsuario.ROL_ADMIN)


class RegistroAPIView(APIView):
    permission_classes = [IsAdminOrDev]

    def post(self, request):
        serializer = UsuarioRegistroSerializer(data=request.data)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

        perfil = serializer.save()
        token, _ = Token.objects.get_or_create(user=perfil.usuario)
        return Response(
            {
                "token": token.key,
                "usuario": PerfilUsuarioSerializer(perfil).data,
            },
            status=status.HTTP_201_CREATED,
        )


class LoginAPIView(APIView):
    permission_classes = [permissions.AllowAny]

    def post(self, request):
        identificador = str(request.data.get("email") or request.data.get("username", "")).strip()
        password = str(request.data.get("password", "")).strip()

        if not identificador or not password:
            return Response(
                {"detail": "Debe ingresar su correo electrónico y contraseña."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        matched_user = User.objects.filter(
            Q(email__iexact=identificador) | Q(username__iexact=identificador)
        ).first()

        username = matched_user.username if matched_user else identificador
        user = authenticate(username=username, password=password)
        if not user:
            return Response(
                {"detail": "Credenciales inválidas. Verifique correo y contraseña."},
                status=status.HTTP_401_UNAUTHORIZED,
            )

        if not user.is_active:
            return Response(
                {"detail": "La cuenta se encuentra inactiva. Contacte al administrador."},
                status=status.HTTP_403_FORBIDDEN,
            )

        perfil, _ = PerfilUsuario.objects.get_or_create(
            usuario=user,
            defaults={
                "rol": PerfilUsuario.ROL_ADMIN if user.is_superuser else PerfilUsuario.ROL_SOCIAL,
                "nombre_completo": user.get_full_name() or user.username,
            },
        )

        if not perfil.activo:
            return Response(
                {"detail": "El perfil de usuario se encuentra suspendido."},
                status=status.HTTP_403_FORBIDDEN,
            )

        token, _ = Token.objects.get_or_create(user=user)
        return Response({
            "token": token.key,
            "usuario": PerfilUsuarioSerializer(perfil).data,
        })


class PerfilAPIView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        perfil, _ = PerfilUsuario.objects.get_or_create(
            usuario=request.user,
            defaults={
                "rol": PerfilUsuario.ROL_ADMIN if request.user.is_superuser else PerfilUsuario.ROL_SOCIAL,
                "nombre_completo": request.user.get_full_name() or request.user.username,
            },
        )
        return Response(PerfilUsuarioSerializer(perfil).data)


class LogoutAPIView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        Token.objects.filter(user=request.user).delete()
        return Response({"detail": "Sesión cerrada correctamente."})


class UsuariosGestionViewSet(viewsets.ModelViewSet):
    permission_classes = [IsAdminOrDev]
    pagination_class = None
    queryset = PerfilUsuario.objects.select_related("usuario").all().order_by("-creado_en")
    serializer_class = PerfilUsuarioSerializer

    def list(self, request, *args, **kwargs):
        # Asegurar que ningún User de Django quede oculto sin PerfilUsuario
        for u in User.objects.filter(perfil__isnull=True):
            PerfilUsuario.objects.get_or_create(
                usuario=u,
                defaults={
                    "rol": PerfilUsuario.ROL_ADMIN if u.is_superuser else PerfilUsuario.ROL_SOCIAL,
                    "nombre_completo": u.get_full_name() or u.username,
                },
            )
        return super().list(request, *args, **kwargs)

    def update(self, request, *args, **kwargs):
        perfil = self.get_object()
        rol = request.data.get("rol")
        activo = request.data.get("activo")
        cargo = request.data.get("cargo")
        telefono = request.data.get("telefono")
        nombre_completo = request.data.get("nombre_completo")

        if rol in dict(PerfilUsuario.ROL_CHOICES):
            if rol == PerfilUsuario.ROL_ADMIN and PerfilUsuario.objects.filter(rol=PerfilUsuario.ROL_ADMIN).exclude(id=perfil.id).exists():
                return Response(
                    {"detail": "Solo puede existir un único Administrador en la plataforma."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            perfil.rol = rol
        if activo is not None:
            perfil.activo = bool(activo)
            perfil.usuario.is_active = bool(activo)
            perfil.usuario.save(update_fields=["is_active"])
        if cargo is not None:
            perfil.cargo = str(cargo).strip()
        if telefono is not None:
            perfil.telefono = str(telefono).strip()
        if nombre_completo is not None:
            perfil.nombre_completo = str(nombre_completo).strip()
            perfil.usuario.first_name = perfil.nombre_completo
            perfil.usuario.save(update_fields=["first_name"])

        perfil.save()
        return Response(PerfilUsuarioSerializer(perfil).data)

    def destroy(self, request, *args, **kwargs):
        perfil = self.get_object()
        if perfil.usuario_id == request.user.id:
            return Response(
                {"detail": "No puedes eliminar tu propia cuenta."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if perfil.rol == PerfilUsuario.ROL_ADMIN or perfil.usuario.is_superuser:
            return Response(
                {"detail": "No se puede eliminar la cuenta del Administrador."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        Token.objects.filter(user=perfil.usuario).delete()
        perfil.usuario.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=True, methods=["post"])
    def reset_password(self, request, pk=None):
        perfil = self.get_object()
        nueva_password = request.data.get("nueva_password", "").strip()
        if len(nueva_password) < 6:
            return Response(
                {"detail": "La nueva contraseña debe tener al menos 6 caracteres."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        perfil.usuario.set_password(nueva_password)
        perfil.usuario.save()
        Token.objects.filter(user=perfil.usuario).delete()
        return Response({"detail": f"Contraseña actualizada para {perfil.usuario.username}."})


class SistemaDiagnosticoAPIView(APIView):
    permission_classes = [IsAdminOrDev]

    def get(self, request):
        from django.conf import settings
        import sys

        ocr_status = {}
        try:
            ocr_status = rukan_ai_status()
        except Exception as exc:
            ocr_status = {"disponible": False, "error": str(exc)}

        total_usuarios = User.objects.count()
        usuarios_por_rol = list(
            PerfilUsuario.objects.values("rol")
            .annotate(total=Count("id"))
            .order_by("rol")
        )

        db_engine = settings.DATABASES["default"]["ENGINE"].split(".")[-1]

        return Response({
            "sistema": {
                "plataforma": "Plan Social · Sistema EP",
                "version": "1.3.0",
                "python": sys.version.split()[0],
                "base_datos": db_engine,
                "debug_activo": settings.DEBUG,
                "timezone": settings.TIME_ZONE,
                "servidor_tiempo": timezone.now().isoformat(),
            },
            "estadisticas_globales": {
                "total_comites": Comite.objects.count(),
                "total_personas": Persona.objects.count(),
                "total_documentos": Documento.objects.count(),
                "total_alertas_activas": Alerta.objects.filter(activa=True).count(),
                "total_tickets_postventa": TicketPostventa.objects.count(),
                "total_usuarios": total_usuarios,
                "usuarios_por_rol": usuarios_por_rol,
            },
            "motor_ocr_rukan": ocr_status,
        })


class DashboardCoordinacionAPIView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        resumen_gral = dashboard_resumen_data()
        tickets_resumen = {
            "total": TicketPostventa.objects.count(),
            "recibidas": TicketPostventa.objects.filter(estado=TicketPostventa.ESTADO_RECIBIDA).count(),
            "en_gestion": TicketPostventa.objects.filter(estado=TicketPostventa.ESTADO_EN_GESTION).count(),
            "resueltas": TicketPostventa.objects.filter(estado=TicketPostventa.ESTADO_RESUELTA).count(),
            "urgentes": TicketPostventa.objects.filter(urgencia=TicketPostventa.URGENCIA_URGENTE).count(),
        }

        total_ahorro = Ahorro.objects.aggregate(total=Avg("monto_actual"))["total"] or Decimal("0")

        return Response({
            "general": resumen_gral,
            "postventa": tickets_resumen,
            "metricas_ejecutivas": {
                "comites_activos": Comite.objects.filter(activo=True).count(),
                "total_familias": resumen_gral["total_personas"],
                "familias_aptas": resumen_gral["personas_aptas"],
                "porcentaje_aptos": round((resumen_gral["personas_aptas"] / resumen_gral["total_personas"] * 100), 1) if resumen_gral["total_personas"] > 0 else 0,
                "observadas": resumen_gral["observadas"],
                "bloqueadas": resumen_gral["bloqueadas"],
                "alertas_criticas": resumen_gral["alertas_criticas"],
                "ahorro_insuficiente": resumen_gral["ahorro_insuficiente"],
            },
            "comites": resumen_gral.get("comites_resumen", []),
        })


class SugerenciaFeedbackViewSet(viewsets.ModelViewSet):
    permission_classes = [permissions.IsAuthenticated]
    queryset = SugerenciaFeedback.objects.all().order_by("-creado_en")
    serializer_class = SugerenciaFeedbackSerializer

    def get_queryset(self):
        user = self.request.user
        perfil = getattr(user, "perfil", None)
        if user.is_superuser or (perfil and perfil.rol == PerfilUsuario.ROL_ADMIN):
            return SugerenciaFeedback.objects.all().order_by("-creado_en")
        return SugerenciaFeedback.objects.filter(usuario=user).order_by("-creado_en")

    def perform_create(self, serializer):
        user = self.request.user
        perfil = getattr(user, "perfil", None)
        nombre = perfil.nombre_completo if perfil else (user.get_full_name() or user.username)
        rol = perfil.get_rol_display() if perfil else "Usuario"
        serializer.save(
            usuario=user,
            nombre_autor=nombre,
            correo_autor=user.email or "",
            rol_autor=rol,
        )

    @action(detail=True, methods=["patch"], permission_classes=[IsAdminOrDev])
    def resolver(self, request, pk=None):
        sugerencia = self.get_object()
        estado = request.data.get("estado")
        respuesta = request.data.get("respuesta_soporte")
        if estado:
            sugerencia.estado = estado
        if respuesta is not None:
            sugerencia.respuesta_soporte = str(respuesta).strip()
        sugerencia.save()
        return Response(SugerenciaFeedbackSerializer(sugerencia).data)


class ExtraerAhorroNominaAPIView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        comite_nombre = request.query_params.get("comite", "").strip()
        comite_id = request.query_params.get("comite_id", "").strip()
        q = request.query_params.get("q", "").strip()
        banco_filtro = request.query_params.get("banco", "").strip()
        estado_filtro = request.query_params.get("estado", "").strip()

        qs = Persona.objects.select_related("ahorro", "comite").order_by("nombre")

        if comite_id and comite_id.isdigit():
            qs = qs.filter(comite_id=int(comite_id))
        elif comite_nombre and comite_nombre.lower() != "todos":
            qs = qs.filter(comite__nombre__iexact=comite_nombre)

        # Resumen general del conjunto antes de filtros de texto
        total_socios = qs.count()
        con_cuenta_count = qs.exclude(ahorro__numero_cuenta__isnull=True).exclude(ahorro__numero_cuenta="").count()
        sin_cuenta_count = total_socios - con_cuenta_count

        # Bancos presentes
        bancos_data = (
            qs.exclude(ahorro__banco__isnull=True)
            .exclude(ahorro__banco="")
            .values("ahorro__banco")
            .annotate(total=Count("id"))
            .order_by("-total")
        )
        bancos_resumen = [{"banco": b["ahorro__banco"].strip(), "total": b["total"]} for b in bancos_data]

        # Filtros de texto o banco
        if q:
            qs = qs.filter(
                Q(rut__icontains=q)
                | Q(nombre__icontains=q)
                | Q(ahorro__numero_cuenta__icontains=q)
                | Q(ahorro__banco__icontains=q)
            )

        if banco_filtro and banco_filtro.lower() != "todos":
            qs = qs.filter(ahorro__banco__iexact=banco_filtro)

        if estado_filtro == "con_cuenta":
            qs = qs.exclude(ahorro__numero_cuenta__isnull=True).exclude(ahorro__numero_cuenta="")
        elif estado_filtro == "sin_cuenta":
            qs = qs.filter(Q(ahorro__numero_cuenta__isnull=True) | Q(ahorro__numero_cuenta=""))

        # Serialización de los socios
        socios = []
        for p in qs:
            ahorro_obj = getattr(p, "ahorro", None)
            num_cuenta = (ahorro_obj.numero_cuenta or "").strip() if ahorro_obj else ""
            banco = (ahorro_obj.banco or "").strip() if ahorro_obj else ""
            monto = str(ahorro_obj.monto_actual) if (ahorro_obj and ahorro_obj.monto_actual is not None) else None
            minimo = str(ahorro_obj.ahorro_minimo) if (ahorro_obj and ahorro_obj.ahorro_minimo is not None) else "10.00"

            socios.append({
                "id": p.id,
                "rut": p.rut,
                "nombre": p.nombre,
                "numero_cuenta": num_cuenta,
                "banco": banco,
                "monto_actual": monto,
                "ahorro_minimo": minimo,
                "comite_nombre": p.comite.nombre if p.comite else "",
                "comite_comuna": p.comite.comuna if p.comite else "",
                "telefono": p.telefono or "",
                "correo": p.correo or "",
            })

        # Información del comité seleccionado si aplica
        comite_info = None
        if comite_id and comite_id.isdigit():
            c_obj = Comite.objects.filter(id=int(comite_id)).first()
            if c_obj:
                comite_info = {
                    "id": c_obj.id,
                    "nombre": c_obj.nombre,
                    "comuna": c_obj.comuna,
                    "decreto": c_obj.decreto,
                }
        elif comite_nombre and comite_nombre.lower() != "todos":
            c_obj = Comite.objects.filter(nombre__iexact=comite_nombre).first()
            if c_obj:
                comite_info = {
                    "id": c_obj.id,
                    "nombre": c_obj.nombre,
                    "comuna": c_obj.comuna,
                    "decreto": c_obj.decreto,
                }

        return Response({
            "comite": comite_info,
            "resumen": {
                "total_socios": total_socios,
                "con_cuenta": con_cuenta_count,
                "sin_cuenta": sin_cuenta_count,
                "bancos": bancos_resumen,
            },
            "socios": socios,
        })

