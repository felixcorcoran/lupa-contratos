"""Descarga los ZIP de la Plataforma de Contratación desde la página de datos
abiertos del Ministerio de Hacienda.

Uso:
    python etl/download.py --desde 2024 --dir datos/zip [--fuentes plataforma,agregadas,menores]

- Para los años cerrados hay un ZIP anual; para el año en curso, uno por mes.
- Un ZIP que ya está en la carpeta no se vuelve a bajar, salvo el del mes en
  curso y el anterior, que la Plataforma sigue ampliando.
- Si no se puede volver a bajar uno de esos dos y ya hay una copia anterior,
  se sigue con ella y se avisa: la web sale con datos de un día antes en lugar
  de no salir. Solo falla si falta un ZIP que no se tenía.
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
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

BASE = "https://www.hacienda.gob.es/es-ES/GobiernoAbierto/Datos%20Abiertos/Paginas/"
# (carpeta, página oficial, patrón del enlace). Las tres fuentes no se solapan:
# licitaciones de la Plataforma, plataformas autonómicas agregadas y contratos menores.
SOURCES = [
    ("plataforma", BASE + "LicitacionesContratante.aspx", "licitacionesPerfilesContratanteCompleto3"),
    ("agregadas", BASE + "LicitacionesAgregacion.aspx", "PlataformasAgregadasSinMenores"),
    ("menores", BASE + "ContratosMenores.aspx", "contratosMenoresPerfilesContratantes"),
]
PARALLEL = 6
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
            print(f"  fallo en {Path(url).name} ({err}); reintento en {wait} s", file=sys.stderr, flush=True)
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

    todo = []
    for url, year, month in wanted:
        dest = folder / Path(url).name
        fresh = month is not None and (year, int(month)) in recent
        if dest.exists() and not fresh:
            print(f"ya está: {dest.name}", flush=True)
            continue
        todo.append((url, dest))

    # Varios a la vez: el servidor de la Plataforma es lento por conexión. Si uno
    # falla, los demás siguen (y quedan en caché); el error se da al final.
    def one(item: tuple[str, Path]) -> str:
        url, dest = item
        started = time.monotonic()
        get(url, dest)
        mb = dest.stat().st_size / 1e6
        return f"bajado: {dest.name} ({mb:.0f} MB en {time.monotonic() - started:.0f} s)"

    failed = []
    with ThreadPoolExecutor(max_workers=PARALLEL) as pool:
        futures = {pool.submit(one, item): item for item in todo}
        for future in as_completed(futures):
            try:
                print(future.result(), flush=True)
            except BaseException as err:  # get() termina con SystemExit
                dest = futures[future][1]
                # get() escribe en un .part, así que la copia anterior sigue intacta.
                if dest.exists():
                    print(f"::warning::No se pudo actualizar {dest.name}; se usa la copia anterior. ({err})", flush=True)
                else:
                    failed.append(dest.name)
                    print(f"error: {err}", file=sys.stderr, flush=True)
    if failed:
        raise SystemExit(f"No se bajaron: {', '.join(failed)}")
    print(f"{len(wanted)} ficheros en {folder}")


if __name__ == "__main__":
    main()
