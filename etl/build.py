"""Convierte los ZIP mensuales de la Plataforma de Contratación en ficheros
Parquet que la web consulta desde el navegador con DuckDB-WASM.

Uso:
    python etl/build.py datos/zip/*.zip --out web/public/data

- Cada expediente aparece muchas veces (una por cada cambio de estado). Se
  queda la versión con la fecha de actualización más reciente.
- Un ZIP cortado a medias se lee hasta donde llegue: los ficheros completos
  se procesan y el resto se ignora, sin romper la ejecución.
"""

from __future__ import annotations

import argparse
import datetime as dt
import io
import gzip
import hashlib
from email.utils import format_datetime
from xml.sax.saxutils import escape as xml_escape
import json
import re
import struct
import sys
import tempfile
import unicodedata
import zipfile
import zlib
from collections.abc import Iterator
from pathlib import Path

import duckdb

sys.path.insert(0, str(Path(__file__).parent))
from parse import entries, parse_entry  # noqa: E402

LOCAL_HEADER = 0x04034B50

# La web baja cada Parquet entero, así que las adjudicaciones se parten en
# cubos por NIF y por órgano: la ficha de una empresa baja solo su cubo.
# El cubo es FNV-1a de 32 bits sobre UTF-8, igual que en web/src/db.ts.
BUCKETS = 128


def bucket(key: str | None) -> int:
    h = 0x811C9DC5
    for byte in (key or "").encode("utf-8"):
        h ^= byte
        h = (h * 0x01000193) & 0xFFFFFFFF
    return h % BUCKETS


# Índice de palabras del objeto, para buscar sin bajar todas las adjudicaciones.
# Igual que palabras() y STOP en web/src/search.ts.
STOP = frozenset(
    "del las los para por con una uno sus que como sin entre sobre the and".split()
)
# Las adjudicaciones se numeran por importe (0 = la mayor) y se guardan en trozos
# JSON de FILAS_POR_TROZO; cada cubo de palabras lleva, por palabra, la lista
# completa de números. La web cruza las listas y baja solo los trozos que enseña.
FILAS_POR_TROZO = 100


def palabras(text: str | None) -> list[str]:
    plain = "".join(c for c in unicodedata.normalize("NFD", (text or "").lower()) if unicodedata.category(c) != "Mn")
    seen: dict[str, None] = {}
    for w in re.findall(r"[a-z0-9]+", plain):
        if len(w) >= 3 and w not in STOP:
            seen[w] = None
    return list(seen)


RED = 10

# Canales RSS: uno por empresa y uno por órgano, con sus POR_CANAL últimas
# adjudicaciones por fecha, y uno general con las mayores de la última semana.
# Pocas por canal a propósito: hay decenas de miles de canales y Pages admite
# 1 GB; los lectores RSS miran cada día y la Action rehace los canales cada noche.
POR_CANAL = 5
SITE = "https://lupa.felixcorcoran.es"
CONTROL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f]")


def organo_id(name: str) -> str:
    """Nombre de fichero estable para un órgano. Igual que organoId() en web/src/feeds.ts."""
    return hashlib.sha1(name.encode("utf-8")).hexdigest()[:16]


def ficha(evl: str | None) -> str | None:
    if not evl:
        return None
    if evl.startswith("https://"):
        return evl
    if re.fullmatch(r"[A-Za-z0-9%._~-]+", evl):
        return f"https://contrataciondelestado.es/wps/poc?uri=deeplink:detalle_licitacion&idEvl={evl}"
    return None


def x(value: object) -> str:
    return xml_escape(CONTROL.sub("", str(value or "")))


def euros(v: float | None) -> str:
    if v is None:
        return "importe no publicado"
    return f"{v:,.0f} €".replace(",", ".")


def rss(title: str, page: str, self_url: str, description: str, items: list[str], built: str) -> str:
    return (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel>'
        f"<title>{x(title)}</title><link>{x(page)}</link><description>{x(description)}</description>"
        f'<language>es</language><lastBuildDate>{built}</lastBuildDate>'
        f'<atom:link href="{x(self_url)}" rel="self" type="application/rss+xml"/>'
        + "".join(items)
        + "</channel></rss>\n"
    )


def item(row: dict, detail: str, fallback: str) -> str:
    fecha = row["fecha"]
    when = format_datetime(dt.datetime(fecha.year, fecha.month, fecha.day, tzinfo=dt.timezone.utc))
    link = ficha(row["evl"]) or fallback
    guid = hashlib.sha1(f"{row['evl']}|{row['lote']}|{row['adjudicatario_nif']}".encode()).hexdigest()[:20]
    objeto = str(row["objeto"] or "Sin objeto publicado")
    title = objeto if len(objeto) <= 150 else objeto[:149].rstrip() + "…"
    return (
        f"<item><title>{x(title)}</title><link>{x(link)}</link>"
        f'<guid isPermaLink="false">{guid}</guid><pubDate>{when}</pubDate>'
        f"<description>{x(detail)}</description></item>"
    )


def write_feeds(db: duckdb.DuckDBPyConnection, out: Path) -> int:
    built = format_datetime(dt.datetime.now(dt.timezone.utc))
    base = out / "feeds"
    count = 0
    cols = "fecha, objeto, evl, lote, adjudicatario, adjudicatario_nif, organo, importe"
    valid = "fecha IS NOT NULL AND fecha <= current_date AND adjudicatario_nif IS NOT NULL AND organo IS NOT NULL"
    for kind, key in (("empresa", "adjudicatario_nif"), ("organo", "organo")):
        folder = base / kind
        folder.mkdir(parents=True, exist_ok=True)
        cur = db.execute(
            f"""SELECT {cols}, (SELECT nombre FROM empresas WHERE nif = a.adjudicatario_nif) AS nombre
            FROM adjudicaciones a WHERE {valid}
            QUALIFY row_number() OVER (PARTITION BY {key} ORDER BY fecha DESC, importe DESC NULLS LAST, evl, lote) <= {POR_CANAL}
            ORDER BY {key}, fecha DESC, importe DESC NULLS LAST"""
        )
        names = [d[0] for d in cur.description]
        group: list[dict] = []

        def flush(rows: list[dict]) -> None:
            nonlocal count
            first = rows[0]
            if kind == "empresa":
                nif = first["adjudicatario_nif"]
                if not re.fullmatch(r"[A-Z0-9]+", nif):
                    return
                name, page, file = first["nombre"] or nif, f"{SITE}/#/empresa/{nif}", f"{nif}.xml"
                detail = lambda r: f"{r['organo']} · {euros(r['importe'])} sin IVA"
                desc = f"Últimas adjudicaciones a {name} ({nif}) en la contratación pública española."
            else:
                name = first["organo"]
                from urllib.parse import quote
                page, file = f"{SITE}/#/organo/{quote(name, safe='')}", f"{organo_id(name)}.xml"
                detail = lambda r: f"{r['adjudicatario']} · {euros(r['importe'])} sin IVA"
                desc = f"Últimas adjudicaciones de {name}."
            items = [item(r, detail(r), page) for r in rows]
            (folder / file).write_text(
                rss(f"{name} · Lupa de contratos", page, f"{SITE}/data/feeds/{kind}/{file}", desc, items, built),
                encoding="utf-8",
            )
            count += 1

        while batch := cur.fetchmany(10000):
            for values in batch:
                row = dict(zip(names, values))
                if group and group[0][key] != row[key]:
                    flush(group)
                    group = []
                group.append(row)
        if group:
            flush(group)

    # Canal general: las 30 mayores de los últimos 7 días con datos.
    rows = [
        dict(zip([d[0] for d in c.description], v))
        for c in [db.execute(
            f"""SELECT {cols} FROM adjudicaciones a WHERE {valid}
            AND fecha > (SELECT max(fecha) FROM adjudicaciones WHERE fecha <= current_date) - INTERVAL 7 DAY
            ORDER BY importe DESC NULLS LAST LIMIT 30"""
        )]
        for v in c.fetchall()
    ]
    items = [item(r, f"{r['adjudicatario']} · {r['organo']} · {euros(r['importe'])} sin IVA", SITE) for r in rows]
    (base / "mayores.xml").write_text(
        rss("Las mayores adjudicaciones de la semana · Lupa de contratos", SITE, f"{SITE}/data/feeds/mayores.xml",
            "Las 30 adjudicaciones de mayor importe de los últimos 7 días con datos.", items, built),
        encoding="utf-8",
    )
    return count + 1


def write_red(db: duckdb.DuckDBPyConnection, out: Path) -> None:
    db.execute(
        """CREATE TABLE aristas AS
        SELECT organo, adjudicatario_nif AS nif, count(*) AS n, sum(importe) AS importe
        FROM adjudicaciones WHERE organo IS NOT NULL GROUP BY 1, 2"""
    )
    for kind, key, sql in (
        ("red_organo", "organo",
         f"""SELECT a.organo, a.nif, e.nombre, a.n, a.importe FROM aristas a JOIN empresas e USING (nif)
             QUALIFY row_number() OVER (PARTITION BY a.organo ORDER BY a.importe DESC NULLS LAST, a.n DESC, a.nif) <= {RED}"""),
        ("red_empresa", "nif",
         f"""SELECT nif, organo, n, importe FROM aristas
             QUALIFY row_number() OVER (PARTITION BY nif ORDER BY importe DESC NULLS LAST, n DESC, organo) <= {RED}"""),
    ):
        db.execute(f"CREATE TABLE {kind} AS SELECT *, bucket({key}) AS b FROM ({sql})")
        folder = out / kind
        folder.mkdir(exist_ok=True)
        for i in range(BUCKETS):
            db.execute(
                f"COPY (SELECT * EXCLUDE (b) FROM {kind} WHERE b = {i} ORDER BY {key}, importe DESC NULLS LAST) "
                f"TO '{folder / f'{i}.parquet'}' (FORMAT parquet, COMPRESSION zstd)"
            )


def write_gz(path: Path, value: object) -> None:
    """GitHub Pages no sirve .gz como Content-Encoding: la web los descomprime
    con DecompressionStream. Así el sitio ocupa lo mismo que se transfiere."""
    path.write_bytes(gzip.compress(json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode("utf-8"), 9, mtime=0))


def write_search(db: duckdb.DuckDBPyConnection, out: Path) -> None:
    db.create_function("palabras", palabras, ["VARCHAR"], "VARCHAR[]")
    db.execute(
        """CREATE TABLE num AS SELECT
            (row_number() OVER (ORDER BY importe DESC NULLS LAST, fecha DESC NULLS LAST, evl, lote, adjudicatario_nif) - 1)::BIGINT AS id,
            strftime(fecha, '%Y-%m-%d') AS fecha, objeto, tipo, procedimiento, lote, evl,
            adjudicatario, adjudicatario_nif, organo, ofertas, importe, fuente
        FROM adjudicaciones"""
    )
    filas = out / "filas"
    filas.mkdir(exist_ok=True)
    cur = db.execute("SELECT * FROM num ORDER BY id")
    cols = [d[0] for d in cur.description]
    trozo: list[dict] = []
    while batch := cur.fetchmany(FILAS_POR_TROZO):
        for row in batch:
            trozo.append(dict(zip(cols[1:], row[1:])))
            if len(trozo) == FILAS_POR_TROZO:
                write_gz(filas / f"{row[0] // FILAS_POR_TROZO}.json.gz", trozo)
                trozo = []
    if trozo:
        last = db.execute("SELECT max(id) FROM num").fetchone()[0]
        write_gz(filas / f"{last // FILAS_POR_TROZO}.json.gz", trozo)

    db.execute(
        """CREATE TABLE pal AS
        SELECT palabra, list(id ORDER BY id) AS ids, bucket(palabra) AS bp
        FROM (SELECT DISTINCT id, unnest(palabras(objeto)) AS palabra FROM num)
        GROUP BY palabra"""
    )
    folder = out / "palabras"
    folder.mkdir(exist_ok=True)
    for i in range(BUCKETS):
        (doc,) = db.execute("SELECT coalesce(json_group_object(palabra, ids), '{}') FROM pal WHERE bp = ?", [i]).fetchone()
        (folder / f"{i}.json.gz").write_bytes(gzip.compress(doc.encode("utf-8"), 9, mtime=0))


def atom_files(path: Path) -> Iterator[tuple[str, bytes]]:
    """Cada ATOM del ZIP, de uno en uno: nunca el ZIP entero en memoria (los
    anuales pesan varios GB). Si el ZIP está cortado, lo lee a mano."""
    try:
        with zipfile.ZipFile(path) as z:
            for info in z.infolist():
                if info.filename.endswith(".atom"):
                    yield info.filename, z.read(info)
        return
    except zipfile.BadZipFile:
        print(f"  {path.name}: ZIP incompleto, se leen los ficheros enteros que haya", file=sys.stderr)
        yield from partial_atom_files(path)


def partial_atom_files(path: Path) -> Iterator[tuple[str, bytes]]:
    """Recorre las cabeceras locales del ZIP en orden, sin necesitar el índice
    final: así también vale para un ZIP que se descargó a medias."""
    data = path.read_bytes()
    pos = 0
    while pos + 30 <= len(data):
        sig, _, flag, method, _, _, _, csize, _, nlen, elen = struct.unpack_from("<IHHHHHIIIHH", data, pos)
        if sig != LOCAL_HEADER:
            break
        name = data[pos + 30 : pos + 30 + nlen].decode("utf-8", "replace")
        start = pos + 30 + nlen + elen
        if flag & 0x08:
            # Tamaño al final (descriptor de datos): se descomprime hasta el fin del flujo.
            d = zlib.decompressobj(-15)
            body = d.decompress(data[start:])
            if not d.eof:
                return
            end = len(data) - len(d.unused_data)
            pos = end + (16 if data[end : end + 4] == b"PK\x07\x08" else 12)
        else:
            end = start + csize
            if end > len(data):
                return  # fichero cortado: se para aquí
            raw = data[start:end]
            body = zlib.decompress(raw, -15) if method == 8 else raw
            pos = end
        if name.endswith(".atom"):
            yield name, body


def source(z: Path) -> str:
    name = z.name.lower()
    if "agregadas" in name:
        return "agregadas"
    if "menores" in name:
        return "menores"
    return "plataforma"


def collect(zips: list[Path], tmp: Path) -> tuple[Path, Path, dict]:
    contratos = tmp / "contratos.ndjson"
    resultados = tmp / "resultados.ndjson"
    stats = {"ficheros_zip": 0, "ficheros_atom": 0, "entradas": 0}
    with contratos.open("w", encoding="utf-8") as fc, resultados.open("w", encoding="utf-8") as fr:
        for z in zips:
            stats["ficheros_zip"] += 1
            for name, body in atom_files(z):
                stats["ficheros_atom"] += 1
                for entry in entries(io.BytesIO(body)):
                    parsed = parse_entry(entry)
                    if parsed is None:
                        continue
                    contrato, lotes = parsed
                    contrato["fuente"] = source(z)
                    stats["entradas"] += 1
                    fc.write(json.dumps(contrato, ensure_ascii=False) + "\n")
                    for lote in lotes:
                        lote["actualizado"] = contrato["actualizado"]
                        fr.write(json.dumps(lote, ensure_ascii=False) + "\n")
            print(f"  {z.name}: {stats['entradas']} entradas acumuladas", file=sys.stderr)
    return contratos, resultados, stats


SQL = """
CREATE TABLE c_raw AS SELECT * FROM read_json(?, format='newline_delimited', columns={
    entry_id: 'VARCHAR', url: 'VARCHAR', actualizado: 'VARCHAR', expediente: 'VARCHAR',
    estado: 'VARCHAR', organo: 'VARCHAR', organo_nif: 'VARCHAR', organo_ciudad: 'VARCHAR',
    organo_tipo: 'VARCHAR', jerarquia: 'VARCHAR', objeto: 'VARCHAR', tipo: 'VARCHAR',
    cpv: 'VARCHAR', nuts: 'VARCHAR', presupuesto: 'DOUBLE', valor_estimado: 'DOUBLE',
    procedimiento: 'VARCHAR', urgencia: 'VARCHAR', fuente: 'VARCHAR'});

CREATE TABLE r_raw AS SELECT * FROM read_json(?, format='newline_delimited', columns={
    entry_id: 'VARCHAR', lote: 'VARCHAR', resultado: 'VARCHAR', fecha: 'VARCHAR',
    ofertas: 'INTEGER', oferta_min: 'DOUBLE', oferta_max: 'DOUBLE', pyme: 'VARCHAR',
    adjudicatario: 'VARCHAR', adjudicatario_nif: 'VARCHAR', importe: 'DOUBLE',
    importe_iva: 'DOUBLE', actualizado: 'VARCHAR'});

-- Una fila por expediente: la versión más reciente.
CREATE TABLE contratos AS
SELECT * EXCLUDE (rn) FROM (
    SELECT *, row_number() OVER (PARTITION BY entry_id ORDER BY actualizado DESC) AS rn FROM c_raw
) WHERE rn = 1;

-- Los resultados de esa misma versión, solo los que tienen adjudicatario.
-- Es la tabla que la web descarga entera: solo lleva las columnas que usa, y
-- del enlace oficial solo el identificador (idEvl); la web rehace la URL.
CREATE TABLE adjudicaciones AS
SELECT
    TRY_CAST(r.fecha AS DATE) AS fecha, c.objeto, c.tipo, c.procedimiento, r.lote,
    -- Plataforma y menores: el idEvl. Agregadas: la URL de la plataforma autonómica.
    coalesce(nullif(regexp_extract(c.url, 'idEvl=([^&]+)', 1), ''),
             CASE WHEN c.url LIKE 'https://%' THEN c.url END) AS evl,
    r.adjudicatario, r.adjudicatario_nif, c.organo, r.ofertas, r.importe,
    c.presupuesto, c.fuente
FROM r_raw r
JOIN contratos c ON c.entry_id = r.entry_id AND c.actualizado = r.actualizado
WHERE r.adjudicatario_nif IS NOT NULL;

-- Empresas por NIF: el nombre que más se repite y cuántas variantes tiene.
CREATE TABLE empresas AS
WITH nombres AS (
    SELECT adjudicatario_nif AS nif, adjudicatario AS nombre, count(*) AS n
    FROM adjudicaciones GROUP BY ALL
), principal AS (
    SELECT nif, arg_max(nombre, n) AS nombre, count(*) AS variantes FROM nombres GROUP BY nif
)
SELECT
    a.adjudicatario_nif AS nif, any_value(p.nombre) AS nombre, any_value(p.variantes) AS variantes,
    count(*) AS adjudicaciones, sum(a.importe) AS importe, count(DISTINCT a.organo) AS organos,
    avg(a.ofertas) AS ofertas_media, min(a.fecha) AS primera, max(a.fecha) AS ultima
FROM adjudicaciones a JOIN principal p ON p.nif = a.adjudicatario_nif
GROUP BY a.adjudicatario_nif;

CREATE TABLE organos AS
WITH exp AS (
    SELECT organo, any_value(organo_nif) AS nif, any_value(jerarquia) AS jerarquia, count(*) AS expedientes
    FROM contratos WHERE organo IS NOT NULL GROUP BY organo
), adj AS (
    SELECT organo, count(*) AS adjudicaciones, avg(ofertas) AS ofertas_media,
        avg(CASE WHEN fuente = 'menores' THEN NULL WHEN ofertas = 1 THEN 1.0 WHEN ofertas IS NOT NULL THEN 0 END) AS oferta_unica
    FROM adjudicaciones GROUP BY organo
), imp AS (
    -- En un acuerdo marco con varias empresas, el órgano suele publicar el
    -- mismo importe total para cada una: se cuenta una vez por expediente y lote.
    SELECT organo, sum(importe) AS importe FROM (
        SELECT DISTINCT organo, evl, lote, importe FROM adjudicaciones
    ) GROUP BY organo
)
SELECT e.organo, e.nif, e.jerarquia, e.expedientes,
    coalesce(a.adjudicaciones, 0) AS adjudicaciones, i.importe, a.ofertas_media, a.oferta_unica
FROM exp e LEFT JOIN adj a USING (organo) LEFT JOIN imp i USING (organo)
"""


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("zips", nargs="+", type=Path)
    ap.add_argument("--out", type=Path, required=True)
    # Expedientes y adjudicaciones completos: la web no los usa y pesan mucho,
    # así que van aparte (la Action los sube como Release, no a Pages).
    ap.add_argument("--descargas", type=Path, default=Path("datos/descargas"))
    args = ap.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    args.descargas.mkdir(parents=True, exist_ok=True)

    with tempfile.TemporaryDirectory() as t:
        cpath, rpath, stats = collect(sorted(args.zips), Path(t))
        db = duckdb.connect()
        for statement in [s for s in SQL.split(";\n") if s.strip()]:
            params = [str(cpath)] if "c_raw AS" in statement else [str(rpath)] if "r_raw AS" in statement else None
            db.execute(statement, params)

        for table, order in [
            ("contratos", "actualizado DESC"),
            ("adjudicaciones", "fecha DESC"),
            ("empresas", "importe DESC NULLS LAST"),
            ("organos", "importe DESC NULLS LAST"),
        ]:
            target = (args.descargas if table in ("contratos", "adjudicaciones") else args.out) / f"{table}.parquet"
            db.execute(
                f"COPY (SELECT * FROM {table} ORDER BY {order}) TO '{target}' "
                "(FORMAT parquet, COMPRESSION zstd, ROW_GROUP_SIZE 50000)"
            )

        # Cubos para las fichas de empresa y de órgano.
        db.create_function("bucket", bucket, ["VARCHAR"], "INTEGER")
        db.execute("CREATE TABLE adj_b AS SELECT *, bucket(adjudicatario_nif) AS be, bucket(organo) AS bo FROM adjudicaciones")
        for kind, col in (("empresa", "be"), ("organo", "bo")):
            folder = args.out / f"por_{kind}"
            folder.mkdir(exist_ok=True)
            for i in range(BUCKETS):
                db.execute(
                    f"COPY (SELECT * EXCLUDE (be, bo) FROM adj_b WHERE {col} = {i} ORDER BY fecha DESC) "
                    f"TO '{folder / f'{i}.parquet'}' (FORMAT parquet, COMPRESSION zstd)"
                )

        # Red empresa-órgano: los RED mayores proveedores de cada órgano y los RED
        # mayores órganos de cada empresa, por importe. Con eso la web dibuja, sin
        # bajar los cubos enteros, qué otras empresas ganan en los mismos órganos.
        write_red(db, args.out)

        # Canales RSS para seguir una empresa o un órgano.
        print(f"  {write_feeds(db, args.out)} canales RSS", file=sys.stderr)

        # Búsqueda por el objeto: filas numeradas en trozos + índice de palabras.
        write_search(db, args.out)

        # Lo que enseña la portada: las mayores del último mes con datos.
        db.execute(
            f"""COPY (SELECT * FROM adjudicaciones
                WHERE fecha <= current_date AND fecha >= (SELECT max(fecha) FROM adjudicaciones WHERE fecha <= current_date) - INTERVAL 30 DAY
                ORDER BY importe DESC NULLS LAST LIMIT 10) TO '{args.out / "destacadas.parquet"}' (FORMAT parquet)"""
        )

        resumen = db.execute(
            """SELECT
                (SELECT count(*) FROM contratos),
                (SELECT count(*) FROM adjudicaciones),
                (SELECT sum(importe) FROM (SELECT DISTINCT evl, lote, importe FROM adjudicaciones)),
                (SELECT count(*) FROM empresas),
                (SELECT count(*) FROM organos),
                (SELECT min(fecha) FROM adjudicaciones WHERE fecha >= DATE '2000-01-01'),
                (SELECT max(fecha) FROM adjudicaciones WHERE fecha <= current_date),
                (SELECT avg(CASE WHEN ofertas = 1 THEN 1.0 ELSE 0 END) FROM adjudicaciones WHERE ofertas IS NOT NULL AND fuente <> 'menores')
            """
        ).fetchone()
        keys = ["contratos", "adjudicaciones", "importe", "empresas", "organos", "desde", "hasta", "oferta_unica"]
        out = {k: (v.isoformat() if isinstance(v, dt.date) else v) for k, v in zip(keys, resumen)}
        out["generado"] = dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")
        out["fuentes"] = [z.name for z in sorted(args.zips)]
        out.update(stats)
        (args.out / "resumen.json").write_text(json.dumps(out, ensure_ascii=False, indent=2), encoding="utf-8")
        print(json.dumps(out, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
