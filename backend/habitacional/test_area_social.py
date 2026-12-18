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
