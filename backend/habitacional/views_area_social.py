import json
import logging
import os
import re
import sys
from decimal import Decimal, InvalidOperation
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from django.conf import settings
from django.db import transaction
from django.db.models import Prefetch
from django.http import HttpResponse
from rest_framework import parsers, permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import (
    Ahorro,
    Alerta,
    CaracterizacionSocial,
    Comite,
    Observacion,
    Persona,
    Postulacion,
    RSH,
)
from .services.area_social_metricas import (
    calcular_metricas_sociales,
    generar_informe_metricas_docx,
)
from .services.excel_importer import (
    calcular_reglas_normativas,
    normalizar_rut,
    persona_tiene_etnia,
)
from .services.gemini_excel_analyzer import (
    DEFAULT_GEMINI_MODEL,
    GEMINI_API_URL_TEMPLATE,
    get_gemini_api_key,
)
from .services.rukan_ai import (
    RukanAIConfigurationError,
    RukanAIError,
    RukanAIQuotaError,
    extraer_rukan_con_ia,
)

logger = logging.getLogger(__name__)


def _normalizar_rut_alnum(rut_str: str) -> str:
    return re.sub(r"[^0-9Kk]", "", str(rut_str or "")).upper()


def _formatear_rut_canonico(rut_str: str) -> str:
    limpio = _normalizar_rut_alnum(rut_str)
    if len(limpio) < 2:
        return str(rut_str or "").strip()
    return f"{limpio[:-1]}-{limpio[-1]}"


def _serialize_socio_operativo(p: Persona) -> dict:
    car = getattr(p, "caracterizacion_social", None)
    rsh = getattr(p, "rsh", None)
    aho = getattr(p, "ahorro", None)
    post = getattr(p, "postulacion", None)

    alertas_list = [
        {
            "id": a.id,
            "tipo": a.tipo,
            "severidad": a.severidad,
            "titulo": a.titulo,
            "detalle": a.detalle,
            "impacta_estado": a.impacta_estado,
        }
        for a in p.alertas.all()
        if a.activa
    ]

    rsh_pct = float(rsh.porcentaje) if (rsh and rsh.porcentaje is not None) else None
    minvu_pct = float(post.minvu_conecta) if (post and post.minvu_conecta is not None) else None
    aho_monto = float(aho.monto_actual) if (aho and aho.monto_actual is not None) else None
    aho_cuenta = (aho.numero_cuenta if aho else "") or ""
    aho_banco = (aho.banco if aho else "") or ""
    decreto = p.comite.decreto if p.comite_id else "DS49"

    integrantes = car.integrantes if car else None
    grupo_txt = " ".join(
        filter(None, [car.grupo_familiar if car else "", car.tipo_familia if car else ""])
    ).lower()
    es_unipersonal = bool(
        integrantes == 1 or "unipersonal" in grupo_txt or "persona sola" in grupo_txt
    )

    reglas = calcular_reglas_normativas(
        rsh_pct=rsh_pct,
        minvu_pct=minvu_pct,
        decreto=decreto,
        persona_mayor=p.persona_mayor,
        discapacidad=p.discapacidad,
        tiene_etnia=persona_tiene_etnia(p),
        es_unipersonal=es_unipersonal,
        integrantes=integrantes,
        ahorro_minimo_base=(
            aho.ahorro_minimo if (aho and aho.ahorro_minimo is not None) else Decimal("10")
        ),
    )
    aho_min = float(reglas["ahorro_requerido"])
    pct_efectivo = reglas["pct_efectivo"]

    falta_ahorro = bool(
        (aho and aho.insuficiente)
        or aho_monto is None
        or (aho_min > 0 and aho_monto < aho_min)
    )
    sin_cuenta = not aho_cuenta.strip() or not aho_banco.strip()
    exento_rsh = bool(p.persona_mayor or p.discapacidad or persona_tiene_etnia(p))
    rsh_observado = bool(pct_efectivo is None or (pct_efectivo > 40 and not exento_rsh))
    rut_pendiente = bool(str(p.rut or "").startswith("PEND-"))

    datos_pendientes = []
    if rut_pendiente:
        datos_pendientes.append("RUT")
    if pct_efectivo is None:
        datos_pendientes.append("RSH")
    if not aho_cuenta.strip():
        datos_pendientes.append("N° Cuenta")
    if aho_monto is None:
        datos_pendientes.append("Ahorro")
    if not (p.telefono or "").strip():
        datos_pendientes.append("Teléfono")

    motivos = []
    if rut_pendiente:
        motivos.append("RUT pendiente")
    if reglas["sobre_40"]:
        motivos.append(f"Sobre 40% ({reglas['vivienda_tipo']})")
    if falta_ahorro:
        motivos.append("Ahorro bajo mínimo")
    if sin_cuenta:
        motivos.append("Sin cuenta/banco")
    if pct_efectivo is None:
        motivos.append("Sin RSH")
    elif pct_efectivo > 40 and not exento_rsh and f"Sobre 40% ({reglas['vivienda_tipo']})" not in motivos:
        motivos.append(f"RSH {int(pct_efectivo)}%")
    for al in alertas_list:
        if al["titulo"] and al["titulo"] not in motivos:
            motivos.append(al["titulo"])

    ultima_obs = ""
    if hasattr(p, "_prefetched_objects_cache") and "observaciones" in p._prefetched_objects_cache:
        obs_items = list(p.observaciones.all())
        if obs_items:
            ultima_obs = obs_items[0].texto

    return {
        "id": p.id,
        "comite_id": p.comite_id,
        "comite_nombre": p.comite.nombre if p.comite_id else "",
        "comite_proyecto": p.comite.proyecto if p.comite_id else "",
        "comite_decreto": p.comite.decreto if p.comite_id else "DS49",
        "rut": p.rut,
        "rut_pendiente": rut_pendiente,
        "nombre": p.nombre,
        "telefono": p.telefono or "",
        "correo": p.correo or "",
        "direccion": p.direccion or "",
        "edad": p.calcular_edad(),
        "fecha_nacimiento": p.fecha_nacimiento.isoformat() if p.fecha_nacimiento else None,
        "sexo": p.sexo or "",
        "estado_civil": p.estado_civil or "",
        "nacionalidad": p.nacionalidad or "",
        "persona_mayor": p.persona_mayor,
        "discapacidad": p.discapacidad,
        "neurodivergencia": p.neurodivergencia,
        "etnia": p.etnia or "",
        "es_unipersonal": es_unipersonal,
        "estado_general": p.estado_general,
        "rsh_porcentaje": rsh_pct,
        "minvu_conecta": minvu_pct,
        "pct_efectivo": pct_efectivo,
        "fuente_pct": reglas["fuente_pct"],
        "sobre_40": reglas["sobre_40"],
        "vivienda_tipo": reglas["vivienda_tipo"],
        "exento_ahorro": reglas["exento_ahorro"],
        "criterios_excepcion": reglas["criterios_excepcion"],
        "subsidios_complementarios": reglas["subsidios_complementarios"],
        "datos_pendientes": datos_pendientes,
        "rsh_tramo": (rsh.tramo if rsh else "") or "",
        "ahorro_monto": aho_monto,
        "ahorro_minimo": aho_min,
        "ahorro_cuenta": aho_cuenta,
        "ahorro_banco": aho_banco,
        "falta_ahorro": falta_ahorro,
        "sin_cuenta": sin_cuenta,
        "rsh_observado": rsh_observado,
        "integrantes": integrantes,
        "comuna": (car.comuna if car else "") or (p.comite.comuna if p.comite_id else ""),
        "tipo_familia": (car.tipo_familia if car else "") or "",
        "grupo_familiar": (car.grupo_familiar if car else "") or "",
        "hijos_count": len(car.hijos) if (car and isinstance(car.hijos, list)) else 0,
        "observacion_social": (car.observaciones if car else "") or "",
        "ultima_bitacora": ultima_obs,
        "programa": (post.programa if post else "") or "",
        "estado_postulacion": (post.estado if post else "") or "",
        "alertas": alertas_list,
        "alertas_criticas": sum(1 for a in alertas_list if a["severidad"] == Alerta.SEVERIDAD_CRITICA),
        "motivos_pendientes": motivos,
    }


def _obtener_queryset_operativo():
    return Persona.objects.select_related(
        "comite",
        "caracterizacion_social",
        "rsh",
        "ahorro",
        "postulacion",
    ).prefetch_related(
        Prefetch("alertas", queryset=Alerta.objects.filter(activa=True)),
        "observaciones",
    )


class ComiteOperativoAPIView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        comite_param = (request.query_params.get("comite") or "").strip()
        comites_qs = Comite.objects.filter(activo=True).order_by("nombre")

        # Resumen de todos los comités para el selector y vista comparativa
        todas_personas = list(_obtener_queryset_operativo().filter(comite__activo=True))
        por_comite = {}
        for p in todas_personas:
            por_comite.setdefault(p.comite_id, []).append(p)

        comites_lista = []
        for c in comites_qs:
            plist = por_comite.get(c.id, [])
            total_c = len(plist)
            aptos_c = sum(1 for x in plist if x.estado_general == Persona.ESTADO_APTA)
            obs_c = sum(1 for x in plist if x.estado_general == Persona.ESTADO_OBSERVADA)
            bloq_c = sum(1 for x in plist if x.estado_general == Persona.ESTADO_BLOQUEADA)
            comites_lista.append(
                {
                    "id": c.id,
                    "nombre": c.nombre,
                    "proyecto": c.proyecto or "",
                    "comuna": c.comuna,
                    "decreto": c.decreto,
                    "decreto_display": c.get_decreto_display(),
                    "total": total_c,
                    "aptos": aptos_c,
                    "observados": obs_c,
                    "bloqueados": bloq_c,
                    "habilitacion_pct": round((aptos_c / total_c) * 100) if total_c > 0 else 0,
                }
            )

        # Agrupación de proyectos multi-comité (ej. Megaproyecto La Hacienda)
        proyectos_map = {}
        for item_c in comites_lista:
            proy = (item_c["proyecto"] or "").strip()
            if not proy:
                continue
            key_p = proy.lower()
            if key_p not in proyectos_map:
                proyectos_map[key_p] = {
                    "nombre": proy,
                    "comuna": item_c["comuna"],
                    "decreto": item_c["decreto"],
                    "total": 0,
                    "aptos": 0,
                    "observados": 0,
                    "bloqueados": 0,
                    "comites": [],
                }
            grp = proyectos_map[key_p]
            grp["total"] += item_c["total"]
            grp["aptos"] += item_c["aptos"]
            grp["observados"] += item_c["observados"]
            grp["bloqueados"] += item_c["bloqueados"]
            grp["comites"].append(
                {"id": item_c["id"], "nombre": item_c["nombre"], "total": item_c["total"]}
            )

        proyectos_lista = [
            {
                **g,
                "habilitacion_pct": round((g["aptos"] / g["total"]) * 100) if g["total"] > 0 else 0,
            }
            for g in proyectos_map.values()
        ]

        comite_activo = None
        proyecto_activo = None
        if comite_param.startswith("proyecto:"):
            proy_target = comite_param.split("proyecto:", 1)[1].strip()
            proyecto_activo = proyectos_map.get(proy_target.lower())
            if proyecto_activo:
                ids_proy = {x["id"] for x in proyecto_activo["comites"]}
                seleccion = [p for p in todas_personas if p.comite_id in ids_proy]
            else:
                seleccion = todas_personas
        elif comite_param and comite_param != "__all__":
            if comite_param.isdigit():
                comite_activo = comites_qs.filter(id=int(comite_param)).first()
            if not comite_activo:
                comite_activo = comites_qs.filter(nombre__iexact=comite_param).first()
            if not comite_activo and comite_param.lower() in proyectos_map:
                proyecto_activo = proyectos_map[comite_param.lower()]
                ids_proy = {x["id"] for x in proyecto_activo["comites"]}
                seleccion = [p for p in todas_personas if p.comite_id in ids_proy]

        if proyecto_activo:
            pass
        elif comite_activo:
            seleccion = por_comite.get(comite_activo.id, [])
        elif comite_param == "__all__" or not comites_lista:
            seleccion = todas_personas
        else:
            if proyectos_lista:
                proyecto_activo = proyectos_lista[0]
                ids_proy = {x["id"] for x in proyecto_activo["comites"]}
                seleccion = [p for p in todas_personas if p.comite_id in ids_proy]
            else:
                primero = next((c for c in comites_lista if c["total"] > 0), comites_lista[0])
                comite_activo = comites_qs.filter(id=primero["id"]).first()
                seleccion = por_comite.get(primero["id"], [])

        nomina = [_serialize_socio_operativo(p) for p in seleccion]

        subcomite_id = (request.query_params.get("subcomite") or "").strip()
        nomina_metricas = (
            [s for s in nomina if str(s["comite_id"]) == subcomite_id]
            if subcomite_id.isdigit()
            else nomina
        )
        if proyecto_activo:
            titulo_ctx = proyecto_activo["nombre"]
            subtitulo_ctx = f"{proyecto_activo['comuna']} · {proyecto_activo['decreto']}"
            if subcomite_id.isdigit():
                sc_match = next(
                    (c for c in proyecto_activo["comites"] if str(c["id"]) == subcomite_id),
                    None,
                )
                if sc_match:
                    titulo_ctx = f"{proyecto_activo['nombre']} · {sc_match['nombre']}"
        elif comite_activo:
            titulo_ctx = comite_activo.nombre
            subtitulo_ctx = f"{comite_activo.comuna} · {comite_activo.get_decreto_display()}"
        else:
            titulo_ctx = "Consolidado General"
            subtitulo_ctx = f"{len(comites_lista)} comités activos"

        metricas = calcular_metricas_sociales(
            nomina_metricas,
            titulo_contexto=titulo_ctx,
            subtitulo_contexto=subtitulo_ctx,
            comites_resumen=comites_lista,
        )

        total = len(nomina)
        aptos = sum(1 for s in nomina if s["estado_general"] == Persona.ESTADO_APTA)
        observados = sum(1 for s in nomina if s["estado_general"] == Persona.ESTADO_OBSERVADA)
        bloqueados = sum(1 for s in nomina if s["estado_general"] == Persona.ESTADO_BLOQUEADA)
        falta_ahorro = sum(1 for s in nomina if s["falta_ahorro"])
        sin_cuenta = sum(1 for s in nomina if s["sin_cuenta"])
        rsh_observado = sum(1 for s in nomina if s["rsh_observado"])
        rut_pendiente_count = sum(1 for s in nomina if s["rut_pendiente"])
        sobre_40_count = sum(1 for s in nomina if s["sobre_40"])
        alertas_criticas = sum(1 for s in nomina if s["alertas_criticas"] > 0)
        casos_especiales = sum(
            1
            for s in nomina
            if s["persona_mayor"] or s["discapacidad"] or bool(s["etnia"].strip())
        )
        montos_ahorro = [s["ahorro_monto"] for s in nomina if s["ahorro_monto"] is not None]
        ahorro_total = round(sum(montos_ahorro), 2) if montos_ahorro else 0.0
        ahorro_prom = round(ahorro_total / len(montos_ahorro), 2) if montos_ahorro else 0.0
        rsh_pref_count = sum(
            1 for s in nomina if s["rsh_porcentaje"] is not None and s["rsh_porcentaje"] <= 40
        )

        return Response(
            {
                "comite_activo": (
                    {
                        "id": comite_activo.id,
                        "nombre": comite_activo.nombre,
                        "proyecto": comite_activo.proyecto or "",
                        "comuna": comite_activo.comuna,
                        "decreto": comite_activo.decreto,
                        "decreto_display": comite_activo.get_decreto_display(),
                    }
                    if comite_activo
                    else None
                ),
                "proyecto_activo": proyecto_activo,
                "es_consolidado": comite_activo is None and proyecto_activo is None,
                "proyectos": proyectos_lista,
                "comites": comites_lista,
                "embudo": {
                    "total": total,
                    "aptos": aptos,
                    "aptos_pct": round((aptos / total) * 100) if total > 0 else 0,
                    "observados": observados,
                    "bloqueados": bloqueados,
                    "falta_ahorro": falta_ahorro,
                    "sin_cuenta": sin_cuenta,
                    "rsh_observado": rsh_observado,
                    "rut_pendiente": rut_pendiente_count,
                    "sobre_40": sobre_40_count,
                    "alertas_criticas": alertas_criticas,
                    "casos_especiales": casos_especiales,
                    "ahorro_total_uf": ahorro_total,
                    "ahorro_promedio_uf": ahorro_prom,
                    "rsh_preferente_pct": round((rsh_pref_count / total) * 100) if total > 0 else 0,
                },
                "metricas": metricas,
                "nomina": nomina[:600],
                "nomina_truncada": total > 600,
            }
        )


class PersonaGestionRapidaAPIView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def patch(self, request, pk: int):
        try:
            persona = _obtener_queryset_operativo().get(pk=pk)
        except Persona.DoesNotExist:
            return Response({"detail": "Socio no encontrado."}, status=status.HTTP_404_NOT_FOUND)

        data = request.data
        with transaction.atomic():
            campos_persona = []
            if "rut" in data:
                rut_nuevo = normalizar_rut(data.get("rut"))
                if rut_nuevo and rut_nuevo != persona.rut:
                    if Persona.objects.filter(rut=rut_nuevo).exclude(pk=persona.pk).exists():
                        return Response(
                            {"detail": f"Ya existe otro socio registrado con el RUT {rut_nuevo}."},
                            status=status.HTTP_400_BAD_REQUEST,
                        )
                    persona.rut = rut_nuevo
                    campos_persona.append("rut")
                    Alerta.objects.filter(
                        persona=persona,
                        titulo="RUT pendiente de completar",
                        activa=True,
                    ).update(activa=False)

            for campo in ("nombre", "telefono", "correo", "direccion", "etnia"):
                if campo in data:
                    setattr(persona, campo, str(data.get(campo) or "").strip())
                    campos_persona.append(campo)

            for flag in ("persona_mayor", "discapacidad", "neurodivergencia"):
                if flag in data:
                    setattr(persona, flag, bool(data.get(flag)))
                    campos_persona.append(flag)

            if "edad" in data:
                raw_edad = data.get("edad")
                persona.edad = int(raw_edad) if str(raw_edad or "").strip().isdigit() else None
                campos_persona.append("edad")

            if "estado_general" in data and data["estado_general"] in dict(Persona.ESTADO_CHOICES):
                persona.estado_general = data["estado_general"]
                campos_persona.append("estado_general")

            if campos_persona:
                campos_persona.append("actualizado_en")
                persona.save(update_fields=campos_persona)

            # RSH
            if any(k in data for k in ("rsh_porcentaje", "rsh_tramo")):
                rsh_obj, _ = RSH.objects.get_or_create(persona=persona)
                if "rsh_porcentaje" in data:
                    raw_rsh = str(data.get("rsh_porcentaje") or "").strip().replace(",", ".")
                    if raw_rsh == "":
                        rsh_obj.porcentaje = None
                        rsh_obj.es_preferente = False
                    else:
                        try:
                            val_rsh = Decimal(raw_rsh)
                            rsh_obj.porcentaje = val_rsh
                            rsh_obj.es_preferente = val_rsh <= Decimal("40")
                        except InvalidOperation:
                            pass
                if "rsh_tramo" in data:
                    rsh_obj.tramo = str(data.get("rsh_tramo") or "").strip()
                rsh_obj.save()

            if "minvu_conecta" in data:
                post_obj, _ = Postulacion.objects.get_or_create(persona=persona)
                raw_mc = str(data.get("minvu_conecta") or "").strip().replace(",", ".")
                if raw_mc == "":
                    post_obj.minvu_conecta = None
                else:
                    try:
                        post_obj.minvu_conecta = Decimal(raw_mc)
                    except InvalidOperation:
                        pass
                post_obj.save()

            # Ahorro (recalculando mínimo según decreto y % efectivo)
            if any(k in data for k in ("ahorro_monto", "ahorro_minimo", "ahorro_cuenta", "ahorro_banco")):
                aho_obj, _ = Ahorro.objects.get_or_create(persona=persona)
                if "ahorro_cuenta" in data:
                    aho_obj.numero_cuenta = str(data.get("ahorro_cuenta") or "").strip()
                if "ahorro_banco" in data:
                    aho_obj.banco = str(data.get("ahorro_banco") or "").strip()
                if "ahorro_monto" in data:
                    raw_m = str(data.get("ahorro_monto") or "").strip().replace(",", ".")
                    try:
                        aho_obj.monto_actual = Decimal(raw_m) if raw_m != "" else None
                    except InvalidOperation:
                        pass
                if "ahorro_minimo" in data:
                    raw_min = str(data.get("ahorro_minimo") or "").strip().replace(",", ".")
                    try:
                        aho_obj.ahorro_minimo = Decimal(raw_min) if raw_min != "" else None
                    except InvalidOperation:
                        pass
                min_ref = aho_obj.ahorro_minimo if aho_obj.ahorro_minimo is not None else Decimal("10")
                aho_obj.insuficiente = bool(
                    aho_obj.monto_actual is None or aho_obj.monto_actual < min_ref
                )
                aho_obj.save()

            # Caracterización Social
            if any(k in data for k in ("integrantes", "grupo_familiar", "observacion_social")):
                car_obj, _ = CaracterizacionSocial.objects.get_or_create(persona=persona)
                if "integrantes" in data:
                    raw_int = str(data.get("integrantes") or "").strip()
                    car_obj.integrantes = int(raw_int) if raw_int.isdigit() else None
                if "grupo_familiar" in data:
                    car_obj.grupo_familiar = str(data.get("grupo_familiar") or "").strip()
                if "observacion_social" in data:
                    car_obj.observaciones = str(data.get("observacion_social") or "").strip()
                car_obj.save()

            # Resolver alerta puntual
            resolver_id = data.get("resolver_alerta_id")
            if resolver_id:
                Alerta.objects.filter(id=resolver_id, persona=persona).update(activa=False)
                if "estado_general" not in data:
                    persona.actualizar_estado_general()

            # Bitácora / Nueva observación
            nueva_obs = str(data.get("nueva_observacion") or "").strip()
            if nueva_obs:
                perfil = getattr(request.user, "perfil", None)
                autor = (
                    (perfil.nombre_completo if perfil else "")
                    or request.user.get_full_name()
                    or request.user.username
                )
                Observacion.objects.create(persona=persona, texto=nueva_obs, autor=autor)

        refrescada = _obtener_queryset_operativo().get(pk=persona.pk)
        return Response(_serialize_socio_operativo(refrescada))


class CruzarRukanConComiteAPIView(APIView):
    permission_classes = [permissions.IsAuthenticated]
    parser_classes = [parsers.MultiPartParser, parsers.FormParser]

    def post(self, request):
        archivo = request.FILES.get("archivo")
        if not archivo:
            return Response(
                {"detail": "Debes adjuntar un PDF de Ficha RUKAN."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            extraccion = extraer_rukan_con_ia(archivo, archivo.name)
        except RukanAIConfigurationError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
        except RukanAIQuotaError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_429_TOO_MANY_REQUESTS)
        except RukanAIError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        rut_extraido = (extraccion.get("socio") or {}).get("rut") or ""
        rut_norm = _normalizar_rut_alnum(rut_extraido)
        persona_match = None
        if rut_norm:
            # Búsqueda exacta normalizando puntos y guiones
            candidatos = _obtener_queryset_operativo().filter(
                rut__icontains=rut_norm[:-1][:6]
            )
            for cand in candidatos:
                if _normalizar_rut_alnum(cand.rut) == rut_norm:
                    persona_match = cand
                    break

        grupo_fam = extraccion.get("grupo_familiar") or []
        integrantes_rukan = max(len(grupo_fam), 1)
        disc_rukan = any(bool(m.get("discapacidad")) for m in grupo_fam)

        discrepancias = []
        socio_actual = None
        if persona_match:
            socio_actual = _serialize_socio_operativo(persona_match)
            int_sigep = socio_actual.get("integrantes")
            if int_sigep != integrantes_rukan:
                discrepancias.append(
                    {
                        "campo": "integrantes",
                        "etiqueta": "Integrantes del hogar",
                        "en_sigep": f"{int_sigep} pers." if int_sigep else "No registrado",
                        "en_rukan": f"{integrantes_rukan} pers.",
                    }
                )
            if disc_rukan and not socio_actual.get("discapacidad"):
                discrepancias.append(
                    {
                        "campo": "discapacidad",
                        "etiqueta": "Condición de discapacidad en hogar",
                        "en_sigep": "No marcada",
                        "en_rukan": "Detectada en ficha RUKAN",
                    }
                )
            nombre_rukan = ((extraccion.get("socio") or {}).get("nombre") or "").strip()
            if nombre_rukan and nombre_rukan.lower() != (socio_actual["nombre"] or "").lower():
                discrepancias.append(
                    {
                        "campo": "nombre",
                        "etiqueta": "Nombre titular",
                        "en_sigep": socio_actual["nombre"],
                        "en_rukan": nombre_rukan,
                    }
                )

        return Response(
            {
                "extraccion": extraccion,
                "cruce": {
                    "encontrado": persona_match is not None,
                    "socio_actual": socio_actual,
                    "integrantes_detectados": integrantes_rukan,
                    "discapacidad_detectada": disc_rukan,
                    "discrepancias": discrepancias,
                },
            }
        )


class AplicarRukanEnFichaAPIView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        extraccion = request.data.get("extraccion") or {}
        socio_data = extraccion.get("socio") or {}
        rut_raw = socio_data.get("rut") or ""
        rut_norm = _normalizar_rut_alnum(rut_raw)
        if len(rut_norm) < 2:
            return Response(
                {"detail": "La extracción RUKAN no contiene un RUT válido para vincular."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        persona_id = request.data.get("persona_id")
        comite_id = request.data.get("comite_id")
        grupo_fam = extraccion.get("grupo_familiar") or []
        integrantes_rukan = max(len(grupo_fam), 1)
        disc_rukan = any(bool(m.get("discapacidad")) for m in grupo_fam)
        estado_rukan = str(extraccion.get("estado_rukan") or "Validado RUKAN").strip()
        programa_rukan = str(extraccion.get("programa") or "").strip()

        with transaction.atomic():
            persona = None
            if persona_id:
                persona = Persona.objects.filter(pk=persona_id).first()
            if not persona:
                for cand in Persona.objects.filter(rut__icontains=rut_norm[:-1][:6]):
                    if _normalizar_rut_alnum(cand.rut) == rut_norm:
                        persona = cand
                        break

            if not persona:
                comite = Comite.objects.filter(pk=comite_id).first() if comite_id else Comite.objects.filter(activo=True).first()
                if not comite:
                    return Response(
                        {"detail": "Selecciona un comité activo para incorporar al nuevo socio."},
                        status=status.HTTP_400_BAD_REQUEST,
                    )
                persona = Persona.objects.create(
                    comite=comite,
                    rut=_formatear_rut_canonico(rut_raw),
                    nombre=(socio_data.get("nombre") or "Socio RUKAN").strip(),
                    discapacidad=disc_rukan,
                )
            else:
                updates = []
                if disc_rukan and not persona.discapacidad:
                    persona.discapacidad = True
                    updates.append("discapacidad")
                if socio_data.get("nombre") and not persona.nombre:
                    persona.nombre = socio_data["nombre"].strip()
                    updates.append("nombre")
                if updates:
                    updates.append("actualizado_en")
                    persona.save(update_fields=updates)

            car, _ = CaracterizacionSocial.objects.get_or_create(persona=persona)
            car.integrantes = integrantes_rukan
            car.grupo_familiar = "Unipersonal" if integrantes_rukan == 1 else f"Nuclear ({integrantes_rukan} int.)"
            car.hijos = grupo_fam
            nota_rukan = f"[RUKAN] Estado: {estado_rukan}."
            if nota_rukan not in (car.observaciones or ""):
                car.observaciones = f"{(car.observaciones or '').strip()} {nota_rukan}".strip()
            car.save()

            post, _ = Postulacion.objects.get_or_create(persona=persona)
            if programa_rukan:
                post.programa = programa_rukan
            post.estado = estado_rukan
            post.save()

            perfil = getattr(request.user, "perfil", None)
            autor = (
                (perfil.nombre_completo if perfil else "")
                or request.user.get_full_name()
                or request.user.username
            )
            Observacion.objects.create(
                persona=persona,
                texto=f"Ficha RUKAN sincronizada ({integrantes_rukan} integrantes · Estado: {estado_rukan}).",
                autor=autor,
            )

        refrescada = _obtener_queryset_operativo().get(pk=persona.pk)
        return Response(_serialize_socio_operativo(refrescada))


def _llamar_gemini_texto(prompt: str) -> str:
    if "test" in sys.argv and not getattr(settings, "ALLOW_GEMINI_TESTS", False):
        return ""
    api_key = get_gemini_api_key()
    if not api_key:
        return ""
    model = os.getenv("GEMINI_MODEL", DEFAULT_GEMINI_MODEL).strip()
    url = GEMINI_API_URL_TEMPLATE.format(model=model, api_key=api_key)
    payload = {
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {"temperature": 0.25, "maxOutputTokens": 900},
    }
    req = Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urlopen(req, timeout=8.0) as resp:
            raw = json.loads(resp.read().decode("utf-8"))
            parts = (
                raw.get("candidates", [{}])[0]
                .get("content", {})
                .get("parts", [{}])
            )
            return (parts[0].get("text") or "").strip()
    except (HTTPError, URLError, TimeoutError, KeyError, IndexError, ValueError) as exc:
        logger.warning("Fallback determinístico en asistente social IA: %s", exc)
        return ""


class AsistenteOperativoSocialAPIView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        comite_id = request.data.get("comite_id")
        modo = str(request.data.get("modo") or "diagnostico").strip()
        segmento = str(request.data.get("segmento") or "todos").strip()
        instruccion = str(request.data.get("instruccion_extra") or "").strip()

        qs = _obtener_queryset_operativo().filter(comite__activo=True)
        comite_obj = None
        proy_nombre_ia = ""
        if comite_id and str(comite_id).startswith("proyecto:"):
            proy_nombre_ia = str(comite_id).split("proyecto:", 1)[1].strip()
            qs = qs.filter(comite__proyecto__iexact=proy_nombre_ia)
        elif comite_id and str(comite_id) != "__all__":
            comite_obj = Comite.objects.filter(pk=comite_id).first()
            if comite_obj:
                qs = qs.filter(comite=comite_obj)

        nomina = [_serialize_socio_operativo(p) for p in qs]
        if segmento == "falta_ahorro":
            filtrados = [s for s in nomina if s["falta_ahorro"] or s["sin_cuenta"]]
            etiqueta_seg = "Familias con brecha de ahorro o cuenta bancaria pendiente"
        elif segmento == "observados":
            filtrados = [s for s in nomina if s["estado_general"] != Persona.ESTADO_APTA]
            etiqueta_seg = "Familias observadas o con bloqueo activo"
        elif segmento == "casos_especiales":
            filtrados = [
                s
                for s in nomina
                if s["persona_mayor"] or s["discapacidad"] or bool(s["etnia"].strip())
            ]
            etiqueta_seg = "Casos especiales (Adulto Mayor, Discapacidad o Pueblos Originarios)"
        else:
            filtrados = nomina
            etiqueta_seg = "Nómina completa del comité"

        nombre_comite = (
            f"Proyecto {proy_nombre_ia}"
            if proy_nombre_ia
            else comite_obj.nombre
            if comite_obj
            else "Consolidado de Comités"
        )
        comuna_comite = (comite_obj.comuna if comite_obj and comite_obj.comuna else "Región de La Araucanía")
        decreto_comite = comite_obj.decreto if comite_obj else "DS49"

        total = len(nomina)
        aptos = sum(1 for s in nomina if s["estado_general"] == "apta")
        falta_aho = sum(1 for s in nomina if s["falta_ahorro"])
        rsh_obs = sum(1 for s in nomina if s["rsh_observado"])
        bloq = sum(1 for s in nomina if s["estado_general"] == "bloqueada")

        muestra_ruts = [
            f"- {s['nombre']} (RUT {s['rut']})"
            + (f" · {', '.join(s['motivos_pendientes'][:2])}" if s["motivos_pendientes"] else "")
            for s in filtrados[:25]
        ]

        prompt = (
            f"Actúa como profesional del Área Social de la Entidad Patrocinante Plan Social en Chile. "
            f"Redacta en español formal, sobrio, directo y sin clichés un documento de tipo '{modo}' "
            f"para el comité '{nombre_comite}' ({decreto_comite}, comuna {comuna_comite}).\n"
            f"Datos exactos (NO inventes cifras): Total familias={total}, Habilitadas={aptos}, "
            f"Bloqueadas={bloq}, Con brecha de ahorro={falta_aho}, Con observación RSH={rsh_obs}. "
            f"Segmento seleccionado: {etiqueta_seg} ({len(filtrados)} familias).\n"
            f"{f'Instrucción específica del profesional: {instruccion}' if instruccion else ''}\n"
            f"Muestra de familias del segmento:\n" + "\n".join(muestra_ruts[:15])
        )

        texto_ia = _llamar_gemini_texto(prompt)
        fuente = "gemini" if texto_ia else "deterministico"

        if not texto_ia:
            if modo == "oficio":
                titulo = f"Oficio Solicitud Gestión Habitacional · Comité {nombre_comite}"
                texto_ia = (
                    f"DE: ENTIDAD PATROCINANTE PLAN SOCIAL LIMITADA\n"
                    f"A: SERVIU / SEREMI DE VIVIENDA Y URBANISMO ({comuna_comite.upper()})\n"
                    f"MAT.: Remite antecedentes y solicita gestión respecto de {len(filtrados)} familias del Comité {nombre_comite} ({decreto_comite}).\n\n"
                    f"Junto con saludar, mediante el presente oficio la Entidad Patrocinante Plan Social Limitada informa el estado operativo "
                    f"del Comité {nombre_comite}, compuesto por un total de {total} familias ({aptos} habilitadas a la fecha), "
                    f"presentando para revisión y pronunciamiento la nómina correspondiente al segmento: {etiqueta_seg} ({len(filtrados)} casos).\n\n"
                    + (f"FUNDAMENTO ESPECÍFICO:\n{instruccion}\n\n" if instruccion else "")
                    + "NÓMINA DE FAMILIAS INCLUIDAS:\n"
                    + ("\n".join(muestra_ruts) if muestra_ruts else "Sin registros en este filtro.")
                    + (f"\n(... y {len(filtrados) - 25} familias adicionales en anexo)." if len(filtrados) > 25 else "")
                    + "\n\nSin otro particular, saluda atentamente,\nÁrea Social · Entidad Patrocinante Plan Social"
                )
            elif modo == "comunicado":
                titulo = f"Comunicado a Familias · Comité {nombre_comite}"
                texto_ia = (
                    f"Estimadas vecinas y vecinos del Comité {nombre_comite}:\n\n"
                    f"Desde el Área Social de Plan Social les informamos que estamos cerrando la revisión de antecedentes para la postulación ({decreto_comite}). "
                    f"Actualmente contamos con {aptos} de {total} carpetas habilitadas.\n\n"
                    f"Solicitamos especialmente a las {len(filtrados)} familias del grupo '{etiqueta_seg}' "
                    f"{instruccion or 'regularizar sus antecedentes pendientes (libreta de ahorro, actualización RSH o documentación) a la brevedad para no retrasar el ingreso del comité.'}\n\n"
                    f"Quedamos atentos por este canal para recibir sus comprobantes.\nEquipo Área Social · Plan Social"
                )
            else:
                titulo = f"Diagnóstico Operativo · Comité {nombre_comite}"
                pct_hab = round((aptos / total) * 100) if total > 0 else 0
                texto_ia = (
                    f"DIAGNÓSTICO OPERATIVO · {nombre_comite.upper()} ({decreto_comite})\n"
                    f"• Cobertura habilitada: {aptos} de {total} familias ({pct_hab}%).\n"
                    f"• Cuellos de botella activos: {falta_aho} con brecha de ahorro, {rsh_obs} con RSH observado (>40% o sin registro) y {bloq} con bloqueo crítico.\n"
                    f"• Foco prioritario inmediato ({etiqueta_seg}): gestionar {len(filtrados)} casos "
                    f"{f'({instruccion})' if instruccion else 'priorizando cierre de ahorro y subsanación documental antes del cierre de llamado'}."
                )
        else:
            titulo = (
                f"Oficio · {nombre_comite}"
                if modo == "oficio"
                else f"Comunicado · {nombre_comite}"
                if modo == "comunicado"
                else f"Diagnóstico Operativo · {nombre_comite}"
            )

        return Response(
            {
                "titulo": titulo,
                "texto": texto_ia,
                "fuente": fuente,
                "destinatarios_count": len(filtrados),
                "nomina_segmento": [
                    {
                        "rut": s["rut"],
                        "nombre": s["nombre"],
                        "telefono": s["telefono"],
                        "motivos": ", ".join(s["motivos_pendientes"]) or "Habilitado",
                    }
                    for s in filtrados[:200]
                ],
            }
        )


class ExportarMetricasDocxAPIView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        comite_param = str(request.data.get("comite") or "").strip()
        subcomite_id = str(request.data.get("subcomite") or "").strip()
        charts_png = request.data.get("charts") or {}
        notas_adicionales = str(request.data.get("notas_adicionales") or "")

        comites_qs = Comite.objects.filter(activo=True).order_by("nombre")
        todas_personas = list(_obtener_queryset_operativo().filter(comite__activo=True))
        por_comite = {}
        for p in todas_personas:
            por_comite.setdefault(p.comite_id, []).append(p)

        comites_lista = [
            {
                "id": c.id,
                "nombre": c.nombre,
                "proyecto": c.proyecto or "",
                "comuna": c.comuna,
                "decreto": c.decreto,
                "decreto_display": c.get_decreto_display(),
                "total": len(por_comite.get(c.id, [])),
            }
            for c in comites_qs
        ]

        seleccion = todas_personas
        titulo_ctx = "Consolidado General"
        subtitulo_ctx = f"{len(comites_lista)} comités activos"

        if comite_param.startswith("proyecto:"):
            proy_target = comite_param.split("proyecto:", 1)[1].strip().lower()
            matching = [c for c in comites_lista if (c["proyecto"] or "").strip().lower() == proy_target]
            ids = {c["id"] for c in matching}
            if subcomite_id.isdigit() and int(subcomite_id) in ids:
                ids = {int(subcomite_id)}
                sc = next(c for c in matching if c["id"] == int(subcomite_id))
                titulo_ctx = f"{sc['proyecto']} · {sc['nombre']}"
                subtitulo_ctx = f"{sc['comuna']} · {sc['decreto_display']}"
            elif matching:
                titulo_ctx = matching[0]["proyecto"]
                subtitulo_ctx = f"{matching[0]['comuna']} · {matching[0]['decreto_display']}"
            seleccion = [p for p in todas_personas if p.comite_id in ids]
        elif comite_param and comite_param != "__all__":
            c_match = (
                comites_qs.filter(id=int(comite_param)).first()
                if comite_param.isdigit()
                else comites_qs.filter(nombre__iexact=comite_param).first()
            )
            if c_match:
                seleccion = por_comite.get(c_match.id, [])
                titulo_ctx = c_match.nombre
                subtitulo_ctx = f"{c_match.comuna} · {c_match.get_decreto_display()}"

        nomina = [_serialize_socio_operativo(p) for p in seleccion]
        metricas = calcular_metricas_sociales(
            nomina,
            titulo_contexto=titulo_ctx,
            subtitulo_contexto=subtitulo_ctx,
            comites_resumen=comites_lista,
        )
        docx_bytes = generar_informe_metricas_docx(
            metricas,
            charts_png=charts_png if isinstance(charts_png, dict) else {},
            notas_adicionales=notas_adicionales,
        )

        slug = re.sub(r"[^a-zA-Z0-9_-]+", "_", titulo_ctx).strip("_").lower() or "comite"
        resp = HttpResponse(
            docx_bytes,
            content_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        )
        resp["Content-Disposition"] = f'attachment; filename="Informe_Social_{slug}.docx"'
        return resp
