from django.contrib.auth.models import User
from django.db import models
from django.db.models.signals import post_save
from django.dispatch import receiver
from django.utils import timezone


class TimeStampedModel(models.Model):
    creado_en = models.DateTimeField(auto_now_add=True)
    actualizado_en = models.DateTimeField(auto_now=True)

    class Meta:
        abstract = True


class Comite(TimeStampedModel):
    DECRETO_DS49 = "DS49"
    DECRETO_DS01 = "DS01"
    DECRETO_DS19 = "DS19"
    DECRETO_DS27 = "DS27"
    DECRETO_DS10 = "DS10"
    DECRETO_CHOICES = [
        (DECRETO_DS49, "DS49 · Fondo Solidario de Elección de Vivienda"),
        (DECRETO_DS01, "DS01 · Sectores Medios (Tramos 1, 2 y 3)"),
        (DECRETO_DS19, "DS19 · Integración Social y Territorial"),
        (DECRETO_DS27, "DS27 · Mejoramiento de Vivienda y Barrios"),
        (DECRETO_DS10, "DS10 · Habitabilidad Rural"),
    ]

    nombre = models.CharField(max_length=255)
    proyecto = models.CharField(max_length=255, blank=True, default="", db_index=True)
    comuna = models.CharField(max_length=120, blank=True)
    region = models.CharField(max_length=120, blank=True, default="La Araucania")
    origen = models.CharField(max_length=255, blank=True)
    decreto = models.CharField(
        max_length=20,
        choices=DECRETO_CHOICES,
        default=DECRETO_DS49,
        db_index=True,
    )
    activo = models.BooleanField(default=True)

    class Meta:
        ordering = ["nombre"]
        constraints = [
            models.UniqueConstraint(
                fields=["nombre", "comuna"],
                name="uniq_comite_nombre_comuna",
            )
        ]

    def __str__(self):
        return f"{self.nombre} ({self.decreto})"



class Persona(TimeStampedModel):
    ESTADO_APTA = "apta"
    ESTADO_OBSERVADA = "observada"
    ESTADO_BLOQUEADA = "bloqueada"
    ESTADO_CHOICES = [
        (ESTADO_APTA, "Apta"),
        (ESTADO_OBSERVADA, "Observada"),
        (ESTADO_BLOQUEADA, "Bloqueada"),
    ]

    comite = models.ForeignKey(Comite, related_name="personas", on_delete=models.PROTECT)
    rut = models.CharField(max_length=16, unique=True, db_index=True)
    nombre = models.CharField(max_length=255, db_index=True)
    correo = models.EmailField(blank=True)
    telefono = models.CharField(max_length=40, blank=True)
    direccion = models.CharField(max_length=255, blank=True)
    sexo = models.CharField(max_length=30, blank=True)
    estado_civil = models.CharField(max_length=80, blank=True)
    nacionalidad = models.CharField(max_length=80, blank=True)
    etnia = models.CharField(max_length=120, blank=True)
    fecha_nacimiento = models.DateField(null=True, blank=True)
    edad = models.PositiveSmallIntegerField(null=True, blank=True)
    persona_mayor = models.BooleanField(default=False)
    discapacidad = models.BooleanField(default=False)
    neurodivergencia = models.BooleanField(default=False)
    estado_general = models.CharField(
        max_length=20,
        choices=ESTADO_CHOICES,
        default=ESTADO_APTA,
        db_index=True,
    )
    datos_originales = models.JSONField(default=dict, blank=True)

    class Meta:
        ordering = ["nombre"]
        indexes = [
            models.Index(fields=["comite", "estado_general"], name="idx_pers_comite_est"),
            models.Index(fields=["comite", "persona_mayor"], name="idx_pers_comite_may"),
            models.Index(fields=["comite", "discapacidad"], name="idx_pers_comite_disc"),
            models.Index(fields=["nombre"]),
            models.Index(fields=["telefono"]),
            models.Index(fields=["estado_general"]),
        ]

    def __str__(self):
        return f"{self.nombre} ({self.rut})"

    def calcular_edad(self, fecha_referencia=None):
        if not self.fecha_nacimiento:
            return self.edad
        fecha_referencia = fecha_referencia or timezone.localdate()
        edad = fecha_referencia.year - self.fecha_nacimiento.year
        if (fecha_referencia.month, fecha_referencia.day) < (
            self.fecha_nacimiento.month,
            self.fecha_nacimiento.day,
        ):
            edad -= 1
        return max(edad, 0)

    def actualizar_estado_general(self):
        severidades = set(
            self.alertas.filter(activa=True, impacta_estado=True).values_list("severidad", flat=True)
        )
        if Alerta.SEVERIDAD_CRITICA in severidades:
            estado = self.ESTADO_BLOQUEADA
        elif Alerta.SEVERIDAD_PREVENTIVA in severidades:
            estado = self.ESTADO_OBSERVADA
        else:
            estado = self.ESTADO_APTA
        if self.estado_general != estado:
            self.estado_general = estado
            self.save(update_fields=["estado_general", "actualizado_en"])
        return estado


class CaracterizacionSocial(TimeStampedModel):
    persona = models.OneToOneField(
        Persona,
        related_name="caracterizacion_social",
        on_delete=models.CASCADE,
    )
    comuna = models.CharField(max_length=120, blank=True)
    parentesco = models.CharField(max_length=120, blank=True)
    tipo_familia = models.CharField(max_length=120, blank=True)
    grupo_familiar = models.CharField(max_length=120, blank=True)
    integrantes = models.PositiveSmallIntegerField(null=True, blank=True)
    hijos = models.JSONField(default=list, blank=True)
    observaciones = models.TextField(blank=True)

    def __str__(self):
        return f"Caracterización {self.persona.rut}"


class RSH(TimeStampedModel):
    persona = models.OneToOneField(Persona, related_name="rsh", on_delete=models.CASCADE)
    porcentaje = models.DecimalField(max_digits=5, decimal_places=2, null=True, blank=True)
    tramo = models.CharField(max_length=80, blank=True)
    es_preferente = models.BooleanField(default=False)
    fuente = models.CharField(max_length=120, blank=True, default="Excel")

    def __str__(self):
        return f"RSH {self.persona.rut}"


class Ahorro(TimeStampedModel):
    persona = models.OneToOneField(Persona, related_name="ahorro", on_delete=models.CASCADE)
    numero_cuenta = models.CharField(max_length=80, blank=True)
    banco = models.CharField(max_length=120, blank=True)
    monto_actual = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    ahorro_minimo = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    fecha_corte = models.DateField(null=True, blank=True)
    insuficiente = models.BooleanField(default=False)

    def __str__(self):
        return f"Ahorro {self.persona.rut}"


class Postulacion(TimeStampedModel):
    persona = models.OneToOneField(
        Persona,
        related_name="postulacion",
        on_delete=models.CASCADE,
    )
    programa = models.CharField(max_length=120, blank=True)
    estado = models.CharField(max_length=120, blank=True)
    minvu_conecta = models.DecimalField(max_digits=6, decimal_places=2, null=True, blank=True)
    observaciones = models.TextField(blank=True)

    def __str__(self):
        return f"Postulacion {self.persona.rut}"


class Documento(TimeStampedModel):
    TIPO_CEDULA = "cedula"
    TIPO_LIBRETA = "libreta"
    TIPO_RSH = "rsh"
    TIPO_DISCAPACIDAD = "discapacidad"
    TIPO_OTRO = "otro"
    TIPO_CHOICES = [
        (TIPO_CEDULA, "Cédula"),
        (TIPO_LIBRETA, "Libreta"),
        (TIPO_RSH, "RSH"),
        (TIPO_DISCAPACIDAD, "Discapacidad"),
        (TIPO_OTRO, "Otro"),
    ]

    ESTADO_VIGENTE = "vigente"
    ESTADO_POR_VENCER = "por_vencer"
    ESTADO_VENCIDO = "vencido"
    ESTADO_NO_INFORMADO = "no_informado"
    ESTADO_CHOICES = [
        (ESTADO_VIGENTE, "Vigente"),
        (ESTADO_POR_VENCER, "Por vencer"),
        (ESTADO_VENCIDO, "Vencido"),
        (ESTADO_NO_INFORMADO, "No informado"),
    ]

    persona = models.ForeignKey(Persona, related_name="documentos", on_delete=models.CASCADE)
    tipo = models.CharField(max_length=40, choices=TIPO_CHOICES)
    estado = models.CharField(
        max_length=40,
        choices=ESTADO_CHOICES,
        default=ESTADO_NO_INFORMADO,
    )
    fecha_vencimiento = models.DateField(null=True, blank=True)
    archivo = models.FileField(upload_to="documentos/", null=True, blank=True)
    observaciones = models.TextField(blank=True)

    class Meta:
        ordering = ["tipo", "fecha_vencimiento"]
        indexes = [
            models.Index(fields=["tipo", "estado"]),
            models.Index(fields=["fecha_vencimiento"]),
        ]

    def __str__(self):
        return f"{self.get_tipo_display()} {self.persona.rut}"


class Observacion(TimeStampedModel):
    persona = models.ForeignKey(Persona, related_name="observaciones", on_delete=models.CASCADE)
    texto = models.TextField()
    autor = models.CharField(max_length=120, blank=True)

    class Meta:
        ordering = ["-creado_en"]

    def __str__(self):
        return f"Observación {self.persona.rut}"


class Alerta(TimeStampedModel):
    TIPO_DOCUMENTAL = "documental"
    TIPO_SOCIAL = "social"
    TIPO_FINANCIERA = "financiera"
    TIPO_RSH = "rsh"
    TIPO_SISTEMA = "sistema"
    TIPO_CHOICES = [
        (TIPO_DOCUMENTAL, "Documental"),
        (TIPO_SOCIAL, "Social"),
        (TIPO_FINANCIERA, "Financiera"),
        (TIPO_RSH, "RSH"),
        (TIPO_SISTEMA, "Sistema"),
    ]

    SEVERIDAD_PREVENTIVA = "preventiva"
    SEVERIDAD_CRITICA = "critica"
    SEVERIDAD_CHOICES = [
        (SEVERIDAD_PREVENTIVA, "Preventiva"),
        (SEVERIDAD_CRITICA, "Critica"),
    ]

    persona = models.ForeignKey(Persona, related_name="alertas", on_delete=models.CASCADE)
    tipo = models.CharField(max_length=40, choices=TIPO_CHOICES)
    severidad = models.CharField(max_length=40, choices=SEVERIDAD_CHOICES)
    titulo = models.CharField(max_length=180)
    detalle = models.TextField(blank=True)
    activa = models.BooleanField(default=True)
    impacta_estado = models.BooleanField(default=True)
    origen = models.CharField(max_length=80, blank=True, default="manual")

    class Meta:
        ordering = ["-creado_en"]
        indexes = [
            models.Index(fields=["persona", "activa", "impacta_estado"], name="idx_alerta_p_act_imp"),
            models.Index(fields=["persona", "activa", "severidad"], name="idx_alerta_p_act_sev"),
            models.Index(fields=["activa", "severidad"]),
            models.Index(fields=["tipo"]),
        ]

    def __str__(self):
        return f"{self.titulo} - {self.persona.rut}"


class ImportacionExcel(TimeStampedModel):
    ESTADO_PROCESANDO = "procesando"
    ESTADO_COMPLETADA = "completada"
    ESTADO_ERROR = "error"
    ESTADO_CHOICES = [
        (ESTADO_PROCESANDO, "Procesando"),
        (ESTADO_COMPLETADA, "Completada"),
        (ESTADO_ERROR, "Error"),
    ]

    archivo = models.FileField(upload_to="importaciones/")
    nombre_archivo = models.CharField(max_length=255)
    hoja = models.CharField(max_length=120, blank=True)
    decreto = models.CharField(
        max_length=20,
        choices=Comite.DECRETO_CHOICES,
        default=Comite.DECRETO_DS49,
        blank=True,
    )
    estado = models.CharField(
        max_length=30,
        choices=ESTADO_CHOICES,
        default=ESTADO_PROCESANDO,
    )
    total_filas = models.PositiveIntegerField(default=0)
    creados = models.PositiveIntegerField(default=0)
    actualizados = models.PositiveIntegerField(default=0)
    omitidos = models.PositiveIntegerField(default=0)
    errores = models.JSONField(default=list, blank=True)
    finalizado_en = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-creado_en"]

    def __str__(self):
        return self.nombre_archivo





class TicketPostventa(TimeStampedModel):
    ESTADO_RECIBIDA = "recibida"
    ESTADO_EN_GESTION = "en_gestion"
    ESTADO_RESUELTA = "resuelta"
    ESTADO_CHOICES = [
        (ESTADO_RECIBIDA, "Recibida"),
        (ESTADO_EN_GESTION, "En gestión"),
        (ESTADO_RESUELTA, "Resuelta"),
    ]

    URGENCIA_NORMAL = "normal"
    URGENCIA_URGENTE = "urgente"
    URGENCIA_CHOICES = [
        (URGENCIA_NORMAL, "Normal"),
        (URGENCIA_URGENTE, "Urgente"),
    ]

    codigo = models.CharField(max_length=32, unique=True, editable=False, db_index=True)
    rut = models.CharField(max_length=16, db_index=True)
    nombre = models.CharField(max_length=255)
    telefono = models.CharField(max_length=40, blank=True)
    email = models.EmailField(max_length=254, blank=True)
    comite_nombre = models.CharField(max_length=255, blank=True)
    vivienda_direccion = models.CharField(max_length=255, blank=True)
    recinto = models.CharField(max_length=255, blank=True)
    recintos = models.JSONField(default=list, blank=True)
    descripcion = models.TextField()
    foto = models.ImageField(upload_to="postventa/fotos/%Y/%m/", null=True, blank=True)

    estado = models.CharField(
        max_length=20,
        choices=ESTADO_CHOICES,
        default=ESTADO_RECIBIDA,
        db_index=True,
    )
    urgencia = models.CharField(
        max_length=20,
        choices=URGENCIA_CHOICES,
        default=URGENCIA_NORMAL,
        db_index=True,
    )

    respuesta_tecnica = models.TextField(blank=True)
    tecnico_responsable = models.CharField(max_length=150, blank=True)
    fecha_resolucion = models.DateTimeField(null=True, blank=True)

    despachado_constructora = models.BooleanField(default=False, db_index=True)
    fecha_despacho_constructora = models.DateTimeField(null=True, blank=True)
    despachado_por = models.CharField(max_length=150, blank=True)
    correo_constructora_destino = models.CharField(max_length=500, blank=True)

    class Meta:
        ordering = ["-creado_en"]
        indexes = [
            models.Index(fields=["rut"]),
            models.Index(fields=["estado"]),
            models.Index(fields=["urgencia"]),
        ]

    def __str__(self):
        return f"{self.codigo} - {self.nombre} ({self.get_estado_display()})"

    @classmethod
    def generar_siguiente_codigo(cls, year=None):
        year = year or timezone.localdate().year
        prefijo = f"PV-{year}-"
        ultimo_codigo = (
            cls.objects.filter(codigo__startswith=prefijo)
            .order_by("-codigo")
            .values_list("codigo", flat=True)
            .first()
        )
        siguiente = 1
        if ultimo_codigo:
            parte_num = ultimo_codigo.replace(prefijo, "", 1).split("-")[0]
            if parte_num.isdigit():
                siguiente = int(parte_num) + 1
        return f"{prefijo}{siguiente:04d}"

    def save(self, *args, **kwargs):
        if not self.codigo:
            self.codigo = self.generar_siguiente_codigo()
        if self.estado == self.ESTADO_RESUELTA and not self.fecha_resolucion:
            self.fecha_resolucion = timezone.now()
        elif self.estado != self.ESTADO_RESUELTA:
            self.fecha_resolucion = None

        # Sincronizar recintos (JSON) y recinto (texto concatenado)
        if self.recintos:
            if isinstance(self.recintos, list):
                if not self.recinto:
                    self.recinto = ", ".join(str(r).strip() for r in self.recintos if str(r).strip())
            elif isinstance(self.recintos, str):
                parsed = [r.strip() for r in self.recintos.split(",") if r.strip()]
                self.recintos = parsed
                if not self.recinto:
                    self.recinto = ", ".join(parsed)
        elif self.recinto:
            self.recintos = [r.strip() for r in self.recinto.split(",") if r.strip()]

        super().save(*args, **kwargs)


class ItemTicketPostventa(TimeStampedModel):
    ticket = models.ForeignKey(
        TicketPostventa,
        related_name="items",
        on_delete=models.CASCADE,
    )
    recinto = models.CharField(max_length=120)
    observaciones = models.TextField(blank=True)
    foto = models.ImageField(upload_to="postventa/recintos/%Y/%m/", null=True, blank=True)

    class Meta:
        ordering = ["id"]

    def __str__(self):
        return f"{self.ticket.codigo} - {self.recinto}"


class CorreoConstructora(TimeStampedModel):
    nombre = models.CharField(max_length=150)
    email = models.EmailField(max_length=254, unique=True)
    activo = models.BooleanField(default=True, db_index=True)

    class Meta:
        ordering = ["nombre", "email"]

    def __str__(self):
        return f"{self.nombre} <{self.email}>"


class PerfilUsuario(TimeStampedModel):
    ROL_ADMIN = "admin"
    ROL_COORDINADOR = "coordinador"
    ROL_SOCIAL = "social"
    ROL_TECNICO = "tecnico"
    ROL_CHOICES = [
        (ROL_ADMIN, "Administrador / Soporte"),
        (ROL_COORDINADOR, "Coordinador General / Gerencia"),
        (ROL_SOCIAL, "Profesional Área Social"),
        (ROL_TECNICO, "Profesional Área Técnica"),
    ]

    usuario = models.OneToOneField(User, on_delete=models.CASCADE, related_name="perfil")
    rol = models.CharField(
        max_length=20,
        choices=ROL_CHOICES,
        default=ROL_SOCIAL,
        db_index=True,
    )
    nombre_completo = models.CharField(max_length=255, blank=True)
    cargo = models.CharField(max_length=150, blank=True)
    telefono = models.CharField(max_length=40, blank=True)
    activo = models.BooleanField(default=True)

    class Meta:
        ordering = ["usuario__username"]

    def __str__(self):
        return f"{self.usuario.username} ({self.get_rol_display()})"


@receiver(post_save, sender=User)
def asegurar_perfil_usuario(sender, instance, created, **kwargs):
    if created:
        rol = PerfilUsuario.ROL_ADMIN if instance.is_superuser else PerfilUsuario.ROL_SOCIAL
        PerfilUsuario.objects.get_or_create(
            usuario=instance,
            defaults={
                "rol": rol,
                "nombre_completo": instance.get_full_name() or instance.username,
            },
        )


class SugerenciaFeedback(TimeStampedModel):
    TIPO_MEJORA = "mejora"
    TIPO_PROBLEMA = "problema"
    TIPO_IDEA = "idea"
    TIPO_CHOICES = [
        (TIPO_MEJORA, "Sugerencia de Mejora"),
        (TIPO_PROBLEMA, "Reporte de Problema / Observación"),
        (TIPO_IDEA, "Nueva Funcionalidad"),
    ]

    ESTADO_PENDIENTE = "pendiente"
    ESTADO_REVISADO = "revisado"
    ESTADO_IMPLEMENTADO = "implementado"
    ESTADO_DESCARTADO = "descartado"
    ESTADO_CHOICES = [
        (ESTADO_PENDIENTE, "Pendiente"),
        (ESTADO_REVISADO, "En Revisión"),
        (ESTADO_IMPLEMENTADO, "Implementada"),
        (ESTADO_DESCARTADO, "Descartada"),
    ]

    usuario = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="sugerencias",
    )
    nombre_autor = models.CharField(max_length=255, blank=True)
    correo_autor = models.EmailField(blank=True)
    rol_autor = models.CharField(max_length=50, blank=True)

    modulo = models.CharField(max_length=150)
    ruta = models.CharField(max_length=255, blank=True)
    tipo = models.CharField(max_length=30, choices=TIPO_CHOICES, default=TIPO_MEJORA)
    mensaje = models.TextField()
    estado = models.CharField(max_length=30, choices=ESTADO_CHOICES, default=ESTADO_PENDIENTE)
    respuesta_soporte = models.TextField(blank=True)

    class Meta:
        ordering = ["-creado_en"]

    def __str__(self):
        return f"[{self.modulo}] {self.get_tipo_display()} - {self.nombre_autor or 'Anónimo'}"


class LoteRukanAhorro(TimeStampedModel):
    ORIGEN_ARCHIVO = "archivo"
    ORIGEN_COMITE = "comite"
    ORIGEN_MANUAL = "manual"
    ORIGEN_CHOICES = [
        (ORIGEN_ARCHIVO, "Archivo Excel/CSV"),
        (ORIGEN_COMITE, "Comité SIGEP"),
        (ORIGEN_MANUAL, "Ingreso Manual"),
    ]

    ESTADO_PENDIENTE = "pendiente"
    ESTADO_EN_EJECUCION = "en_ejecucion"
    ESTADO_PAUSADO = "pausado"
    ESTADO_COMPLETADO = "completado"
    ESTADO_SINCRONIZADO = "sincronizado"
    ESTADO_CHOICES = [
        (ESTADO_PENDIENTE, "Pendiente"),
        (ESTADO_EN_EJECUCION, "En ejecución"),
        (ESTADO_PAUSADO, "Pausado"),
        (ESTADO_COMPLETADO, "Completado"),
        (ESTADO_SINCRONIZADO, "Sincronizado con SIGEP"),
    ]

    nombre = models.CharField(max_length=255)
    origen = models.CharField(max_length=20, choices=ORIGEN_CHOICES, default=ORIGEN_ARCHIVO)
    comite = models.ForeignKey(
        Comite,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="lotes_rukan_ahorro",
    )
    creado_por = models.ForeignKey(
        User,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="lotes_rukan_ahorro",
    )
    estado = models.CharField(
        max_length=24,
        choices=ESTADO_CHOICES,
        default=ESTADO_PENDIENTE,
        db_index=True,
    )
    total_registros = models.PositiveIntegerField(default=0)
    total_validos = models.PositiveIntegerField(default=0)
    total_procesados = models.PositiveIntegerField(default=0)
    total_ok = models.PositiveIntegerField(default=0)
    total_errores = models.PositiveIntegerField(default=0)
    sincronizado_en = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-creado_en"]

    def __str__(self):
        return f"Lote RUKAN #{self.id} · {self.nombre}"

    def recalcular_contadores(self, estado_forzado=None):
        qs = self.items.all()
        total = qs.count()
        validos = qs.filter(valido=True).count()
        ok = qs.filter(estado=ItemLoteRukanAhorro.ESTADO_OK).count()
        sin_res = qs.filter(estado=ItemLoteRukanAhorro.ESTADO_SIN_RESULTADO).count()
        err = qs.filter(estado=ItemLoteRukanAhorro.ESTADO_ERROR).count()
        pendientes_validos = qs.filter(
            valido=True,
            estado=ItemLoteRukanAhorro.ESTADO_PENDIENTE,
        ).count()

        self.total_registros = total
        self.total_validos = validos
        self.total_procesados = ok + sin_res + err
        self.total_ok = ok
        self.total_errores = err + sin_res

        if estado_forzado in dict(self.ESTADO_CHOICES):
            self.estado = estado_forzado
        elif self.estado != self.ESTADO_SINCRONIZADO:
            if validos > 0 and pendientes_validos == 0:
                self.estado = self.ESTADO_COMPLETADO
            elif self.total_procesados > 0 and pendientes_validos > 0:
                self.estado = self.ESTADO_PAUSADO
            else:
                self.estado = self.ESTADO_PENDIENTE

        self.save(
            update_fields=[
                "total_registros",
                "total_validos",
                "total_procesados",
                "total_ok",
                "total_errores",
                "estado",
                "actualizado_en",
            ]
        )


class ItemLoteRukanAhorro(TimeStampedModel):
    ESTADO_PENDIENTE = "pendiente"
    ESTADO_OMITIDO = "omitido"
    ESTADO_OK = "ok"
    ESTADO_SIN_RESULTADO = "sin_resultado_detectado"
    ESTADO_ERROR = "error"
    ESTADO_CHOICES = [
        (ESTADO_PENDIENTE, "Pendiente"),
        (ESTADO_OMITIDO, "Omitido"),
        (ESTADO_OK, "OK"),
        (ESTADO_SIN_RESULTADO, "Sin resultado"),
        (ESTADO_ERROR, "Error"),
    ]

    lote = models.ForeignKey(
        LoteRukanAhorro,
        related_name="items",
        on_delete=models.CASCADE,
    )
    persona = models.ForeignKey(
        Persona,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="consultas_rukan_ahorro",
    )
    fila_nomina = models.PositiveIntegerField(default=1)
    nombre_socio = models.CharField(max_length=255, blank=True)
    rut_original = models.CharField(max_length=40, blank=True)
    rut_cuerpo = models.CharField(max_length=16, blank=True)
    dv = models.CharField(max_length=4, blank=True)
    rut_normalizado = models.CharField(max_length=20, db_index=True)
    cuenta_ahorro = models.CharField(max_length=60, blank=True)
    valido = models.BooleanField(default=True)
    saldo_uf_mes = models.CharField(max_length=40, blank=True)
    saldo_uf_dia = models.CharField(max_length=40, blank=True)
    estado = models.CharField(
        max_length=32,
        choices=ESTADO_CHOICES,
        default=ESTADO_PENDIENTE,
        db_index=True,
    )
    error = models.TextField(blank=True)
    consultado_en = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["fila_nomina", "id"]
        indexes = [
            models.Index(fields=["lote", "estado"], name="idx_rukan_item_lote_est"),
            models.Index(fields=["lote", "fila_nomina"], name="idx_rukan_item_lote_fila"),
        ]

    def __str__(self):
        return f"{self.rut_normalizado} · {self.cuenta_ahorro} ({self.estado})"


class ProyectoEnEjecucion(TimeStampedModel):
    ESTADO_EN_EJECUCION = "en_ejecucion"
    ESTADO_PAUSADO = "pausado"
    ESTADO_RECEPCION = "recepcion"
    ESTADO_FINALIZADO = "finalizado"
    ESTADO_CHOICES = [
        (ESTADO_EN_EJECUCION, "En ejecución"),
        (ESTADO_PAUSADO, "Pausado"),
        (ESTADO_RECEPCION, "En recepción"),
        (ESTADO_FINALIZADO, "Finalizado"),
    ]

    nombre = models.CharField(max_length=255, unique=True)
    comite = models.ForeignKey(
        Comite,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="proyectos_ejecucion",
    )
    codigo = models.CharField(max_length=60, blank=True)
    fecha_resolucion_seleccion = models.DateField(null=True, blank=True)
    fecha_inicio_obra = models.DateField(null=True, blank=True)
    fecha_termino_estimada = models.DateField(null=True, blank=True)
    plazo_piloto_dias = models.PositiveIntegerField(default=120)
    plazo_ejecucion_dias = models.PositiveIntegerField(default=630)
    plazo_escrituracion_dias = models.PositiveIntegerField(default=90)
    dias_prorroga = models.PositiveIntegerField(default=0)
    avance_fisico_pct = models.DecimalField(max_digits=5, decimal_places=2, default=0)
    avance_financiero_pct = models.DecimalField(max_digits=5, decimal_places=2, default=0)
    estado = models.CharField(
        max_length=24,
        choices=ESTADO_CHOICES,
        default=ESTADO_EN_EJECUCION,
        db_index=True,
    )
    descripcion = models.TextField(blank=True)
    datos_base = models.JSONField(default=dict, blank=True)
    creado_por = models.ForeignKey(
        User,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="proyectos_ejecucion_creados",
    )

    class Meta:
        ordering = ["nombre"]

    def __str__(self):
        return f"{self.nombre} ({self.get_estado_display()})"


class HitoProyectoEjecucion(TimeStampedModel):
    TIPO_HITO = "hito"
    TIPO_NODO_CRITICO = "nodo_critico"
    TIPO_OBSERVACION = "observacion"
    TIPO_RECEPCION = "recepcion"
    TIPO_CHOICES = [
        (TIPO_HITO, "Hito de obra"),
        (TIPO_NODO_CRITICO, "Nodo crítico"),
        (TIPO_OBSERVACION, "Observación técnica"),
        (TIPO_RECEPCION, "Recepción / Entrega"),
    ]

    ESTADO_PENDIENTE = "pendiente"
    ESTADO_EN_CURSO = "en_curso"
    ESTADO_COMPLETADO = "completado"
    ESTADO_RETRASADO = "retrasado"
    ESTADO_CHOICES = [
        (ESTADO_PENDIENTE, "Pendiente"),
        (ESTADO_EN_CURSO, "En curso"),
        (ESTADO_COMPLETADO, "Completado"),
        (ESTADO_RETRASADO, "Retrasado"),
    ]

    proyecto = models.ForeignKey(
        ProyectoEnEjecucion,
        related_name="hitos",
        on_delete=models.CASCADE,
    )
    titulo = models.CharField(max_length=255)
    fecha = models.DateField(db_index=True)
    tipo = models.CharField(max_length=24, choices=TIPO_CHOICES, default=TIPO_HITO)
    estado = models.CharField(max_length=24, choices=ESTADO_CHOICES, default=ESTADO_PENDIENTE)
    descripcion = models.TextField(blank=True)

    class Meta:
        ordering = ["fecha", "id"]

    def __str__(self):
        return f"{self.proyecto.nombre} · {self.titulo}"


class DocumentoProyectoEjecucion(TimeStampedModel):
    CATEGORIA_TECNICO = "tecnico"
    CATEGORIA_ADMINISTRATIVO = "administrativo"
    CATEGORIA_LEGAL = "legal"
    CATEGORIA_FINANCIERO = "financiero"
    CATEGORIA_OBRA = "obra"
    CATEGORIA_CHOICES = [
        (CATEGORIA_TECNICO, "Técnico"),
        (CATEGORIA_ADMINISTRATIVO, "Administrativo"),
        (CATEGORIA_LEGAL, "Legal / Normativo"),
        (CATEGORIA_FINANCIERO, "Financiero"),
        (CATEGORIA_OBRA, "Libro / Actas de Obra"),
    ]

    JERARQUIA_CRITICO = "critico"
    JERARQUIA_ALTO = "alto"
    JERARQUIA_MEDIO = "medio"
    JERARQUIA_RESPALDO = "respaldo"
    JERARQUIA_CHOICES = [
        (JERARQUIA_CRITICO, "1 · Crítico"),
        (JERARQUIA_ALTO, "2 · Alto"),
        (JERARQUIA_MEDIO, "3 · Medio"),
        (JERARQUIA_RESPALDO, "4 · Respaldo"),
    ]

    proyecto = models.ForeignKey(
        ProyectoEnEjecucion,
        related_name="documentos",
        on_delete=models.CASCADE,
    )
    titulo = models.CharField(max_length=255)
    categoria = models.CharField(max_length=24, choices=CATEGORIA_CHOICES, default=CATEGORIA_TECNICO)
    jerarquia = models.CharField(
        max_length=20,
        choices=JERARQUIA_CHOICES,
        default=JERARQUIA_ALTO,
        db_index=True,
    )
    fecha_documento = models.DateField(db_index=True)
    archivo = models.FileField(upload_to="proyectos_ejecucion/%Y/%m/", blank=True, null=True)
    nombre_archivo = models.CharField(max_length=255, blank=True)
    observaciones = models.TextField(blank=True)
    subido_por = models.ForeignKey(
        User,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="documentos_proyectos_ejecucion",
    )

    class Meta:
        ordering = ["-fecha_documento", "-creado_en"]

    def __str__(self):
        return f"{self.proyecto.nombre} · {self.titulo}"


class ActividadCalendarioProyecto(TimeStampedModel):
    TIPO_VISITA = "visita_obra"
    TIPO_REUNION = "reunion"
    TIPO_INSPECCION = "inspeccion"
    TIPO_HITO = "hito"
    TIPO_VENCIMIENTO = "vencimiento"
    TIPO_OTRO = "otro"
    TIPO_CHOICES = [
        (TIPO_VISITA, "Visita a obra"),
        (TIPO_REUNION, "Reunión de coordinación"),
        (TIPO_INSPECCION, "Inspección / ITO"),
        (TIPO_HITO, "Hito programado"),
        (TIPO_VENCIMIENTO, "Vencimiento / Plazo"),
        (TIPO_OTRO, "Otro"),
    ]

    ESTADO_PROGRAMADA = "programada"
    ESTADO_REALIZADA = "realizada"
    ESTADO_REPROGRAMADA = "reprogramada"
    ESTADO_CANCELADA = "cancelada"
    ESTADO_CHOICES = [
        (ESTADO_PROGRAMADA, "Programada"),
        (ESTADO_REALIZADA, "Realizada"),
        (ESTADO_REPROGRAMADA, "Reprogramada"),
        (ESTADO_CANCELADA, "Cancelada"),
    ]

    proyecto = models.ForeignKey(
        ProyectoEnEjecucion,
        related_name="actividades",
        on_delete=models.CASCADE,
    )
    titulo = models.CharField(max_length=255)
    fecha_inicio = models.DateField(db_index=True)
    fecha_fin = models.DateField(null=True, blank=True)
    hora = models.CharField(max_length=20, blank=True)
    tipo = models.CharField(max_length=24, choices=TIPO_CHOICES, default=TIPO_VISITA)
    estado = models.CharField(max_length=24, choices=ESTADO_CHOICES, default=ESTADO_PROGRAMADA)
    responsable = models.CharField(max_length=150, blank=True)
    notas = models.TextField(blank=True)
    mes_numero = models.PositiveSmallIntegerField(null=True, blank=True)
    es_hito_pas = models.BooleanField(default=True)
    verificador_asistencia = models.BooleanField(default=False)
    verificador_acta = models.BooleanField(default=False)
    verificador_fotos = models.BooleanField(default=False)

    class Meta:
        ordering = ["fecha_inicio", "hora", "id"]

    def __str__(self):
        return f"{self.proyecto.nombre} · {self.titulo} ({self.fecha_inicio})"


class PendienteProyectoEjecucion(TimeStampedModel):
    PRIORIDAD_CRITICA = "critica"
    PRIORIDAD_ALTA = "alta"
    PRIORIDAD_MEDIA = "media"
    PRIORIDAD_BAJA = "baja"
    PRIORIDAD_CHOICES = [
        (PRIORIDAD_CRITICA, "Crítica"),
        (PRIORIDAD_ALTA, "Alta"),
        (PRIORIDAD_MEDIA, "Media"),
        (PRIORIDAD_BAJA, "Baja"),
    ]

    ESTADO_PENDIENTE = "pendiente"
    ESTADO_EN_GESTION = "en_gestion"
    ESTADO_RESUELTO = "resuelto"
    ESTADO_CHOICES = [
        (ESTADO_PENDIENTE, "Pendiente"),
        (ESTADO_EN_GESTION, "En gestión"),
        (ESTADO_RESUELTO, "Resuelto"),
    ]

    proyecto = models.ForeignKey(
        ProyectoEnEjecucion,
        related_name="pendientes",
        on_delete=models.CASCADE,
    )
    titulo = models.CharField(max_length=255)
    prioridad = models.CharField(
        max_length=16,
        choices=PRIORIDAD_CHOICES,
        default=PRIORIDAD_ALTA,
        db_index=True,
    )
    estado = models.CharField(
        max_length=20,
        choices=ESTADO_CHOICES,
        default=ESTADO_PENDIENTE,
        db_index=True,
    )
    fecha_limite = models.DateField(null=True, blank=True, db_index=True)
    responsable = models.CharField(max_length=150, blank=True)
    detalle = models.TextField(blank=True)

    class Meta:
        ordering = ["estado", "fecha_limite", "-creado_en"]

    def __str__(self):
        return f"{self.proyecto.nombre} · {self.titulo} ({self.get_estado_display()})"


class SeguimientoProyectoMatriz(TimeStampedModel):
    """
    Matriz transversal de seguimiento de estado y fechas clave de proyectos
    para observación colectiva de todo el equipo (solo editable por Admin).
    """

    ESTADO_PREPARACION = "preparacion"
    ESTADO_POSTULACION = "postulacion"
    ESTADO_EN_EJECUCION = "en_ejecucion"
    ESTADO_RECEPCION = "recepcion"
    ESTADO_POSTVENTA = "postventa"
    ESTADO_FINALIZADO = "finalizado"
    ESTADO_PAUSADO = "pausado"
    ESTADO_CHOICES = [
        (ESTADO_PREPARACION, "En preparación"),
        (ESTADO_POSTULACION, "En postulación / Banco"),
        (ESTADO_EN_EJECUCION, "En ejecución"),
        (ESTADO_RECEPCION, "En recepción"),
        (ESTADO_POSTVENTA, "En postventa"),
        (ESTADO_FINALIZADO, "Finalizado"),
        (ESTADO_PAUSADO, "Pausado"),
    ]

    DECRETO_CHOICES = [
        ("DS49", "D.S. N° 49 (FSEV)"),
        ("DS10", "D.S. N° 10 (Habitabilidad Rural)"),
        ("DS19", "D.S. N° 19 (Integración Social)"),
        ("DS01", "D.S. N° 1 (Sectores Medios)"),
        ("DS27", "D.S. N° 27 (Mejoramiento)"),
        ("OTRO", "Otro / Especial"),
    ]

    nombre = models.CharField(max_length=255, unique=True)
    codigo = models.CharField(max_length=80, blank=True)
    comuna = models.CharField(max_length=120, blank=True)
    decreto = models.CharField(max_length=12, choices=DECRETO_CHOICES, default="DS49")
    viviendas = models.PositiveIntegerField(default=0)
    entidad_constructora = models.CharField(max_length=200, blank=True)
    estado = models.CharField(
        max_length=24,
        choices=ESTADO_CHOICES,
        default=ESTADO_PREPARACION,
        db_index=True,
    )

    fecha_ingreso_banco = models.DateField(null=True, blank=True)
    fecha_resolucion_seleccion = models.DateField(null=True, blank=True)
    fecha_inicio_subsidio = models.DateField(null=True, blank=True)
    fecha_vencimiento_subsidio = models.DateField(null=True, blank=True)
    fecha_inicio_obra = models.DateField(null=True, blank=True)
    fecha_vivienda_piloto = models.DateField(null=True, blank=True)
    fecha_termino_estimada = models.DateField(null=True, blank=True)
    fecha_termino_real = models.DateField(null=True, blank=True)
    fecha_recepcion_dom = models.DateField(null=True, blank=True)
    fecha_escrituracion = models.DateField(null=True, blank=True)
    fecha_cierre_postventa = models.DateField(null=True, blank=True)

    plazo_ejecucion_dias = models.PositiveIntegerField(default=630)
    dias_prorroga = models.PositiveIntegerField(default=0)
    avance_fisico_pct = models.DecimalField(max_digits=5, decimal_places=2, default=0)
    observaciones = models.TextField(blank=True)

    proyecto_ejecucion = models.ForeignKey(
        ProyectoEnEjecucion,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="registros_matriz",
    )
    comite = models.ForeignKey(
        Comite,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="registros_matriz",
    )
    orden = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ["orden", "nombre"]

    def __str__(self):
        return f"{self.nombre} ({self.get_estado_display()})"


class TareaMesaTrabajo(TimeStampedModel):
    ESTADO_PENDIENTE = "pendiente"
    ESTADO_EN_PROGRESO = "en_progreso"
    ESTADO_EN_REVISION = "en_revision"
    ESTADO_COMPLETADA = "completada"
    ESTADO_CHOICES = [
        (ESTADO_PENDIENTE, "Por hacer"),
        (ESTADO_EN_PROGRESO, "En curso"),
        (ESTADO_EN_REVISION, "En revisión"),
        (ESTADO_COMPLETADA, "Completada"),
    ]

    PRIORIDAD_ALTA = "alta"
    PRIORIDAD_MEDIA = "media"
    PRIORIDAD_BAJA = "baja"
    PRIORIDAD_CHOICES = [
        (PRIORIDAD_ALTA, "Alta"),
        (PRIORIDAD_MEDIA, "Media"),
        (PRIORIDAD_BAJA, "Baja"),
    ]

    CATEGORIA_TERRENO = "terreno"
    CATEGORIA_REUNION = "reunion"
    CATEGORIA_SERVIU = "serviu"
    CATEGORIA_INFORME = "informe"
    CATEGORIA_SEGUIMIENTO = "seguimiento"
    CATEGORIA_GENERAL = "general"
    CATEGORIA_CHOICES = [
        (CATEGORIA_TERRENO, "Terreno / Visita"),
        (CATEGORIA_REUNION, "Reunión / Asamblea"),
        (CATEGORIA_SERVIU, "Gestión SERVIU / RUKAN"),
        (CATEGORIA_INFORME, "Informe / Minuta"),
        (CATEGORIA_SEGUIMIENTO, "Seguimiento Comité"),
        (CATEGORIA_GENERAL, "General"),
    ]

    usuario = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name="tareas_mesa_trabajo",
        db_index=True,
    )
    titulo = models.CharField(max_length=220)
    descripcion = models.TextField(blank=True)
    estado = models.CharField(
        max_length=20,
        choices=ESTADO_CHOICES,
        default=ESTADO_PENDIENTE,
        db_index=True,
    )
    prioridad = models.CharField(
        max_length=16,
        choices=PRIORIDAD_CHOICES,
        default=PRIORIDAD_MEDIA,
    )
    categoria = models.CharField(
        max_length=32,
        choices=CATEGORIA_CHOICES,
        default=CATEGORIA_GENERAL,
    )
    fecha_programada = models.DateField(null=True, blank=True, db_index=True)
    hora_inicio = models.TimeField(null=True, blank=True)
    hora_fin = models.TimeField(null=True, blank=True)
    etiqueta_proyecto = models.CharField(max_length=120, blank=True)
    checklist = models.JSONField(default=list, blank=True)
    orden = models.PositiveIntegerField(default=0)
    completada_en = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["orden", "fecha_programada", "-creado_en"]

    def __str__(self):
        return f"{self.titulo} ({self.usuario.username})"





