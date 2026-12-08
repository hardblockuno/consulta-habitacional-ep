# -*- coding: utf-8 -*-
import io
import json
import zipfile
from decimal import Decimal

from django.contrib.auth.models import User
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase
from openpyxl import Workbook, load_workbook
from PIL import Image
from rest_framework.test import APIClient

from .models import Ahorro, Comite, ItemLoteRukanAhorro, LoteRukanAhorro, PerfilUsuario, Persona


class RukanAhorroAdminModuleTests(TestCase):
    def setUp(self):
        self.admin_user = User.objects.create_user(
            username="admin_sigep",
            email="admin@sigep.lat",
            password="Password123!",
        )
        perfil_admin = self.admin_user.perfil
        perfil_admin.rol = PerfilUsuario.ROL_ADMIN
        perfil_admin.nombre_completo = "Lucas Villar"
        perfil_admin.save()

        self.social_user = User.objects.create_user(
            username="social_sigep",
            email="social@sigep.lat",
            password="Password123!",
        )
        perfil_social = self.social_user.perfil
        perfil_social.rol = PerfilUsuario.ROL_SOCIAL
        perfil_social.save()

        self.comite = Comite.objects.create(
            nombre="Comité Plan Social I",
            comuna="Temuco",
            decreto=Comite.DECRETO_DS49,
        )
        # 12345678-5 es válido en Módulo 11; 8765432-K es válido en Módulo 11
        self.p1 = Persona.objects.create(
            comite=self.comite,
            rut="12.345.678-5",
            nombre="María González",
        )
        Ahorro.objects.create(
            persona=self.p1,
            numero_cuenta="33461163802",
            banco="BancoEstado",
            monto_actual=Decimal("10.00"),
            ahorro_minimo=Decimal("30.00"),
        )

        self.p2 = Persona.objects.create(
            comite=self.comite,
            rut="8765432-K",
            nombre="Pedro Soto",
        )
        # p2 sin cuenta inicial

        self.admin_client = APIClient()
        self.admin_client.force_authenticate(user=self.admin_user)

        self.social_client = APIClient()
        self.social_client.force_authenticate(user=self.social_user)

    def test_acceso_restringido_exclusivamente_a_admin(self):
        anon = APIClient()
        self.assertIn(anon.get("/api/admin/rukan-ahorro/lotes/").status_code, (401, 403))
        self.assertIn(anon.get("/api/admin/rukan-ahorro/conector-chrome/").status_code, (401, 403))

        self.assertEqual(self.social_client.get("/api/admin/rukan-ahorro/lotes/").status_code, 403)
        self.assertEqual(self.social_client.get("/api/admin/rukan-ahorro/conector-chrome/").status_code, 403)

        self.assertEqual(self.admin_client.get("/api/admin/rukan-ahorro/lotes/").status_code, 200)

    def test_conector_chrome_zip_cumple_manifest_v3_e_iconos_reales(self):
        res = self.admin_client.get("/api/admin/rukan-ahorro/conector-chrome/")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res["Content-Type"], "application/zip")

        with zipfile.ZipFile(io.BytesIO(res.content), "r") as zf:
            names = set(zf.namelist())
            self.assertIn("sigep-rukan-conector/manifest.json", names)
            self.assertIn("sigep-rukan-conector/service-worker.js", names)
            self.assertIn("sigep-rukan-conector/sigep-bridge.js", names)
            self.assertIn("sigep-rukan-conector/popup.html", names)
            self.assertIn("sigep-rukan-conector/popup.js", names)

            manifest = json.loads(zf.read("sigep-rukan-conector/manifest.json").decode("utf-8"))
            self.assertEqual(manifest["manifest_version"], 3)
            self.assertIn("tabs", manifest["permissions"])

            for size in (16, 48, 128):
                icon_path = f"sigep-rukan-conector/icons/icon-{size}.png"
                self.assertIn(icon_path, names)
                img = Image.open(io.BytesIO(zf.read(icon_path)))
                self.assertEqual(img.size, (size, size))

    def test_carga_desde_csv_clasico_y_csv_multicolumna_sigep(self):
        # 1. Formato clásico A=Rut, B=DV, C=Cuenta + fila inválida
        csv_clasico = (
            "Rut;DV;N° CUENTA DE AHORRO\n"
            "12345678;5;33461163802\n"
            "12345678;9;99999999999\n"
        ).encode("utf-8-sig")
        f1 = SimpleUploadedFile("nomina_clasica.csv", csv_clasico, content_type="text/csv")
        res1 = self.admin_client.post("/api/admin/rukan-ahorro/lotes/desde-archivo/", {"archivo": f1})
        self.assertEqual(res1.status_code, 201)
        self.assertEqual(res1.data["total_registros"], 2)
        self.assertEqual(res1.data["total_validos"], 1)
        # Cruza automáticamente el nombre del socio existente en SIGEP
        self.assertEqual(res1.data["items"][0]["nombre_socio"], "María González")
        self.assertEqual(res1.data["items"][1]["estado"], ItemLoteRukanAhorro.ESTADO_OMITIDO)

        # 2. Formato multicolumna SIGEP sin columna DV separada
        csv_sigep = (
            "RUT;NOMBRE COMPLETO;NRO CUENTA AHORRO;BANCO\n"
            "12.345.678-5;MARIA GONZALEZ;33461163802;BancoEstado\n"
        ).encode("utf-8-sig")
        f2 = SimpleUploadedFile("nomina_sigep.csv", csv_sigep, content_type="text/csv")
        res2 = self.admin_client.post("/api/admin/rukan-ahorro/lotes/desde-archivo/", {"archivo": f2})
        self.assertEqual(res2.status_code, 201)
        self.assertEqual(res2.data["total_validos"], 1)
        self.assertEqual(res2.data["items"][0]["rut_cuerpo"], "12345678")
        self.assertEqual(res2.data["items"][0]["dv"], "5")
        self.assertEqual(res2.data["items"][0]["cuenta_ahorro"], "33461163802")

    def test_flujo_completo_comite_edicion_resultados_sincronizacion_y_exportacion(self):
        # Cargar comité completo (p1 con cuenta, p2 sin cuenta -> omitido)
        res = self.admin_client.post(
            "/api/admin/rukan-ahorro/lotes/desde-comite/",
            {"comite_id": self.comite.id, "solo_con_cuenta": False},
            format="json",
        )
        self.assertEqual(res.status_code, 201)
        lote_id = res.data["id"]
        self.assertEqual(res.data["total_registros"], 2)
        self.assertEqual(res.data["total_validos"], 1)

        items_by_rut = {it["rut_normalizado"]: it for it in res.data["items"]}
        item_p1 = items_by_rut["12345678-5"]
        item_p2 = items_by_rut["8765432-K"]
        self.assertFalse(item_p2["valido"])

        # Editar en línea a p2 para agregar su número de cuenta y habilitarlo
        res_edit = self.admin_client.patch(
            f"/api/admin/rukan-ahorro/lotes/{lote_id}/editar-item/",
            {"item_id": item_p2["id"], "rut": "8765432-K", "cuenta_ahorro": "44556677889"},
            format="json",
        )
        self.assertEqual(res_edit.status_code, 200)
        self.assertTrue(res_edit.data["item"]["valido"])
        self.assertEqual(res_edit.data["lote"]["total_validos"], 2)

        # Registrar resultados UF simulando lectura del conector Chrome
        res_upd = self.admin_client.patch(
            f"/api/admin/rukan-ahorro/lotes/{lote_id}/actualizar-resultados/",
            {
                "resultados": [
                    {
                        "id": item_p1["id"],
                        "saldo_uf_mes": "31,766",
                        "saldo_uf_dia": "35,420",
                        "estado": "ok",
                        "error": "",
                    },
                    {
                        "id": item_p2["id"],
                        "saldo_uf_mes": "1.012,500",
                        "saldo_uf_dia": "1.015,250",
                        "estado": "ok",
                        "error": "",
                    },
                ]
            },
            format="json",
        )
        self.assertEqual(res_upd.status_code, 200)
        self.assertEqual(res_upd.data["total_ok"], 2)
        self.assertEqual(res_upd.data["estado"], LoteRukanAhorro.ESTADO_COMPLETADO)

        # Sincronizar con fichas Ahorro de SIGEP usando Saldo UF Día
        res_sync = self.admin_client.post(
            f"/api/admin/rukan-ahorro/lotes/{lote_id}/sincronizar-sigep/",
            {"campo_saldo": "saldo_uf_dia"},
            format="json",
        )
        self.assertEqual(res_sync.status_code, 200)
        self.assertEqual(res_sync.data["actualizados"], 2)

        self.p1.ahorro.refresh_from_db()
        self.assertEqual(self.p1.ahorro.monto_actual, Decimal("35.42"))
        self.assertFalse(self.p1.ahorro.insuficiente)

        ahorro_p2 = Ahorro.objects.get(persona=self.p2)
        self.assertEqual(ahorro_p2.numero_cuenta, "44556677889")
        self.assertEqual(ahorro_p2.monto_actual, Decimal("1015.25"))

        # Exportar XLSX y CSV
        res_xlsx = self.admin_client.get(f"/api/admin/rukan-ahorro/lotes/{lote_id}/exportar-xlsx/")
        self.assertEqual(res_xlsx.status_code, 200)
        wb = load_workbook(io.BytesIO(res_xlsx.content))
        ws = wb["Resultados"]
        self.assertEqual(ws.max_row, 3)

        res_csv = self.admin_client.get(f"/api/admin/rukan-ahorro/lotes/{lote_id}/exportar-csv/")
        self.assertEqual(res_csv.status_code, 200)
        csv_text = res_csv.content.decode("utf-8-sig")
        self.assertIn("saldo_uf_mes;saldo_uf_dia;estado;error", csv_text)
        self.assertIn("31,766;35,420;ok;", csv_text)
