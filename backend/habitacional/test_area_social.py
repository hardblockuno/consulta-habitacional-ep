from decimal import Decimal

from django.contrib.auth.models import User
from rest_framework import status
from rest_framework.authtoken.models import Token
from rest_framework.test import APITestCase

from .models import Ahorro, Alerta, CaracterizacionSocial, Comite, Persona, RSH


class AreaSocialOperativaAPITests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            username="social@plansocial.cl",
            email="social@plansocial.cl",
            password="Password123!",
        )
        self.token, _ = Token.objects.get_or_create(user=self.user)
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {self.token.key}")

        self.comite = Comite.objects.create(
            nombre="Comité Esperanza Sur",
            comuna="Loncoche",
            decreto=Comite.DECRETO_DS49,
        )
        self.p1 = Persona.objects.create(
            comite=self.comite,
            rut="15111222-3",
            nombre="María González",
            telefono="987654321",
            estado_general=Persona.ESTADO_APTA,
        )
        RSH.objects.create(persona=self.p1, porcentaje=Decimal("40.00"), es_preferente=True)
        Ahorro.objects.create(
            persona=self.p1,
            numero_cuenta="12345678",
            banco="BancoEstado",
            monto_actual=Decimal("15.50"),
            ahorro_minimo=Decimal("10.00"),
            insuficiente=False,
        )

        self.p2 = Persona.objects.create(
            comite=self.comite,
            rut="16222333-4",
            nombre="Pedro Soto",
            estado_general=Persona.ESTADO_BLOQUEADA,
        )
        RSH.objects.create(persona=self.p2, porcentaje=Decimal("60.00"), es_preferente=False)
        Ahorro.objects.create(
            persona=self.p2,
            numero_cuenta="",
            banco="",
            monto_actual=Decimal("4.00"),
            ahorro_minimo=Decimal("10.00"),
            insuficiente=True,
        )
        self.alerta_p2 = Alerta.objects.create(
            persona=self.p2,
            tipo=Alerta.TIPO_FINANCIERA,
            severidad=Alerta.SEVERIDAD_CRITICA,
            titulo="Ahorro insuficiente",
            activa=True,
            impacta_estado=True,
        )

    def test_comite_operativo_embudo_y_nomina(self):
        resp = self.client.get(f"/api/area-social/comite-operativo/?comite={self.comite.id}")
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        embudo = resp.data["embudo"]
        self.assertEqual(embudo["total"], 2)
        self.assertEqual(embudo["aptos"], 1)
        self.assertEqual(embudo["bloqueados"], 1)
        self.assertEqual(embudo["falta_ahorro"], 1)
        self.assertEqual(embudo["sin_cuenta"], 1)
        self.assertEqual(embudo["rsh_observado"], 1)

    def test_gestion_rapida_socio_y_resolucion_alerta(self):
        resp = self.client.patch(
            f"/api/area-social/personas/{self.p2.id}/gestionar/",
            {
                "telefono": "+56999887766",
                "ahorro_cuenta": "99887766",
                "ahorro_banco": "BancoEstado",
                "ahorro_monto": "12.5",
                "rsh_porcentaje": "40",
                "resolver_alerta_id": self.alerta_p2.id,
                "nueva_observacion": "Depositó saldo pendiente y presentó cartola.",
            },
            format="json",
        )
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertEqual(resp.data["estado_general"], Persona.ESTADO_APTA)
        self.assertFalse(resp.data["falta_ahorro"])
        self.assertFalse(resp.data["sin_cuenta"])
        self.assertEqual(resp.data["ultima_bitacora"], "Depositó saldo pendiente y presentó cartola.")

    def test_aplicar_rukan_actualiza_ficha_existente(self):
        resp = self.client.post(
            "/api/area-social/aplicar-rukan/",
            {
                "comite_id": self.comite.id,
                "extraccion": {
                    "socio": {"rut": "15.111.222-3", "nombre": "María González"},
                    "estado_rukan": "Hábil DS49",
                    "programa": "DS49 Fondo Solidario",
                    "grupo_familiar": [
                        {"rut": "15.111.222-3", "nombre": "María González", "parentesco": "Titular"},
                        {"rut": "24.000.111-2", "nombre": "Tomás González", "parentesco": "Hijo", "discapacidad": True},
                    ],
                },
            },
            format="json",
        )
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertEqual(resp.data["integrantes"], 2)
        self.assertTrue(resp.data["discapacidad"])
        car = CaracterizacionSocial.objects.get(persona=self.p1)
        self.assertEqual(car.integrantes, 2)

    def test_asistente_operativo_oficio_y_diagnostico(self):
        resp = self.client.post(
            "/api/area-social/asistente-ia/",
            {
                "comite_id": self.comite.id,
                "modo": "oficio",
                "segmento": "falta_ahorro",
                "instruccion_extra": "Solicitar exención de ahorro por campamento catastrado.",
            },
            format="json",
        )
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertEqual(resp.data["destinatarios_count"], 1)
        self.assertIn("Pedro Soto", resp.data["texto"])
        self.assertIn("Solicitar exención de ahorro", resp.data["texto"])

    def test_importar_proyecto_multicomite_por_columna_y_multiples_archivos(self):
        import io
        import pandas as pd
        from django.core.files.uploadedfile import SimpleUploadedFile

        # 1. Planilla maestra con columna COMITÉ PROCEDENCIA (2 comités)
        buf1 = io.BytesIO()
        df1 = pd.DataFrame(
            [
                {"RUT": "17111222-3", "NOMBRE": "Ana Muñoz", "COMITÉ PROCEDENCIA": "Nuevo Mirador II", "AHORRO": 14},
                {"RUT": "18222333-4", "NOMBRE": "Luis Pino", "COMITÉ PROCEDENCIA": "Jardines Rezagados", "AHORRO": 12},
            ]
        )
        df1.to_excel(buf1, index=False)
        buf1.seek(0)
        f1 = SimpleUploadedFile("sabana_hacienda.xlsx", buf1.read())

        r1 = self.client.post(
            "/api/importar/excel/",
            {
                "archivo": f1,
                "proyecto_nombre": "La Hacienda",
                "comuna": "Loncoche",
                "decreto": "DS49",
                "usar_columna_comite": "1",
            },
            format="multipart",
        )
        self.assertEqual(r1.status_code, status.HTTP_201_CREATED)

        # 2. Segunda planilla independiente para un 3er comité del mismo proyecto
        buf2 = io.BytesIO()
        df2 = pd.DataFrame(
            [{"RUT": "19333444-5", "NOMBRE": "Rosa Jara", "AHORRO": 5}]
        )
        df2.to_excel(buf2, index=False)
        buf2.seek(0)
        f2 = SimpleUploadedFile("campamento_jire.xlsx", buf2.read())

        r2 = self.client.post(
            "/api/importar/excel/",
            {
                "archivo": f2,
                "proyecto_nombre": "La Hacienda",
                "comite_nombre": "Campamento Jiré",
                "comuna": "Loncoche",
                "decreto": "DS49",
            },
            format="multipart",
        )
        self.assertEqual(r2.status_code, status.HTTP_201_CREATED)

        # 3. Consulta consolidada del Proyecto Multi-Comité
        r_op = self.client.get("/api/area-social/comite-operativo/?comite=proyecto:La Hacienda")
        self.assertEqual(r_op.status_code, status.HTTP_200_OK)
        self.assertIsNotNone(r_op.data["proyecto_activo"])
        self.assertEqual(r_op.data["proyecto_activo"]["nombre"], "La Hacienda")
        self.assertEqual(len(r_op.data["proyecto_activo"]["comites"]), 3)
        self.assertEqual(r_op.data["embudo"]["total"], 3)

    def test_importar_excel_multiples_pestanas(self):
        import io
        import pandas as pd
        from django.core.files.uploadedfile import SimpleUploadedFile

        buf = io.BytesIO()
        with pd.ExcelWriter(buf) as writer:
            pd.DataFrame([{"RUT": "20111222-3", "NOMBRE": "Socio Etapa 1"}]).to_excel(
                writer, sheet_name="Etapa 1", index=False
            )
            pd.DataFrame([{"RUT": "21222333-4", "NOMBRE": "Socio Etapa 2"}]).to_excel(
                writer, sheet_name="Etapa 2", index=False
            )
        buf.seek(0)
        f = SimpleUploadedFile("multietapa.xlsx", buf.read())

        resp = self.client.post(
            "/api/importar/excel/",
            {
                "archivo": f,
                "proyecto_nombre": "Megaproyecto Sur",
                "todas_las_hojas": "1",
            },
            format="multipart",
        )
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED)
        self.assertEqual(resp.data["creados"], 2)
        self.assertEqual(Comite.objects.filter(proyecto="Megaproyecto Sur").count(), 2)

    def test_importar_excel_storage_remoto_sin_path_absoluto(self):
        import io
        from unittest.mock import patch
        import pandas as pd
        from django.core.files.uploadedfile import SimpleUploadedFile
        from django.db.models.fields.files import FieldFile

        buf = io.BytesIO()
        pd.DataFrame([{"RUT": "22333444-5", "NOMBRE": "Carla Remota"}]).to_excel(buf, index=False)
        buf.seek(0)
        f = SimpleUploadedFile("remoto.xlsx", buf.read())

        with patch.object(
            FieldFile,
            "path",
            new_callable=property,
            fget=lambda self: (_ for _ in ()).throw(
                NotImplementedError("This backend doesn't support absolute paths.")
            ),
        ):
            resp = self.client.post(
                "/api/importar/excel/",
                {"archivo": f, "comite_nombre": "Comité Nube"},
                format="multipart",
            )
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED)
        self.assertEqual(resp.data["creados"], 1)

    def test_preanalizar_detecta_comite_por_rut_y_nombre_y_cambios(self):
        import io
        import pandas as pd
        from django.core.files.uploadedfile import SimpleUploadedFile

        buf = io.BytesIO()
        pd.DataFrame(
            [
                {"RUT": "15.111.222-3", "NOMBRE": "María González", "AHORRO": 20.0, "RSH": 40},
                {"RUT": "16.222.333-4", "NOMBRE": "Pedro Soto", "AHORRO": 12.0, "RSH": 40},
                {"RUT": "23.444.555-6", "NOMBRE": "Socio Nuevo", "AHORRO": 10.0, "RSH": 40},
            ]
        ).to_excel(buf, index=False)
        buf.seek(0)
        f = SimpleUploadedFile("actualizacion_sin_nombre.xlsx", buf.read())

        resp = self.client.post(
            "/api/importar/preanalizar/",
            {"archivo": f},
            format="multipart",
        )
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        mejor = resp.data["mejor_coincidencia"]
        self.assertIsNotNone(mejor)
        self.assertEqual(mejor["comite_nombre"], "Comité Esperanza Sur")
        self.assertEqual(mejor["coincidencias_rut"], 2)
        self.assertEqual(mejor["coincidencias_nombre"], 2)
        self.assertEqual(mejor["nuevos_en_planilla"], 1)
        self.assertEqual(mejor["ahorro_subio"], 2)
        self.assertEqual(mejor["rsh_cambio"], 1)

    def test_importar_excel_con_nan_en_grupo_familiar_y_rut_pendiente(self):
        import io
        import pandas as pd
        from django.core.files.uploadedfile import SimpleUploadedFile

        buf = io.BytesIO()
        pd.DataFrame(
            [
                {
                    "COMITÉ PROCEDENCIA": "LLAIMA",
                    "NOMBRE ": "Daniela Acuña",
                    "RUT": "18.643.757-8",
                    "FECHA NAC": None,
                    "N° GRUPO FAM": None,
                },
                {
                    "COMITÉ PROCEDENCIA": "VILLA LAS FLORES",
                    "NOMBRE ": "Angélica Huenten",
                    "RUT": "18.283.896-9",
                    "FECHA NAC": "31-02-1992",
                    "N° GRUPO FAM": 4,
                },
                {
                    "COMITÉ PROCEDENCIA": "LLAIMA 2",
                    "NOMBRE ": "Carolina Aguilera",
                    "RUT": "pendiente",
                    "FECHA NAC": None,
                    "N° GRUPO FAM": None,
                },
            ]
        ).to_excel(buf, index=False)
        buf.seek(0)
        f = SimpleUploadedFile("mixta.xlsx", buf.read())

        resp = self.client.post(
            "/api/importar/excel/",
            {"archivo": f, "usar_columna_comite": "1", "proyecto_nombre": "Lautaro"},
            format="multipart",
        )
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED)
        # Ahora las 3 filas con nombre (incluyendo RUT pendiente) se crean sin omitirse
        self.assertEqual(resp.data["creados"], 3)
        self.assertEqual(resp.data["omitidos"], 0)
        self.assertEqual(resp.data["errores"], [])

        pend = Persona.objects.get(nombre="Carolina Aguilera")
        self.assertTrue(pend.rut.startswith("PEND-"))
        self.assertEqual(pend.estado_general, Persona.ESTADO_OBSERVADA)

        # Completar RUT en la ficha limpia la alerta de RUT pendiente
        r_patch = self.client.patch(
            f"/api/area-social/personas/{pend.id}/gestionar/",
            {"rut": "19.888.777-6"},
            format="json",
        )
        self.assertEqual(r_patch.status_code, status.HTTP_200_OK)
        self.assertEqual(r_patch.data["rut"], "19888777-6")
        self.assertFalse(r_patch.data["rut_pendiente"])

    def test_reglas_normativas_minvu_conecta_35uf_y_unipersonales(self):
        import io
        import pandas as pd
        from django.core.files.uploadedfile import SimpleUploadedFile

        buf = io.BytesIO()
        pd.DataFrame(
            [
                {
                    "NOMBRE ": "Caso Minvu Menor",
                    "RUT": "15.222.333-4",
                    "%RSH": 60,
                    "%MINVU CONECTA": 40,
                    "AHORRO": 10,
                },
                {
                    "NOMBRE ": "Caso Sobre 40",
                    "RUT": "16.333.444-5",
                    "%RSH": 70,
                    "%MINVU CONECTA": 70,
                    "AHORRO": 12,
                },
                {
                    "NOMBRE ": "Unipersonal Indigena",
                    "RUT": "17.444.555-6",
                    "%RSH": 40,
                    "%MINVU CONECTA": 0,
                    "TIPO FAMILIA": "UNIPERSONAL",
                    "N° GRUPO FAM": 1,
                    "ETNIA": "MAPUCHE",
                },
            ]
        ).to_excel(buf, index=False)
        buf.seek(0)
        f = SimpleUploadedFile("reglas.xlsx", buf.read())

        resp = self.client.post(
            "/api/importar/excel/",
            {"archivo": f, "comite_nombre": "Comité Reglas", "decreto": "DS49"},
            format="multipart",
        )
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED)

        r_op = self.client.get("/api/area-social/comite-operativo/?comite=Comité Reglas")
        self.assertEqual(r_op.status_code, status.HTTP_200_OK)
        por_nombre = {s["nombre"]: s for s in r_op.data["nomina"]}

        # 1. MINVU Conecta 40 < RSH 60 -> usa 40%, Vivienda Tipo, ahorro mínimo 10 UF
        c1 = por_nombre["Caso Minvu Menor"]
        self.assertEqual(c1["pct_efectivo"], 40.0)
        self.assertEqual(c1["fuente_pct"], "MINVU Conecta")
        self.assertFalse(c1["sobre_40"])
        self.assertEqual(c1["vivienda_tipo"], "Vivienda Tipo")
        self.assertFalse(c1["falta_ahorro"])

        # 2. Sobre 40% (70% en tramo 61-80% DS49 Art. 37) -> Vivienda Tipo 35 UF, ahorro mínimo 25 UF
        c2 = por_nombre["Caso Sobre 40"]
        self.assertTrue(c2["sobre_40"])
        self.assertEqual(c2["vivienda_tipo"], "Vivienda Tipo 35 UF")
        self.assertEqual(c2["ahorro_minimo"], 25.0)
        self.assertTrue(c2["falta_ahorro"])

        # 3. Unipersonal con calidad indígena habilitada y cruzada con RSH
        c3 = por_nombre["Unipersonal Indigena"]
        self.assertTrue(c3["es_unipersonal"])
        self.assertIn("Calidad indígena / pueblo originario", c3["criterios_excepcion"])
        self.assertNotEqual(c3["estado_general"], Persona.ESTADO_BLOQUEADA)

    def test_metricas_sociales_y_exportacion_docx(self):
        import base64
        import io
        from PIL import Image

        r_op = self.client.get(f"/api/area-social/comite-operativo/?comite={self.comite.id}")
        self.assertEqual(r_op.status_code, status.HTTP_200_OK)
        self.assertIn("metricas", r_op.data)
        metricas = r_op.data["metricas"]
        self.assertEqual(metricas["kpis"]["total_familias"], 2)
        self.assertEqual(metricas["kpis"]["aptos"], 1)
        self.assertEqual(metricas["kpis"]["bloqueados"], 1)
        self.assertEqual(metricas["kpis"]["ahorro_total_uf"], 19.5)
        self.assertTrue(len(metricas["analisis_texto"]) > 20)

        # Generar un PNG mínimo válido para probar el embebido en .docx
        img_buf = io.BytesIO()
        Image.new("RGB", (40, 20), color=(16, 185, 129)).save(img_buf, format="PNG")
        b64_png = "data:image/png;base64," + base64.b64encode(img_buf.getvalue()).decode("ascii")

        r_docx = self.client.post(
            "/api/area-social/exportar-metricas-docx/",
            {
                "comite": str(self.comite.id),
                "charts": {"habilitacion": b64_png, "rsh": b64_png},
                "notas_adicionales": "Acuerdo de asamblea Ecobarrio.",
            },
            format="json",
        )
        self.assertEqual(r_docx.status_code, status.HTTP_200_OK)
        self.assertEqual(
            r_docx["Content-Type"],
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        )
        self.assertTrue(r_docx.content.startswith(b"PK"))
        self.assertGreater(len(r_docx.content), 5000)

    def test_estandarizacion_ds10_y_ds49_art35(self):
        from decimal import Decimal
        from habitacional.services.excel_importer import calcular_reglas_normativas

        # DS10 Art. 11: Adulto mayor <= 40% queda exento de ahorro (0 UF)
        r_am_ds10 = calcular_reglas_normativas(
            rsh_pct=40,
            decreto="DS10",
            persona_mayor=True,
            es_unipersonal=True,
        )
        self.assertEqual(r_am_ds10["ahorro_requerido"], Decimal("0"))
        self.assertTrue(r_am_ds10["exento_ahorro"])
        self.assertTrue(r_am_ds10["estado_unipersonal"]["habilitada"])

        # DS10 Art. 11: tramo 41-60% -> 30 UF; >60% -> 50 UF
        r_60_ds10 = calcular_reglas_normativas(rsh_pct=55, decreto="DS10")
        self.assertEqual(r_60_ds10["ahorro_requerido"], Decimal("30"))
        r_70_ds10 = calcular_reglas_normativas(rsh_pct=70, decreto="DS10")
        self.assertEqual(r_70_ds10["ahorro_requerido"], Decimal("50"))

        # DS49 Art. 35 e): Subsidio Grupo Familiar (+70 UF) con 4 integrantes + Adulto Mayor
        r_gf = calcular_reglas_normativas(
            rsh_pct=40,
            decreto="DS49",
            persona_mayor=True,
            integrantes=4,
        )
        self.assertTrue(any("Grupo Familiar" in x for x in r_gf["subsidios_complementarios"]))
