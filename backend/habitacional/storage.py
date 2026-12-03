import os
import posixpath
import urllib.request
import uuid

from django.conf import settings
from django.core.files.base import ContentFile
from django.core.files.storage import Storage
from django.utils.deconstruct import deconstructible


def _asegurar_config_cloudinary():
    import cloudinary

    cloudinary_url = getattr(settings, "CLOUDINARY_URL", "") or os.getenv("CLOUDINARY_URL", "")
    if cloudinary_url:
        cloudinary.config(cloudinary_url=cloudinary_url, secure=True)
        return

    cloudinary.config(
        cloud_name=getattr(settings, "CLOUDINARY_CLOUD_NAME", "") or os.getenv("CLOUDINARY_CLOUD_NAME", ""),
        api_key=getattr(settings, "CLOUDINARY_API_KEY", "") or os.getenv("CLOUDINARY_API_KEY", ""),
        api_secret=getattr(settings, "CLOUDINARY_API_SECRET", "") or os.getenv("CLOUDINARY_API_SECRET", ""),
        secure=True,
    )


@deconstructible
class CloudinaryMediaStorage(Storage):
    """
    Backend de almacenamiento persistente en Cloudinary compatible con Django 5.2+ STORAGES.
    """

    def __init__(self, prefix="sigep"):
        self.prefix = prefix.strip("/")

    def _normalizar_ruta(self, name):
        limpio = str(name).replace("\\", "/").lstrip("/")
        if self.prefix and not limpio.startswith(f"{self.prefix}/"):
            return posixpath.join(self.prefix, limpio)
        return limpio

    def _public_id_y_tipo(self, name):
        ruta = self._normalizar_ruta(name)
        base, ext = posixpath.splitext(ruta)
        ext_lower = ext.lower()
        es_imagen = ext_lower in {".jpg", ".jpeg", ".png", ".webp", ".gif", ".bmp"}
        if es_imagen:
            return base, "image", ext_lower.lstrip(".") or "jpg"
        return ruta, "raw", ""

    def get_available_name(self, name, max_length=None):
        ruta = str(name).replace("\\", "/").lstrip("/")
        base, ext = posixpath.splitext(ruta)
        sufijo = uuid.uuid4().hex[:8]
        candidato = f"{base}_{sufijo}{ext}"
        if max_length and len(candidato) > max_length:
            recorte = max(1, max_length - len(ext) - len(sufijo) - 1)
            candidato = f"{base[:recorte]}_{sufijo}{ext}"
        return candidato

    def _save(self, name, content):
        import cloudinary.uploader

        _asegurar_config_cloudinary()
        public_id, resource_type, _ = self._public_id_y_tipo(name)
        if hasattr(content, "seek"):
            content.seek(0)

        cloudinary.uploader.upload(
            content,
            public_id=public_id,
            resource_type=resource_type,
            overwrite=True,
            unique_filename=False,
        )
        return self._normalizar_ruta(name)

    def url(self, name):
        import cloudinary.utils

        _asegurar_config_cloudinary()
        public_id, resource_type, fmt = self._public_id_y_tipo(name)
        kwargs = {"secure": True, "resource_type": resource_type}
        if fmt and resource_type == "image":
            kwargs["format"] = fmt
        url_generada, _ = cloudinary.utils.cloudinary_url(public_id, **kwargs)
        return url_generada

    def _open(self, name, mode="rb"):
        target_url = self.url(name)
        with urllib.request.urlopen(target_url, timeout=20) as resp:
            data = resp.read()
        return ContentFile(data, name=posixpath.basename(name))

    def delete(self, name):
        import cloudinary.uploader

        _asegurar_config_cloudinary()
        public_id, resource_type, _ = self._public_id_y_tipo(name)
        cloudinary.uploader.destroy(public_id, resource_type=resource_type, invalidate=True)

    def exists(self, name):
        # La unicidad se garantiza en get_available_name con sufijo aleatorio.
        return False

    def size(self, name):
        with self._open(name, "rb") as f:
            return len(f.read())
