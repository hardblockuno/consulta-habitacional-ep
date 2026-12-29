import os
from pathlib import Path

import dj_database_url
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
ENV_FILE = Path(os.getenv("CONSULTA_ENV_FILE", BASE_DIR / ".env"))
load_dotenv(ENV_FILE)

# En la version instalable, el codigo queda protegido bajo Program Files y
# los datos operativos se mantienen en el perfil de la persona usuaria.
APP_DATA_DIR = Path(os.getenv("CONSULTA_APP_DATA", BASE_DIR)).expanduser()
APP_DATA_DIR.mkdir(parents=True, exist_ok=True)

SECRET_KEY = os.getenv("SECRET_KEY", "dev-consulta-habitacional-ep")
DEBUG = os.getenv("DEBUG", "1") == "1"

ALLOWED_HOSTS = [
    host.strip()
    for host in os.getenv("ALLOWED_HOSTS", "localhost,127.0.0.1").split(",")
    if host.strip()
]
RENDER_EXTERNAL_HOSTNAME = os.getenv("RENDER_EXTERNAL_HOSTNAME")
if RENDER_EXTERNAL_HOSTNAME:
    ALLOWED_HOSTS.append(RENDER_EXTERNAL_HOSTNAME)

KOYEB_PUBLIC_DOMAIN = os.getenv("KOYEB_PUBLIC_DOMAIN")
if KOYEB_PUBLIC_DOMAIN:
    ALLOWED_HOSTS.append(KOYEB_PUBLIC_DOMAIN)
if ".koyeb.app" not in ALLOWED_HOSTS:
    ALLOWED_HOSTS.append(".koyeb.app")
if ".hf.space" not in ALLOWED_HOSTS:
    ALLOWED_HOSTS.append(".hf.space")
if ".trycloudflare.com" not in ALLOWED_HOSTS:
    ALLOWED_HOSTS.append(".trycloudflare.com")
SPACE_HOST = os.getenv("SPACE_HOST")
if SPACE_HOST and SPACE_HOST not in ALLOWED_HOSTS:
    ALLOWED_HOSTS.append(SPACE_HOST)

CSRF_DEFAULT_ORIGINS = [
    "https://hardblockuno.github.io",
    "https://consulta-habitacional-web.onrender.com",
    "https://*.onrender.com",
    "https://*.koyeb.app",
    "https://*.hf.space",
    "https://*.trycloudflare.com",
]
CSRF_TRUSTED_ORIGINS = [
    origin.strip()
    for origin in os.getenv("CSRF_TRUSTED_ORIGINS", "").split(",")
    if origin.strip()
]
for origin in CSRF_DEFAULT_ORIGINS:
    if origin not in CSRF_TRUSTED_ORIGINS:
        CSRF_TRUSTED_ORIGINS.append(origin)

if RENDER_EXTERNAL_HOSTNAME:
    origin = f"https://{RENDER_EXTERNAL_HOSTNAME}"
    if origin not in CSRF_TRUSTED_ORIGINS:
        CSRF_TRUSTED_ORIGINS.append(origin)

if KOYEB_PUBLIC_DOMAIN:
    origin = f"https://{KOYEB_PUBLIC_DOMAIN}"
    if origin not in CSRF_TRUSTED_ORIGINS:
        CSRF_TRUSTED_ORIGINS.append(origin)

if SPACE_HOST:
    origin = f"https://{SPACE_HOST}"
    if origin not in CSRF_TRUSTED_ORIGINS:
        CSRF_TRUSTED_ORIGINS.append(origin)

if DEBUG:
    for dev_origin in (
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:5174",
        "http://127.0.0.1:5174",
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ):
        if dev_origin not in CSRF_TRUSTED_ORIGINS:
            CSRF_TRUSTED_ORIGINS.append(dev_origin)

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "corsheaders",
    "rest_framework",
    "rest_framework.authtoken",
    "habitacional",
]

MIDDLEWARE = [
    "corsheaders.middleware.CorsMiddleware",
    "django.middleware.security.SecurityMiddleware",
    "whitenoise.middleware.WhiteNoiseMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

WSGI_APPLICATION = "config.wsgi.application"

DATABASE_URL = os.getenv("DATABASE_URL")
if DATABASE_URL:
    DATABASES = {
        "default": dj_database_url.config(
            default=DATABASE_URL,
            conn_max_age=int(os.getenv("DATABASE_CONN_MAX_AGE", "600")),
            conn_health_checks=True,
        )
    }
elif os.getenv("USE_POSTGRES", "0") == "1":
    DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.postgresql",
            "NAME": os.getenv("POSTGRES_DB", "consulta_habitacional"),
            "USER": os.getenv("POSTGRES_USER", "consulta_user"),
            "PASSWORD": os.getenv("POSTGRES_PASSWORD", "consulta_password"),
            "HOST": os.getenv("POSTGRES_HOST", "localhost"),
            "PORT": os.getenv("POSTGRES_PORT", "5432"),
        }
    }
else:
    DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.sqlite3",
            "NAME": APP_DATA_DIR / "consulta_habitacional.sqlite3",
        }
    }

AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator"},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

LANGUAGE_CODE = "es-cl"
TIME_ZONE = "America/Santiago"
USE_I18N = True
USE_TZ = True

STATIC_URL = "static/"
STATIC_ROOT = BASE_DIR / "staticfiles"

# Almacenamiento persistente externo para archivos multimedia (S3/R2 o Cloudinary)
AWS_STORAGE_BUCKET_NAME = os.getenv("AWS_STORAGE_BUCKET_NAME", "").strip()
CLOUDINARY_URL = os.getenv("CLOUDINARY_URL", "").strip()
CLOUDINARY_CLOUD_NAME = os.getenv("CLOUDINARY_CLOUD_NAME", "").strip()
CLOUDINARY_API_KEY = os.getenv("CLOUDINARY_API_KEY", "").strip()
CLOUDINARY_API_SECRET = os.getenv("CLOUDINARY_API_SECRET", "").strip()

if AWS_STORAGE_BUCKET_NAME:
    AWS_ACCESS_KEY_ID = os.getenv("AWS_ACCESS_KEY_ID", "").strip()
    AWS_SECRET_ACCESS_KEY = os.getenv("AWS_SECRET_ACCESS_KEY", "").strip()
    AWS_S3_ENDPOINT_URL = os.getenv("AWS_S3_ENDPOINT_URL", "").strip() or None
    AWS_S3_REGION_NAME = os.getenv("AWS_S3_REGION_NAME", "auto").strip()
    AWS_S3_CUSTOM_DOMAIN = os.getenv("AWS_S3_CUSTOM_DOMAIN", "").strip() or None
    AWS_QUERYSTRING_AUTH = os.getenv("AWS_QUERYSTRING_AUTH", "0") == "1"
    AWS_S3_FILE_OVERWRITE = False
    DEFAULT_FILE_STORAGE_BACKEND = "storages.backends.s3.S3Storage"
elif CLOUDINARY_URL or (CLOUDINARY_CLOUD_NAME and CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET):
    DEFAULT_FILE_STORAGE_BACKEND = "habitacional.storage.CloudinaryMediaStorage"
else:
    DEFAULT_FILE_STORAGE_BACKEND = "django.core.files.storage.FileSystemStorage"

STORAGES = {
    "default": {
        "BACKEND": DEFAULT_FILE_STORAGE_BACKEND,
    },
    "staticfiles": {
        "BACKEND": "whitenoise.storage.CompressedStaticFilesStorage",
    },
}

MEDIA_URL = "/media/"
MEDIA_ROOT = APP_DATA_DIR / "media"

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

CORS_ALLOWED_ORIGINS = [
    origin.strip()
    for origin in os.getenv(
        "CORS_ALLOWED_ORIGINS",
        "http://localhost:5173,http://127.0.0.1:5173,https://hardblockuno.github.io,https://consulta-habitacional-web.onrender.com,https://sigep.lat,https://www.sigep.lat,null",
    ).split(",")
    if origin.strip()
]
CORS_ALLOWED_ORIGIN_REGEXES = [
    r"^https:\/\/.*\.onrender\.com$",
]
# Permisivo en desarrollo local para admitir cualquier puerto (5173, 5174, etc.) o IP de red
CORS_ALLOW_ALL_ORIGINS = DEBUG or (os.getenv("CORS_ALLOW_ALL_ORIGINS", "0") == "1")

# Limites de subida para prevenir el cierre abrupto de la conexion TCP en subidas de planillas medianas/grandes (50 MB)
DATA_UPLOAD_MAX_MEMORY_SIZE = int(
    os.getenv("DATA_UPLOAD_MAX_MEMORY_SIZE", str(50 * 1024 * 1024))
)
FILE_UPLOAD_MAX_MEMORY_SIZE = int(
    os.getenv("FILE_UPLOAD_MAX_MEMORY_SIZE", str(50 * 1024 * 1024))
)

REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": [
        "rest_framework.authentication.TokenAuthentication",
        "rest_framework.authentication.SessionAuthentication",
    ],
    "DEFAULT_PAGINATION_CLASS": "rest_framework.pagination.PageNumberPagination",
    "PAGE_SIZE": int(os.getenv("API_PAGE_SIZE", "25")),
    "DEFAULT_RENDERER_CLASSES": ["rest_framework.renderers.JSONRenderer"],
    "DEFAULT_PARSER_CLASSES": ["rest_framework.parsers.JSONParser"],
}

AHORRO_MINIMO_UF = os.getenv("AHORRO_MINIMO_UF", "10")
RUKAN_AI_PROVIDER = os.getenv("RUKAN_AI_PROVIDER", "tesseract").strip().lower()
RUKAN_TESSERACT_CMD = os.getenv("RUKAN_TESSERACT_CMD", "")
RUKAN_TESSERACT_LANG = os.getenv("RUKAN_TESSERACT_LANG", "eng")
RUKAN_OCR_IMAGE_MAX_SIDE = int(os.getenv("RUKAN_OCR_IMAGE_MAX_SIDE", "3000"))
RUKAN_OLLAMA_URL = os.getenv("RUKAN_OLLAMA_URL", "http://127.0.0.1:11434")
RUKAN_OLLAMA_MODEL = os.getenv("RUKAN_OLLAMA_MODEL", "qwen2.5vl:3b")
RUKAN_OLLAMA_TIMEOUT_SECONDS = int(os.getenv("RUKAN_OLLAMA_TIMEOUT_SECONDS", "180"))
RUKAN_OLLAMA_CONTEXT_WINDOW = int(os.getenv("RUKAN_OLLAMA_CONTEXT_WINDOW", "8192"))
RUKAN_OLLAMA_IMAGE_MAX_SIDE = int(os.getenv("RUKAN_OLLAMA_IMAGE_MAX_SIDE", "1800"))
RUKAN_OLLAMA_MAX_OUTPUT_TOKENS = int(os.getenv("RUKAN_OLLAMA_MAX_OUTPUT_TOKENS", "700"))
OPENAI_API_KEY = os.getenv("OPENAI_API_KEY", "")
OPENAI_MODEL = os.getenv("OPENAI_MODEL", "gpt-5-mini")
OPENAI_RESPONSES_URL = os.getenv("OPENAI_RESPONSES_URL", "https://api.openai.com/v1/responses")
OPENAI_TIMEOUT_SECONDS = int(os.getenv("OPENAI_TIMEOUT_SECONDS", "90"))
RUKAN_AI_MAX_BYTES = int(os.getenv("RUKAN_AI_MAX_BYTES", str(12 * 1024 * 1024)))

# ==============================================================================
# CONFIGURACIÓN DE CORREO ELECTRÓNICO Y NOTIFICACIONES
# ==============================================================================
EMAIL_BACKEND = os.getenv(
    "EMAIL_BACKEND",
    "django.core.mail.backends.console.EmailBackend"
    if DEBUG and not os.getenv("EMAIL_HOST_USER")
    else "django.core.mail.backends.smtp.EmailBackend",
)
EMAIL_HOST = os.getenv("EMAIL_HOST", "smtp.gmail.com")
EMAIL_PORT = int(os.getenv("EMAIL_PORT", "587"))
EMAIL_USE_TLS = os.getenv("EMAIL_USE_TLS", "1") == "1"
EMAIL_HOST_USER = os.getenv("EMAIL_HOST_USER", "")
EMAIL_HOST_PASSWORD = os.getenv("EMAIL_HOST_PASSWORD", "")
RESEND_API_KEY = os.getenv("RESEND_API_KEY", "").strip()
DEFAULT_FROM_EMAIL = os.getenv(
    "DEFAULT_FROM_EMAIL", "SIGEP Postventa <postventa@sigep.lat>"
)
SERVER_EMAIL = DEFAULT_FROM_EMAIL

# Correo oficial por defecto para recepción de requerimientos por parte de la constructora
CONSTRUCTORA_EMAIL_DEFAULT = os.getenv(
    "CONSTRUCTORA_EMAIL_DEFAULT", "lucas.villar997@gmail.com"
)

# Correo oficial de respaldo de la Entidad Patrocinante (recibe copia inmediata de cada ticket ingresado)
EP_POSTVENTA_RESPALDO_EMAIL = os.getenv(
    "EP_POSTVENTA_RESPALDO_EMAIL", "postventasplansocial@gmail.com"
).strip()


