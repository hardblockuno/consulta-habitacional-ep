from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import (
    AlertaViewSet,
    ComiteViewSet,
    CorreoConstructoraViewSet,
    DashboardCoordinacionAPIView,
    DashboardResumenAPIView,
    ExtraerAhorroNominaAPIView,
    ImportarExcelAPIView,
    ImportarObservacionesExcelAPIView,
    PreanalizarExcelAPIView,
    LoginAPIView,
    LogoutAPIView,
    PerfilAPIView,
    PersonaViewSet,
    RegistroAPIView,
    ReportesResumenAPIView,
    RukanAIExtractionAPIView,
    RukanAIStatusAPIView,
    SistemaDiagnosticoAPIView,
    TicketPostventaViewSet,
    UsuariosGestionViewSet,
    SugerenciaFeedbackViewSet,
)
from .views_ecobarrios import (
    EcobarriosAnalizarAPIView,
    EcobarriosDocumentoIndividualAPIView,
    EcobarriosGenerarExpedienteAPIView,
    EcobarriosPlantillaModeloAPIView,
    EcobarriosRedactarAT6IAAPIView,
)
from .views_rukan_ahorro import (
    DescargarConectorChromeRukanAPIView,
    LoteRukanAhorroViewSet,
)
from .views_proyectos_ejecucion import (
    ActividadCalendarioProyectoViewSet,
    DocumentoProyectoEjecucionViewSet,
    HitoProyectoEjecucionViewSet,
    PendienteProyectoEjecucionViewSet,
    ProyectoEnEjecucionViewSet,
)
from .views_area_social import (
    AplicarRukanEnFichaAPIView,
    AsistenteOperativoSocialAPIView,
    ComiteOperativoAPIView,
    CruzarRukanConComiteAPIView,
    ExportarMetricasDocxAPIView,
    PersonaGestionRapidaAPIView,
)
from .views_matriz_proyectos import MatrizProyectosViewSet
from .views_mesa_trabajo import TareaMesaTrabajoViewSet

router = DefaultRouter()
router.register("comites", ComiteViewSet, basename="comites")
router.register("personas", PersonaViewSet, basename="personas")
router.register("alertas", AlertaViewSet, basename="alertas")
router.register("postventa/tickets", TicketPostventaViewSet, basename="postventa-tickets")
router.register("postventa/constructoras", CorreoConstructoraViewSet, basename="postventa-constructoras")
router.register("auth/usuarios", UsuariosGestionViewSet, basename="auth-usuarios")
router.register("feedback", SugerenciaFeedbackViewSet, basename="feedback")
router.register("admin/rukan-ahorro/lotes", LoteRukanAhorroViewSet, basename="admin-rukan-ahorro-lotes")
router.register("admin/proyectos-ejecucion/proyectos", ProyectoEnEjecucionViewSet, basename="admin-proyectos-ejecucion")
router.register("admin/proyectos-ejecucion/hitos", HitoProyectoEjecucionViewSet, basename="admin-proyectos-hitos")
router.register("admin/proyectos-ejecucion/documentos", DocumentoProyectoEjecucionViewSet, basename="admin-proyectos-documentos")
router.register("admin/proyectos-ejecucion/actividades", ActividadCalendarioProyectoViewSet, basename="admin-proyectos-actividades")
router.register("admin/proyectos-ejecucion/pendientes", PendienteProyectoEjecucionViewSet, basename="admin-proyectos-pendientes")
router.register("matriz-proyectos", MatrizProyectosViewSet, basename="matriz-proyectos")
router.register("mesa-trabajo/tareas", TareaMesaTrabajoViewSet, basename="mesa-trabajo-tareas")

urlpatterns = [
    path("", include(router.urls)),
    # Autenticación y Cuentas
    path("auth/registro/", RegistroAPIView.as_view(), name="auth-registro"),
    path("auth/login/", LoginAPIView.as_view(), name="auth-login"),
    path("auth/perfil/", PerfilAPIView.as_view(), name="auth-perfil"),
    path("auth/logout/", LogoutAPIView.as_view(), name="auth-logout"),
    path("auth/diagnostico/", SistemaDiagnosticoAPIView.as_view(), name="auth-diagnostico"),
    # Dashboards de Áreas
    path("dashboard/coordinacion/", DashboardCoordinacionAPIView.as_view(), name="dashboard-coordinacion"),
    path("dashboard/resumen/", DashboardResumenAPIView.as_view(), name="dashboard-resumen"),
    # Reportes y Ahorro
    path("reportes/resumen/", ReportesResumenAPIView.as_view(), name="reportes-resumen"),
    path("ahorro/nomina/", ExtraerAhorroNominaAPIView.as_view(), name="ahorro-nomina"),
    # Importaciones y OCR
    path("importar/excel/", ImportarExcelAPIView.as_view(), name="importar-excel"),
    path("importar/preanalizar/", PreanalizarExcelAPIView.as_view(), name="importar-preanalizar"),
    path(
        "importar/observaciones/",
        ImportarObservacionesExcelAPIView.as_view(),
        name="importar-observaciones",
    ),
    path("rukan/ia-extraer/", RukanAIExtractionAPIView.as_view(), name="rukan-ia-extraer"),
    path("rukan/ia-estado/", RukanAIStatusAPIView.as_view(), name="rukan-ia-estado"),
    # Módulo Ecobarrios (D.S. 10 Habitabilidad Rural)
    path("ecobarrios/analizar/", EcobarriosAnalizarAPIView.as_view(), name="ecobarrios-analizar"),
    path("ecobarrios/generar/", EcobarriosGenerarExpedienteAPIView.as_view(), name="ecobarrios-generar"),
    path("ecobarrios/documento-individual/", EcobarriosDocumentoIndividualAPIView.as_view(), name="ecobarrios-documento-individual"),
    path("ecobarrios/plantilla-modelo/", EcobarriosPlantillaModeloAPIView.as_view(), name="ecobarrios-plantilla-modelo"),
    path("ecobarrios/redactar-at6-ia/", EcobarriosRedactarAT6IAAPIView.as_view(), name="ecobarrios-redactar-at6-ia"),
    # Módulo Exclusivo Admin: Consulta RUKAN Saldos UF
    path(
        "admin/rukan-ahorro/conector-chrome/",
        DescargarConectorChromeRukanAPIView.as_view(),
        name="admin-rukan-conector-chrome",
    ),
    # Panel Operativo Unificado Área Social
    path(
        "area-social/comite-operativo/",
        ComiteOperativoAPIView.as_view(),
        name="area-social-comite-operativo",
    ),
    path(
        "area-social/personas/<int:pk>/gestionar/",
        PersonaGestionRapidaAPIView.as_view(),
        name="area-social-persona-gestionar",
    ),
    path(
        "area-social/cruzar-rukan/",
        CruzarRukanConComiteAPIView.as_view(),
        name="area-social-cruzar-rukan",
    ),
    path(
        "area-social/aplicar-rukan/",
        AplicarRukanEnFichaAPIView.as_view(),
        name="area-social-aplicar-rukan",
    ),
    path(
        "area-social/asistente-ia/",
        AsistenteOperativoSocialAPIView.as_view(),
        name="area-social-asistente-ia",
    ),
    path(
        "area-social/exportar-metricas-docx/",
        ExportarMetricasDocxAPIView.as_view(),
        name="area-social-exportar-metricas-docx",
    ),
]
