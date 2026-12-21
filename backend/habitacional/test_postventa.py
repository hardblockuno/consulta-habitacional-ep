from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from .models import TicketPostventa


class TicketPostventaAPITests(TestCase):
    def setUp(self):
        self.client = APIClient()

    def test_crear_ticket_beneficiario(self):
        payload = {
            "rut": "12.345.678-9",
            "nombre": "Juan Pérez",
            "telefono": "+56912345678",
            "email": "juan.perez@correo.cl",
            "comite_nombre": "Comité Los Robles",
            "vivienda_direccion": "Casa 15 Mz B",
            "recinto": "Baño",
            "descripcion": "Filtración bajo el lavamanos",
            "urgencia": "normal",
        }
        response = self.client.post("/api/postventa/tickets/", payload, format="json")
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertTrue(response.data["codigo"].startswith("PV-"))
        self.assertEqual(response.data["email"], "juan.perez@correo.cl")
        self.assertEqual(response.data["estado"], "recibida")
        self.assertEqual(response.data["estado_display"], "Recibida")

    def test_consultar_ticket_beneficiario(self):
        ticket = TicketPostventa.objects.create(
            rut="12.345.678-9",
            nombre="Juan Pérez",
            telefono="+56912345678",
            comite_nombre="Comité Los Robles",
            recinto="Baño",
            descripcion="Gotera en grifo",
        )
        # Consulta por RUT exacto
        response = self.client.get(f"/api/postventa/tickets/consultar/?rut={ticket.rut}")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(response.data), 1)
        self.assertEqual(response.data[0]["codigo"], ticket.codigo)

        # Consulta por RUT sin puntos (12345678-9)
        response_sin_puntos = self.client.get("/api/postventa/tickets/consultar/?rut=12345678-9")
        self.assertEqual(response_sin_puntos.status_code, status.HTTP_200_OK)
        self.assertEqual(len(response_sin_puntos.data), 1)

        # Consulta por RUT sin puntos ni guión (123456789)
        response_limpio = self.client.get("/api/postventa/tickets/consultar/?rut=123456789")
        self.assertEqual(response_limpio.status_code, status.HTTP_200_OK)
        self.assertEqual(len(response_limpio.data), 1)

        # Consulta por código
        response = self.client.get(f"/api/postventa/tickets/consultar/?codigo={ticket.codigo}")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(response.data), 1)
        self.assertEqual(response.data[0]["id"], ticket.id)

    def test_multiples_recintos_ticket(self):
        payload = {
            "rut": "18.765.432-1",
            "nombre": "María Rojas",
            "telefono": "+56987654321",
            "recintos": ["Baño", "Cocina", "Techumbre / Cubierta"],
            "descripcion": "Filtración en baño y gotera en cubierta de cocina",
            "urgencia": "normal",
        }
        response = self.client.post("/api/postventa/tickets/", payload, format="json")
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(len(response.data["recintos"]), 3)
        self.assertIn("Baño", response.data["recinto"])
        self.assertIn("Cocina", response.data["recinto"])
        self.assertIn("Techumbre", response.data["recinto"])

    def test_resolver_ticket_equipo_ep(self):
        ticket = TicketPostventa.objects.create(
            rut="12.345.678-9",
            nombre="Juan Pérez",
            telefono="+56912345678",
            descripcion="Filtración en flexible",
        )
        self.assertEqual(ticket.estado, TicketPostventa.ESTADO_RECIBIDA)

        resolver_payload = {
            "respuesta_tecnica": "Se visitó el domicilio, se sustituyó el flexible dañado y se comprobó estanqueidad.",
            "tecnico_responsable": "Carlos Muñoz - Técnico EP",
        }
        response = self.client.post(f"/api/postventa/tickets/{ticket.id}/resolver/", resolver_payload, format="json")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["estado"], "resuelta")
        self.assertEqual(response.data["respuesta_tecnica"], resolver_payload["respuesta_tecnica"])
        self.assertIsNotNone(response.data["fecha_resolucion"])

        # Beneficiario consulta y ve la respuesta
        check_resp = self.client.get(f"/api/postventa/tickets/consultar/?codigo={ticket.codigo}")
        self.assertEqual(check_resp.data[0]["estado"], "resuelta")
        self.assertEqual(check_resp.data[0]["respuesta_tecnica"], resolver_payload["respuesta_tecnica"])

    def test_metricas_postventa(self):
        TicketPostventa.objects.create(rut="1", nombre="A", descripcion="Falla 1", estado="recibida")
        TicketPostventa.objects.create(rut="2", nombre="B", descripcion="Falla 2", estado="en_gestion")
        TicketPostventa.objects.create(rut="3", nombre="C", descripcion="Falla 3", estado="resuelta", urgencia="urgente")

        response = self.client.get("/api/postventa/tickets/resumen/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["total"], 3)
        self.assertEqual(response.data["recibidas"], 1)
        self.assertEqual(response.data["en_gestion"], 1)
        self.assertEqual(response.data["resueltas"], 1)
        self.assertEqual(response.data["urgentes"], 1)

    def test_crear_ticket_con_items_recintos(self):
        import json
        from django.core.files.uploadedfile import SimpleUploadedFile

        # Imagen GIF válida de 1x1 pixel para pasar la validación de Pillow ImageField
        gif_bytes = (
            b"GIF89a\x01\x00\x01\x00\x80\x00\x00\xff\xff\xff\x00\x00\x00!\xf9"
            b"\x04\x01\x00\x00\x00\x00,\x00\x00\x00\x00\x01\x00\x01\x00\x00\x02\x02D\x01\x00;"
        )
        foto_bano = SimpleUploadedFile("bano.gif", gif_bytes, content_type="image/gif")
        foto_techo = SimpleUploadedFile("techo.gif", gif_bytes, content_type="image/gif")

        payload = {
            "rut": "15.999.888-7",
            "nombre": "Ana Valenzuela",
            "telefono": "+56955554444",
            "items": json.dumps([
                {
                    "recinto": "Baño",
                    "observaciones": "Filtración en flexible de lavamanos",
                    "foto_key": "item_foto_0",
                },
                {
                    "recinto": "Techumbre / Cubierta",
                    "observaciones": "Gotera cerca de cumbrera en días de lluvia",
                    "foto_key": "item_foto_1",
                },
            ]),
            "item_foto_0": foto_bano,
            "item_foto_1": foto_techo,
        }
        response = self.client.post("/api/postventa/tickets/", payload, format="multipart")
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(len(response.data["items"]), 2)
        self.assertEqual(response.data["items"][0]["recinto"], "Baño")
        self.assertEqual(response.data["items"][0]["observaciones"], "Filtración en flexible de lavamanos")
        self.assertTrue("bano" in response.data["items"][0]["foto"])
        self.assertEqual(response.data["items"][1]["recinto"], "Techumbre / Cubierta")
        self.assertTrue("techo" in response.data["items"][1]["foto"])
        self.assertIn("Baño", response.data["recinto"])
        self.assertIn("Techumbre / Cubierta", response.data["recinto"])

    def test_despacho_correo_constructora_y_beneficiario(self):
        from django.core import mail
        from habitacional.services.postventa_mailer import (
            _enviar_correo_constructora,
            _enviar_comprobante_beneficiario,
        )

        ticket = TicketPostventa.objects.create(
            rut="19.876.543-2",
            nombre="Carlos Morales",
            telefono="+56911223344",
            email="carlos.morales@ejemplo.cl",
            comite_nombre="Comité Villa Verde",
            vivienda_direccion="Pasaje Los Alerces 45",
            recinto="Cocina",
            descripcion="Fuga de gas en conexión a calefón",
            urgencia="urgente",
        )

        # 1. Test envio correo constructora
        mail.outbox = []
        _enviar_correo_constructora(ticket)
        self.assertEqual(len(mail.outbox), 1)
        msg_constructora = mail.outbox[0]
        self.assertIn("lucas.villar997@gmail.com", msg_constructora.to)
        self.assertIn("[URGENTE]", msg_constructora.subject)
        self.assertIn("Carlos Morales", msg_constructora.body)
        self.assertIn("19.876.543-2", msg_constructora.body)
        self.assertIn("Fuga de gas", msg_constructora.body)

        # 2. Test envio comprobante beneficiario
        mail.outbox = []
        _enviar_comprobante_beneficiario(ticket)
        self.assertEqual(len(mail.outbox), 1)
        msg_beneficiario = mail.outbox[0]
        self.assertIn("carlos.morales@ejemplo.cl", msg_beneficiario.to)
        self.assertIn(ticket.codigo, msg_beneficiario.subject)
        self.assertIn("Carlos Morales", msg_beneficiario.body)

    def test_compresion_automatica_imagen_grande(self):
        import io
        import json
        from PIL import Image
        from django.core.files.uploadedfile import SimpleUploadedFile

        # Crear imagen PNG grande de 2400x1800 px con ruido/gradiente para comprobar compresión
        img = Image.new("RGBA", (2400, 1800), (180, 120, 90, 255))
        buf = io.BytesIO()
        img.save(buf, format="PNG")
        peso_original = buf.tell()
        foto_grande = SimpleUploadedFile("fachada_grande.png", buf.getvalue(), content_type="image/png")

        payload = {
            "rut": "16.111.222-3",
            "nombre": "Pedro Castro",
            "telefono": "+56933445566",
            "items": json.dumps([
                {
                    "recinto": "Fachada / Muros Exteriores",
                    "observaciones": "Fisura superficial en estuco exterior",
                    "foto_key": "item_foto_0",
                }
            ]),
            "item_foto_0": foto_grande,
        }
        response = self.client.post("/api/postventa/tickets/", payload, format="multipart")
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)

        ticket = TicketPostventa.objects.get(id=response.data["id"])
        item = ticket.items.first()
        self.assertTrue(item.foto.name.endswith(".jpg"))
        with item.foto.open("rb") as f:
            data_guardada = f.read()
        with Image.open(io.BytesIO(data_guardada)) as img_guardada:
            self.assertLessEqual(max(img_guardada.size), 1400)
            self.assertEqual(img_guardada.format, "JPEG")
        self.assertLess(len(data_guardada), peso_original + 50000)

    def test_cloudinary_storage_y_adjunto_correo_sin_path_local(self):
        from unittest.mock import patch
        from django.core import mail
        from django.core.files.base import ContentFile
        from habitacional.storage import CloudinaryMediaStorage
        from habitacional.services.postventa_mailer import _adjuntar_foto_correo

        storage = CloudinaryMediaStorage(prefix="sigep_test")
        with patch("cloudinary.uploader.upload") as mock_upload, patch(
            "cloudinary.utils.cloudinary_url",
            return_value=("https://res.cloudinary.com/demo/image/upload/sigep_test/foto_abc12345.jpg", {}),
        ):
            nombre_guardado = storage._save("postventa/foto.jpg", ContentFile(b"fake-jpeg-bytes", name="foto.jpg"))
            self.assertEqual(nombre_guardado, "sigep_test/postventa/foto.jpg")
            mock_upload.assert_called_once()
            self.assertEqual(
                storage.url(nombre_guardado),
                "https://res.cloudinary.com/demo/image/upload/sigep_test/foto_abc12345.jpg",
            )

        # Verificar que el mailer adjunta fotos mediante open('rb') sin usar .path
        class RemoteFieldFileStub:
            name = "sigep_test/postventa/foto.jpg"

            @property
            def path(self):
                raise NotImplementedError("Storage remoto no soporta .path")

            def open(self, mode="rb"):
                return ContentFile(b"\xff\xd8\xff\xe0jpeg-content", name="foto.jpg")

        msg = mail.EmailMultiAlternatives("Asunto", "Cuerpo", "from@sigep.cl", ["to@sigep.cl"])
        _adjuntar_foto_correo(msg, RemoteFieldFileStub(), "Foto_1_Bano.jpg", "test remoto")
        self.assertEqual(len(msg.attachments), 1)
        self.assertEqual(msg.attachments[0][0], "Foto_1_Bano.jpg")

    def test_visto_bueno_y_despacho_manual_constructora(self):
        from unittest.mock import patch
        from django.contrib.auth.models import User
        from django.core import mail
        from rest_framework.authtoken.models import Token
        from habitacional.services.postventa_mailer import _enviar_comprobante_beneficiario

        # 1. Beneficiario ingresa ticket: solo encola comprobante al cliente, NO despacha a constructora
        with patch("habitacional.services.postventa_mailer.despachar_comprobante_beneficiario_async") as mock_comp:
            with self.captureOnCommitCallbacks(execute=True):
                mail.outbox = []
                resp = self.client.post(
                    "/api/postventa/tickets/",
                    {
                        "rut": "17.222.333-4",
                        "nombre": "Rosa Contreras",
                        "telefono": "+56977778888",
                        "email": "rosa@correo.cl",
                        "vivienda_direccion": "Casa 12, Comité Nuevo Amanecer",
                        "recinto": "Cocina",
                        "descripcion": "Llave de lavaplatos con fuga",
                    },
                    format="json",
                )
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED)
        self.assertFalse(resp.data["despachado_constructora"])
        self.assertEqual(len(mail.outbox), 0)  # Ningún correo automático a constructora
        ticket_id = resp.data["id"]
        mock_comp.assert_called_once_with(ticket_id)

        # Comprobante al beneficiario funciona por separado
        _enviar_comprobante_beneficiario(TicketPostventa.objects.get(id=ticket_id))
        self.assertEqual(len(mail.outbox), 1)
        self.assertEqual(mail.outbox[0].to, ["rosa@correo.cl"])

        # 2. Usuario anónimo no puede despachar a constructora
        resp_anon = self.client.post(f"/api/postventa/tickets/{ticket_id}/despachar_constructora/", {}, format="json")
        self.assertEqual(resp_anon.status_code, status.HTTP_401_UNAUTHORIZED)

        # 3. Profesional autenticado da visto bueno y despacha a constructora
        prof = User.objects.create_user(username="jasmin@ep.cl", email="jasmin@ep.cl", password="Password123!")
        prof.perfil.nombre_completo = "Jazmín Soto"
        prof.perfil.rol = "tecnico"
        prof.perfil.save()
        token, _ = Token.objects.get_or_create(user=prof)

        mail.outbox = []
        resp_despacho = self.client.post(
            f"/api/postventa/tickets/{ticket_id}/despachar_constructora/",
            {
                "destinatario": "constructora.real@empresa.cl",
                "comentario_ep": "Validado en revisión técnica EP.",
            },
            HTTP_AUTHORIZATION=f"Token {token.key}",
            format="json",
        )
        self.assertEqual(resp_despacho.status_code, status.HTTP_200_OK)
        self.assertTrue(resp_despacho.data["despachado_constructora"])
        self.assertEqual(resp_despacho.data["estado"], "en_gestion")
        self.assertEqual(resp_despacho.data["despachado_por"], "Jazmín Soto")
        self.assertEqual(resp_despacho.data["correo_constructora_destino"], "constructora.real@empresa.cl")
        self.assertEqual(len(mail.outbox), 1)
        self.assertEqual(mail.outbox[0].to, ["constructora.real@empresa.cl"])
        self.assertIn("Validado en revisión técnica EP.", mail.outbox[0].body)

        # 4. Evitar reenvío accidental sin forzar=True
        resp_dup = self.client.post(
            f"/api/postventa/tickets/{ticket_id}/despachar_constructora/",
            {},
            HTTP_AUTHORIZATION=f"Token {token.key}",
            format="json",
        )
        self.assertEqual(resp_dup.status_code, status.HTTP_400_BAD_REQUEST)

    def test_generacion_codigo_unico_sin_colisiones_tras_eliminar(self):
        t1 = TicketPostventa.objects.create(rut="1-9", nombre="A", descripcion="Falla A")
        t2 = TicketPostventa.objects.create(rut="2-7", nombre="B", descripcion="Falla B")
        self.assertNotEqual(t1.codigo, t2.codigo)
        # Borrar el primero haría colisionar count()+1; el nuevo algoritmo debe generar el siguiente correlativo sin chocar
        t1.delete()
        t3 = TicketPostventa.objects.create(rut="3-5", nombre="C", descripcion="Falla C")
        self.assertNotEqual(t3.codigo, t2.codigo)

    def test_eliminar_ticket_postventa(self):
        from django.contrib.auth.models import User
        from rest_framework.authtoken.models import Token
        from habitacional.models import ItemTicketPostventa

        ticket = TicketPostventa.objects.create(
            rut="14.555.666-7",
            nombre="Ticket Prueba Eliminar",
            descripcion="Registro de prueba",
        )
        ItemTicketPostventa.objects.create(ticket=ticket, recinto="Baño", observaciones="Prueba")

        # Anónimo no puede eliminar
        resp_anon = self.client.delete(f"/api/postventa/tickets/{ticket.id}/")
        self.assertEqual(resp_anon.status_code, status.HTTP_401_UNAUTHORIZED)

        # Profesional autenticado sí puede eliminar
        user = User.objects.create_user(username="prof@ep.cl", email="prof@ep.cl", password="Password123!")
        token, _ = Token.objects.get_or_create(user=user)
        resp_del = self.client.delete(
            f"/api/postventa/tickets/{ticket.id}/",
            HTTP_AUTHORIZATION=f"Token {token.key}",
        )
        self.assertEqual(resp_del.status_code, status.HTTP_204_NO_CONTENT)
        self.assertFalse(TicketPostventa.objects.filter(id=ticket.id).exists())
        self.assertEqual(ItemTicketPostventa.objects.filter(ticket_id=ticket.id).count(), 0)

    def test_health_endpoint_warmup(self):
        resp = self.client.get("/api/health/")
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertEqual(resp.data.get("status") if hasattr(resp, "data") else resp.json().get("status"), "ok")

    def test_envio_via_resend_http_api_con_adjunto(self):
        import json
        from unittest.mock import MagicMock, patch
        from django.test import override_settings
        from habitacional.services.postventa_mailer import _enviar_via_resend_api

        fake_resp = MagicMock()
        fake_resp.status = 200
        fake_resp.__enter__.return_value = fake_resp

        with override_settings(RESEND_API_KEY="re_test_123456"):
            with patch("urllib.request.urlopen", return_value=fake_resp) as mock_url:
                ok = _enviar_via_resend_api(
                    remitente="SIGEP Postventa <postventa@sigep.lat>",
                    destinatarios=["constructora@empresa.cl"],
                    asunto="Postventa PV-2026-0001",
                    cuerpo_texto="Detalle",
                    cuerpo_html="<p>Detalle</p>",
                    adjuntos=[("Foto_1_Bano.jpg", b"jpeg-bytes", "image/jpeg")],
                )
                self.assertTrue(ok)
                req_obj = mock_url.call_args[0][0]
                self.assertEqual(req_obj.full_url, "https://api.resend.com/emails")
                body = json.loads(req_obj.data.decode("utf-8"))
                self.assertEqual(body["to"], ["constructora@empresa.cl"])
                self.assertEqual(len(body["attachments"]), 1)
                self.assertEqual(body["attachments"][0]["filename"], "Foto_1_Bano.jpg")

    def test_directorio_correos_constructora_admin(self):
        from django.contrib.auth.models import User
        from rest_framework.authtoken.models import Token

        admin = User.objects.create_superuser(username="adm@ep.cl", email="adm@ep.cl", password="Password123!")
        admin_token, _ = Token.objects.get_or_create(user=admin)

        normal = User.objects.create_user(username="tec@ep.cl", email="tec@ep.cl", password="Password123!")
        normal_token, _ = Token.objects.get_or_create(user=normal)

        # Un técnico no puede crear correos de constructora
        resp_forb = self.client.post(
            "/api/postventa/constructoras/",
            {"nombre": "Constructora A", "email": "a@const.cl"},
            HTTP_AUTHORIZATION=f"Token {normal_token.key}",
            format="json",
        )
        self.assertEqual(resp_forb.status_code, status.HTTP_403_FORBIDDEN)

        # El administrador sí puede crear y eliminar, y el técnico puede listar
        resp_ok = self.client.post(
            "/api/postventa/constructoras/",
            {"nombre": "Constructora Sur", "email": "postventa@sur.cl"},
            HTTP_AUTHORIZATION=f"Token {admin_token.key}",
            format="json",
        )
        self.assertEqual(resp_ok.status_code, status.HTTP_201_CREATED)

        resp_list = self.client.get(
            "/api/postventa/constructoras/",
            HTTP_AUTHORIZATION=f"Token {normal_token.key}",
        )
        self.assertEqual(resp_list.status_code, status.HTTP_200_OK)
        self.assertEqual(len(resp_list.data), 1)
        self.assertEqual(resp_list.data[0]["email"], "postventa@sur.cl")

    def test_respaldo_automatico_ep_al_ingresar_ticket(self):
        from django.core import mail
        from django.test import override_settings
        from habitacional.services.postventa_mailer import _enviar_comprobante_worker

        ticket = TicketPostventa.objects.create(
            rut="15.111.222-3",
            nombre="Beneficiario Respaldo",
            telefono="+56912345678",
            email="familia@ejemplo.cl",
            recinto="Cocina",
            descripcion="Filtración llave lavaplatos",
        )

        with override_settings(
            RESEND_API_KEY="",
            EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
            EP_POSTVENTA_RESPALDO_EMAIL="postventasplansocial@gmail.com",
        ):
            _enviar_comprobante_worker(ticket.id)

        ticket.refresh_from_db()
        self.assertFalse(ticket.despachado_constructora)
        destinatarios = [dest for msg in mail.outbox for dest in msg.to]
        self.assertIn("postventasplansocial@gmail.com", destinatarios)
        self.assertIn("familia@ejemplo.cl", destinatarios)
        respaldo_msg = next(m for m in mail.outbox if "postventasplansocial@gmail.com" in m.to)
        self.assertIn("[RESPALDO EP]", respaldo_msg.subject)

    def test_despacho_simultaneo_multiples_correos_constructora(self):
        from django.contrib.auth.models import User
        from django.core import mail
        from django.test import override_settings

        admin = User.objects.create_user(username="tecnico_multi", password="x", is_staff=True)
        ticket = TicketPostventa.objects.create(
            rut="14.222.333-4",
            nombre="Juan Pérez",
            telefono="+56988887777",
            recinto="Baño",
            descripcion="Filtración en ducha",
        )
        self.client.force_authenticate(user=admin)
        mail.outbox = []
        with override_settings(
            RESEND_API_KEY="",
            EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
        ):
            resp = self.client.post(
                f"/api/postventa/tickets/{ticket.id}/despachar_constructora/",
                {
                    "destinatario": "brianpoblete2021@gmail.com",
                    "cc": ["emorales@cimol.cl", "elagos@cimol.cl"],
                    "comentario_ep": "Despacho con Para y CC",
                },
                format="json",
            )
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertTrue(resp.data["despachado_constructora"])
        self.assertEqual(
            resp.data["correo_constructora_destino"],
            "brianpoblete2021@gmail.com (CC: emorales@cimol.cl, elagos@cimol.cl)",
        )
        self.assertEqual(len(mail.outbox), 1)
        self.assertEqual(mail.outbox[0].to, ["brianpoblete2021@gmail.com"])
        self.assertEqual(mail.outbox[0].cc, ["emorales@cimol.cl", "elagos@cimol.cl"])
        self.assertEqual(mail.outbox[0].reply_to, ["postventasplansocial@gmail.com"])

    def test_despacho_con_acta_pdf_adjunta(self):
        from django.contrib.auth.models import User
        from django.core import mail
        from django.core.files.uploadedfile import SimpleUploadedFile
        from django.test import override_settings

        admin = User.objects.create_user(username="tecnico_adj", password="x", is_staff=True)
        ticket = TicketPostventa.objects.create(
            rut="15.333.444-5",
            nombre="María López",
            telefono="+56999998888",
            recinto="Cocina",
            descripcion="Puerta de mueble descuadrada",
        )
        acta_pdf = SimpleUploadedFile(
            "Acta_Resolucion_Caso.pdf",
            b"%PDF-1.4\n%Acta de prueba\n",
            content_type="application/pdf",
        )
        self.client.force_authenticate(user=admin)
        mail.outbox = []
        with override_settings(
            RESEND_API_KEY="",
            EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
        ):
            resp = self.client.post(
                f"/api/postventa/tickets/{ticket.id}/despachar_constructora/",
                {
                    "destinatario": "brianpoblete2021@gmail.com",
                    "cc": ["emorales@cimol.cl", "elagos@cimol.cl"],
                    "comentario_ep": "Se adjunta acta de resolución para firma en terreno.",
                    "forzar": "false",
                    "adjuntos": acta_pdf,
                },
                format="multipart",
            )
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertEqual(len(mail.outbox), 1)
        self.assertEqual(mail.outbox[0].to, ["brianpoblete2021@gmail.com"])
        self.assertEqual(mail.outbox[0].cc, ["emorales@cimol.cl", "elagos@cimol.cl"])
        self.assertEqual(mail.outbox[0].reply_to, ["postventasplansocial@gmail.com"])
        nombres_adj = [att[0] for att in mail.outbox[0].attachments]
        self.assertIn("Acta_Resolucion_Caso.pdf", nombres_adj)
