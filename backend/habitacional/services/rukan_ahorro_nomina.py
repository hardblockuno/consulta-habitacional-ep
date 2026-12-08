# -*- coding: utf-8 -*-
"""
Servicio de nóminas, validación Módulo 11, exportación Excel/CSV y empaquetado
del conector Chrome MV3 para consultas de Saldos UF en RUKAN (exclusivo Admin SIGEP).
"""
from __future__ import annotations

import csv
import io
import re
import unicodedata
import zipfile
from dataclasses import dataclass
from decimal import Decimal, InvalidOperation
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Tuple

from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from PIL import Image, ImageDraw


FIELDNAMES = [
    "fila_nomina",
    "rut",
    "dv",
    "rut_normalizado",
    "cuenta_ahorro",
    "saldo_uf_mes",
    "saldo_uf_dia",
    "estado",
    "error",
]

MAXIMO_REGISTROS_POR_LOTE = 1500

CONNECTOR_DIR = Path(__file__).resolve().parent.parent / "resources" / "chrome_rukan_connector"


@dataclass
class RegistroNominaRukan:
    fila: int
    rut_original: str
    cuerpo: str
    dv: str
    normalizado: str
    cuenta_ahorro: str
    valido: bool
    error: str = ""
    nombre_socio: str = ""


def normalize_space(text: str) -> str:
    return re.sub(r"\s+", " ", text or "").strip()


def strip_accents(text: str) -> str:
    text = unicodedata.normalize("NFD", text or "")
    return "".join(ch for ch in text if unicodedata.category(ch) != "Mn")


def norm_key(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "", strip_accents(str(text).lower()))


def cell_to_text(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, float):
        if value.is_integer():
            return str(int(value))
        return str(value).strip()
    return str(value).strip()


def clean_rut_text(text: str) -> str:
    return re.sub(r"[^0-9kK]", "", str(text or "")).upper()


def clean_dv(text: str) -> str:
    compact = re.sub(r"[^0-9kK]", "", str(text or "")).upper()
    return compact[-1:] if len(compact) == 1 else ""


def clean_cuenta(text: Any) -> str:
    s = cell_to_text(text)
    digits = re.sub(r"\D+", "", s)
    return digits or s.strip()


def calc_dv(cuerpo: str) -> str:
    total = 0
    factor = 2
    for d in reversed(cuerpo):
        total += int(d) * factor
        factor += 1
        if factor > 7:
            factor = 2
    rest = 11 - (total % 11)
    if rest == 11:
        return "0"
    if rest == 10:
        return "K"
    return str(rest)


def normalizar_rut_busqueda(rut_texto: str) -> str:
    """Devuelve cuerpo-DV sin puntos (ej: '12345678-K') para cruzar con Persona.rut."""
    compact = clean_rut_text(rut_texto)
    if len(compact) < 2:
        return compact
    return f"{compact[:-1].lstrip('0') or '0'}-{compact[-1]}"


def parse_registro(
    fila: int,
    rut_value: Any,
    dv_value: Any = None,
    cuenta_value: Any = None,
    nombre_socio: Any = "",
) -> RegistroNominaRukan:
    rut_original = cell_to_text(rut_value)
    cuenta = clean_cuenta(cuenta_value)
    nombre = normalize_space(cell_to_text(nombre_socio))

    rut_compact = clean_rut_text(rut_original)
    dv_raw = cell_to_text(dv_value) if dv_value is not None else ""
    dv_sep = clean_dv(dv_raw)

    if dv_raw and not dv_sep:
        # Si se pasó columna DV pero tiene más de 1 carácter alfanumérico inválido
        cuerpo = re.sub(r"\D+", "", rut_original)
        return RegistroNominaRukan(
            fila=fila,
            rut_original=rut_original,
            cuerpo=cuerpo,
            dv=dv_raw[:4],
            normalizado=f"{cuerpo}-{dv_raw[:4]}",
            cuenta_ahorro=cuenta,
            valido=False,
            error="Dígito verificador inválido",
            nombre_socio=nombre,
        )

    if dv_sep:
        cuerpo = re.sub(r"\D+", "", rut_original)
        dv = dv_sep
    else:
        if len(rut_compact) >= 2:
            cuerpo = rut_compact[:-1]
            dv = rut_compact[-1]
        else:
            cuerpo = rut_compact
            dv = ""

    cuerpo = cuerpo.lstrip("0") or ("0" if cuerpo else "")

    if not cuerpo or not cuerpo.isdigit() or cuerpo == "0":
        return RegistroNominaRukan(
            fila, rut_original, cuerpo, dv, rut_original, cuenta, False, "RUT vacío o cuerpo no numérico", nombre
        )
    if not dv:
        return RegistroNominaRukan(
            fila, rut_original, cuerpo, dv, f"{cuerpo}-", cuenta, False, "Falta dígito verificador", nombre
        )
    esperado = calc_dv(cuerpo)
    if esperado != dv:
        return RegistroNominaRukan(
            fila, rut_original, cuerpo, dv, f"{cuerpo}-{dv}", cuenta, False, f"DV esperado: {esperado}", nombre
        )
    if not cuenta:
        return RegistroNominaRukan(
            fila, rut_original, cuerpo, dv, f"{cuerpo}-{dv}", cuenta, False, "Falta N° de cuenta de ahorro", nombre
        )
    return RegistroNominaRukan(
        fila, rut_original, cuerpo, dv, f"{cuerpo}-{dv}", cuenta, True, "", nombre
    )


def header_index(headers: List[str], possible_keys: List[str], exact_only: bool = False) -> Optional[int]:
    normalized = [norm_key(h) for h in headers]
    targets = [norm_key(k) for k in possible_keys]
    for i, h in enumerate(normalized):
        if h and h in targets:
            return i
    if exact_only:
        return None
    for i, h in enumerate(normalized):
        if h and any(t in h or (len(h) >= 3 and h in t) for t in targets):
            return i
    return None


def deduplicate(items: Iterable[RegistroNominaRukan]) -> List[RegistroNominaRukan]:
    seen = set()
    out: List[RegistroNominaRukan] = []
    for item in items:
        key = (item.normalizado, item.cuenta_ahorro)
        if key not in seen:
            seen.add(key)
            out.append(item)
    return out


def _detect_columns(headers: List[str]) -> Tuple[bool, int, Optional[int], int, Optional[int]]:
    rut_col = header_index(headers, ["Rut", "RUN", "RUT/RUN", "Rut beneficiario", "Rut persona", "Rut socio"])
    dv_col = header_index(headers, ["DV", "Dígito verificador", "Digito verificador"], exact_only=True)
    cuenta_col = header_index(
        headers,
        [
            "N° CUENTA DE AHORRO",
            "N CUENTA DE AHORRO",
            "Nº CUENTA DE AHORRO",
            "NRO CUENTA AHORRO",
            "NUMERO CUENTA",
            "Cuenta de ahorro",
            "N cuenta",
            "Cuenta",
        ],
    )
    nombre_col = header_index(
        headers,
        ["Nombre completo", "Nombre", "Nombre socio", "Beneficiario", "Nombres"],
    )

    has_header = any(x is not None for x in (rut_col, dv_col, cuenta_col))
    if has_header:
        if rut_col is None:
            rut_col = 0
        if cuenta_col is None:
            # Si hay DV en col 1, cuenta suele ser col 2; si no, col 1
            cuenta_col = 2 if (dv_col == 1 and len(headers) >= 3) else (1 if len(headers) >= 2 else 0)
        return True, rut_col, dv_col, cuenta_col, nombre_col

    # Archivo sin encabezados: A=Rut, B=DV (si hay >=3 columnas y col 1 parece DV), C=Cuenta
    if len(headers) >= 3 and len(clean_rut_text(headers[1])) == 1:
        return False, 0, 1, 2, None
    return False, 0, None, (1 if len(headers) >= 2 else 0), None


def read_nomina_uploaded(file_bytes: bytes, filename: str) -> List[RegistroNominaRukan]:
    ext = Path(filename or "").suffix.lower()

    if ext in {".xlsx", ".xlsm", ".xltx", ".xltm"}:
        wb = load_workbook(io.BytesIO(file_bytes), read_only=True, data_only=True)
        ws = wb.active
        rows = list(ws.iter_rows(values_only=True))
        wb.close()
        if not rows:
            return []
        first_non_empty = 0
        for i, row in enumerate(rows[:15]):
            if any(cell_to_text(c) for c in row):
                first_non_empty = i
                break
        first_row_texts = [cell_to_text(x) for x in rows[first_non_empty]]
        has_header, rut_col, dv_col, cuenta_col, nombre_col = _detect_columns(first_row_texts)
        start_idx = first_non_empty + 1 if has_header else first_non_empty

        registros: List[RegistroNominaRukan] = []
        for row_index, row in enumerate(rows[start_idx:], start=start_idx + 1):
            if not row or not any(cell_to_text(c) for c in row):
                continue
            rut_val = row[rut_col] if rut_col < len(row) else ""
            dv_val = row[dv_col] if (dv_col is not None and dv_col < len(row)) else None
            cuenta_val = row[cuenta_col] if cuenta_col < len(row) else ""
            nombre_val = row[nombre_col] if (nombre_col is not None and nombre_col < len(row)) else ""
            registros.append(parse_registro(row_index, rut_val, dv_val, cuenta_val, nombre_val))
        return deduplicate(registros)

    text = file_bytes.decode("utf-8-sig", errors="replace")
    if "\ufffd" in text:
        try:
            text = file_bytes.decode("latin-1")
        except Exception:
            pass

    lines = [line for line in text.splitlines() if line.strip()]
    if not lines:
        return []

    if ext == ".csv" or any(sep in lines[0] for sep in (";", ",", "\t", "|")):
        sample = "\n".join(lines[:5])
        try:
            dialect = csv.Sniffer().sniff(sample, delimiters=";,\t|")
        except Exception:
            class _SemicolonDialect(csv.excel):
                delimiter = ";" if ";" in lines[0] else ","
            dialect = _SemicolonDialect
        reader = list(csv.reader(lines, dialect))
        first_row = [cell_to_text(c) for c in reader[0]]
        has_header, rut_col, dv_col, cuenta_col, nombre_col = _detect_columns(first_row)
        start_idx = 1 if has_header else 0

        registros = []
        for row_index, row in enumerate(reader[start_idx:], start=start_idx + 1):
            if not row or not any(cell_to_text(c) for c in row):
                continue
            rut_val = row[rut_col] if rut_col < len(row) else ""
            dv_val = row[dv_col] if (dv_col is not None and dv_col < len(row)) else None
            cuenta_val = row[cuenta_col] if cuenta_col < len(row) else ""
            nombre_val = row[nombre_col] if (nombre_col is not None and nombre_col < len(row)) else ""
            registros.append(parse_registro(row_index, rut_val, dv_val, cuenta_val, nombre_val))
        return deduplicate(registros)

    # TXT libre separado por espacios o tabulaciones
    registros = []
    for row_index, line in enumerate(lines, start=1):
        parts = [p.strip() for p in re.split(r"[;,\t]+|\s{2,}|\s+", line.strip()) if p.strip()]
        if len(parts) >= 3 and len(clean_rut_text(parts[1])) == 1:
            registros.append(parse_registro(row_index, parts[0], parts[1], parts[2]))
        elif len(parts) >= 2:
            registros.append(parse_registro(row_index, parts[0], None, parts[1]))
        elif len(parts) == 1:
            registros.append(parse_registro(row_index, parts[0], None, ""))
    return deduplicate(registros)


def parse_uf_decimal(raw_value: Any) -> Optional[Decimal]:
    """
    Convierte montos UF chilenos entregados por RUKAN (ej: '31,766', '1.240,500', '25,629 UF')
    a Decimal redondeable para actualizar Ahorro.monto_actual en SIGEP.
    """
    if raw_value is None:
        return None
    s = str(raw_value).strip()
    if not s:
        return None
    match = re.search(r"-?\d[\d.,]*", s)
    if not match:
        return None
    num = match.group(0)
    if "," in num:
        # Formato chileno: punto miles, coma decimal
        num = num.replace(".", "").replace(",", ".")
    elif num.count(".") > 1:
        num = num.replace(".", "")
    try:
        val = Decimal(num)
    except InvalidOperation:
        return None
    if val < 0:
        return None
    return val.quantize(Decimal("0.01"))


def generar_csv_bytes(rows: Iterable[Dict[str, Any]]) -> bytes:
    buf = io.StringIO()
    writer = csv.DictWriter(buf, fieldnames=FIELDNAMES, delimiter=";", extrasaction="ignore")
    writer.writeheader()
    for row in rows:
        writer.writerow({k: row.get(k, "") for k in FIELDNAMES})
    return ("\ufeff" + buf.getvalue()).encode("utf-8")


def generar_xlsx_bytes(rows: Iterable[Dict[str, Any]]) -> bytes:
    wb = Workbook()
    ws = wb.active
    ws.title = "Resultados"
    ws.append(FIELDNAMES)
    for row in rows:
        ws.append([row.get(h, "") for h in FIELDNAMES])

    fill = PatternFill("solid", fgColor="18181B")
    font = Font(color="FFFFFF", bold=True)
    thin = Side(style="thin", color="E4E4E7")

    for cell in ws[1]:
        cell.fill = fill
        cell.font = font
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        cell.border = Border(bottom=thin)

    for row in ws.iter_rows(min_row=2):
        for cell in row:
            cell.alignment = Alignment(vertical="top", wrap_text=True)
            cell.border = Border(bottom=thin)

    widths = {
        "A": 12,
        "B": 14,
        "C": 7,
        "D": 18,
        "E": 20,
        "F": 16,
        "G": 16,
        "H": 18,
        "I": 40,
    }
    for col, width in widths.items():
        ws.column_dimensions[col].width = width
    ws.freeze_panes = "A2"
    ws.auto_filter.ref = ws.dimensions

    out = io.BytesIO()
    wb.save(out)
    return out.getvalue()


def _generar_icono_png_bytes(size: int) -> bytes:
    """Genera un ícono PNG nítido con estética institucional oscura para el conector Chrome."""
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    radius = max(3, size // 5)
    draw.rounded_rectangle(
        [(0, 0), (size - 1, size - 1)],
        radius=radius,
        fill=(24, 24, 27, 255),
        outline=(63, 63, 70, 255),
        width=max(1, size // 32),
    )
    # Marca geométrica minimalista (dos barras ascendentes UF / Plan Social)
    pad = max(3, int(size * 0.24))
    bar_w = max(2, int(size * 0.18))
    gap = max(2, int(size * 0.14))
    x1 = pad
    x2 = pad + bar_w + gap
    draw.rounded_rectangle(
        [(x1, int(size * 0.44)), (x1 + bar_w, size - pad)],
        radius=max(1, bar_w // 3),
        fill=(161, 161, 170, 255),
    )
    draw.rounded_rectangle(
        [(x2, pad), (x2 + bar_w, size - pad)],
        radius=max(1, bar_w // 3),
        fill=(16, 185, 129, 255),
    )
    out = io.BytesIO()
    img.save(out, format="PNG")
    return out.getvalue()


def generar_conector_chrome_zip_bytes() -> bytes:
    """
    Empaqueta los archivos de la extensión Chrome Manifest V3 desde
    resources/chrome_rukan_connector junto con íconos PNG reales 16/48/128 px.
    """
    if not CONNECTOR_DIR.exists():
        raise FileNotFoundError(f"No se encontró el directorio del conector Chrome: {CONNECTOR_DIR}")

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for file_path in sorted(CONNECTOR_DIR.rglob("*")):
            if file_path.is_file() and not file_path.name.startswith("."):
                rel = file_path.relative_to(CONNECTOR_DIR).as_posix()
                zf.writestr(f"sigep-rukan-conector/{rel}", file_path.read_bytes())

        for sz in (16, 48, 128):
            icon_rel = f"sigep-rukan-conector/icons/icon-{sz}.png"
            if icon_rel not in zf.namelist():
                zf.writestr(icon_rel, _generar_icono_png_bytes(sz))

    return buf.getvalue()
