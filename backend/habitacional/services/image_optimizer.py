import io
import logging
from pathlib import Path

from django.core.files.base import ContentFile
from PIL import Image, ImageOps

logger = logging.getLogger(__name__)


def optimizar_imagen_postventa(archivo, max_side=1400, quality=80):
    """
    Redimensiona y comprime una fotografía de postventa a JPEG optimizado,
    corrigiendo la orientación EXIF de teléfonos móviles.
    """
    if not archivo:
        return None

    try:
        if hasattr(archivo, "seek"):
            archivo.seek(0)

        with Image.open(archivo) as img:
            img = ImageOps.exif_transpose(img)

            if max(img.size) > max_side:
                img.thumbnail((max_side, max_side), Image.Resampling.LANCZOS)

            if img.mode in ("RGBA", "LA") or (img.mode == "P" and "transparency" in img.info):
                rgba = img.convert("RGBA")
                fondo = Image.new("RGB", rgba.size, (255, 255, 255))
                fondo.paste(rgba, mask=rgba.split()[3])
                img_rgb = fondo
            elif img.mode != "RGB":
                img_rgb = img.convert("RGB")
            else:
                img_rgb = img

            buffer = io.BytesIO()
            img_rgb.save(
                buffer,
                format="JPEG",
                quality=quality,
                optimize=True,
                progressive=True,
            )

        nombre_original = getattr(archivo, "name", "foto.jpg") or "foto.jpg"
        nuevo_nombre = f"{Path(nombre_original).stem}.jpg"
        return ContentFile(buffer.getvalue(), name=nuevo_nombre)
    except Exception as exc:
        logger.warning("No se pudo optimizar la imagen %s: %s", getattr(archivo, "name", ""), exc)
        if hasattr(archivo, "seek"):
            try:
                archivo.seek(0)
            except Exception:
                pass
        return archivo
