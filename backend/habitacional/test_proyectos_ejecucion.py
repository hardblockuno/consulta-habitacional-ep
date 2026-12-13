# -*- coding: utf-8 -*-
from django.contrib.auth.models import User
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase
from rest_framework.test import APIClient

from .models import PerfilUsuario, ProyectoEnEjecucion


class ProyectosEjecucionAdminTests(TestCase):
    def setUp(self):
        self.admin_user = User.objects.create_user(
            username="admin_ej", email="admin_ej@sigep.lat", password="Password123!"
        )
        p = self.admin_user.perfil
        p.rol = PerfilUsuario.ROL_ADMIN
        p.save()

        self.social_user = User.objects.create_user(
            username="social_ej", email="social_ej@sigep.lat", password="Password123!"
        )
        ps = self.social_user.perfil
        ps.rol = PerfilUsuario.ROL_SOCIAL
        ps.save()

        self.admin_client = APIClient()
        self.admin_client.force_authenticate(user=self.admin_user)
        self.social_client = APIClient()
        self.social_client.force_authenticate(user=self.social_user)

    def test_acceso_exclusivo_admin(self):
        self.assertEqual(self.social_client.get("/api/admin/proyectos-ejecucion/proyectos/").status_code, 403)
        self.assertEqual(self.admin_client.get("/api/admin/proyectos-ejecucion/proyectos/").status_code, 200)

    def test_flujo_completo_la_hacienda(self):
        res = self.admin_client.post(
            "/api/admin/proyectos-ejecucion/proyectos/",
            {"nombre": "La Hacienda", "fecha_inicio_obra": "2026-10-01", "avance_fisico_pct": "24.50"},
            format="json",
        )
        self.assertEqual(res.status_code, 201)
        pid = res.data["id"]

        csv_bytes = "Vivienda;Estado;Avance\nLote 1;En obra;30\nLote 2;En obra;20\nLote 3;Terminada;100\n".encode("utf-8")
        f = SimpleUploadedFile("avance_hacienda.csv", csv_bytes, content_type="text/csv")
        res_bd = self.admin_client.post(
            f"/api/admin/proyectos-ejecucion/proyectos/{pid}/subir-base-datos/",
            {"archivo": f},
        )
        self.assertEqual(res_bd.status_code, 200)
        self.assertEqual(res_bd.data["datos_base"]["total_filas"], 3)
        self.assertEqual(len(res_bd.data["datos_base"]["metricas_numericas"]), 1)

        res_h = self.admin_client.post(
            "/api/admin/proyectos-ejecucion/hitos/",
            {"proyecto": pid, "titulo": "Entrega de terreno", "fecha": "2026-10-01", "tipo": "hito"},
            format="json",
        )
        self.assertEqual(res_h.status_code, 201)

        res_d = self.admin_client.post(
            "/api/admin/proyectos-ejecucion/documentos/",
            {
                "proyecto": pid,
                "titulo": "Permiso de Edificación",
                "categoria": "legal",
                "jerarquia": "critico",
                "fecha_documento": "2026-09-15",
            },
            format="json",
        )
        self.assertEqual(res_d.status_code, 201)

        res_a = self.admin_client.post(
            "/api/admin/proyectos-ejecucion/actividades/",
            {"proyecto": pid, "titulo": "Visita ITO", "fecha_inicio": "2026-12-15", "tipo": "inspeccion"},
            format="json",
        )
        self.assertEqual(res_a.status_code, 201)

        res_p = self.admin_client.post(
            "/api/admin/proyectos-ejecucion/pendientes/",
            {
                "proyecto": pid,
                "titulo": "Seguimiento oficio exención ahorro 5 familias Jiré",
                "prioridad": "critica",
                "responsable": "Lucas Villar",
            },
            format="json",
        )
        self.assertEqual(res_p.status_code, 201)

        res_m = self.admin_client.post(
            f"/api/admin/proyectos-ejecucion/proyectos/{pid}/asistir-minuta/",
            {
                "titulo_hito": "MINUTA ENTREGA DE TERRENO",
                "fecha_minuta": "2026-12-18",
                "notas_terreno": "Inicio formal de obras en Loncoche.",
            },
            format="json",
        )
        self.assertEqual(res_m.status_code, 200)
        self.assertIn("situacion_actual", res_m.data)

        res_doc = self.admin_client.post(
            f"/api/admin/proyectos-ejecucion/proyectos/{pid}/exportar-minuta-docx/",
            res_m.data,
            format="json",
        )
        self.assertEqual(res_doc.status_code, 200)
        self.assertIn("wordprocessingml", res_doc["Content-Type"])
        self.assertGreater(len(res_doc.content), 2000)

        res_pas = self.admin_client.post(
            f"/api/admin/proyectos-ejecucion/proyectos/{pid}/inicializar-cronograma-pas/",
            format="json",
        )
        self.assertEqual(res_pas.status_code, 200)
        self.assertEqual(res_pas.data["creadas"], 21)

        res_xlsx = self.admin_client.get(
            f"/api/admin/proyectos-ejecucion/proyectos/{pid}/exportar-cronograma-xlsx/",
        )
        self.assertEqual(res_xlsx.status_code, 200)
        self.assertIn("spreadsheetml", res_xlsx["Content-Type"])

        self.assertEqual(ProyectoEnEjecucion.objects.count(), 1)
