from django.contrib.auth.models import User
from rest_framework import serializers

from .models import (
    Ahorro,
    Alerta,
    CaracterizacionSocial,
    Comite,
    CorreoConstructora,
    Documento,
    ImportacionExcel,
    PerfilUsuario,
    TicketPostventa,
    ItemTicketPostventa,
    SugerenciaFeedback,
    LoteRukanAhorro,
    ItemLoteRukanAhorro,
    ProyectoEnEjecucion,
    HitoProyectoEjecucion,
    DocumentoProyectoEjecucion,
    ActividadCalendarioProyecto,
    PendienteProyectoEjecucion,
    Observacion,
    Persona,
    Postulacion,
    RSH,
)


class ComiteSerializer(serializers.ModelSerializer):
    total_personas = serializers.IntegerField(read_only=True, default=0)
    decreto_display = serializers.CharField(source="get_decreto_display", read_only=True)

    class Meta:
        model = Comite
        fields = [
            "id",
            "nombre",
            "proyecto",
            "comuna",
            "region",
            "origen",
            "decreto",
            "decreto_display",
            "activo",
            "total_personas",
            "creado_en",
            "actualizado_en",
        ]



class CaracterizacionSocialSerializer(serializers.ModelSerializer):
    class Meta:
        model = CaracterizacionSocial
        fields = [
            "comuna",
            "parentesco",
            "tipo_familia",
            "grupo_familiar",
            "integrantes",
            "hijos",
            "observaciones",
        ]


class RSHSerializer(serializers.ModelSerializer):
    class Meta:
        model = RSH
        fields = ["porcentaje", "tramo", "es_preferente", "fuente", "actualizado_en"]


class AhorroSerializer(serializers.ModelSerializer):
    class Meta:
        model = Ahorro
        fields = [
            "numero_cuenta",
            "banco",
            "monto_actual",
            "ahorro_minimo",
            "fecha_corte",
            "insuficiente",
            "actualizado_en",
        ]


class PostulacionSerializer(serializers.ModelSerializer):
    class Meta:
        model = Postulacion
        fields = ["programa", "estado", "minvu_conecta", "observaciones", "actualizado_en"]


class DocumentoSerializer(serializers.ModelSerializer):
    tipo_display = serializers.CharField(source="get_tipo_display", read_only=True)
    estado_display = serializers.CharField(source="get_estado_display", read_only=True)

    class Meta:
        model = Documento
        fields = [
            "id",
            "tipo",
            "tipo_display",
            "estado",
            "estado_display",
            "fecha_vencimiento",
            "observaciones",
            "actualizado_en",
        ]


class ObservacionSerializer(serializers.ModelSerializer):
    class Meta:
        model = Observacion
        fields = ["id", "texto", "autor", "creado_en"]


class AlertaSerializer(serializers.ModelSerializer):
    persona_nombre = serializers.CharField(source="persona.nombre", read_only=True)
    persona_rut = serializers.CharField(source="persona.rut", read_only=True)
    persona_id = serializers.IntegerField(source="persona.id", read_only=True)
    comite = serializers.CharField(source="persona.comite.nombre", read_only=True)
    tipo_display = serializers.CharField(source="get_tipo_display", read_only=True)
    severidad_display = serializers.CharField(source="get_severidad_display", read_only=True)

    class Meta:
        model = Alerta
        fields = [
            "id",
            "persona_id",
            "persona_nombre",
            "persona_rut",
            "comite",
            "tipo",
            "tipo_display",
            "severidad",
            "severidad_display",
            "titulo",
            "detalle",
            "activa",
            "impacta_estado",
            "origen",
            "creado_en",
        ]


class PersonaListSerializer(serializers.ModelSerializer):
    comite_nombre = serializers.CharField(source="comite.nombre", read_only=True)
    comite_comuna = serializers.CharField(source="comite.comuna", read_only=True)
    comite_decreto = serializers.CharField(source="comite.decreto", read_only=True)
    postulacion_unipersonal = serializers.SerializerMethodField()
    rsh_porcentaje = serializers.DecimalField(
        source="rsh.porcentaje",
        max_digits=5,
        decimal_places=2,
        read_only=True,
    )
    ahorro_monto = serializers.DecimalField(
        source="ahorro.monto_actual",
        max_digits=12,
        decimal_places=2,
        read_only=True,
    )
    ahorro_numero_cuenta = serializers.CharField(
        source="ahorro.numero_cuenta",
        read_only=True,
        default="",
    )
    ahorro_banco = serializers.CharField(
        source="ahorro.banco",
        read_only=True,
        default="",
    )
    alertas_activas = serializers.IntegerField(read_only=True)

    class Meta:
        model = Persona
        fields = [
            "id",
            "rut",
            "nombre",
            "telefono",
            "correo",
            "etnia",
            "comite_nombre",
            "comite_comuna",
            "comite_decreto",
            "edad",
            "persona_mayor",
            "discapacidad",
            "postulacion_unipersonal",
            "estado_general",
            "rsh_porcentaje",
            "ahorro_monto",
            "ahorro_numero_cuenta",
            "ahorro_banco",
            "alertas_activas",
        ]


    def get_postulacion_unipersonal(self, obj):
        caracterizacion = getattr(obj, "caracterizacion_social", None)
        if not caracterizacion:
            return False
        if caracterizacion.integrantes == 1:
            return True
        texto = " ".join(
            filter(
                None,
                [caracterizacion.grupo_familiar, caracterizacion.tipo_familia],
            )
        ).lower()
        return "unipersonal" in texto or "persona sola" in texto


class PersonaDetailSerializer(serializers.ModelSerializer):
    comite = ComiteSerializer(read_only=True)
    caracterizacion_social = CaracterizacionSocialSerializer(read_only=True)
    rsh = RSHSerializer(read_only=True)
    ahorro = AhorroSerializer(read_only=True)
    postulacion = PostulacionSerializer(read_only=True)
    documentos = DocumentoSerializer(many=True, read_only=True)
    observaciones = ObservacionSerializer(many=True, read_only=True)
    alertas = AlertaSerializer(many=True, read_only=True)
    postulacion_unipersonal = serializers.SerializerMethodField()

    class Meta:
        model = Persona
        fields = [
            "id",
            "rut",
            "nombre",
            "correo",
            "telefono",
            "direccion",
            "sexo",
            "estado_civil",
            "nacionalidad",
            "etnia",
            "fecha_nacimiento",
            "edad",
            "persona_mayor",
            "discapacidad",
            "neurodivergencia",
            "postulacion_unipersonal",
            "estado_general",
            "comite",
            "caracterizacion_social",
            "rsh",
            "ahorro",
            "postulacion",
            "documentos",
            "observaciones",
            "alertas",
            "datos_originales",
            "actualizado_en",
        ]

    def get_postulacion_unipersonal(self, obj):
        return PersonaListSerializer().get_postulacion_unipersonal(obj)


class ImportacionExcelSerializer(serializers.ModelSerializer):
    decreto_display = serializers.CharField(source="get_decreto_display", read_only=True)

    class Meta:
        model = ImportacionExcel
        fields = [
            "id",
            "nombre_archivo",
            "hoja",
            "decreto",
            "decreto_display",
            "estado",
            "total_filas",
            "creados",
            "actualizados",
            "omitidos",
            "errores",
            "creado_en",
            "finalizado_en",
        ]



class ItemTicketPostventaSerializer(serializers.ModelSerializer):
    class Meta:
        model = ItemTicketPostventa
        fields = [
            "id",
            "recinto",
            "observaciones",
            "foto",
            "creado_en",
        ]
        read_only_fields = ["id", "creado_en"]


class CorreoConstructoraSerializer(serializers.ModelSerializer):
    class Meta:
        model = CorreoConstructora
        fields = ["id", "nombre", "email", "activo", "creado_en"]
        read_only_fields = ["id", "creado_en"]

    def validate_email(self, value):
        return value.strip().lower()


class TicketPostventaSerializer(serializers.ModelSerializer):
    estado_display = serializers.CharField(source="get_estado_display", read_only=True)
    urgencia_display = serializers.CharField(source="get_urgencia_display", read_only=True)
    recintos = serializers.ListField(child=serializers.CharField(), required=False)
    items = ItemTicketPostventaSerializer(many=True, read_only=True)

    class Meta:
        model = TicketPostventa
        fields = [
            "id",
            "codigo",
            "rut",
            "nombre",
            "telefono",
            "email",
            "comite_nombre",
            "vivienda_direccion",
            "recinto",
            "recintos",
            "descripcion",
            "foto",
            "items",
            "estado",
            "estado_display",
            "urgencia",
            "urgencia_display",
            "respuesta_tecnica",
            "tecnico_responsable",
            "fecha_resolucion",
            "despachado_constructora",
            "fecha_despacho_constructora",
            "despachado_por",
            "correo_constructora_destino",
            "creado_en",
            "actualizado_en",
        ]
        read_only_fields = [
            "id",
            "codigo",
            "fecha_resolucion",
            "despachado_constructora",
            "fecha_despacho_constructora",
            "despachado_por",
            "correo_constructora_destino",
            "creado_en",
            "actualizado_en",
        ]

    def to_internal_value(self, data):
        if hasattr(data, "dict"):
            data = data.dict()
        elif hasattr(data, "copy"):
            data = data.copy()

        raw_recintos = data.get("recintos")
        if isinstance(raw_recintos, str):
            try:
                data["recintos"] = json.loads(raw_recintos)
            except Exception:
                data["recintos"] = [r.strip() for r in raw_recintos.split(",") if r.strip()]
        elif isinstance(raw_recintos, list):
            flat = []
            for item in raw_recintos:
                if isinstance(item, list):
                    flat.extend(str(x).strip() for x in item if str(x).strip())
                elif isinstance(item, str):
                    if item.startswith("[") and item.endswith("]"):
                        try:
                            flat.extend(json.loads(item))
                        except Exception:
                            flat.append(item.strip())
                    else:
                        flat.append(item.strip())
                else:
                    flat.append(str(item).strip())
            data["recintos"] = flat
        return super().to_internal_value(data)

    def to_representation(self, instance):
        ret = super().to_representation(instance)
        if not ret.get("recintos") and instance.recinto:
            ret["recintos"] = [r.strip() for r in instance.recinto.split(",") if r.strip()]
        return ret


class PerfilUsuarioSerializer(serializers.ModelSerializer):
    username = serializers.CharField(source="usuario.username", read_only=True)
    email = serializers.EmailField(source="usuario.email", read_only=True)
    rol_display = serializers.CharField(source="get_rol_display", read_only=True)
    es_admin = serializers.SerializerMethodField()

    class Meta:
        model = PerfilUsuario
        fields = [
            "id",
            "username",
            "email",
            "rol",
            "rol_display",
            "nombre_completo",
            "cargo",
            "telefono",
            "activo",
            "es_admin",
            "creado_en",
        ]

    def get_es_admin(self, obj):
        return obj.rol == PerfilUsuario.ROL_ADMIN or obj.usuario.is_superuser


class UsuarioRegistroSerializer(serializers.Serializer):
    email = serializers.EmailField()
    password = serializers.CharField(write_only=True, min_length=6)
    nombre_completo = serializers.CharField(max_length=255)
    rol = serializers.ChoiceField(
        choices=PerfilUsuario.ROL_CHOICES,
        default=PerfilUsuario.ROL_SOCIAL,
    )
    cargo = serializers.CharField(max_length=150, required=False, allow_blank=True)
    telefono = serializers.CharField(max_length=40, required=False, allow_blank=True)
    username = serializers.CharField(max_length=150, required=False, allow_blank=True)

    def validate_email(self, value):
        val = value.strip().lower()
        if not val:
            raise serializers.ValidationError("Debe indicar un correo electrónico.")
        if User.objects.filter(email__iexact=val).exists() or User.objects.filter(username__iexact=val).exists():
            raise serializers.ValidationError("Este correo ya está registrado en la plataforma.")
        return val

    def validate_rol(self, value):
        if value == PerfilUsuario.ROL_ADMIN:
            raise serializers.ValidationError(
                "El rol de Administrador / Soporte es exclusivo y no está disponible en la creación de cuentas."
            )
        return value

    def create(self, validated_data):
        email = validated_data["email"].strip().lower()
        username = (validated_data.get("username") or email).strip().lower()[:150]
        password = validated_data["password"]
        nombre_completo = validated_data.get("nombre_completo", "").strip()
        rol = validated_data.get("rol", PerfilUsuario.ROL_SOCIAL)
        cargo = validated_data.get("cargo", "").strip()
        telefono = validated_data.get("telefono", "").strip()

        # Si el username derivado ya existe por alguna razón pero no el email, asegurar unicidad
        base_username = username
        counter = 1
        while User.objects.filter(username__iexact=username).exists():
            username = f"{base_username[:140]}_{counter}"
            counter += 1

        user = User.objects.create_user(
            username=username,
            email=email,
            password=password,
            first_name=nombre_completo,
        )

        perfil, _ = PerfilUsuario.objects.get_or_create(usuario=user)
        perfil.rol = rol
        perfil.nombre_completo = nombre_completo
        perfil.cargo = cargo
        perfil.telefono = telefono
        perfil.activo = True
        perfil.save()

        return perfil


class SugerenciaFeedbackSerializer(serializers.ModelSerializer):
    tipo_display = serializers.CharField(source="get_tipo_display", read_only=True)
    estado_display = serializers.CharField(source="get_estado_display", read_only=True)
    autor_username = serializers.CharField(source="usuario.username", read_only=True)

    class Meta:
        model = SugerenciaFeedback
        fields = [
            "id",
            "usuario",
            "autor_username",
            "nombre_autor",
            "correo_autor",
            "rol_autor",
            "modulo",
            "ruta",
            "tipo",
            "tipo_display",
            "mensaje",
            "estado",
            "estado_display",
            "respuesta_soporte",
            "creado_en",
            "actualizado_en",
        ]
        read_only_fields = [
            "id",
            "usuario",
            "autor_username",
            "nombre_autor",
            "correo_autor",
            "rol_autor",
            "creado_en",
            "actualizado_en",
        ]


class ItemLoteRukanAhorroSerializer(serializers.ModelSerializer):
    estado_display = serializers.CharField(source="get_estado_display", read_only=True)

    class Meta:
        model = ItemLoteRukanAhorro
        fields = [
            "id",
            "fila_nomina",
            "persona",
            "nombre_socio",
            "rut_original",
            "rut_cuerpo",
            "dv",
            "rut_normalizado",
            "cuenta_ahorro",
            "valido",
            "saldo_uf_mes",
            "saldo_uf_dia",
            "estado",
            "estado_display",
            "error",
            "consultado_en",
        ]


class LoteRukanAhorroListSerializer(serializers.ModelSerializer):
    origen_display = serializers.CharField(source="get_origen_display", read_only=True)
    estado_display = serializers.CharField(source="get_estado_display", read_only=True)
    comite_nombre = serializers.CharField(source="comite.nombre", read_only=True, default="")

    class Meta:
        model = LoteRukanAhorro
        fields = [
            "id",
            "nombre",
            "origen",
            "origen_display",
            "comite",
            "comite_nombre",
            "estado",
            "estado_display",
            "total_registros",
            "total_validos",
            "total_procesados",
            "total_ok",
            "total_errores",
            "sincronizado_en",
            "creado_en",
            "actualizado_en",
        ]


class LoteRukanAhorroDetailSerializer(LoteRukanAhorroListSerializer):
    items = ItemLoteRukanAhorroSerializer(many=True, read_only=True)

    class Meta(LoteRukanAhorroListSerializer.Meta):
        fields = LoteRukanAhorroListSerializer.Meta.fields + ["items"]


class HitoProyectoEjecucionSerializer(serializers.ModelSerializer):
    tipo_display = serializers.CharField(source="get_tipo_display", read_only=True)
    estado_display = serializers.CharField(source="get_estado_display", read_only=True)

    class Meta:
        model = HitoProyectoEjecucion
        fields = [
            "id",
            "proyecto",
            "titulo",
            "fecha",
            "tipo",
            "tipo_display",
            "estado",
            "estado_display",
            "descripcion",
            "creado_en",
            "actualizado_en",
        ]


class DocumentoProyectoEjecucionSerializer(serializers.ModelSerializer):
    categoria_display = serializers.CharField(source="get_categoria_display", read_only=True)
    jerarquia_display = serializers.CharField(source="get_jerarquia_display", read_only=True)
    archivo_url = serializers.SerializerMethodField()

    class Meta:
        model = DocumentoProyectoEjecucion
        fields = [
            "id",
            "proyecto",
            "titulo",
            "categoria",
            "categoria_display",
            "jerarquia",
            "jerarquia_display",
            "fecha_documento",
            "archivo",
            "archivo_url",
            "nombre_archivo",
            "observaciones",
            "creado_en",
            "actualizado_en",
        ]

    def get_archivo_url(self, obj):
        if not obj.archivo:
            return ""
        request = self.context.get("request")
        try:
            url = obj.archivo.url
        except Exception:
            return ""
        if request and url.startswith("/"):
            return request.build_absolute_uri(url)
        return url


class ActividadCalendarioProyectoSerializer(serializers.ModelSerializer):
    tipo_display = serializers.CharField(source="get_tipo_display", read_only=True)
    estado_display = serializers.CharField(source="get_estado_display", read_only=True)

    class Meta:
        model = ActividadCalendarioProyecto
        fields = [
            "id",
            "proyecto",
            "titulo",
            "fecha_inicio",
            "fecha_fin",
            "hora",
            "tipo",
            "tipo_display",
            "estado",
            "estado_display",
            "responsable",
            "notas",
            "mes_numero",
            "es_hito_pas",
            "verificador_asistencia",
            "verificador_acta",
            "verificador_fotos",
            "creado_en",
            "actualizado_en",
        ]


class ProyectoEnEjecucionSerializer(serializers.ModelSerializer):
    estado_display = serializers.CharField(source="get_estado_display", read_only=True)
    comite_nombre = serializers.CharField(source="comite.nombre", read_only=True, default="")
    total_hitos = serializers.IntegerField(read_only=True, default=0)
    total_documentos = serializers.IntegerField(read_only=True, default=0)
    total_actividades = serializers.IntegerField(read_only=True, default=0)
    total_pendientes = serializers.IntegerField(read_only=True, default=0)

    class Meta:
        model = ProyectoEnEjecucion
        fields = [
            "id",
            "nombre",
            "comite",
            "comite_nombre",
            "codigo",
            "fecha_resolucion_seleccion",
            "fecha_inicio_obra",
            "fecha_termino_estimada",
            "plazo_piloto_dias",
            "plazo_ejecucion_dias",
            "plazo_escrituracion_dias",
            "dias_prorroga",
            "avance_fisico_pct",
            "avance_financiero_pct",
            "estado",
            "estado_display",
            "descripcion",
            "datos_base",
            "total_hitos",
            "total_documentos",
            "total_actividades",
            "total_pendientes",
            "creado_en",
            "actualizado_en",
        ]


class PendienteProyectoEjecucionSerializer(serializers.ModelSerializer):
    prioridad_display = serializers.CharField(source="get_prioridad_display", read_only=True)
    estado_display = serializers.CharField(source="get_estado_display", read_only=True)

    class Meta:
        model = PendienteProyectoEjecucion
        fields = [
            "id",
            "proyecto",
            "titulo",
            "prioridad",
            "prioridad_display",
            "estado",
            "estado_display",
            "fecha_limite",
            "responsable",
            "detalle",
            "creado_en",
            "actualizado_en",
        ]


