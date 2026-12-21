import base64
import json
import logging
import mimetypes
import os
import threading
import urllib.error
import urllib.request
from django.conf import settings
from django.core.mail import EmailMultiAlternatives
from django.utils import timezone

logger = logging.getLogger(__name__)


def _get_reply_to_email() -> str:
    return (
        getattr(settings, "EP_POSTVENTA_RESPALDO_EMAIL", "")
        or os.getenv("EP_POSTVENTA_RESPALDO_EMAIL", "")
        or "postventasplansocial@gmail.com"
    ).strip()


def _enviar_via_resend_api(
    remitente, destinatarios, asunto, cuerpo_texto, cuerpo_html, adjuntos=None, cc=None, reply_to=None
):
    """
    Envía correo transaccional usando la API HTTPS de Resend (puerto 443),
    compatible con Render Free donde los puertos SMTP salientes están bloqueados.
    """
    api_key = (getattr(settings, "RESEND_API_KEY", "") or os.getenv("RESEND_API_KEY", "")).strip()
    if not api_key:
        return False

    payload = {
        "from": remitente,
        "to": destinatarios,
        "subject": asunto,
        "text": cuerpo_texto,
        "html": cuerpo_html,
    }
    if cc:
        payload["cc"] = cc
    if reply_to:
        payload["reply_to"] = reply_to if isinstance(reply_to, list) else [reply_to]
    if adjuntos:
        payload["attachments"] = [
            {
                "filename": nombre,
                "content": base64.b64encode(contenido).decode("ascii"),
            }
            for nombre, contenido, _mime in adjuntos
        ]

    data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        "https://api.resend.com/emails",
        data=data,
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
            "User-Agent": "SIGEP-Postventa/1.0",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=25) as resp:
            if resp.status >= 400:
                raise RuntimeError(f"Resend respondió HTTP {resp.status}")
        return True
    except urllib.error.HTTPError as err:
        detalle = err.read().decode("utf-8", errors="ignore")
        raise RuntimeError(f"Resend HTTP {err.code}: {detalle}") from err


def despachar_comprobante_beneficiario_async(ticket_id):
    """
    Despacha en un hilo secundario asíncrono:
    1) El respaldo inmediato al correo oficial de Postventa de la EP.
    2) El comprobante de recepción al beneficiario (si indicó correo).
    El envío oficial a la constructora queda sujeto al visto bueno manual del profesional.
    """
    thread = threading.Thread(
        target=_enviar_comprobante_worker,
        args=(ticket_id,),
        daemon=True,
    )
    thread.start()


def despachar_correo_postventa_async(ticket_id):
    """
    Alias de compatibilidad para despacho completo asíncrono.
    """
    thread = threading.Thread(
        target=_enviar_notificaciones_worker,
        args=(ticket_id,),
        daemon=True,
    )
    thread.start()


def _enviar_comprobante_worker(ticket_id):
    from django.db import connection
    connection.close()

    from habitacional.models import TicketPostventa

    try:
        ticket = TicketPostventa.objects.prefetch_related("items").get(id=ticket_id)
    except TicketPostventa.DoesNotExist:
        return
    except Exception as e:
        logger.exception(f"[POSTVENTA MAILER] Error recuperando ticket {ticket_id}: {e}")
        return

    try:
        _enviar_respaldo_ep(ticket)
    except Exception as e:
        logger.exception(
            f"[POSTVENTA MAILER] Error enviando respaldo EP para ticket {ticket.codigo}: {e}"
        )

    if ticket.email and ticket.email.strip():
        try:
            _enviar_comprobante_beneficiario(ticket)
        except Exception as e:
            logger.exception(
                f"[POSTVENTA MAILER] Error enviando comprobante a beneficiario {ticket.email}: {e}"
            )


def _enviar_respaldo_ep(ticket):
    correo_ep = (getattr(settings, "EP_POSTVENTA_RESPALDO_EMAIL", "") or "").strip()
    if not correo_ep:
        return None
    return _enviar_correo_constructora(
        ticket,
        destinatario=correo_ep,
        es_respaldo_ep=True,
    )


def _enviar_notificaciones_worker(ticket_id):
    """
    Función trabajadora que construye y envía el correo oficial a la constructora
    y el comprobante de respaldo al beneficiario (si indicó correo).
    """
    from django.db import connection
    connection.close()

    from habitacional.models import TicketPostventa

    try:
        ticket = (
            TicketPostventa.objects.prefetch_related("items").get(id=ticket_id)
        )
    except TicketPostventa.DoesNotExist:
        logger.warning(
            f"[POSTVENTA MAILER] Ticket con ID {ticket_id} no existe en la base de datos."
        )
        return
    except Exception as e:
        logger.exception(
            f"[POSTVENTA MAILER] Error recuperando ticket {ticket_id}: {e}"
        )
        return

    # 1. Enviar correo formal a la Constructora
    try:
        _enviar_correo_constructora(ticket)
    except Exception as e:
        logger.exception(
            f"[POSTVENTA MAILER] Error enviando correo a constructora para ticket {ticket.codigo}: {e}"
        )

    # 2. Si el beneficiario tiene correo, enviarle comprobante automático
    if ticket.email and ticket.email.strip():
        try:
            _enviar_comprobante_beneficiario(ticket)
        except Exception as e:
            logger.exception(
                f"[POSTVENTA MAILER] Error enviando comprobante a beneficiario {ticket.email}: {e}"
            )


def _normalizar_destinatarios(destinatario) -> list[str]:
    """Acepta string (separado por comas/punto y coma) o lista de correos y devuelve lista única limpia."""
    raw_items = []
    if isinstance(destinatario, (list, tuple, set)):
        for item in destinatario:
            if item:
                raw_items.extend(str(item).replace(";", ",").split(","))
    elif destinatario:
        raw_items.extend(str(destinatario).replace(";", ",").split(","))

    limpios = []
    vistos = set()
    for item in raw_items:
        email = item.strip()
        if email and "@" in email:
            key = email.lower()
            if key not in vistos:
                vistos.add(key)
                limpios.append(email)
    return limpios


def _enviar_correo_constructora(
    ticket,
    destinatario=None,
    cc=None,
    comentario_ep="",
    profesional="",
    es_respaldo_ep=False,
    adjuntos_extra=None,
):
    destinatarios = _normalizar_destinatarios(destinatario)
    if not destinatarios:
        default_email = (getattr(settings, "CONSTRUCTORA_EMAIL_DEFAULT", "lucas.villar997@gmail.com") or "").strip()
        destinatarios = _normalizar_destinatarios(default_email)
    if not destinatarios:
        raise ValueError("No hay correo de constructora configurado.")

    to_set = {d.lower() for d in destinatarios}
    cc_list = [e for e in _normalizar_destinatarios(cc) if e.lower() not in to_set]
    destinatario_str = ", ".join(destinatarios)
    if cc_list:
        destinatario_str = f"{destinatario_str} (CC: {', '.join(cc_list)})"
    destinatario_str = destinatario_str[:500]

    es_urgente = ticket.urgencia == "urgente"
    prefijo_urgencia = "[URGENTE] " if es_urgente else ""
    prefijo_respaldo = "[RESPALDO EP] " if es_respaldo_ep else ""
    asunto = (
        f"{prefijo_respaldo}{prefijo_urgencia}Postventa {ticket.codigo} · "
        f"{ticket.nombre} · {ticket.recinto or 'Vivienda'}"
    )

    # Limpieza de teléfono para enlace directo WhatsApp
    tel_limpio = "".join(c for c in (ticket.telefono or "") if c.isdigit())
    if tel_limpio and not tel_limpio.startswith("56"):
        tel_limpio = "56" + tel_limpio
    whatsapp_url = f"https://wa.me/{tel_limpio}" if tel_limpio else None

    items = list(ticket.items.all())
    total_recintos = len(items) if items else 1

    # Construcción de texto plano alternativo
    lineas_texto = [
        "============================================================",
        f"{'RESPALDO DE INGRESO POSTVENTA' if es_respaldo_ep else 'NOTIFICACIÓN DE POSTVENTA'} · {ticket.codigo}",
        "============================================================",
        f"Fecha y Hora: {timezone.localtime(ticket.creado_en).strftime('%d/%m/%Y %H:%M')}",
        f"Urgencia: {'PRIORITARIA / URGENTE' if es_urgente else 'Normal'}",
        "",
        "ANTECEDENTES DEL BENEFICIARIO:",
        f"• Nombre: {ticket.nombre}",
        f"• RUT: {ticket.rut}",
        f"• Teléfono: {ticket.telefono or 'No informado'}",
        f"• Correo: {ticket.email or 'No informado'}",
        f"• Comité / Proyecto: {ticket.comite_nombre or 'Sin especificar'}",
        f"• Dirección Vivienda: {ticket.vivienda_direccion or 'Sin especificar'}",
        "",
        f"RECINTOS AFECTADOS ({total_recintos}):",
    ]

    if items:
        for idx, it in enumerate(items, 1):
            lineas_texto.append(f"\n[{idx}] RECINTO: {it.recinto}")
            lineas_texto.append(f"    Observaciones: {it.observaciones}")
            if it.foto:
                lineas_texto.append(f"    Foto: Adjuntada en este correo")
    else:
        lineas_texto.append(f"• Recinto: {ticket.recinto or 'General'}")
        lineas_texto.append(f"• Falla reportada: {ticket.descripcion}")

    comentario_limpio = (comentario_ep or "").strip()
    if comentario_limpio:
        lineas_texto.extend(
            [
                "",
                f"OBSERVACIÓN: {comentario_limpio}",
            ]
        )

    lineas_texto.extend(
        [
            "",
            "------------------------------------------------------------",
            "Favor coordinar inspección técnica o reparación con la familia.",
            "Notificación automática generada por SIGEP · Plan Social",
            "============================================================",
        ]
    )
    cuerpo_texto = "\n".join(lineas_texto)

    # Construcción HTML sobrio y profesional estilo Linear/Apple
    filas_recintos_html = ""
    if items:
        for idx, it in enumerate(items, 1):
            filas_recintos_html += f"""
            <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 14px; margin-bottom: 12px;">
                <div style="font-weight: 700; color: #0f172a; font-size: 13px; margin-bottom: 6px;">
                    <span style="display: inline-block; background-color: #0f172a; color: #ffffff; border-radius: 50%; width: 20px; height: 20px; text-align: center; line-height: 20px; font-size: 11px; margin-right: 6px;">{idx}</span>
                    {it.recinto}
                </div>
                <div style="color: #334155; font-size: 13px; line-height: 1.5; margin-bottom: 8px;">
                    {it.observaciones or 'Sin observaciones adicionales.'}
                </div>
                {'<div style="font-size: 11px; color: #0284c7; font-weight: 600;">Fotografía de este recinto adjunta en este correo</div>' if it.foto else '<div style="font-size: 11px; color: #94a3b8;">Sin fotografía adjunta</div>'}
            </div>
            """
    else:
        filas_recintos_html = f"""
        <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 14px;">
            <div style="font-weight: 700; color: #0f172a; font-size: 13px; margin-bottom: 6px;">{ticket.recinto or 'General'}</div>
            <div style="color: #334155; font-size: 13px; line-height: 1.5;">{ticket.descripcion}</div>
        </div>
        """

    badge_urgencia = (
        """<span style="color: #991b1b; font-size: 11px; font-weight: 700; text-transform: uppercase;">Urgencia prioritaria</span>"""
        if es_urgente
        else """<span style="color: #475569; font-size: 11px; font-weight: 600;">Normal</span>"""
    )

    cuerpo_html = f"""
    <!DOCTYPE html>
    <html lang="es">
    <head>
      <meta charset="UTF-8">
      <title>Notificación de Postventa {ticket.codigo}</title>
    </head>
    <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f1f5f9; margin: 0; padding: 24px; color: #0f172a;">
      <div style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; overflow: hidden; box-shadow: 0 1px 3px rgba(0,0,0,0.05);">
        
        <!-- Cabecera -->
        <div style="background-color: #f8fafc; border-bottom: 1px solid #e2e8f0; padding: 20px 24px;">
          <h1 style="margin: 0; font-size: 18px; font-weight: 700; color: #0f172a; line-height: 1.3;">
            {"Respaldo de Ingreso Postventa" if es_respaldo_ep else "Notificación de Postventa"} · {ticket.codigo}
          </h1>
        </div>

        <div style="padding: 24px;">
          <!-- Estado y Urgencia -->
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 20px; border-bottom: 1px solid #f1f5f9; pb-3;">
            <div>
              <span style="font-size: 12px; color: #64748b;">Ingresado el:</span>
              <strong style="font-size: 12px; color: #0f172a;">{timezone.localtime(ticket.creado_en).strftime('%d/%m/%Y a las %H:%M hrs')}</strong>
            </div>
            <div>
              {badge_urgencia}
            </div>
          </div>

          <!-- Cuadro de Datos del Beneficiario -->
          <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 16px; margin-bottom: 24px;">
            <div style="font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: #64748b; margin-bottom: 10px;">
              Antecedentes del Beneficiario y Vivienda
            </div>
            <table style="width: 100%; border-collapse: collapse; font-size: 13px;">
              <tr>
                <td style="padding: 4px 0; color: #64748b; width: 130px;">Beneficiario:</td>
                <td style="padding: 4px 0; font-weight: 600; color: #0f172a;">{ticket.nombre}</td>
              </tr>
              <tr>
                <td style="padding: 4px 0; color: #64748b;">RUT:</td>
                <td style="padding: 4px 0; font-family: monospace; font-weight: 600; color: #0f172a;">{ticket.rut}</td>
              </tr>
              <tr>
                <td style="padding: 4px 0; color: #64748b;">Teléfono:</td>
                <td style="padding: 4px 0;">
                  <a href="tel:{ticket.telefono}" style="color: #0284c7; text-decoration: none; font-weight: 600;">{ticket.telefono or 'No informado'}</a>
                  {f' · <a href="{whatsapp_url}" target="_blank" style="color: #16a34a; text-decoration: none; font-weight: 600;">Abrir WhatsApp</a>' if whatsapp_url else ''}
                </td>
              </tr>
              {f'<tr><td style="padding: 4px 0; color: #64748b;">Correo:</td><td style="padding: 4px 0;"><a href="mailto:{ticket.email}" style="color: #0284c7; text-decoration: none;">{ticket.email}</a></td></tr>' if ticket.email else ''}
              <tr>
                <td style="padding: 4px 0; color: #64748b;">Comité:</td>
                <td style="padding: 4px 0; color: #0f172a;">{ticket.comite_nombre or 'Sin especificar'}</td>
              </tr>
              <tr>
                <td style="padding: 4px 0; color: #64748b;">Dirección:</td>
                <td style="padding: 4px 0; font-weight: 600; color: #0f172a;">{ticket.vivienda_direccion or 'Sin especificar'}</td>
              </tr>
            </table>
          </div>

          <!-- Recintos Afectados -->
          <div style="margin-bottom: 24px;">
            <div style="font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: #0f172a; margin-bottom: 12px;">
              Recintos Afectados y Falla Reportada ({total_recintos})
            </div>
            {filas_recintos_html}
          </div>

          <!-- Observación opcional -->
          {f'''<div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px 14px; font-size: 12px; color: #334155; margin-bottom: 16px;">
            <strong>Observación:</strong> {comentario_limpio}
          </div>''' if comentario_limpio else ''}

          <!-- Aviso de Archivos Adjuntos / Contexto -->
          <div style="background-color: #ecfeff; border: 1px solid #cffafe; border-radius: 8px; padding: 12px 14px; font-size: 12px; color: #0e7490; margin-bottom: 24px;">
            {f'<strong>Respaldo Entidad Patrocinante:</strong> Este requerimiento ingresó a SIGEP y queda pendiente de revisión, visto bueno y despacho manual a constructora.' if es_respaldo_ep else '<strong>Nota para la Constructora:</strong> Las fotografías del daño registradas por la familia se encuentran adjuntas directamente a este correo para coordinar los materiales e inspección técnica en terreno.'}
          </div>

          <!-- Pie -->
          <div style="border-top: 1px solid #e2e8f0; padding-top: 16px; font-size: 11px; color: #94a3b8; text-align: center; line-height: 1.5;">
            <img src="https://sigep.lat/plan-social-logo.png" alt="Plan Social · Gestión Habitacional" width="108" style="display: block; margin: 0 auto 10px auto; width: 108px; height: auto; border-radius: 10px;" />
            Notificación automática generada por SIGEP<br>
            Plan Social
          </div>
        </div>
      </div>
    </body>
    </html>
    """

    remitente = getattr(
        settings,
        "DEFAULT_FROM_EMAIL",
        "SIGEP Postventa <postventa@sigep.lat>",
    )

    adjuntos = []
    # Recolectar fotografías usando la API del storage (compatible con local, Cloudinary y S3/R2)
    if items:
        for idx, it in enumerate(items, 1):
            if it.foto:
                nombre_seguro = f"Foto_{idx}_{it.recinto.replace(' ', '_').replace('/', '_')}.jpg"
                adj = _leer_foto_adjunto(it.foto, nombre_seguro, f"item {it.id}")
                if adj:
                    adjuntos.append(adj)
    elif ticket.foto:
        adj = _leer_foto_adjunto(ticket.foto, "Foto_Dano.jpg", "ticket principal")
        if adj:
            adjuntos.append(adj)

    if adjuntos_extra:
        for item_adj in adjuntos_extra:
            if item_adj and len(item_adj) == 3:
                adjuntos.append(item_adj)

    reply_to_email = _get_reply_to_email()
    enviado_resend = _enviar_via_resend_api(
        remitente=remitente,
        destinatarios=destinatarios,
        asunto=asunto,
        cuerpo_texto=cuerpo_texto,
        cuerpo_html=cuerpo_html,
        adjuntos=adjuntos,
        cc=cc_list,
        reply_to=reply_to_email,
    )
    if not enviado_resend:
        email = EmailMultiAlternatives(
            subject=asunto,
            body=cuerpo_texto,
            from_email=remitente,
            to=destinatarios,
            cc=cc_list,
            reply_to=[reply_to_email] if reply_to_email else None,
        )
        email.attach_alternative(cuerpo_html, "text/html")
        for nombre_adj, contenido_adj, mime_adj in adjuntos:
            email.attach(nombre_adj, contenido_adj, mime_adj)
        email.send(fail_silently=False)

    logger.info(
        f"[POSTVENTA MAILER] Correo para constructora enviado con éxito a {destinatario_str} para ticket {ticket.codigo}"
    )
    return destinatario_str


def enviar_ticket_a_constructora(
    ticket, destinatario=None, cc=None, comentario_ep="", profesional="", adjuntos_extra=None
):
    """
    Envía el ticket validado por el equipo técnico hacia la constructora
    y registra la trazabilidad de despacho en el modelo TicketPostventa.
    """
    from habitacional.models import TicketPostventa

    correo_final = _enviar_correo_constructora(
        ticket,
        destinatario=destinatario,
        cc=cc,
        comentario_ep=comentario_ep,
        profesional=profesional,
        adjuntos_extra=adjuntos_extra,
    )
    ticket.despachado_constructora = True
    ticket.fecha_despacho_constructora = timezone.now()
    if profesional:
        ticket.despachado_por = profesional
    ticket.correo_constructora_destino = correo_final
    if ticket.estado == TicketPostventa.ESTADO_RECIBIDA:
        ticket.estado = TicketPostventa.ESTADO_EN_GESTION
    ticket.save(
        update_fields=[
            "despachado_constructora",
            "fecha_despacho_constructora",
            "despachado_por",
            "correo_constructora_destino",
            "estado",
            "actualizado_en",
        ]
    )
    return correo_final


def _leer_foto_adjunto(field_file, nombre_adjunto, etiqueta):
    """
    Lee los bytes de un FieldFile usando storage.open('rb') para funcionar
    tanto en disco local como en almacenamiento remoto (Cloudinary / S3 / R2).
    """
    try:
        with field_file.open("rb") as f:
            contenido = f.read()
        tamano_mb = len(contenido) / (1024 * 1024)
        if tamano_mb <= 15 and contenido:
            mime_type, _ = mimetypes.guess_type(getattr(field_file, "name", "") or nombre_adjunto)
            mime_type = mime_type or "image/jpeg"
            return (nombre_adjunto, contenido, mime_type)
    except Exception as adj_err:
        logger.warning(
            f"[POSTVENTA MAILER] No fue posible adjuntar foto de {etiqueta}: {adj_err}"
        )
    return None


def _adjuntar_foto_correo(email, field_file, nombre_adjunto, etiqueta):
    """
    Helper de compatibilidad para adjuntar directamente a EmailMultiAlternatives.
    """
    adj = _leer_foto_adjunto(field_file, nombre_adjunto, etiqueta)
    if adj:
        email.attach(*adj)


def _enviar_comprobante_beneficiario(ticket):
    """
    Envía un comprobante oficial de recepción a la familia para su tranquilidad.
    """
    if not ticket.email:
        return

    asunto = f"Comprobante de Recepción · Solicitud Postventa {ticket.codigo}"

    cuerpo_texto = f"""
Estimado(a) {ticket.nombre},

Le informamos que su solicitud de postventa ha sido registrada exitosamente en nuestra plataforma oficial.
Código de Solicitud: {ticket.codigo}
RUT: {ticket.rut}
Fecha de Ingreso: {timezone.localtime(ticket.creado_en).strftime('%d/%m/%Y %H:%M')}

Los antecedentes y fotografías han sido derivados a la empresa constructora para coordinar la evaluación técnica.

Recuerde que no necesita recordar códigos complejos: puede consultar el avance, visitas y dictamen técnico en cualquier momento ingresando únicamente su RUT en el portal de postventa.

Atentamente,
Entidad Patrocinante Habitacional
    """.strip()

    cuerpo_html = f"""
    <!DOCTYPE html>
    <html lang="es">
    <head><meta charset="UTF-8"></head>
    <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background-color: #f8fafc; padding: 20px; color: #0f172a;">
      <div style="max-width: 550px; margin: 0 auto; background: #ffffff; border-radius: 10px; border: 1px solid #e2e8f0; padding: 24px;">
        <h2 style="font-size: 16px; color: #0f172a; margin-top: 0;">Solicitud de Postventa Registrada</h2>
        <p style="font-size: 13px; color: #334155; line-height: 1.5;">
          Estimado(a) <strong>{ticket.nombre}</strong>, confirmamos que su solicitud ha sido ingresada conforme al sistema de postventa habitacional.
        </p>
        <div style="background-color: #f1f5f9; border-radius: 8px; padding: 14px; margin: 16px 0; font-size: 13px;">
          <p style="margin: 0 0 6px 0;"><strong>Código de Registro:</strong> <span style="font-family: monospace;">{ticket.codigo}</span></p>
          <p style="margin: 0 0 6px 0;"><strong>RUT:</strong> <span style="font-family: monospace;">{ticket.rut}</span></p>
          <p style="margin: 0;"><strong>Estado Inicial:</strong> Recibida (derivada a constructora)</p>
        </div>
        <p style="font-size: 13px; color: #334155; line-height: 1.5;">
          El requerimiento técnico y las fotografías fueron enviados a la constructora responsable para programar la atención en terreno.
        </p>
        <p style="font-size: 12px; color: #64748b; line-height: 1.5;">
          <em>Puede consultar el avance de su solicitud en cualquier momento ingresando su RUT en la pestaña <strong>"Consultar por RUT"</strong> de la plataforma.</em>
        </p>
        <div style="border-top: 1px solid #e2e8f0; margin-top: 20px; padding-top: 14px; font-size: 11px; color: #94a3b8; text-align: center;">
          <img src="https://sigep.lat/plan-social-logo.png" alt="Plan Social · Gestión Habitacional" width="100" style="display: block; margin: 0 auto 8px auto; width: 100px; height: auto; border-radius: 10px;" />
          Plan Social · Entidad Patrocinante Habitacional
        </div>
      </div>
    </body>
    </html>
    """

    remitente = getattr(
        settings,
        "DEFAULT_FROM_EMAIL",
        "SIGEP Postventa <postventa@sigep.lat>",
    )
    reply_to_email = _get_reply_to_email()
    enviado_resend = _enviar_via_resend_api(
        remitente=remitente,
        destinatarios=[ticket.email.strip()],
        asunto=asunto,
        cuerpo_texto=cuerpo_texto,
        cuerpo_html=cuerpo_html,
        reply_to=reply_to_email,
    )
    if not enviado_resend:
        email = EmailMultiAlternatives(
            subject=asunto,
            body=cuerpo_texto,
            from_email=remitente,
            to=[ticket.email.strip()],
            reply_to=[reply_to_email] if reply_to_email else None,
        )
        email.attach_alternative(cuerpo_html, "text/html")
        email.send(fail_silently=False)
    logger.info(
        f"[POSTVENTA MAILER] Comprobante enviado a beneficiario {ticket.email} para ticket {ticket.codigo}"
    )
