from datetime import date
from django.contrib.auth.models import User
from rest_framework import status
from rest_framework.test import APITestCase

from .models import Comite, PerfilUsuario, ProyectoEnEjecucion, SeguimientoProyectoMatriz


class MatrizProyectosAPITests(APITestCase):
    def setUp(self):
        self.admin = User.objects.create_user(username="admin_m", password="x", is_superuser=True, is_staff=True)
        PerfilUsuario.objects.update_or_create(
            usuario=self.admin, defaults={"rol": PerfilUsuario.ROL_ADMIN}
        )

        self.social = User.objects.create_user(username="social_m", password="x")
        PerfilUsuario.objects.update_or_create(
            usuario=self.social, defaults={"rol": PerfilUsuario.ROL_SOCIAL}
        )

        self.comite = Comite.objects.create(nombre="La Hacienda", comuna="Loncoche", decreto="DS49")
        self.proy_ej = ProyectoEnEjecucion.objects.create(
            nombre="Megaproyecto La Hacienda",
            comite=self.comite,
            fecha_inicio_obra=date(2026, 12, 18),
            plazo_ejecucion_dias=630,
            datos_base={"total_filas": 380},
        )

    def test_lectura_equipo_y_permisos_admin(self):
        # Profesional social puede leer y se auto-sincroniza el proyecto en ejecución
        self.client.force_authenticate(user=self.social)
        r_list = self.client.get("/api/matriz-proyectos/")
        self.assertEqual(r_list.status_code, status.HTTP_200_OK)
        items = r_list.data["results"] if isinstance(r_list.data, dict) else r_list.data
        self.assertEqual(len(items), 1)
        item = items[0]
        self.assertEqual(item["nombre"], "Megaproyecto La Hacienda")
        self.assertEqual(item["viviendas"], 380)
        self.assertIsNotNone(item["calculados"]["fecha_piloto_ef"])
        self.assertIsNotNone(item["calculados"]["fecha_termino_ef"])
        self.assertIsNotNone(item["calculados"]["fecha_postventa_ef"])

        # Profesional social NO puede crear ni modificar
        r_post = self.client.post("/api/matriz-proyectos/", {"nombre": "Otro"}, format="json")
        self.assertEqual(r_post.status_code, status.HTTP_403_FORBIDDEN)

    def test_admin_crud_y_sincronizacion(self):
        self.client.force_authenticate(user=self.admin)
        r_create = self.client.post(
            "/api/matriz-proyectos/",
            {
                "nombre": "Ecobarrio Lautaro",
                "comuna": "Lautaro",
                "decreto": "DS10",
                "viviendas": 301,
                "estado": "preparacion",
                "fecha_resolucion_seleccion": "2027-03-01",
                "fecha_inicio_subsidio": "2027-03-15",
                "fecha_vencimiento_subsidio": "2028-12-15",
            },
            format="json",
        )
        self.assertEqual(r_create.status_code, status.HTTP_201_CREATED)
        self.assertEqual(r_create.data["fecha_inicio_subsidio"], "2027-03-15")
        self.assertEqual(r_create.data["fecha_vencimiento_subsidio"], "2028-12-15")
        self.assertIsNotNone(r_create.data["calculados"]["dias_vencimiento_subsidio"])
        self.assertEqual(r_create.data["calculados"]["proximo_hito"], "Selección")

        r_sync = self.client.post("/api/matriz-proyectos/sincronizar/")
        self.assertEqual(r_sync.status_code, status.HTTP_200_OK)
        self.assertTrue(SeguimientoProyectoMatriz.objects.filter(nombre="Megaproyecto La Hacienda").exists())
