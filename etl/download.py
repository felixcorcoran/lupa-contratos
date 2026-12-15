"""Descarga los ZIP de la Plataforma de Contratación desde la página de datos
abiertos del Ministerio de Hacienda.

Uso:
    python etl/download.py --desde 2024 --dir datos/zip [--fuentes plataforma,agregadas,menores]

- Para los años cerrados hay un ZIP anual; para el año en curso, uno por mes.
- Un ZIP que ya está en la carpeta no se vuelve a bajar, salvo el del mes en
  curso y el anterior, que la Plataforma sigue ampliando.
- Las URL salen de la página oficial: no se construyen a mano.
"""

from __future__ import annotations

import argparse
import datetime as dt
import re
import shutil
import sys
import time
import urllib.request
from pathlib import Path

BASE = "https://www.hacienda.gob.es/es-ES/GobiernoAbierto/Datos%20Abiertos/Paginas/"
# (carpeta, página oficial, patrón del enlace). Las tres fuentes no se solapan:
# licitaciones de la Plataforma, plataformas autonómicas agregadas y contratos menores.
SOURCES = [
    ("plataforma", BASE + "LicitacionesContratante.aspx", "licitacionesPerfilesContratanteCompleto3"),
    ("agregadas", BASE + "LicitacionesAgregacion.aspx", "PlataformasAgregadasSinMenores"),
    ("menores", BASE + "ContratosMenores.aspx", "contratosMenoresPerfilesContratantes"),
]
UA = {"User-Agent": "lupa-contratos (datos abiertos)"}


def get(url: str, dest: Path | None = None, tries: int = 4) -> bytes | None:
    for attempt in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=120) as r:
                if dest is None:
                    return r.read()
                tmp = dest.with_suffix(".part")
                with tmp.open("wb") as f:
                    shutil.copyfileobj(r, f, 1 << 20)
                tmp.replace(dest)
                return None
        except OSError as err:
            wait = 5 * 2**attempt
            print(f"  fallo ({err}); reintento en {wait} s", file=sys.stderr)
            time.sleep(wait)
    raise SystemExit(f"No se pudo descargar {url}")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--desde", type=int, default=dt.date.today().year - 1)
    ap.add_argument("--dir", type=Path, default=Path("datos/zip"))
    ap.add_argument("--fuentes", default="plataforma,agregadas,menores")
    args = ap.parse_args()
    for folder, page, stem in SOURCES:
        if folder in args.fuentes.split(","):
            download(page, re.compile(r'https?://[^"\'\s]+' + stem + r'_(\d{4})(\d{2})?\.zip'), args.desde, args.dir / folder)


def download(page: str, link: re.Pattern, desde: int, folder: Path) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    html = get(page).decode("utf-8", "replace")
    links = {m.group(0): (int(m.group(1)), m.group(2)) for m in link.finditer(html)}
    today = dt.date.today()
    recent = {(today.year, today.month), ((today.replace(day=1) - dt.timedelta(days=1)).year, (today.replace(day=1) - dt.timedelta(days=1)).month)}

    annual = {year for year, month in links.values() if month is None}
    wanted = []
    for url, (year, month) in sorted(links.items()):
        if year < desde:
            continue
        # Año cerrado con ZIP anual: basta ese. Si aún no lo hay (enero), los mensuales.
        closed = year < today.year and year in annual
        if closed and month is not None:
            continue
        if not closed and month is None:
            continue
        wanted.append((url, year, month))

    for url, year, month in wanted:
        dest = folder / Path(url).name
        fresh = month is not None and (year, int(month)) in recent
        if dest.exists() and not fresh:
            print(f"ya está: {dest.name}")
            continue
        print(f"bajando: {dest.name}")
        get(url, dest)
    print(f"{len(wanted)} ficheros en {folder}")


if __name__ == "__main__":
    main()
