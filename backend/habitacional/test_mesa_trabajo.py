# -*- coding: utf-8 -*-
from datetime import timedelta

from django.contrib.auth.models import User
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase

from .models import TareaMesaTrabajo


class MesaTrabajoAPITests(APITestCase):
    def setUp(self):
        self.user_a = User.objects.create_user(username="prof_a", password="pw")
        self.user_b = User.objects.create_user(username="prof_b", password="pw")
        self.client.force_authenticate(user=self.user_a)

    def test_aislamiento_por_usuario_y_crud(self):
        hoy = timezone.localdate()
        # User B crea una tarea
        TareaMesaTrabajo.objects.create(
            usuario=self.user_b,
            titulo="Tarea privada B",
            estado="pendiente",
            fecha_programada=hoy,
        )

        # User A crea una tarea con checklist
        resp = self.client.post(
            "/api/mesa-trabajo/tareas/",
            {
                "titulo": "Preparar nómina La Hacienda",
                "estado": "pendiente",
                "prioridad": "alta",
                "categoria": "serviu",
                "fecha_programada": hoy.isoformat(),
                "hora_inicio": "09:30",
                "etiqueta_proyecto": "La Hacienda",
                "checklist": [
                    {"texto": "Revisar RUTs", "hecho": True},
                    {"texto": "Subir a RUKAN", "hecho": False},
                ],
            },
            format="json",
        )
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED)
        tid = resp.data["id"]

        # User A solo ve su propia tarea
        list_resp = self.client.get("/api/mesa-trabajo/tareas/")
        self.assertEqual(list_resp.status_code, status.HTTP_200_OK)
        items = list_resp.data.get("results", list_resp.data)
        self.assertEqual(len(items), 1)
        self.assertEqual(items[0]["titulo"], "Preparar nómina La Hacienda")

        # Mover a completada actualiza completada_en
        move_resp = self.client.post(
            f"/api/mesa-trabajo/tareas/{tid}/mover/",
            {"estado": "completada", "orden": 1},
            format="json",
        )
        self.assertEqual(move_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(move_resp.data["estado"], "completada")
        self.assertIsNotNone(move_resp.data["completada_en"])

    def test_resumen_vencidas_y_hoy(self):
        hoy = timezone.localdate()
        ayer = hoy - timedelta(days=1)
        TareaMesaTrabajo.objects.create(
            usuario=self.user_a,
            titulo="Vencida",
            estado="en_progreso",
            fecha_programada=ayer,
        )
        TareaMesaTrabajo.objects.create(
            usuario=self.user_a,
            titulo="Hoy",
            estado="pendiente",
            fecha_programada=hoy,
        )
        res = self.client.get("/api/mesa-trabajo/tareas/resumen/")
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertEqual(res.data["activas"], 2)
        self.assertEqual(res.data["hoy"], 1)
        self.assertEqual(res.data["vencidas"], 1)
