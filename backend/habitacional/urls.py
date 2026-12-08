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

router = DefaultRouter()
router.register("comites", ComiteViewSet, basename="comites")
router.register("personas", PersonaViewSet, basename="personas")
router.register("alertas", AlertaViewSet, basename="alertas")
router.register("postventa/tickets", TicketPostventaViewSet, basename="postventa-tickets")
router.register("postventa/constructoras", CorreoConstructoraViewSet, basename="postventa-constructoras")
router.register("auth/usuarios", UsuariosGestionViewSet, basename="auth-usuarios")
router.register("feedback", SugerenciaFeedbackViewSet, basename="feedback")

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
]
