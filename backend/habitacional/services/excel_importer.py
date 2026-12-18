import hashlib
import math
import numbers
import re
import unicodedata
from datetime import date, datetime, timedelta
from decimal import Decimal, InvalidOperation
from pathlib import Path

import pandas as pd
from django.db import transaction
from django.utils import timezone

from habitacional.models import (
    Ahorro,
    Alerta,
    CaracterizacionSocial,
    Comite,
    Documento,
    ImportacionExcel,
    Observacion,
    Persona,
    Postulacion,
    RSH,
)


class ImportacionError(Exception):
    pass


ORIGEN_IMPORTACION = "importacion_excel"
MAYORIA_EDAD = 18
HIJO_PROXIMO_18_DIAS = 90

COLUMN_ALIASES = {
    "nombre": [
        "nombre",
        "nombrecompleto",
        "nombrepostulante",
        "nombrespostulante",
        "nombresocio",
        "nombresocia",
        "nombretitular",
        "nombrebeneficiario",
        "postulante",
        "socio",
        "titular",
        "beneficiario",
    ],
    "nombres": ["nombres", "primernombre", "segundonombre", "nombrespostulante", "nombressocio"],
    "apellido_paterno": ["apellidopaterno", "apaterno", "paterno", "primerapellido"],
    "apellido_materno": ["apellidomaterno", "amaterno", "materno", "segundoapellido"],
    "apellidos": ["apellidos", "apellido", "apellidospostulante", "apellidossocio"],
    "rut": [
        "rut",
        "run",
        "rutpostulante",
        "runpostulante",
        "rutsocio",
        "runsocio",
        "ruttitular",
        "runtitular",
        "rutbeneficiario",
        "runbeneficiario",
        "cedulaidentidad",
        "ci",
        "documentoidentidad",
        "nrodocumento",
        "numerodocumento",
        "numdocumento",
        "dni",
    ],
    "dv": [
        "dv",
        "digitoverificador",
        "digito",
        "dig",
        "dvpostulante",
        "dvtitular",
        "dvsocio",
        "dvbeneficiario",
    ],
    "correo": ["correo", "email", "mail", "correoelectronico", "e-mail"],
    "telefono": [
        "fono",
        "telefono",
        "telefonocelular",
        "celular",
        "contacto",
        "whatsapp",
        "ncontacto",
        "tel",
        "fonopostulante",
        "telefonopostulante",
    ],
    "direccion": [
        "direccion",
        "domicilio",
        "direccionparticular",
        "domicilioparticular",
        "direccionrsh",
        "domiciliorsh",
        "direccionterreno",
    ],
    "sexo": ["sexo", "genero"],
    "estado_civil": ["estadocivil", "ecivil"],
    "nacionalidad": ["nacionalidad", "macionalidad", "paisorigen"],
    "etnia": [
        "etnia",
        "pueblo",
        "pueblooriginario",
        "puebloindigena",
        "pueblonativo",
        "perteneceapueblooriginario",
        "pertenenciapueblooriginario",
        "calidadindigena",
        "indigena",
        "mapuche",
        "aymara",
    ],
    "fecha_nacimiento": [
        "fecnac",
        "fechnac",
        "fnac",
        "fechanac",
        "fechanacimiento",
        "fnacimiento",
        "nacimiento",
        "fechadenacimiento",
    ],
    "edad": ["edad", "edadpostulante", "edadhoy", "edadtitular", "edadsocio"],
    "discapacidad": [
        "discapacidad",
        "discapacitado",
        "discapacitada",
        "credencialdiscapacidad",
        "registrodiscapacidad",
        "movilidadreducida",
    ],
    "neurodivergencia": ["neurodivergencia", "neurodivergente", "tea", "trastornoespectroautista"],
    "rsh": [
        "rsh",
        "registrosocial",
        "registrosocialhogares",
        "registrosocialdehogares",
        "tramorhs",
        "tramo",
        "tramorsh",
        "porcentajersh",
        "calificacionsocioeconomica",
        "cse",
    ],
    "comuna": ["comuna", "comunapostulacion", "comunaproyecto", "comunadomicilio"],
    "parentesco": ["parentesco", "parentezco"],
    "tipo_familia": ["tipofamilia", "familia", "tipologiadefamilia", "tipologiafamilia"],
    "grupo_familiar": [
        "grupofamiliar",
        "grupfam",
        "grupofam",
        "grofam",
        "grofamiliar",
        "gpofam",
        "gpofamiliar",
        "grpfam",
        "grpfamiliar",
        "gpfam",
        "gpfamiliar",
        "gfam",
        "gfamiliar",
        "grupofamiliarsocio",
        "grupofamiliarpostulante",
        "grupofamiliartitular",
        "grupofamiliarbeneficiario",
        "grupo",
        "gf",
        "ngf",
        "grupohogar",
        "hogarfamiliar",
        "nucleofamiliar",
        "nucleohogar",
        "nucleofam",
        "nucleofamilia",
        "composicionfamiliar",
        "composiciongrupofamiliar",
        "composicionhogar",
        "conformacionfamiliar",
        "conformaciongrupofamiliar",
        "estructurafamiliar",
        "unidadfamiliar",
        "cantidadgrupofamiliar",
        "numerogrupofamiliar",
        "nrogrupofamiliar",
        "numerogrofam",
        "nrogrofam",
        "cantidadgrofam",
        "numerogpofam",
        "nrogpofam",
        "cantidadgpofam",
        "totalgrupofamiliar",
        "totalgrofam",
        "totalgpofam",
        "tamanogrupofamiliar",
        "tamanogrofam",
        "tamanogpofam",
        "tamanohogar",
        "tamanonucleo",
    ],
    "integrantes": [
        "integrantes",
        "nintegrantes",
        "nrointegrantes",
        "numerointegrantes",
        "cantidadintegrantes",
        "totalintegrantes",
        "integrantesgrupofamiliar",
        "integrantesgrupo",
        "integrantesfamilia",
        "integrantesfamiliares",
        "integranteshogar",
        "integrantesnucleo",
        "miembros",
        "nmiembros",
        "nromiembros",
        "numeromiembros",
        "cantidadmiembros",
        "totalmiembros",
        "personasgrupo",
        "personasfamilia",
        "personasfamiliares",
        "personashogar",
        "personasnucleo",
        "npersonas",
        "nropersonas",
        "numeropersonas",
        "cantidadpersonas",
        "totalpersonas",
        "grupofamiliar",
        "grupfam",
        "grupofam",
        "grofam",
        "grofamiliar",
        "gpofam",
        "gpofamiliar",
        "grpfam",
        "grpfamiliar",
        "gpfam",
        "gpfamiliar",
        "gfam",
        "gfamiliar",
        "gf",
        "ngf",
        "numerogrupofamiliar",
        "nrogrupofamiliar",
        "numerogrofam",
        "nrogrofam",
        "numerogpofam",
        "nrogpofam",
        "cantidadgrupofamiliar",
        "cantidadgrofam",
        "cantidadgpofam",
        "totalgrupofamiliar",
        "totalgrofam",
        "totalgpofam",
        "tamanogrupofamiliar",
        "tamanogrofam",
        "tamanogpofam",
        "tamanohogar",
        "tamanonucleo",
        "nucleofamiliar",
        "nucleohogar",
        "nucleofam",
    ],
    "ahorro": [
        "ahorro",
        "saldoahorro",
        "montoahorro",
        "ahorrodia",
        "ahorroal",
        "saldoctaahorro",
        "ahorrototal",
        "totalahorro",
    ],
    "banco": [
        "banco",
        "institucionfinanciera",
        "entidadfinanciera",
        "entidad",
        "institucion",
        "bancocuenta",
        "bancoahorro",
        "bancoahorros",
    ],
    "numero_cuenta": [
        "ncuenta",
        "numerocuenta",
        "nrocuenta",
        "nocuenta",
        "cuenta",
        "libreta",
        "nrolibreta",
        "nlibreta",
        "cuentarut",
        "ctarut",
        "nroctarut",
        "ncta",
        "numcuenta",
        "cuentabancaria",
        "nrocuentabancaria",
        "ctabancaria",
    ],
    "minvu_conecta": [
        "minvuconecta",
        "minvu",
        "foliominvu",
        "codigominvu",
        "conecta",
        "puntajeconecta",
        "rankingconecta",
        "prioridadconecta",
        "indiceconecta",
        "porcentajeconecta",
    ],
    "cedula_vencimiento": [
        "vencimientocedula",
        "cedulavence",
        "fechavencimientocedula",
        "vencimientoci",
        "civence",
        "fechavencimientoci",
        "fechavencimiento",
        "vencimientodocumento",
        "fechacaducidad",
        "caducidadci",
        "vigenciaci",
        "fechavigencia",
        "fechaexpiracionci",
        "venci",
    ],
    "comite_fila": [
        "comite",
        "comiteprocedencia",
        "comitedeprocedencia",
        "comiteorigen",
        "nombrecomite",
        "agrupacion",
        "organizacion",
    ],
}

MAIN_PERSON_EXCLUDES = [
    "conyuge",
    "pareja",
    "hijo",
    "hija",
    "carga",
    "dependiente",
    "menor",
    "integrante",
    "familiar",
    "pariente",
]

COLUMN_EXCLUDES = {
    "nombre": MAIN_PERSON_EXCLUDES + ["rut", "run", "cedula", "documento", "telefono", "fono", "correo", "mail", "fecha", "edad"],
    "nombres": MAIN_PERSON_EXCLUDES + ["rut", "run", "cedula", "documento", "telefono", "fono", "correo", "mail", "fecha", "edad"],
    "apellido_paterno": MAIN_PERSON_EXCLUDES,
    "apellido_materno": MAIN_PERSON_EXCLUDES,
    "apellidos": MAIN_PERSON_EXCLUDES,
    "rut": MAIN_PERSON_EXCLUDES + ["vencimiento", "vence", "vigencia", "caducidad", "expiracion", "fecha", "nombre", "apellido"],
    "fecha_nacimiento": MAIN_PERSON_EXCLUDES + ["vencimiento", "vence", "vigencia", "caducidad", "expiracion", "cedula", "vencimientoci"],
    "nacionalidad": MAIN_PERSON_EXCLUDES,
    "tipo_familia": [
        "grupo",
        "integrantes",
        "miembros",
        "personas",
        "nucleo",
        "hogar",
        "cantidad",
        "numero",
        "nro",
        "total",
        "tamano",
        "grofam",
        "gpofam",
        "grpfam",
        "gpfam",
        "gfam",
        "gfamiliar",
    ],
    "cedula_vencimiento": ["hijo", "hija", "carga", "dependiente", "conyuge", "pareja"],
    "comite_fila": ["rut", "presidente", "fecha", "directiva"],
}


def _resolver_comite_importacion(
    *,
    nombre_comite,
    comuna,
    decreto_limpio,
    origen,
    proyecto_nombre,
    cache_comites,
):
    nombre_clean = (nombre_comite or "").strip() or "Comité General"
    comuna_clean = (comuna or "").strip()
    proy_clean = (proyecto_nombre or "").strip()
    key = (nombre_clean.lower(), comuna_clean.lower())
    if key in cache_comites:
        return cache_comites[key]

    if comuna_clean:
        comite = Comite.objects.filter(
            nombre__iexact=nombre_clean, comuna__iexact=comuna_clean
        ).first()
    else:
        comite = Comite.objects.filter(nombre__iexact=nombre_clean).first()

    if not comite:
        comite, _ = Comite.objects.get_or_create(
            nombre=nombre_clean,
            comuna=comuna_clean,
            defaults={
                "origen": origen,
                "decreto": decreto_limpio,
                "proyecto": proy_clean,
            },
        )
    else:
        campos_upd = []
        if decreto_limpio and comite.decreto != decreto_limpio:
            comite.decreto = decreto_limpio
            campos_upd.append("decreto")
        if proy_clean and comite.proyecto != proy_clean:
            comite.proyecto = proy_clean
            campos_upd.append("proyecto")
        if campos_upd:
            campos_upd.append("actualizado_en")
            comite.save(update_fields=campos_upd)

    cache_comites[key] = comite
    return comite


def _preparar_bloque_hoja(archivo_path, hoja, header_index, decreto_limpio):
    df = pd.read_excel(archivo_path, sheet_name=hoja, header=header_index)
    df = limpiar_dataframe(df)
    columnas = list(df.columns)
    mapa = construir_mapa_columnas(columnas)

    try:
        from .aprendizaje_motor import (
            destilar_y_guardar_lecciones_gemini,
            evaluar_necesidad_de_ia,
        )
        from .gemini_excel_analyzer import analizar_esquema_con_gemini

        necesita_ia, _motivo = evaluar_necesidad_de_ia(columnas, mapa)
        if necesita_ia:
            muestra = df.head(3).to_dict(orient="records")
            mapeo_gemini = analizar_esquema_con_gemini(columnas, muestra, decreto=decreto_limpio)
            if mapeo_gemini:
                destilar_y_guardar_lecciones_gemini(mapeo_gemini, columnas, mapa)
                campos_clave = [
                    ("banco", "banco"),
                    ("numero_cuenta", "numero_cuenta"),
                    ("minvu_conecta", "minvu_conecta"),
                    ("discapacidad", "discapacidad_titular"),
                    ("etnia", "etnia_indigena"),
                    ("rsh", "rsh_porcentaje"),
                    ("integrantes", "integrantes"),
                    ("tipo_familia", "tipo_familia"),
                    ("ahorro", "ahorro_monto"),
                ]
                for campo_local, campo_gemini in campos_clave:
                    col_g = mapeo_gemini.get(campo_gemini)
                    if col_g and col_g in columnas and not mapa.get(campo_local):
                        mapa[campo_local] = col_g
    except Exception:
        pass

    validar_columnas_minimas(mapa)
    return df, columnas, mapa


def importar_excel(
    *,
    importacion,
    archivo_path,
    comite_nombre="",
    proyecto_nombre="",
    comuna="",
    ahorro_minimo=Decimal("10"),
    decreto="DS49",
    todas_las_hojas=False,
    usar_columna_comite=False,
):
    try:
        excel = pd.ExcelFile(archivo_path)
        sheet_names = excel.sheet_names
        excel.close()
    except Exception as exc:
        raise ImportacionError(f"No se pudo leer el archivo Excel: {exc}") from exc

    decreto_limpio = (decreto or "DS49").strip().upper()
    proyecto_limpio = (proyecto_nombre or "").strip()
    cache_comites = {}
    bloques = []

    if todas_las_hojas and len(sheet_names) > 1:
        for s in sheet_names:
            h_idx = detectar_fila_encabezados(archivo_path, s)
            if h_idx is None:
                continue
            try:
                df_s, cols_s, mapa_s = _preparar_bloque_hoja(archivo_path, s, h_idx, decreto_limpio)
            except ImportacionError:
                continue
            nom_base = comite_nombre or s.strip() or deducir_nombre_comite(importacion.nombre_archivo, s)
            bloques.append((s, h_idx, df_s, cols_s, mapa_s, nom_base))
        if not bloques:
            raise ImportacionError("No se encontró ninguna hoja con encabezados RUT/RUN y nombre.")
    else:
        hoja = seleccionar_hoja_base(sheet_names)
        header_index = detectar_fila_encabezados(archivo_path, hoja)
        if header_index is None:
            raise ImportacionError("No se encontró una fila de encabezados con RUT/RUN y nombre.")
        df_s, cols_s, mapa_s = _preparar_bloque_hoja(archivo_path, hoja, header_index, decreto_limpio)
        nom_base = comite_nombre or deducir_nombre_comite(importacion.nombre_archivo, hoja)
        bloques.append((hoja, header_index, df_s, cols_s, mapa_s, nom_base))

    hoja_resumen = ", ".join(b[0] for b in bloques)[:120]
    total_filas_global = sum(len(b[2]) for b in bloques)
    importacion.hoja = hoja_resumen
    importacion.decreto = decreto_limpio
    importacion.total_filas = total_filas_global
    importacion.save(update_fields=["hoja", "decreto", "total_filas", "actualizado_en"])

    creados = 0
    actualizados = 0
    omitidos = 0
    errores = []

    # 1. Precarga en lote de personas existentes en todas las hojas seleccionadas
    ruts_candidatos = []
    for _s, _h, df_b, _cols_b, mapa_b, _nom_b in bloques:
        col_rut = mapa_b.get("rut")
        col_dv = mapa_b.get("dv")
        for _, fila in df_b.iterrows():
            r = normalizar_rut(
                fila.get(col_rut) if col_rut else None,
                fila.get(col_dv) if col_dv else None,
            )
            if r:
                ruts_candidatos.append(r)

    personas_existentes = {}
    if ruts_candidatos:
        for p in (
            Persona.objects.filter(rut__in=ruts_candidatos)
            .select_related("comite", "caracterizacion_social", "rsh", "ahorro", "postulacion")
            .prefetch_related("documentos")
        ):
            personas_existentes[p.rut] = p

        Alerta.objects.filter(persona__rut__in=ruts_candidatos, origen=ORIGEN_IMPORTACION).delete()

    # También precargar socios con RUT pendiente (PEND-*) por (comite_id, nombre_normalizado)
    pendientes_por_nombre = {}
    for p in (
        Persona.objects.filter(rut__startswith="PEND-")
        .select_related("comite", "caracterizacion_social", "rsh", "ahorro", "postulacion")
        .prefetch_related("documentos")
    ):
        pendientes_por_nombre[(p.comite_id, normalizar_texto(p.nombre))] = p

    personas_update = []
    personas_create = []
    caracterizaciones_update = []
    caracterizaciones_create = []
    rsh_update = []
    rsh_create = []
    ahorro_update = []
    ahorro_create = []
    postulacion_update = []
    postulacion_create = []
    alertas_create = []
    documentos_create = []
    documentos_update = []

    ahora = timezone.now()
    ruts_procesados_lote = set()

    for hoja_actual, header_index, df, columnas, mapa, nombre_comite_base in bloques:
        comite_base = None
        for posicion, (_, fila) in enumerate(df.iterrows(), start=header_index + 2):
            try:
                desplazamiento = detectar_desplazamiento(fila, columnas, mapa)
                def valor(campo):
                    col = mapa.get(campo)
                    return valor_columna(fila, columnas, col, desplazamiento) if col else None

                nombre = componer_nombre_persona(valor, mapa)
                if not nombre:
                    omitidos += 1
                    continue
                if normalizar_texto(nombre) in {"nombre", "basecomite"}:
                    omitidos += 1
                    continue

                comite_fila_txt = limpiar_dato_pendiente(valor("comite_fila")) if usar_columna_comite else ""
                if comite_fila_txt and normalizar_texto(comite_fila_txt) not in {"no", "si", "ninguno", "-"}:
                    comite_destino = _resolver_comite_importacion(
                        nombre_comite=comite_fila_txt,
                        comuna=comuna or limpiar_dato_pendiente(valor("comuna")),
                        decreto_limpio=decreto_limpio,
                        origen=importacion.nombre_archivo,
                        proyecto_nombre=proyecto_limpio,
                        cache_comites=cache_comites,
                    )
                else:
                    if comite_base is None:
                        comite_base = _resolver_comite_importacion(
                            nombre_comite=nombre_comite_base,
                            comuna=comuna,
                            decreto_limpio=decreto_limpio,
                            origen=importacion.nombre_archivo,
                            proyecto_nombre=proyecto_limpio,
                            cache_comites=cache_comites,
                        )
                    comite_destino = comite_base

                rut = normalizar_rut(valor("rut"), valor("dv"))
                rut_pendiente = False
                if not rut:
                    existente_nom = pendientes_por_nombre.get(
                        (comite_destino.id, normalizar_texto(nombre))
                    )
                    rut = existente_nom.rut if existente_nom else generar_rut_pendiente(comite_destino.id, nombre)
                    if existente_nom:
                        personas_existentes[rut] = existente_nom
                    rut_pendiente = True
                elif rut.startswith("PEND-"):
                    rut_pendiente = True

                if rut in ruts_procesados_lote:
                    omitidos += 1
                    continue
                ruts_procesados_lote.add(rut)

                fecha_nac, edad = resolver_nacimiento_y_edad(valor("fecha_nacimiento"), valor("edad"), edad_minima=16)
                datos = {
                    "nombre": nombre,
                    "rut": rut,
                    "comite": comite_destino,
                    "correo": limpiar_dato_pendiente(valor("correo")),
                    "telefono": limpiar_dato_pendiente(valor("telefono")),
                    "direccion": limpiar_dato_pendiente(valor("direccion")),
                    "sexo": limpiar_dato_pendiente(valor("sexo")),
                    "estado_civil": limpiar_dato_pendiente(valor("estado_civil")),
                    "nacionalidad": limpiar_dato_pendiente(valor("nacionalidad")),
                    "etnia": limpiar_dato_pendiente(valor("etnia")),
                    "fecha_nacimiento": fecha_nac,
                    "edad": edad,
                    "persona_mayor": bool(edad is not None and edad >= 60),
                    "discapacidad": parse_booleano(valor("discapacidad")),
                    "neurodivergencia": parse_booleano(valor("neurodivergencia")),
                    "datos_originales": serializar_fila(fila),
                    "actualizado_en": ahora,
                }

                if rut in personas_existentes:
                    p = personas_existentes[rut]
                    for k, v in datos.items():
                        setattr(p, k, v)
                    personas_update.append(p)
                    is_new = False
                    actualizados += 1
                else:
                    p = Persona(**datos)
                    personas_create.append(p)
                    personas_existentes[rut] = p
                    is_new = True
                    creados += 1

                # Caracterización Social
                comuna_val = limpiar_dato_pendiente(valor("comuna"))
                parentesco_val = limpiar_dato_pendiente(valor("parentesco"))
                tipo_fam_val = limpiar_dato_pendiente(valor("tipo_familia"))
                val_gf = valor("grupo_familiar")
                val_int = valor("integrantes")
                integrantes_val = parse_integrantes(val_int) or parse_integrantes(val_gf)
                gf_val = limpiar_dato_pendiente(val_gf or val_int or (integrantes_val if integrantes_val is not None else ""))
                hijos_val = extraer_hijos(fila)

                if not is_new and hasattr(p, "caracterizacion_social") and p.caracterizacion_social:
                    cs = p.caracterizacion_social
                    cs.comuna = comuna_val
                    cs.parentesco = parentesco_val
                    cs.tipo_familia = tipo_fam_val
                    cs.grupo_familiar = gf_val
                    cs.integrantes = integrantes_val
                    cs.hijos = hijos_val
                    cs.actualizado_en = ahora
                    caracterizaciones_update.append(cs)
                else:
                    cs = CaracterizacionSocial(
                        persona=p, comuna=comuna_val, parentesco=parentesco_val,
                        tipo_familia=tipo_fam_val, grupo_familiar=gf_val,
                        integrantes=integrantes_val, hijos=hijos_val
                    )
                    caracterizaciones_create.append(cs)
                    p.caracterizacion_social = cs

                # RSH
                rsh_pct = parse_decimal(valor("rsh"))
                if rsh_pct is not None and Decimal("0") < rsh_pct <= Decimal("1.0"):
                    rsh_pct = (rsh_pct * 100).quantize(Decimal("0.01"))
                if not is_new and hasattr(p, "rsh") and p.rsh:
                    rsh_obj = p.rsh
                    rsh_obj.porcentaje = rsh_pct
                    rsh_obj.tramo = limpiar_string(valor("rsh"))
                    rsh_obj.es_preferente = bool(rsh_pct is not None and rsh_pct <= 40)
                    rsh_obj.actualizado_en = ahora
                    rsh_update.append(rsh_obj)
                else:
                    rsh_obj = RSH(
                        persona=p, porcentaje=rsh_pct, tramo=limpiar_string(valor("rsh")),
                        es_preferente=bool(rsh_pct is not None and rsh_pct <= 40)
                    )
                    rsh_create.append(rsh_obj)
                    p.rsh = rsh_obj

                # Reglas normativas: MINVU Conecta < RSH, ahorro según tramo, Vivienda Tipo vs 35 UF, unipersonales
                minvu_c = parse_decimal(valor("minvu_conecta"))
                if minvu_c is not None and Decimal("0") < minvu_c <= Decimal("1.0"):
                    minvu_c = (minvu_c * 100).quantize(Decimal("0.01"))
                es_uni = (integrantes_val == 1) or (gf_val in {"1", "1 persona", "unipersonal", "solo"})
                reglas = calcular_reglas_normativas(
                    rsh_pct=rsh_pct,
                    minvu_pct=minvu_c,
                    decreto=decreto_limpio,
                    persona_mayor=p.persona_mayor,
                    discapacidad=p.discapacidad,
                    tiene_etnia=persona_tiene_etnia(p),
                    es_unipersonal=es_uni,
                    integrantes=integrantes_val,
                    ahorro_minimo_base=ahorro_minimo,
                )
                ahorro_req = reglas["ahorro_requerido"]

                # Ahorro
                ahorro_monto = parse_decimal(valor("ahorro"))
                if not is_new and hasattr(p, "ahorro") and p.ahorro:
                    a_obj = p.ahorro
                    a_obj.numero_cuenta = limpiar_dato_pendiente(valor("numero_cuenta"))
                    a_obj.banco = limpiar_dato_pendiente(valor("banco"))
                    a_obj.monto_actual = ahorro_monto
                    a_obj.ahorro_minimo = ahorro_req
                    a_obj.insuficiente = bool(ahorro_monto is not None and ahorro_monto < ahorro_req)
                    a_obj.actualizado_en = ahora
                    ahorro_update.append(a_obj)
                else:
                    a_obj = Ahorro(
                        persona=p, numero_cuenta=limpiar_dato_pendiente(valor("numero_cuenta")),
                        banco=limpiar_dato_pendiente(valor("banco")), monto_actual=ahorro_monto,
                        ahorro_minimo=ahorro_req,
                        insuficiente=bool(ahorro_monto is not None and ahorro_monto < ahorro_req)
                    )
                    ahorro_create.append(a_obj)
                    p.ahorro = a_obj

                # Postulación
                if not is_new and hasattr(p, "postulacion") and p.postulacion:
                    post_obj = p.postulacion
                    post_obj.minvu_conecta = minvu_c
                    post_obj.programa = decreto_limpio
                    post_obj.actualizado_en = ahora
                    postulacion_update.append(post_obj)
                else:
                    post_obj = Postulacion(
                        persona=p, minvu_conecta=minvu_c, estado="", programa=decreto_limpio
                    )
                    postulacion_create.append(post_obj)
                    p.postulacion = post_obj

                # Documentos
                f_venc = parse_fecha(valor("cedula_vencimiento"))
                if f_venc:
                    est_doc = estado_documento_por_fecha(f_venc)
                    doc_existente = p.documentos.filter(tipo=Documento.TIPO_CEDULA).first() if not is_new and hasattr(p, "documentos") else None
                    if doc_existente:
                        doc_existente.estado = est_doc
                        doc_existente.fecha_vencimiento = f_venc
                        doc_existente.observaciones = "Detectado desde importacion Excel."
                        doc_existente.actualizado_en = ahora
                        documentos_update.append(doc_existente)
                    else:
                        documentos_create.append(Documento(
                            persona=p, tipo=Documento.TIPO_CEDULA, estado=est_doc,
                            fecha_vencimiento=f_venc, observaciones="Detectado desde importacion Excel."
                        ))

                # Alertas en memoria
                tiene_critica = False
                tiene_prev = False
                if rut_pendiente:
                    alertas_create.append(Alerta(
                        persona=p, tipo=Alerta.TIPO_DOCUMENTAL, severidad=Alerta.SEVERIDAD_PREVENTIVA,
                        titulo="RUT pendiente de completar",
                        detalle="Ficha creada sin RUT válido; completar en el panel del socio.",
                        impacta_estado=True, origen=ORIGEN_IMPORTACION,
                    ))
                    tiene_prev = True

                if f_venc:
                    dias = (f_venc - timezone.localdate()).days
                    if dias < 0:
                        alertas_create.append(Alerta(persona=p, tipo=Alerta.TIPO_DOCUMENTAL, severidad=Alerta.SEVERIDAD_CRITICA,
                                                     titulo="Cédula vencida", detalle=f"Cédula vencida el {f_venc.isoformat()}.",
                                                     impacta_estado=True, origen=ORIGEN_IMPORTACION))
                        tiene_critica = True
                    elif dias <= 30:
                        alertas_create.append(Alerta(persona=p, tipo=Alerta.TIPO_DOCUMENTAL, severidad=Alerta.SEVERIDAD_PREVENTIVA,
                                                     titulo="Cédula por vencer", detalle=f"Cédula vence el {f_venc.isoformat()}.",
                                                     impacta_estado=True, origen=ORIGEN_IMPORTACION))
                        tiene_prev = True

                if p.discapacidad:
                    alertas_create.append(Alerta(persona=p, tipo=Alerta.TIPO_DOCUMENTAL, severidad=Alerta.SEVERIDAD_PREVENTIVA,
                                                 titulo="Revisar respaldo discapacidad", detalle="Validar certificado o antecedente.",
                                                 impacta_estado=False, origen=ORIGEN_IMPORTACION))
                if persona_tiene_etnia(p):
                    alertas_create.append(Alerta(persona=p, tipo=Alerta.TIPO_DOCUMENTAL, severidad=Alerta.SEVERIDAD_PREVENTIVA,
                                                 titulo="Revisar certificado de acreditación indígena",
                                                 detalle="Revisar y confirmar certificado indígena.",
                                                 impacta_estado=False, origen=ORIGEN_IMPORTACION))

                es_uni = (integrantes_val == 1) or (gf_val in {"1", "1 persona", "unipersonal", "solo"})
                if es_uni:
                    if decreto_limpio == "DS49":
                        crit = reglas["criterios_excepcion"]
                        if crit:
                            alertas_create.append(Alerta(
                                persona=p, tipo=Alerta.TIPO_SOCIAL, severidad=Alerta.SEVERIDAD_PREVENTIVA,
                                titulo="Criterio de excepción unipersonal",
                                detalle=(
                                    f"Postulación unipersonal habilitada por {', '.join(crit)} · "
                                    f"Cruce {reglas['estado_unipersonal']['cruce_rsh']} · {reglas['vivienda_tipo']}."
                                ),
                                impacta_estado=False, origen=ORIGEN_IMPORTACION,
                            ))
                        else:
                            alertas_create.append(Alerta(persona=p, tipo=Alerta.TIPO_SOCIAL, severidad=Alerta.SEVERIDAD_CRITICA,
                                                         titulo="Unipersonal sin excepción legal SERVIU",
                                                         detalle="Postulante unipersonal menor de 60 años sin causal de excepción legal.",
                                                         impacta_estado=True, origen=ORIGEN_IMPORTACION))
                            tiene_critica = True
                    else:
                        alertas_create.append(Alerta(persona=p, tipo=Alerta.TIPO_SOCIAL, severidad=Alerta.SEVERIDAD_PREVENTIVA,
                                                     titulo=f"Postulación unipersonal ({decreto_limpio})",
                                                     detalle="Postulante unipersonal.",
                                                     impacta_estado=False, origen=ORIGEN_IMPORTACION))

                for hijo in hijos_val:
                    if not hijo.get("requiere_revision_documental"):
                        continue
                    alertas_create.append(Alerta(
                        persona=p, tipo=Alerta.TIPO_DOCUMENTAL, severidad=Alerta.SEVERIDAD_PREVENTIVA,
                        titulo="Revisar hijo/a por mayoría de edad", detalle=detalle_revision_hijo(hijo),
                        impacta_estado=False, origen=ORIGEN_IMPORTACION
                    ))

                p.estado_general = (
                    Persona.ESTADO_BLOQUEADA if tiene_critica else (Persona.ESTADO_OBSERVADA if tiene_prev else Persona.ESTADO_APTA)
                )

            except Exception as exc:
                errores.append({"fila": posicion, "hoja": hoja_actual, "error": str(exc)})
                omitidos += 1
                continue

    with transaction.atomic():
        if personas_create:
            Persona.objects.bulk_create(personas_create, batch_size=500)
            for obj_list in [caracterizaciones_create, rsh_create, ahorro_create, postulacion_create, alertas_create, documentos_create]:
                for item in obj_list:
                    if hasattr(item, "persona") and item.persona.pk:
                        item.persona_id = item.persona.pk

        if personas_update:
            Persona.objects.bulk_update(personas_update, fields=[
                "nombre", "comite", "correo", "telefono", "direccion", "sexo", "estado_civil",
                "nacionalidad", "etnia", "fecha_nacimiento", "edad", "persona_mayor",
                "discapacidad", "neurodivergencia", "datos_originales", "estado_general", "actualizado_en"
            ], batch_size=500)

        if caracterizaciones_create:
            CaracterizacionSocial.objects.bulk_create(caracterizaciones_create, batch_size=500)
        if caracterizaciones_update:
            CaracterizacionSocial.objects.bulk_update(caracterizaciones_update, fields=[
                "comuna", "parentesco", "tipo_familia", "grupo_familiar", "integrantes", "hijos", "actualizado_en"
            ], batch_size=500)

        if rsh_create:
            RSH.objects.bulk_create(rsh_create, batch_size=500)
        if rsh_update:
            RSH.objects.bulk_update(rsh_update, fields=["porcentaje", "tramo", "es_preferente", "actualizado_en"], batch_size=500)

        if ahorro_create:
            Ahorro.objects.bulk_create(ahorro_create, batch_size=500)
        if ahorro_update:
            Ahorro.objects.bulk_update(ahorro_update, fields=[
                "numero_cuenta", "banco", "monto_actual", "ahorro_minimo", "insuficiente", "actualizado_en"
            ], batch_size=500)

        if postulacion_create:
            Postulacion.objects.bulk_create(postulacion_create, batch_size=500)
        if postulacion_update:
            Postulacion.objects.bulk_update(postulacion_update, fields=["minvu_conecta", "programa", "actualizado_en"], batch_size=500)

        if documentos_create:
            Documento.objects.bulk_create(documentos_create, batch_size=500)
        if documentos_update:
            Documento.objects.bulk_update(documentos_update, fields=["estado", "fecha_vencimiento", "observaciones", "actualizado_en"], batch_size=500)

        if alertas_create:
            Alerta.objects.bulk_create(alertas_create, batch_size=500)

    importacion.creados = creados
    importacion.actualizados = actualizados
    importacion.omitidos = omitidos
    importacion.errores = errores[:100]
    importacion.estado = (
        ImportacionExcel.ESTADO_COMPLETADA
        if len(errores) < max(total_filas_global, 1)
        else ImportacionExcel.ESTADO_ERROR
    )
    importacion.finalizado_en = timezone.now()
    importacion.save()
    return importacion


def preanalizar_excel(
    *,
    archivo_path,
    nombre_archivo="",
    decreto="DS49",
    todas_las_hojas=False,
):
    """
    Analiza una planilla Excel sin guardar cambios en la base de datos:
    - Detecta coincidencias por RUT y nombre contra los comités existentes en SIGEP.
    - Calcula altas, actualizaciones de ahorro/RSH, ausentes en la planilla nueva
      y advierte si la nómina parece más antigua que la vigente.
    """
    try:
        excel = pd.ExcelFile(archivo_path)
        sheet_names = excel.sheet_names
        excel.close()
    except Exception as exc:
        raise ImportacionError(f"No se pudo leer el archivo Excel: {exc}") from exc

    decreto_limpio = (decreto or "DS49").strip().upper()
    bloques = []
    if todas_las_hojas and len(sheet_names) > 1:
        for s in sheet_names:
            h_idx = detectar_fila_encabezados(archivo_path, s)
            if h_idx is None:
                continue
            try:
                df_s, cols_s, mapa_s = _preparar_bloque_hoja(archivo_path, s, h_idx, decreto_limpio)
                bloques.append((s, df_s, cols_s, mapa_s))
            except ImportacionError:
                continue
    else:
        hoja = seleccionar_hoja_base(sheet_names)
        h_idx = detectar_fila_encabezados(archivo_path, hoja)
        if h_idx is None:
            raise ImportacionError("No se encontró una fila de encabezados con RUT/RUN y nombre.")
        df_s, cols_s, mapa_s = _preparar_bloque_hoja(archivo_path, hoja, h_idx, decreto_limpio)
        bloques.append((hoja, df_s, cols_s, mapa_s))

    registros = []
    ruts_vistos = set()
    for _hoja, df_b, cols_b, mapa_b in bloques:
        for _, fila in df_b.iterrows():
            desp = detectar_desplazamiento(fila, cols_b, mapa_b)
            def val(campo):
                col = mapa_b.get(campo)
                return valor_columna(fila, cols_b, col, desp) if col else None

            nombre = componer_nombre_persona(val, mapa_b)
            rut = normalizar_rut(val("rut"), val("dv"))
            if not nombre or not rut or rut in ruts_vistos:
                continue
            if normalizar_texto(nombre) in {"nombre", "basecomite"}:
                continue
            ruts_vistos.add(rut)
            rsh_val = parse_decimal(val("rsh"))
            if rsh_val is not None and Decimal("0") < rsh_val <= Decimal("1.0"):
                rsh_val = (rsh_val * 100).quantize(Decimal("0.01"))
            aho_val = parse_decimal(val("ahorro"))
            registros.append(
                {
                    "rut": rut,
                    "nombre": nombre,
                    "nombre_norm": normalizar_texto(nombre),
                    "ahorro": float(aho_val) if aho_val is not None else None,
                    "rsh": float(rsh_val) if rsh_val is not None else None,
                }
            )

    total_registros = len(registros)
    if total_registros == 0:
        raise ImportacionError("La planilla no contiene filas válidas con RUT y Nombre.")

    ruts_lista = [r["rut"] for r in registros]
    nombres_norm_lista = {r["nombre_norm"] for r in registros if r["nombre_norm"]}

    # Cruce exacto por RUT y respaldo por nombre normalizado
    existentes_por_rut = {
        p.rut: p
        for p in Persona.objects.filter(rut__in=ruts_lista).select_related("comite", "ahorro", "rsh")
    }
    existentes_por_nombre = {}
    if len(existentes_por_rut) < total_registros and nombres_norm_lista:
        for p in Persona.objects.select_related("comite", "ahorro", "rsh").all():
            nn = normalizar_texto(p.nombre)
            if nn in nombres_norm_lista and nn not in existentes_por_nombre:
                existentes_por_nombre[nn] = p

    comite_stats = {}
    for reg in registros:
        p = existentes_por_rut.get(reg["rut"])
        match_tipo = "rut"
        if not p:
            p = existentes_por_nombre.get(reg["nombre_norm"])
            match_tipo = "nombre" if p else ""
        if not p or not p.comite_id:
            continue

        cid = p.comite_id
        if cid not in comite_stats:
            comite_stats[cid] = {
                "comite_id": cid,
                "comite_nombre": p.comite.nombre,
                "proyecto": p.comite.proyecto or "",
                "coincidencias_rut": 0,
                "coincidencias_nombre": 0,
                "ruts_coincidentes": set(),
                "ahorro_subio": 0,
                "ahorro_bajo": 0,
                "rsh_cambio": 0,
            }
        st = comite_stats[cid]
        if match_tipo == "rut":
            st["coincidencias_rut"] += 1
            st["ruts_coincidentes"].add(p.rut)
            if normalizar_texto(p.nombre) == reg["nombre_norm"]:
                st["coincidencias_nombre"] += 1
        else:
            st["coincidencias_nombre"] += 1

        aho_db = float(p.ahorro.monto_actual) if (hasattr(p, "ahorro") and p.ahorro and p.ahorro.monto_actual is not None) else None
        if reg["ahorro"] is not None and aho_db is not None:
            if reg["ahorro"] > aho_db + 0.01:
                st["ahorro_subio"] += 1
            elif reg["ahorro"] + 0.01 < aho_db:
                st["ahorro_bajo"] += 1

        rsh_db = float(p.rsh.porcentaje) if (hasattr(p, "rsh") and p.rsh and p.rsh.porcentaje is not None) else None
        if reg["rsh"] is not None and rsh_db is not None and abs(reg["rsh"] - rsh_db) > 0.01:
            st["rsh_cambio"] += 1

    candidatos = []
    for cid, st in comite_stats.items():
        total_comite_db = Persona.objects.filter(comite_id=cid).count()
        total_coinc = st["coincidencias_rut"] + (
            0 if st["coincidencias_rut"] > 0 else st["coincidencias_nombre"]
        )
        pct_archivo = round((total_coinc / total_registros) * 100)
        ausentes_db = max(0, total_comite_db - len(st["ruts_coincidentes"]))
        candidatos.append(
            {
                "comite_id": cid,
                "comite_nombre": st["comite_nombre"],
                "proyecto": st["proyecto"],
                "total_actual_db": total_comite_db,
                "coincidencias_rut": st["coincidencias_rut"],
                "coincidencias_nombre": st["coincidencias_nombre"],
                "porcentaje_coincidencia": min(100, pct_archivo),
                "nuevos_en_planilla": max(0, total_registros - len(st["ruts_coincidentes"])),
                "ausentes_en_planilla": ausentes_db,
                "ahorro_subio": st["ahorro_subio"],
                "ahorro_bajo": st["ahorro_bajo"],
                "rsh_cambio": st["rsh_cambio"],
            }
        )

    candidatos.sort(key=lambda c: (c["coincidencias_rut"], c["coincidencias_nombre"]), reverse=True)
    mejor = candidatos[0] if candidatos else None

    alerta_version = ""
    if mejor and mejor["ahorro_bajo"] > mejor["ahorro_subio"] and mejor["ahorro_bajo"] >= 3:
        alerta_version = (
            f"Posible nómina más antigua: {mejor['ahorro_bajo']} socios presentan menor ahorro "
            f"que el saldo actualmente guardado en SIGEP (vs. {mejor['ahorro_subio']} que subieron)."
        )

    resumen = (
        f"Coincidencia del {mejor['porcentaje_coincidencia']}% con \"{mejor['comite_nombre']}\" "
        f"({mejor['coincidencias_rut']} RUTs y {mejor['coincidencias_nombre']} nombres): "
        f"{mejor['nuevos_en_planilla']} nuevos, {mejor['ausentes_en_planilla']} ausentes en la planilla, "
        f"{mejor['ahorro_subio']} subieron ahorro y {mejor['rsh_cambio']} cambiaron RSH."
        if mejor
        else f"Sin coincidencias previas en SIGEP ({total_registros} socios nuevos listos para crear comité)."
    )

    return {
        "archivo": nombre_archivo,
        "hojas": [b[0] for b in bloques],
        "total_filas_validas": total_registros,
        "mejor_coincidencia": mejor,
        "candidatos": candidatos[:5],
        "alerta_version": alerta_version,
        "resumen": resumen,
    }


def importar_observaciones_excel(
    *,
    importacion,
    archivo_path,
    comite_nombre="",
):
    try:
        excel = pd.ExcelFile(archivo_path)
        sheet_names = excel.sheet_names
        excel.close()
    except Exception as exc:
        raise ImportacionError(f"No se pudo leer el archivo Excel: {exc}") from exc

    hoja = seleccionar_hoja_base(sheet_names)
    header_index = detectar_fila_encabezados_observaciones(archivo_path, hoja)
    if header_index is None:
        raise ImportacionError(
            "No se encontró una fila de encabezados con RUT/RUN para asociar observaciones."
        )

    df = pd.read_excel(archivo_path, sheet_name=hoja, header=header_index)
    df = limpiar_dataframe(df)
    columnas = list(df.columns)
    mapa = construir_mapa_observaciones(columnas)
    if not mapa.get("rut"):
        raise ImportacionError("El archivo de observaciones debe incluir una columna RUT/RUN.")

    importacion.hoja = hoja
    importacion.total_filas = len(df)
    importacion.save(update_fields=["hoja", "total_filas", "actualizado_en"])

    actualizados = 0
    omitidos = 0
    errores = []

    for posicion, (_, fila) in enumerate(df.iterrows(), start=header_index + 2):
        try:
            with transaction.atomic():
                resultado = procesar_fila_observaciones(
                    fila=fila,
                    columnas=columnas,
                    mapa=mapa,
                    comite_nombre=comite_nombre,
                )
        except Exception as exc:
            errores.append({"fila": posicion, "error": str(exc)})
            omitidos += 1
            continue

        if resultado == "actualizado":
            actualizados += 1
        else:
            omitidos += 1

    importacion.creados = 0
    importacion.actualizados = actualizados
    importacion.omitidos = omitidos
    importacion.errores = errores[:100]
    importacion.estado = (
        ImportacionExcel.ESTADO_COMPLETADA
        if len(errores) < max(len(df), 1)
        else ImportacionExcel.ESTADO_ERROR
    )
    importacion.finalizado_en = timezone.now()
    importacion.save()
    return importacion


def seleccionar_hoja_base(sheet_names):
    normalizadas = [(sheet, normalizar_texto(sheet)) for sheet in sheet_names]
    for sheet, normalized in normalizadas:
        if normalized == "base":
            return sheet
    for sheet, normalized in normalizadas:
        if normalized.startswith("base"):
            return sheet
    for sheet, normalized in normalizadas:
        if "base" in normalized:
            return sheet
    return sheet_names[0]


def detectar_fila_encabezados(archivo_path, hoja):
    muestra = pd.read_excel(archivo_path, sheet_name=hoja, header=None, nrows=30)
    mejor_indice = None
    mejor_score = 0
    for indice, fila in muestra.iterrows():
        columnas = encabezados_unicos(fila.tolist())
        mapa = construir_mapa_columnas(columnas)
        score = puntuar_fila_encabezados(columnas, mapa)
        if score > mejor_score:
            mejor_indice = int(indice)
            mejor_score = score
    return mejor_indice if mejor_score >= 8 else None


def detectar_fila_encabezados_observaciones(archivo_path, hoja):
    muestra = pd.read_excel(archivo_path, sheet_name=hoja, header=None, nrows=35)
    mejor_indice = None
    mejor_score = 0
    for indice, fila in muestra.iterrows():
        columnas = encabezados_unicos(fila.tolist())
        mapa = construir_mapa_observaciones(columnas)
        if mapa.get("rut"):
            score = 5 + min(len(mapa.get("observaciones", [])), 4) * 2
            score += len(mapa.get("correcciones", {}))
        else:
            score = 0
        if score > mejor_score:
            mejor_indice = int(indice)
            mejor_score = score
    return mejor_indice if mejor_score >= 5 else None


def encabezados_unicos(valores):
    columnas = []
    vistos = {}
    for indice, valor in enumerate(valores, start=1):
        nombre = limpiar_string(valor) or f"sin_nombre_{indice}"
        if nombre in vistos:
            vistos[nombre] += 1
            nombre = f"{nombre}_{vistos[nombre]}"
        else:
            vistos[nombre] = 0
        columnas.append(nombre)
    return columnas


def puntuar_fila_encabezados(columnas, mapa):
    columnas_con_dato = [
        columna
        for columna in columnas
        if normalizar_texto(columna) and not normalizar_texto(columna).startswith("sinnombre")
    ]
    if len(columnas_con_dato) < 2:
        return 0

    score = 0
    if "rut" in mapa:
        score += 4
    if "nombre" in mapa:
        score += 4
    elif tiene_columnas_nombre_separado(mapa):
        score += 4

    for campo in [
        "fecha_nacimiento",
        "telefono",
        "correo",
        "rsh",
        "cedula_vencimiento",
        "discapacidad",
        "grupo_familiar",
        "integrantes",
        "comuna",
    ]:
        if campo in mapa:
            score += 1

    return score


def limpiar_dataframe(df):
    df = df.dropna(how="all")
    df = df.loc[:, ~df.columns.astype(str).str.startswith("Unnamed:")]
    columnas = []
    vistos = {}
    for columna in df.columns:
        nombre = str(columna).strip()
        if not nombre:
            nombre = "sin_nombre"
        if nombre in vistos:
            vistos[nombre] += 1
            nombre = f"{nombre}_{vistos[nombre]}"
        else:
            vistos[nombre] = 0
        columnas.append(nombre)
    df.columns = columnas
    return df


def construir_mapa_columnas(columnas):
    mapa = {}
    try:
        from .aprendizaje_motor import cargar_alias_aprendidos
        alias_aprendidos = cargar_alias_aprendidos()
    except Exception:
        alias_aprendidos = {}

    for clave, aliases in COLUMN_ALIASES.items():
        todos_los_aliases = list(aliases) + list(alias_aprendidos.get(clave, []))
        exclude = COLUMN_EXCLUDES.get(clave, [])
        columna = encontrar_columna(columnas, todos_los_aliases, exclude=exclude)
        if columna:
            mapa[clave] = columna
    return mapa


def construir_mapa_observaciones(columnas):
    mapa_base = construir_mapa_columnas(columnas)
    correcciones = {}
    campos_correccion = [
        "correo",
        "telefono",
        "direccion",
        "sexo",
        "estado_civil",
        "nacionalidad",
        "etnia",
        "fecha_nacimiento",
        "edad",
        "discapacidad",
        "neurodivergencia",
        "comuna",
        "parentesco",
        "tipo_familia",
        "grupo_familiar",
        "integrantes",
        "rsh",
        "minvu_conecta",
        "cedula_vencimiento",
    ]
    for campo in campos_correccion:
        columna = mapa_base.get(campo)
        if columna and columna_correccion_util(columna):
            correcciones[campo] = columna

    rut = mapa_base.get("rut") or encontrar_columna(columnas, COLUMN_ALIASES["rut"], COLUMN_EXCLUDES.get("rut", []))
    reservadas = {rut, *correcciones.values()}
    observaciones = [
        columna
        for columna in columnas
        if columna
        and columna not in reservadas
        and es_columna_observacion(columna)
    ]
    if not observaciones:
        observaciones = [
            columna
            for columna in columnas
            if columna
            and columna not in reservadas
            and not normalizar_texto(columna).startswith("sinnombre")
            and not columna_observacion_reservada(columna)
        ]
    resultado = {"correcciones": correcciones, "observaciones": observaciones}
    if rut:
        resultado["rut"] = rut
    return resultado


def columna_correccion_util(columna):
    texto = normalizar_texto(columna)
    if not texto:
        return False
    tokens_correccion = [
        "correccion",
        "correg",
        "nuevo",
        "actualizado",
        "actualizada",
        "rectific",
        "reemplazo",
        "final",
    ]
    if es_columna_observacion(columna) and not any(token in texto for token in tokens_correccion):
        return False
    return True


def es_columna_observacion(columna):
    texto = normalizar_texto(columna)
    return any(
        token in texto
        for token in [
            "observacion",
            "obs",
            "comentario",
            "correccion",
            "corregir",
            "revision",
            "revisar",
            "nota",
            "motivo",
            "detalle",
            "situacion",
            "estado",
            "respuesta",
        ]
    )


def columna_observacion_reservada(columna):
    texto = normalizar_texto(columna)
    return any(
        texto == token or texto.startswith(token)
        for token in [
            "nombre",
            "nombres",
            "apellido",
            "apellidos",
            "rut",
            "run",
            "comite",
            "comuna",
            "nro",
            "numero",
            "orden",
            "id",
            "fecha",
            "base",
        ]
    )


def validar_columnas_minimas(mapa):
    faltantes = []
    if "rut" not in mapa:
        faltantes.append("RUT/RUN")
    if "nombre" not in mapa and not tiene_columnas_nombre_separado(mapa):
        faltantes.append("NOMBRE o NOMBRES/APELLIDOS")
    if faltantes:
        raise ImportacionError(
            "Faltan columnas obligatorias: " + ", ".join(faltantes)
        )


def tiene_columnas_nombre_separado(mapa):
    return any(
        campo in mapa
        for campo in ["nombres", "apellidos", "apellido_paterno", "apellido_materno"]
    )


def encontrar_columna(columnas, aliases, exclude=None):
    exclude = exclude or []
    normalizadas = [(columna, normalizar_texto(columna)) for columna in columnas]
    alias_norm = [normalizar_texto(alias) for alias in aliases]
    exclude_norm = [normalizar_texto(item) for item in exclude]

    candidatas = []
    for columna, normalized in normalizadas:
        if any(item in normalized for item in exclude_norm):
            continue
        candidatas.append((columna, normalized))

    for columna, normalized in candidatas:
        if normalized in alias_norm:
            return columna
    for columna, normalized in candidatas:
        if any(len(alias) > 3 and normalized.startswith(alias) for alias in alias_norm):
            return columna
    for columna, normalized in candidatas:
        if any(len(alias) > 3 and alias in normalized for alias in alias_norm):
            return columna
    return None


def procesar_fila(*, fila, columnas, mapa, comite, ahorro_minimo, personas_existentes=None):
    desplazamiento = detectar_desplazamiento(fila, columnas, mapa)

    def valor(campo):
        columna = mapa.get(campo)
        if not columna:
            return None
        return valor_columna(fila, columnas, columna, desplazamiento)

    nombre = componer_nombre_persona(valor, mapa)
    rut = normalizar_rut(valor("rut"), valor("dv"))
    if not nombre or not rut:
        return "omitido"
    if normalizar_texto(nombre) in {"nombre", "basecomite"}:
        return "omitido"

    fecha_nacimiento, edad = resolver_nacimiento_y_edad(
        valor("fecha_nacimiento"),
        valor("edad"),
        edad_minima=16,
    )
    persona_mayor = bool(edad is not None and edad >= 60)
    discapacidad = parse_booleano(valor("discapacidad"))
    neurodivergencia = parse_booleano(valor("neurodivergencia"))

    datos = {
        "nombre": nombre,
        "rut": rut,
        "comite": comite,
        "correo": limpiar_string(valor("correo")),
        "telefono": limpiar_string(valor("telefono")),
        "direccion": limpiar_string(valor("direccion")),
        "sexo": limpiar_string(valor("sexo")),
        "estado_civil": limpiar_string(valor("estado_civil")),
        "nacionalidad": limpiar_string(valor("nacionalidad")),
        "etnia": limpiar_string(valor("etnia")),
        "fecha_nacimiento": fecha_nacimiento,
        "edad": edad,
        "persona_mayor": persona_mayor,
        "discapacidad": discapacidad,
        "neurodivergencia": neurodivergencia,
        "datos_originales": serializar_fila(fila),
    }

    if personas_existentes is not None and rut in personas_existentes:
        persona = personas_existentes[rut]
        for campo, val in datos.items():
            setattr(persona, campo, val)
        persona.save()
        creado = False
    else:
        persona, creado = Persona.objects.update_or_create(
            rut=rut,
            defaults=datos,
        )
        if personas_existentes is not None:
            personas_existentes[rut] = persona

    hijos = extraer_hijos(fila)
    caracterizacion = actualizar_relaciones(persona, valor, ahorro_minimo, hijos)
    generar_alertas(persona, valor, hijos, caracterizacion=caracterizacion, limpiar_previas=False)

    return "creado" if creado else "actualizado"


def procesar_fila_observaciones(*, fila, columnas, mapa, comite_nombre):
    def valor_columna_mapa(columna):
        if not columna:
            return None
        return fila.get(columna)

    rut = normalizar_rut(
        valor_columna_mapa(mapa.get("rut")),
        valor_columna_mapa(mapa.get("dv")),
    )
    if not rut:
        return "omitido"

    persona = Persona.objects.select_related("comite").filter(rut=rut).first()
    if not persona:
        raise ImportacionError(f"RUT {rut} no existe en la base cargada.")
    if comite_nombre and normalizar_texto(persona.comite.nombre) != normalizar_texto(comite_nombre):
        raise ImportacionError(f"RUT {rut} pertenece a otro comité.")

    correcciones = 0
    for campo, columna in mapa.get("correcciones", {}).items():
        if aplicar_correccion_observacion(persona, campo, valor_columna_mapa(columna)):
            correcciones += 1

    observaciones = 0
    for columna in mapa.get("observaciones", []):
        valor = limpiar_string(valor_columna_mapa(columna))
        if not valor:
            continue
        etiqueta = limpiar_string(columna)
        texto = valor if es_encabezado_observacion_generico(etiqueta) else f"{etiqueta}: {valor}"
        if agregar_observacion(persona, texto):
            observaciones += 1

    if correcciones or observaciones:
        regenerar_alertas_persona(persona)
        return "actualizado"
    return "omitido"


def aplicar_correccion_observacion(persona, campo, raw_value):
    valor = limpiar_string(raw_value)
    if not valor:
        return False

    def set_persona(attr, siguiente, etiqueta):
        actual = limpiar_string(getattr(persona, attr, ""))
        siguiente_texto = limpiar_string(siguiente)
        if not siguiente_texto or normalizar_texto(actual) == normalizar_texto(siguiente_texto):
            return False
        setattr(persona, attr, siguiente)
        persona.save(update_fields=[attr, "actualizado_en"])
        agregar_observacion(
            persona,
            f"Corrección aplicada - {etiqueta}: {actual or 'Sin dato'} -> {siguiente_texto}",
        )
        return True

    if campo in {"correo", "telefono", "direccion", "sexo", "estado_civil", "nacionalidad", "etnia"}:
        return set_persona(campo, valor, etiqueta_correccion(campo))
    if campo == "fecha_nacimiento":
        fecha, edad = resolver_nacimiento_y_edad(raw_value, persona.edad, edad_minima=16)
        if not fecha:
            return False
        actual = persona.fecha_nacimiento.isoformat() if persona.fecha_nacimiento else ""
        if actual == fecha.isoformat():
            return False
        persona.fecha_nacimiento = fecha
        persona.edad = edad
        persona.persona_mayor = edad >= 60
        persona.save(update_fields=["fecha_nacimiento", "edad", "persona_mayor", "actualizado_en"])
        agregar_observacion(
            persona,
            f"Corrección aplicada - Fecha de nacimiento: {actual or 'Sin dato'} -> {fecha.isoformat()}",
        )
        return True
    if campo == "edad":
        edad = parse_edad(raw_value)
        if edad is None or persona.edad == edad:
            return False
        actual = persona.edad
        persona.edad = edad
        persona.persona_mayor = edad >= 60
        persona.save(update_fields=["edad", "persona_mayor", "actualizado_en"])
        agregar_observacion(
            persona,
            f"Corrección aplicada - Edad: {actual if actual is not None else 'Sin dato'} -> {edad}",
        )
        return True
    if campo in {"discapacidad", "neurodivergencia"}:
        siguiente = parse_booleano(raw_value)
        if getattr(persona, campo) == siguiente:
            return False
        actual = getattr(persona, campo)
        setattr(persona, campo, siguiente)
        persona.save(update_fields=[campo, "actualizado_en"])
        agregar_observacion(
            persona,
            f"Corrección aplicada - {etiqueta_correccion(campo)}: {'Sí' if actual else 'No'} -> {'Sí' if siguiente else 'No'}",
        )
        return True
    if campo in {"comuna", "parentesco", "tipo_familia", "grupo_familiar"}:
        caracterizacion, _ = CaracterizacionSocial.objects.get_or_create(persona=persona)
        actual = limpiar_string(getattr(caracterizacion, campo, ""))
        integrantes = parse_integrantes(raw_value) if campo == "grupo_familiar" else None
        if normalizar_texto(actual) == normalizar_texto(valor) and (
            integrantes is None or caracterizacion.integrantes == integrantes
        ):
            return False
        setattr(caracterizacion, campo, valor)
        update_fields = [campo, "actualizado_en"]
        if integrantes is not None and caracterizacion.integrantes != integrantes:
            caracterizacion.integrantes = integrantes
            update_fields.insert(0, "integrantes")
        caracterizacion.save(update_fields=update_fields)
        agregar_observacion(
            persona,
            f"Corrección aplicada - {etiqueta_correccion(campo)}: {actual or 'Sin dato'} -> {valor}",
        )
        return True
    if campo == "integrantes":
        integrantes = parse_integrantes(raw_value)
        if integrantes is None:
            return False
        caracterizacion, _ = CaracterizacionSocial.objects.get_or_create(persona=persona)
        if caracterizacion.integrantes == integrantes:
            return False
        actual = caracterizacion.integrantes
        caracterizacion.integrantes = integrantes
        caracterizacion.save(update_fields=["integrantes", "actualizado_en"])
        agregar_observacion(
            persona,
            f"Corrección aplicada - Integrantes: {actual if actual is not None else 'Sin dato'} -> {integrantes}",
        )
        return True
    if campo == "rsh":
        porcentaje = parse_decimal(raw_value)
        if porcentaje is None:
            return False
        if Decimal("0") < porcentaje <= Decimal("1.0"):
            porcentaje = (porcentaje * 100).quantize(Decimal("0.01"))
        rsh, _ = RSH.objects.get_or_create(persona=persona)
        if rsh.porcentaje == porcentaje:
            return False
        actual = rsh.porcentaje
        rsh.porcentaje = porcentaje
        rsh.tramo = valor
        rsh.es_preferente = porcentaje <= Decimal("40")
        rsh.save(update_fields=["porcentaje", "tramo", "es_preferente", "actualizado_en"])
        agregar_observacion(
            persona,
            f"Corrección aplicada - RSH: {actual if actual is not None else 'Sin dato'} -> {porcentaje}",
        )
        return True
    if campo == "minvu_conecta":
        minvu = parse_decimal(raw_value)
        if minvu is None:
            return False
        if Decimal("0") < minvu <= Decimal("1.0"):
            minvu = (minvu * 100).quantize(Decimal("0.01"))
        postulacion, _ = Postulacion.objects.get_or_create(persona=persona)
        if postulacion.minvu_conecta == minvu:
            return False
        actual = postulacion.minvu_conecta
        postulacion.minvu_conecta = minvu
        postulacion.save(update_fields=["minvu_conecta", "actualizado_en"])
        agregar_observacion(
            persona,
            f"Corrección aplicada - MINVU Conecta: {actual if actual is not None else 'Sin dato'} -> {minvu}",
        )
        return True
    if campo == "cedula_vencimiento":
        fecha = parse_fecha(raw_value)
        if not fecha:
            return False
        documento, _ = Documento.objects.get_or_create(
            persona=persona,
            tipo=Documento.TIPO_CEDULA,
            defaults={"estado": estado_documento_por_fecha(fecha)},
        )
        if documento.fecha_vencimiento == fecha:
            return False
        actual = documento.fecha_vencimiento.isoformat() if documento.fecha_vencimiento else ""
        documento.fecha_vencimiento = fecha
        documento.estado = estado_documento_por_fecha(fecha)
        documento.observaciones = "Actualizado desde archivo de observaciones."
        documento.save(update_fields=["fecha_vencimiento", "estado", "observaciones", "actualizado_en"])
        agregar_observacion(
            persona,
            f"Corrección aplicada - Vencimiento cédula: {actual or 'Sin dato'} -> {fecha.isoformat()}",
        )
        return True
    return False


def agregar_observacion(persona, texto, autor="Importación observaciones"):
    texto = limpiar_string(texto)
    if not texto:
        return False
    normalizado = normalizar_texto(texto)
    existe = any(
        normalizar_texto(item.texto) == normalizado
        for item in Observacion.objects.filter(persona=persona)
    )
    if existe:
        return False
    Observacion.objects.create(persona=persona, texto=texto, autor=autor)
    return True


def es_encabezado_observacion_generico(columna):
    return normalizar_texto(columna) in {
        "observacion",
        "observaciones",
        "obs",
        "comentario",
        "comentarios",
        "nota",
        "notas",
    }


def etiqueta_correccion(campo):
    etiquetas = {
        "correo": "Correo",
        "telefono": "Teléfono",
        "direccion": "Dirección",
        "sexo": "Sexo",
        "estado_civil": "Estado civil",
        "nacionalidad": "Nacionalidad",
        "etnia": "Etnia / pueblo originario",
        "fecha_nacimiento": "Fecha de nacimiento",
        "discapacidad": "Discapacidad",
        "neurodivergencia": "Neurodivergencia",
        "comuna": "Comuna",
        "parentesco": "Parentesco",
        "tipo_familia": "Tipo familia",
        "grupo_familiar": "Grupo familiar",
    }
    return etiquetas.get(campo, campo)


def detectar_desplazamiento(fila, columnas, mapa):
    nombre_col = columna_nombre_identidad(mapa)
    rut_col = mapa.get("rut")
    if not nombre_col or not rut_col:
        return 0
    nombre_valor = fila.get(nombre_col)
    rut_valor = fila.get(rut_col)
    siguiente_rut = valor_columna(fila, columnas, rut_col, 1)
    if es_numero_orden(nombre_valor) and not parece_rut(rut_valor) and parece_rut(siguiente_rut):
        return 1
    return 0


def columna_nombre_identidad(mapa):
    for campo in ["nombre", "nombres", "apellidos", "apellido_paterno", "apellido_materno"]:
        if mapa.get(campo):
            return mapa[campo]
    return None


def componer_nombre_persona(valor, mapa):
    base = limpiar_string(valor("nombre"))
    nombres = limpiar_string(valor("nombres"))
    apellido_paterno = limpiar_string(valor("apellido_paterno"))
    apellido_materno = limpiar_string(valor("apellido_materno"))
    apellidos = limpiar_string(valor("apellidos"))

    if nombres or apellido_paterno or apellido_materno or apellidos:
        primeros_nombres = nombres or (
            base if es_encabezado_solo_nombres(mapa.get("nombre")) else ""
        )
        partes = [
            primeros_nombres or base,
            apellido_paterno,
            apellido_materno or (apellidos if not apellido_paterno else ""),
        ]
        nombre = " ".join(parte for parte in partes if parte).strip()
        if nombre:
            return re.sub(r"\s+", " ", nombre)

    return re.sub(r"\s+", " ", base).strip()


def es_encabezado_solo_nombres(encabezado):
    texto = normalizar_texto(encabezado)
    if not texto:
        return False
    if texto in {"nombre", "nombres", "primernombre", "segundonombre"}:
        return True
    return "nombre" in texto and "completo" not in texto and "apellido" not in texto


def valor_columna(fila, columnas, columna, desplazamiento):
    try:
        indice = columnas.index(columna) + desplazamiento
    except ValueError:
        return None
    if indice < 0 or indice >= len(columnas):
        return None
    return fila.get(columnas[indice])


def actualizar_relaciones(persona, valor, ahorro_minimo, hijos):
    comuna = limpiar_string(valor("comuna"))
    parentesco = limpiar_string(valor("parentesco"))
    tipo_familia = limpiar_string(valor("tipo_familia"))
    valor_grupo_familiar = valor("grupo_familiar")
    valor_integrantes = valor("integrantes")
    integrantes = parse_integrantes(valor_integrantes) or parse_integrantes(valor_grupo_familiar)
    grupo_familiar = limpiar_string(valor_grupo_familiar or valor_integrantes or (integrantes if integrantes is not None else ""))
    
    caracterizacion = getattr(persona, "caracterizacion_social", None)
    if comuna or parentesco or tipo_familia or grupo_familiar or integrantes is not None or hijos:
        if caracterizacion:
            caracterizacion.comuna = comuna
            caracterizacion.parentesco = parentesco
            caracterizacion.tipo_familia = tipo_familia
            caracterizacion.grupo_familiar = grupo_familiar
            caracterizacion.integrantes = integrantes
            caracterizacion.hijos = hijos
            caracterizacion.save()
        else:
            caracterizacion, _ = CaracterizacionSocial.objects.update_or_create(
                persona=persona,
                defaults={
                    "comuna": comuna,
                    "parentesco": parentesco,
                    "tipo_familia": tipo_familia,
                    "grupo_familiar": grupo_familiar,
                    "integrantes": integrantes,
                    "hijos": hijos,
                },
            )
            persona.caracterizacion_social = caracterizacion

    rsh_porcentaje = parse_decimal(valor("rsh"))
    if rsh_porcentaje is not None and Decimal("0") < rsh_porcentaje <= Decimal("1.0"):
        rsh_porcentaje = (rsh_porcentaje * 100).quantize(Decimal("0.01"))
    
    rsh = getattr(persona, "rsh", None)
    if rsh:
        rsh.porcentaje = rsh_porcentaje
        rsh.tramo = limpiar_string(valor("rsh"))
        rsh.es_preferente = bool(rsh_porcentaje is not None and rsh_porcentaje <= 40)
        rsh.save()
    else:
        rsh, _ = RSH.objects.update_or_create(
            persona=persona,
            defaults={
                "porcentaje": rsh_porcentaje,
                "tramo": limpiar_string(valor("rsh")),
                "es_preferente": bool(rsh_porcentaje is not None and rsh_porcentaje <= 40),
            },
        )
        persona.rsh = rsh

    ahorro_monto = parse_decimal(valor("ahorro"))
    ahorro = getattr(persona, "ahorro", None)
    if ahorro:
        ahorro.numero_cuenta = limpiar_string(valor("numero_cuenta"))
        ahorro.banco = limpiar_string(valor("banco"))
        ahorro.monto_actual = ahorro_monto
        ahorro.ahorro_minimo = ahorro_minimo
        ahorro.insuficiente = bool(ahorro_monto is not None and ahorro_monto < ahorro_minimo)
        ahorro.save()
    else:
        ahorro, _ = Ahorro.objects.update_or_create(
            persona=persona,
            defaults={
                "numero_cuenta": limpiar_string(valor("numero_cuenta")),
                "banco": limpiar_string(valor("banco")),
                "monto_actual": ahorro_monto,
                "ahorro_minimo": ahorro_minimo,
                "insuficiente": bool(ahorro_monto is not None and ahorro_monto < ahorro_minimo),
            },
        )
        persona.ahorro = ahorro

    minvu_conecta = parse_decimal(valor("minvu_conecta"))
    if minvu_conecta is not None and Decimal("0") < minvu_conecta <= Decimal("1.0"):
        minvu_conecta = (minvu_conecta * 100).quantize(Decimal("0.01"))
    decreto_comite = getattr(persona.comite, "decreto", "DS49") or "DS49"
    postulacion = getattr(persona, "postulacion", None)
    if postulacion:
        postulacion.minvu_conecta = minvu_conecta
        postulacion.programa = decreto_comite
        postulacion.save()
    else:
        postulacion, _ = Postulacion.objects.update_or_create(
            persona=persona,
            defaults={
                "minvu_conecta": minvu_conecta,
                "estado": "",
                "programa": decreto_comite,
            },
        )
        persona.postulacion = postulacion

    fecha_vencimiento = parse_fecha(valor("cedula_vencimiento"))
    if fecha_vencimiento:
        estado = estado_documento_por_fecha(fecha_vencimiento)
        Documento.objects.update_or_create(
            persona=persona,
            tipo=Documento.TIPO_CEDULA,
            defaults={
                "estado": estado,
                "fecha_vencimiento": fecha_vencimiento,
                "observaciones": "Detectado desde importacion Excel.",
            },
        )

    return caracterizacion


def generar_alertas(persona, valor, hijos=None, caracterizacion=None, limpiar_previas=True):
    if limpiar_previas:
        Alerta.objects.filter(persona=persona, origen=ORIGEN_IMPORTACION).delete()

    fecha_vencimiento = parse_fecha(valor("cedula_vencimiento"))
    estado_calculado = crear_alertas_persona(persona, fecha_vencimiento, hijos or [], caracterizacion=caracterizacion)
    if estado_calculado and persona.estado_general != estado_calculado:
        persona.estado_general = estado_calculado
        persona.save(update_fields=["estado_general", "actualizado_en"])


def regenerar_alertas_persona(persona):
    Alerta.objects.filter(persona=persona, origen=ORIGEN_IMPORTACION).delete()
    documento = (
        Documento.objects.filter(persona=persona, tipo=Documento.TIPO_CEDULA)
        .order_by("-fecha_vencimiento")
        .first()
    )
    caracterizacion = CaracterizacionSocial.objects.filter(persona=persona).first()
    crear_alertas_persona(
        persona,
        documento.fecha_vencimiento if documento else None,
        getattr(caracterizacion, "hijos", []) or [],
    )
    persona.actualizar_estado_general()


def crear_alertas_persona(persona, fecha_vencimiento, hijos=None, caracterizacion=None):
    tiene_critica = False
    tiene_preventiva = False

    if fecha_vencimiento:
        hoy = timezone.localdate()
        dias = (fecha_vencimiento - hoy).days
        if dias < 0:
            crear_alerta(
                persona,
                Alerta.TIPO_DOCUMENTAL,
                Alerta.SEVERIDAD_CRITICA,
                "Cédula vencida",
                f"Cédula vencida el {fecha_vencimiento.isoformat()}.",
            )
            tiene_critica = True
        elif dias <= 30:
            crear_alerta(
                persona,
                Alerta.TIPO_DOCUMENTAL,
                Alerta.SEVERIDAD_PREVENTIVA,
                "Cédula por vencer",
                f"Cédula vence el {fecha_vencimiento.isoformat()}.",
            )
            tiene_preventiva = True

    if persona.discapacidad:
        crear_alerta(
            persona,
            Alerta.TIPO_DOCUMENTAL,
            Alerta.SEVERIDAD_PREVENTIVA,
            "Revisar respaldo discapacidad",
            "La persona registra discapacidad; validar certificado o antecedente.",
            impacta_estado=False,
        )

    if persona_tiene_etnia(persona):
        crear_alerta(
            persona,
            Alerta.TIPO_DOCUMENTAL,
            Alerta.SEVERIDAD_PREVENTIVA,
            "Revisar certificado de acreditación indígena",
            (
                "La persona registra etnia o pueblo originario; revisar y confirmar "
                "certificado de acreditación indígena para el proceso documental interno."
            ),
            impacta_estado=False,
        )

    decreto = (getattr(persona.comite, "decreto", "DS49") or "DS49").upper()
    if postulacion_es_unipersonal(persona, caracterizacion=caracterizacion):
        if decreto == "DS49":
            criterios = criterios_excepcion_unipersonal(persona)
            if criterios:
                crear_alerta(
                    persona,
                    Alerta.TIPO_SOCIAL,
                    Alerta.SEVERIDAD_PREVENTIVA,
                    "Criterio de excepción unipersonal",
                    f"Postulación unipersonal habilitada por excepción legal DS49: {', '.join(criterios)}.",
                    impacta_estado=False,
                )
            else:
                crear_alerta(
                    persona,
                    Alerta.TIPO_SOCIAL,
                    Alerta.SEVERIDAD_CRITICA,
                    "Unipersonal sin excepción legal SERVIU",
                    (
                        "Postulante unipersonal (1 integrante) menor de 60 años sin causal de excepción legal "
                        "(sin discapacidad ni calidad indígena acreditada). SERVIU rechazará postulación individual "
                        "si no incorpora un núcleo familiar."
                    ),
                    impacta_estado=True,
                )
                tiene_critica = True
        elif decreto == "DS01":
            crear_alerta(
                persona,
                Alerta.TIPO_SOCIAL,
                Alerta.SEVERIDAD_PREVENTIVA,
                "Postulación unipersonal DS01 (Sectores Medios)",
                "Postulante unipersonal admitido en subsidio DS01 Sectores Medios. Verificar tramo correspondiente (1, 2 o 3) y capacidad crediticia o de ahorro.",
                impacta_estado=False,
            )
        elif decreto == "DS27":
            crear_alerta(
                persona,
                Alerta.TIPO_SOCIAL,
                Alerta.SEVERIDAD_PREVENTIVA,
                "Postulación unipersonal a Mejoramiento (DS27)",
                "Postulante unipersonal admitido en programa de Mejoramiento y Equipamiento DS27. Requiere acreditar tenencia de la vivienda.",
                impacta_estado=False,
            )
        elif decreto == "DS10":
            crear_alerta(
                persona,
                Alerta.TIPO_SOCIAL,
                Alerta.SEVERIDAD_PREVENTIVA,
                "Postulación unipersonal Habitabilidad Rural (DS10)",
                "Postulante unipersonal admitido en subsidio rural DS10. Requiere acreditar tenencia de terreno o arraigo rural.",
                impacta_estado=False,
            )
        elif decreto == "DS19":
            crear_alerta(
                persona,
                Alerta.TIPO_SOCIAL,
                Alerta.SEVERIDAD_PREVENTIVA,
                "Postulación Proyecto Integración Social (DS19)",
                "Postulante unipersonal asociada a proyecto DS19. Requiere cupo seleccionado en el conjunto habitacional.",
                impacta_estado=False,
            )

    for hijo in hijos or []:
        if not hijo.get("requiere_revision_documental"):
            continue
        crear_alerta(
            persona,
            Alerta.TIPO_DOCUMENTAL,
            Alerta.SEVERIDAD_PREVENTIVA,
            "Revisar hijo/a por mayoría de edad",
            detalle_revision_hijo(hijo),
            impacta_estado=False,
        )

    if tiene_critica:
        return Persona.ESTADO_BLOQUEADA
    elif tiene_preventiva:
        return Persona.ESTADO_OBSERVADA
    return Persona.ESTADO_APTA


def persona_tiene_etnia(persona):
    texto = normalizar_texto(getattr(persona, "etnia", ""))
    return bool(
        texto
        and texto
        not in {
            "no",
            "n",
            "ninguna",
            "ninguno",
            "sin",
            "sindato",
            "noaplica",
            "noaplicable",
            "nodeclara",
            "noinforma",
            "noinformado",
            "noinformada",
            "none",
            "pendiente",
            "porconfirmar",
            "si",
            "na",
            "mn",
            "0",
        }
    )


def postulacion_es_unipersonal(persona, caracterizacion=None):
    if caracterizacion is None:
        caracterizacion = getattr(persona, "caracterizacion_social", None) or CaracterizacionSocial.objects.filter(persona=persona).first()
    if not caracterizacion:
        return False
    integrantes = parse_integrantes(caracterizacion.integrantes) or parse_integrantes(caracterizacion.grupo_familiar)
    if integrantes == 1:
        return True
    texto = normalizar_texto(
        " ".join(
            filter(
                None,
                [
                    caracterizacion.grupo_familiar,
                    caracterizacion.tipo_familia,
                    caracterizacion.parentesco,
                ],
            )
        )
    )
    return es_unipersonal_texto(texto)


def es_valor_pendiente(valor) -> bool:
    t = normalizar_texto(valor)
    return t in {
        "",
        "pendiente",
        "porconfirmar",
        "sindato",
        "sininformacion",
        "noinforma",
        "noinformado",
        "noinformada",
        "si",
        "na",
        "n/a",
        "-",
    }


def limpiar_dato_pendiente(valor) -> str:
    txt = limpiar_string(valor)
    if es_valor_pendiente(txt):
        return ""
    return txt


def generar_rut_pendiente(comite_id: int, nombre: str) -> str:
    digest = hashlib.md5(f"{comite_id}:{normalizar_texto(nombre)}".encode("utf-8")).hexdigest()[:10].upper()
    return f"PEND-{digest}"


def calcular_reglas_normativas(
    *,
    rsh_pct=None,
    minvu_pct=None,
    decreto="DS49",
    persona_mayor=False,
    discapacidad=False,
    tiene_etnia=False,
    es_unipersonal=False,
    integrantes=None,
    ahorro_minimo_base=Decimal("10"),
):
    """
    Motor normativo estandarizado según D.S. N° 49 (V. y U.) 2011 y D.S. N° 10 (V. y U.) 2015:
    - Si % MINVU Conecta < % RSH, prevalece % MINVU Conecta como % efectivo de postulación.
    - D.S. 49 (Art. 37, postulación colectiva/CSP):
      <= 50%: 10 UF (<=40% tramo preferente; 41-50% sujeto a cupo 30% sobre 40% y Vivienda Tipo 35 UF)
      51%-60%: 15 UF (+ 15 UF post selección) · Vivienda Tipo 35 UF
      61%-80%: 25 UF (+ 15 UF post selección) · Vivienda Tipo 35 UF
      81%-90%+: 50 UF (+ 30 UF post selección) · Vivienda Tipo 35 UF
    - D.S. 10 (Art. 11, Habitabilidad Rural - Construcción):
      <= 40%: 10 UF (0 UF si Adulto Mayor >= 60 años, exención Art. 11)
      41%-60%: 30 UF · Vivienda Tipo 35 UF
      >= 61%: 50 UF · Vivienda Tipo 35 UF
    - Unipersonal:
      DS49 Art. 4 h): Adulto Mayor >= 60, Discapacidad (RND), Calidad Indígena (Ley 19.253), Víctima/Viudez.
      DS10 Art. 27 e): Mismas causales + numeral vi) Construcción de Vivienda Nueva en áreas rurales.
    """
    rsh_num = float(rsh_pct) if rsh_pct is not None else None
    minvu_num = float(minvu_pct) if minvu_pct is not None else None

    if minvu_num is not None and (rsh_num is None or minvu_num < rsh_num):
        pct_efectivo = minvu_num
        fuente_pct = "MINVU Conecta"
    elif rsh_num is not None:
        pct_efectivo = rsh_num
        fuente_pct = "RSH"
    else:
        pct_efectivo = None
        fuente_pct = "Pendiente"

    dec = (decreto or "DS49").strip().upper()
    sobre_40 = bool(pct_efectivo is not None and pct_efectivo > 40)
    ahorro_base = Decimal(str(ahorro_minimo_base or "10"))
    exento_ahorro = False

    if dec == "DS49":
        if pct_efectivo is None or pct_efectivo <= 50:
            ahorro_req = ahorro_base
        elif pct_efectivo <= 60:
            ahorro_req = Decimal("15")
        elif pct_efectivo <= 80:
            ahorro_req = Decimal("25")
        else:
            ahorro_req = Decimal("50")
        vivienda_tipo = "Vivienda Tipo 35 UF" if sobre_40 else "Vivienda Tipo"
    elif dec == "DS10":
        if pct_efectivo is None or pct_efectivo <= 40:
            if persona_mayor and pct_efectivo is not None and pct_efectivo <= 40:
                ahorro_req = Decimal("0")
                exento_ahorro = True
            else:
                ahorro_req = ahorro_base
        elif pct_efectivo <= 60:
            ahorro_req = Decimal("30")
        else:
            ahorro_req = Decimal("50")
        vivienda_tipo = "Vivienda Tipo 35 UF" if sobre_40 else "Vivienda Tipo"
    elif dec == "DS19":
        ahorro_req = Decimal("20") if sobre_40 else Decimal("10")
        vivienda_tipo = "Vivienda Tipo 35 UF" if sobre_40 else "Vivienda Tipo"
    elif dec == "DS01":
        if pct_efectivo is not None and pct_efectivo > 80:
            ahorro_req = Decimal("80")
        elif sobre_40:
            ahorro_req = Decimal("40")
        else:
            ahorro_req = Decimal("30")
        vivienda_tipo = "Vivienda Tipo 35 UF" if sobre_40 else "Vivienda Tipo"
    elif dec == "DS27":
        ahorro_req = Decimal("5") if sobre_40 else Decimal("3")
        vivienda_tipo = "Mejoramiento (>40%)" if sobre_40 else "Mejoramiento"
    else:
        ahorro_req = Decimal("15") if sobre_40 else ahorro_base
        vivienda_tipo = "Vivienda Tipo 35 UF" if sobre_40 else "Vivienda Tipo"

    criterios_excepcion = []
    if persona_mayor:
        criterios_excepcion.append("Adulto mayor (≥60 años)")
    if discapacidad:
        criterios_excepcion.append("Discapacidad acreditada (RND)")
    if tiene_etnia:
        criterios_excepcion.append("Calidad indígena / pueblo originario")
    if dec == "DS10" and es_unipersonal:
        criterios_excepcion.append("Excepción rural (DS10 Art. 27 e) vi)")

    subsidios_complementarios = []
    n_int = int(integrantes) if integrantes is not None else None
    if dec == "DS49" and n_int is not None and (n_int >= 5 or (n_int == 4 and persona_mayor)):
        subsidios_complementarios.append("Grupo Familiar (+70 UF · Art. 35 e)")
    if discapacidad and dec in {"DS49", "DS10"}:
        subsidios_complementarios.append("Discapacidad (+20 a +80 UF · Mov. Reducida)")
    if exento_ahorro:
        subsidios_complementarios.append("Exención ahorro Adulto Mayor ≤40% (DS10 Art. 11)")

    estado_unipersonal = None
    if es_unipersonal:
        cruz = (
            f"{int(pct_efectivo) if pct_efectivo == int(pct_efectivo) else pct_efectivo}% ({fuente_pct})"
            if pct_efectivo is not None
            else "RSH pendiente"
        )
        estado_unipersonal = {
            "habilitada": bool(criterios_excepcion) or dec != "DS49",
            "criterios": criterios_excepcion,
            "cruce_rsh": cruz,
            "sobre_40": sobre_40,
            "vivienda_tipo": vivienda_tipo,
        }

    return {
        "pct_efectivo": pct_efectivo,
        "fuente_pct": fuente_pct,
        "sobre_40": sobre_40,
        "ahorro_requerido": ahorro_req,
        "exento_ahorro": exento_ahorro,
        "vivienda_tipo": vivienda_tipo,
        "criterios_excepcion": criterios_excepcion,
        "subsidios_complementarios": subsidios_complementarios,
        "estado_unipersonal": estado_unipersonal,
    }


def criterios_excepcion_unipersonal(persona):
    criterios = []
    if persona.persona_mayor:
        criterios.append("Adulto mayor")
    if persona_tiene_etnia(persona):
        criterios.append("Etnia / pueblo originario")
    if persona.discapacidad:
        criterios.append("Discapacidad acreditada")
    return criterios


def crear_alerta(persona, tipo, severidad, titulo, detalle, impacta_estado=True):
    Alerta.objects.create(
        persona=persona,
        tipo=tipo,
        severidad=severidad,
        titulo=titulo,
        detalle=detalle,
        impacta_estado=impacta_estado,
        origen=ORIGEN_IMPORTACION,
    )


def estado_documento_por_fecha(fecha_vencimiento):
    hoy = timezone.localdate()
    if fecha_vencimiento < hoy:
        return Documento.ESTADO_VENCIDO
    if fecha_vencimiento <= hoy + timedelta(days=30):
        return Documento.ESTADO_POR_VENCER
    return Documento.ESTADO_VIGENTE


def extraer_hijos(fila):
    hijos_por_indice = {}
    for columna, raw_value in fila.to_dict().items():
        valor = limpiar_string(raw_value)
        if not valor:
            continue
        normalized = normalizar_texto(columna)
        if not es_columna_hijo(normalized):
            continue
        campo = campo_columna_hijo(normalized)
        if not campo:
            continue
        indice = indice_columna_hijo(normalized)
        hijos_por_indice.setdefault(indice, {})[campo] = valor
    return [
        hijo
        for hijo in (
            normalizar_hijo(datos, index)
            for index, datos in enumerate(hijos_por_indice.values(), start=1)
        )
        if hijo
    ]


def normalizar_hijo(datos, index):
    nombre = limpiar_string(datos.get("nombre"))
    rut = normalizar_rut(datos.get("rut")) or limpiar_string(datos.get("rut"))
    descripcion = limpiar_string(datos.get("descripcion"))
    fecha_nacimiento, edad = resolver_nacimiento_y_edad(datos.get("fecha_nacimiento"), datos.get("edad"))
    fecha_cumple_18 = sumar_anios(fecha_nacimiento, MAYORIA_EDAD) if fecha_nacimiento else None
    dias_para_18 = (fecha_cumple_18 - timezone.localdate()).days if fecha_cumple_18 else None
    estado_mayoria_edad = estado_mayoria_edad_hijo(
        edad=edad,
        dias_para_18=dias_para_18,
        fecha_cumple_18=fecha_cumple_18,
    )

    if (
        not nombre
        and not rut
        and (not descripcion or descripcion_hijo_generica(descripcion))
        and edad is None
        and not fecha_nacimiento
    ):
        return None

    return {
        "id": f"hijo-{index}",
        "nombre": nombre,
        "rut": rut,
        "descripcion": descripcion,
        "fecha_nacimiento": fecha_nacimiento.isoformat() if fecha_nacimiento else "",
        "edad": edad,
        "fecha_cumple_18": fecha_cumple_18.isoformat() if fecha_cumple_18 else "",
        "dias_para_18": dias_para_18,
        "estado_mayoria_edad": estado_mayoria_edad,
        "requiere_revision_documental": requiere_revision_documental_hijo(estado_mayoria_edad),
    }


def es_columna_hijo(normalized):
    return any(term in normalized for term in ["hijo", "hija", "carga", "dependiente"])


def campo_columna_hijo(normalized):
    if "rut" in normalized or "run" in normalized:
        return "rut"
    if "nombre" in normalized:
        return "nombre"
    if (
        "fecnac" in normalized
        or "fechnac" in normalized
        or "fechanacimiento" in normalized
        or "nacimiento" in normalized
        or ("fecha" in normalized and "nac" in normalized)
    ):
        return "fecha_nacimiento"
    if "edad" in normalized:
        return "edad"
    if normalized in {"hijo", "hija", "hijos", "hijas"}:
        return "descripcion"
    return None


def indice_columna_hijo(normalized):
    match = re.search(r"\d+", normalized)
    return match.group(0) if match else "1"


def descripcion_hijo_generica(valor):
    texto = normalizar_texto(valor)
    return texto in {"si", "no", "s", "n", "true", "false"} or parse_decimal(valor) is not None


def estado_mayoria_edad_hijo(*, edad, dias_para_18, fecha_cumple_18):
    if fecha_cumple_18 and dias_para_18 is not None:
        if dias_para_18 < 0:
            return "cumplio_18"
        if dias_para_18 == 0:
            return "cumple_hoy"
        if dias_para_18 <= HIJO_PROXIMO_18_DIAS:
            return "proximo_18"
        return "sin_revision"
    if edad is not None and edad >= MAYORIA_EDAD:
        return "cumplio_18"
    if edad == MAYORIA_EDAD - 1:
        return "proximo_sin_fecha"
    return "sin_revision"


def requiere_revision_documental_hijo(estado_mayoria_edad):
    return estado_mayoria_edad in {
        "cumplio_18",
        "cumple_hoy",
        "proximo_18",
        "proximo_sin_fecha",
    }


def sumar_anios(fecha, anios):
    try:
        return fecha.replace(year=fecha.year + anios)
    except ValueError:
        return fecha.replace(year=fecha.year + anios, day=28)


def detalle_revision_hijo(hijo):
    nombre = hijo.get("nombre") or hijo.get("descripcion") or "Hijo/a o carga familiar"
    estado = hijo.get("estado_mayoria_edad")
    if estado == "cumple_hoy":
        return f"{nombre} cumple 18 años hoy; revisar actualización documental de la postulación."
    if estado == "proximo_18":
        return (
            f"{nombre} cumple 18 años el {hijo.get('fecha_cumple_18')}; "
            "revisar documentación antes del cambio."
        )
    if estado == "proximo_sin_fecha":
        return f"{nombre} registra 17 años sin fecha exacta; revisar fecha de nacimiento y documentación."
    return f"{nombre} ya registra 18 años o más; revisar actualización documental de la postulación."


def deducir_nombre_comite(nombre_archivo, hoja):
    nombre = Path(nombre_archivo).stem or hoja
    nombre = re.sub(r"\b(BASE|NOMINA|NOMINA DE SOCIOS|POSTULANTES|COMITE)\b", " ", nombre, flags=re.I)
    nombre = re.sub(r"\b\d{1,2}[-_.]\d{1,2}[-_.]\d{2,4}\b", " ", nombre)
    nombre = re.sub(r"\b\d{4}\b", " ", nombre)
    nombre = re.sub(r"\s+", " ", nombre).strip(" -_,")
    return nombre.upper() if nombre else "COMITE SIN NOMBRE"


def normalizar_texto(valor):
    texto = limpiar_string(valor).lower()
    texto = "".join(
        char
        for char in unicodedata.normalize("NFKD", texto)
        if not unicodedata.combining(char)
    )
    return re.sub(r"[^a-z0-9]+", "", texto)


def limpiar_string(valor):
    if valor is None:
        return ""
    if isinstance(valor, float) and math.isnan(valor):
        return ""
    if pd.isna(valor):
        return ""
    if isinstance(valor, float) and valor.is_integer():
        return str(int(valor))
    texto = str(valor).strip()
    if texto.endswith(".0") and texto[:-2].replace(".", "").isdigit():
        texto = texto[:-2]
    return texto.strip()


def normalizar_rut(valor, dv=None):
    texto = limpiar_string(valor).upper()
    if not texto:
        return ""
    tuvo_guion = "-" in texto
    limpio = re.sub(r"[^0-9K]", "", texto)
    if not limpio:
        return ""

    dv_texto = limpiar_string(dv).upper() if dv is not None else ""
    dv_limpio = re.sub(r"[^0-9K]", "", dv_texto)

    if dv_limpio and not tuvo_guion and len(limpio) >= 6:
        cuerpo = limpio
        dv_final = dv_limpio[-1]
    elif tuvo_guion and len(limpio) >= 2:
        cuerpo = limpio[:-1]
        dv_final = limpio[-1]
    elif len(limpio) > 8:
        cuerpo = limpio[:-1]
        dv_final = limpio[-1]
    else:
        cuerpo = limpio
        dv_final = calcular_dv(cuerpo)
    if not cuerpo.isdigit() or not dv_final:
        return ""
    return f"{int(cuerpo)}-{dv_final}"


def calcular_dv(cuerpo):
    if not str(cuerpo).isdigit():
        return ""
    suma = 0
    multiplicador = 2
    for digito in reversed(str(cuerpo)):
        suma += int(digito) * multiplicador
        multiplicador = 2 if multiplicador == 7 else multiplicador + 1
    resto = 11 - (suma % 11)
    if resto == 11:
        return "0"
    if resto == 10:
        return "K"
    return str(resto)


def parece_rut(valor):
    texto = limpiar_string(valor).upper()
    limpio = re.sub(r"[^0-9K]", "", texto)
    return bool(re.fullmatch(r"\d{7,9}K?", limpio))


def es_numero_orden(valor):
    numero = parse_decimal(valor)
    return bool(numero is not None and Decimal("0") < numero < Decimal("10000"))


def parse_booleano(valor):
    texto = normalizar_texto(valor)
    if not texto:
        return False
    positivos = {"si", "s", "true", "1", "postulante", "acreditado", "acreditada"}
    negativos = {"no", "n", "false", "0", "ninguna", "ninguno"}
    if texto in negativos:
        return False
    return texto in positivos or texto.startswith("si")


def parse_decimal(valor):
    texto = limpiar_string(valor)
    if not texto:
        return None
    texto = texto.replace("%", "").replace(",", ".")
    match = re.search(r"-?\d+(\.\d+)?", texto)
    if not match:
        return None
    try:
        return Decimal(match.group(0)).quantize(Decimal("0.01"))
    except InvalidOperation:
        return None


def parse_entero(valor):
    decimal = parse_decimal(valor)
    if decimal is None:
        return None
    try:
        return int(decimal)
    except (TypeError, ValueError):
        return None


def parse_integrantes(valor):
    if (
        valor is None
        or (isinstance(valor, float) and (math.isnan(valor) or math.isinf(valor)))
        or pd.isna(valor)
    ):
        return None
    if isinstance(valor, numbers.Real) and not isinstance(valor, bool):
        return integrantes_validos(int(valor))
    texto = limpiar_string(valor)
    if not texto:
        return None
    normalizado = normalizar_texto(texto)
    if normalizado in {"no", "sin", "sindato", "noinforma", "noinformado", "noaplica", "noaplicable", "ninguno"}:
        return None
    if "%" in texto:
        return None
    if es_unipersonal_texto(normalizado):
        return 1
    if re.fullmatch(r"\d{1,2}([,.]\d+)?", texto):
        return integrantes_validos(parse_entero(texto))

    patrones = [
        r"(?:total|integrantes?|miembros?|personas?|familiares?|grupofamiliar|grupofam|grofam|gpofam|grpfam|gpfam|gfam|nucleofamiliar|nucleohogar|hogar|gf)(\d{1,2})",
        r"(\d{1,2})(?:integrantes?|miembros?|personas?|familiares?|grupofamiliar|grupofam|grofam|gpofam|grpfam|gpfam|gfam|nucleofamiliar|nucleohogar|hogar|gf)",
    ]
    for patron in patrones:
        match = re.search(patron, normalizado)
        if match:
            integrantes = integrantes_validos(int(match.group(1)))
            if integrantes is not None:
                return integrantes

    texto_numero = integrantes_en_palabras(normalizado)
    if texto_numero is not None:
        return texto_numero

    numeros = [
        int(match.group(0))
        for match in re.finditer(r"\b\d{1,2}\b", texto)
        if integrantes_validos(int(match.group(0))) is not None
    ]
    if not numeros:
        return None
    if len(numeros) == 1:
        return integrantes_validos(numeros[0])
    tokens_composicion = ["adult", "menor", "nino", "nina", "hijo", "hija", "conyuge", "pareja", "postulante", "dependiente", "carga"]
    if any(token in normalizado for token in tokens_composicion):
        return integrantes_validos(sum(numeros))
    return integrantes_validos(numeros[0])


def integrantes_validos(valor):
    return valor if isinstance(valor, int) and 0 < valor < 100 else None


def es_unipersonal_texto(normalizado):
    return any(
        token in normalizado
        for token in [
            "unipersonal",
            "personaunica",
            "personasola",
            "solopostulante",
            "solicitantesolo",
            "solicitantesola",
            "vivesolo",
            "vivesola",
            "solo",
            "sola",
        ]
    )


def integrantes_en_palabras(normalizado):
    palabras = {
        "uno": 1,
        "una": 1,
        "un": 1,
        "dos": 2,
        "tres": 3,
        "cuatro": 4,
        "cinco": 5,
        "seis": 6,
        "siete": 7,
        "ocho": 8,
        "nueve": 9,
        "diez": 10,
        "once": 11,
        "doce": 12,
        "trece": 13,
        "catorce": 14,
        "quince": 15,
    }
    for palabra, cantidad in palabras.items():
        if (
            normalizado == palabra
            or f"{palabra}integrantes" in normalizado
            or f"{palabra}personas" in normalizado
            or f"{palabra}miembros" in normalizado
            or f"integrantes{palabra}" in normalizado
            or f"personas{palabra}" in normalizado
            or f"miembros{palabra}" in normalizado
        ):
            return cantidad
    return None


def parse_edad(valor):
    edad = parse_entero(valor)
    return edad if edad_plausible(edad) else None


def edad_plausible(edad):
    return isinstance(edad, int) and 0 <= edad <= 125


def resolver_nacimiento_y_edad(valor_fecha, valor_edad, *, edad_minima=0):
    edad_declarada = parse_edad(valor_edad)
    fecha_nacimiento = parse_fecha_nacimiento(valor_fecha, edad_declarada, edad_minima=edad_minima)
    edad_calculada = calcular_edad(fecha_nacimiento) if fecha_nacimiento else None
    if fecha_nacimiento and edad_plausible(edad_calculada):
        return fecha_nacimiento, edad_calculada
    return None, edad_declarada


def parse_fecha_nacimiento(valor, edad_declarada=None, *, edad_minima=0):
    principal = parse_fecha(valor, modo_anio_2="nacimiento")
    alternativa = parse_fecha(valor, modo_anio_2="nacimiento_alternativo") if tiene_anio_2(valor) else None
    candidatos = []
    for fecha in [principal, alternativa]:
        if not fecha or any(misma_fecha(fecha, item["fecha"]) for item in candidatos):
            continue
        edad = calcular_edad(fecha)
        if edad_plausible(edad):
            candidatos.append({"fecha": fecha, "edad": edad})

    if not candidatos:
        return None
    if edad_declarada is not None:
        for candidato in candidatos:
            if abs(candidato["edad"] - edad_declarada) <= 1:
                return candidato["fecha"]
        if tiene_anio_2(valor):
            return None

    for candidato in candidatos:
        if candidato["edad"] >= edad_minima:
            return candidato["fecha"]
    return candidatos[0]["fecha"]


def parse_fecha(valor, *, modo_anio_2="default"):
    if valor is None or (isinstance(valor, float) and math.isnan(valor)):
        return None
    if isinstance(valor, numbers.Real) and not isinstance(valor, bool):
        return parse_fecha_excel_serial(valor)
    if isinstance(valor, datetime):
        return valor.date()
    if isinstance(valor, date):
        return valor
    texto = limpiar_string(valor)
    if not texto:
        return None
    iso = re.match(r"^(\d{4})[./-](\d{1,2})[./-](\d{1,2})(?:\D.*)?$", texto)
    if iso:
        return fecha_desde_partes(int(iso.group(1)), int(iso.group(2)), int(iso.group(3)))
    dmy = re.match(r"^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})(?:\D.*)?$", texto)
    if dmy:
        anio = resolver_anio_2(dmy.group(3), modo_anio_2)
        return fecha_desde_partes(anio, int(dmy.group(2)), int(dmy.group(1)))
    fecha = pd.to_datetime(texto, dayfirst=True, errors="coerce")
    if pd.isna(fecha):
        return None
    return fecha.date()


def parse_fecha_excel_serial(valor):
    if (
        valor is None
        or (isinstance(valor, float) and (math.isnan(valor) or math.isinf(valor)))
        or pd.isna(valor)
    ):
        return None
    serial = int(valor)
    if serial <= 15000 or serial >= 60000:
        return None
    try:
        return date(1899, 12, 30) + timedelta(days=serial)
    except OverflowError:
        return None


def resolver_anio_2(texto_anio, modo):
    if len(str(texto_anio)) != 2:
        return int(texto_anio)
    anio = int(texto_anio)
    actual = timezone.localdate().year % 100
    if modo == "nacimiento":
        return 2000 + anio if anio <= actual else 1900 + anio
    if modo == "nacimiento_alternativo":
        return 1900 + anio if anio <= actual else 2000 + anio
    return 2000 + anio


def tiene_anio_2(valor):
    texto = limpiar_string(valor)
    return bool(re.search(r"\b\d{1,2}[./-]\d{1,2}[./-]\d{2}(?:\D|$)", texto))


def fecha_desde_partes(anio, mes, dia):
    try:
        return date(anio, mes, dia)
    except ValueError:
        return None


def misma_fecha(a, b):
    return bool(a and b and a == b)


def calcular_edad(fecha_nacimiento):
    if not fecha_nacimiento:
        return None
    hoy = timezone.localdate()
    edad = hoy.year - fecha_nacimiento.year
    if (hoy.month, hoy.day) < (fecha_nacimiento.month, fecha_nacimiento.day):
        edad -= 1
    return edad


def serializar_fila(fila):
    datos = {}
    for clave, valor in fila.to_dict().items():
        if valor is None or (isinstance(valor, float) and math.isnan(valor)):
            datos[str(clave)] = None
        elif isinstance(valor, (datetime, date)):
            datos[str(clave)] = valor.isoformat()
        elif pd.isna(valor):
            datos[str(clave)] = None
        else:
            datos[str(clave)] = limpiar_string(valor)
    return datos
