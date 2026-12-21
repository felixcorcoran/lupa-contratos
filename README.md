# Lupa de contratos

¿Quién gana los contratos públicos en España? Busca una empresa por su nombre o su CIF, o un órgano de contratación, y mira qué se ha adjudicado, a quién, por cuánto y con cuántas ofertas.

Los datos salen de los expedientes que publica la Plataforma de Contratación del Sector Público, en los conjuntos de datos abiertos del Ministerio de Hacienda: [licitaciones de la Plataforma](https://www.hacienda.gob.es/es-ES/GobiernoAbierto/Datos%20Abiertos/Paginas/LicitacionesContratante.aspx), [plataformas autonómicas agregadas](https://www.hacienda.gob.es/es-ES/GobiernoAbierto/Datos%20Abiertos/Paginas/LicitacionesAgregacion.aspx) y [contratos menores](https://www.hacienda.gob.es/es-ES/GobiernoAbierto/Datos%20Abiertos/Paginas/ContratosMenores.aspx).

## Cómo funciona

```
Hacienda (ZIP ATOM/CODICE) ──▶ GitHub Actions ──▶ Parquet ──▶ GitHub Pages ──▶ DuckDB-WASM en el navegador
        cada noche              download.py        build.py      estático          consultas SQL en tu navegador
```

1. **`etl/download.py`** lee la página oficial y baja los ZIP desde el año indicado: el anual de los años cerrados y los mensuales del año en curso. Los que ya están no se vuelven a bajar, salvo los dos últimos meses, que la Plataforma sigue ampliando.
2. **`etl/parse.py`** recorre cada ATOM con `iterparse` (memoria constante) y saca un expediente por entrada y un resultado por lote. Solo extrae lo que dice el expediente: si un campo falta, queda vacío.
3. **`etl/build.py`** deja la versión más reciente de cada expediente, agrupa las empresas por NIF normalizado y escribe los Parquet: `contratos` y `adjudicaciones` completos, `empresas` y `organos` agregados, `destacadas` para la portada, las adjudicaciones partidas en 128 cubos por empresa (`por_empresa/`) y 128 por órgano (`por_organo/`), y un `resumen.json`.
4. **`web/`** es una página estática (Vite + TypeScript, sin framework). DuckDB-WASM baja cada Parquet solo cuando una vista lo pide: la portada, `empresas`, `organos` y `destacadas`; la ficha de una empresa, su cubo (FNV-1a del NIF, el mismo cálculo en Python y en TypeScript); la de un órgano, el suyo. La búsqueda por el objeto del contrato no baja ninguna tabla entera: el ETL numera las adjudicaciones por importe y las guarda en trozos de 100 (`filas/`, JSON con gzip), y un índice de palabras partido en 128 cubos (`palabras/`) da, por palabra, la lista completa de números. La web baja el cubo de cada palabra buscada, cruza las listas (deben estar todas) y baja solo los trozos de las 30 primeras. `contratos.parquet` y `adjudicaciones.parquet` completos no van a Pages: la Action los sube a la Release `datos` para descargarlos. Lo que escribe la persona va siempre como parámetro de una consulta preparada, nunca pegado en el SQL.

Cada ficha de empresa y de órgano lleva una red empresa–órgano: sus vecinos directos y, unidos con líneas, los de segundo grado (otras empresas que ganan en los mismos órganos, u otros órganos que contratan a los mismos proveedores). El ETL deja precalculados los 10 mayores proveedores de cada órgano (`red_organo/`) y los 10 mayores órganos de cada empresa (`red_empresa/`), en 128 cubos, así que la red solo baja unos KB. La dibuja `web/src/net.ts`: dos listas de enlaces con un SVG en medio para las líneas; en móvil se quitan las líneas y cada elemento dice con qué números se une.

Cada empresa y cada órgano tiene un canal RSS con sus 5 últimas adjudicaciones (`feeds/empresa/{NIF}.xml` y `feeds/organo/{id}.xml`, donde `id` son los 16 primeros caracteres hexadecimales del SHA-1 del nombre, calculado igual en Python y en TypeScript), y `feeds/mayores.xml` lista las 30 mayores de la semana. La ficha enseña el enlace y lo anuncia con `<link rel="alternate">` para que el lector de RSS lo encuentre solo. Son decenas de miles de ficheros pequeños: con noviembre de 2026, 40.727 canales y 58 MB. Por eso llevan solo 5 adjudicaciones cada uno: los lectores miran a diario y la Action los rehace cada noche. La Action avisa si el sitio pasa de 900 MB.

La web está en español y en inglés (`#/en/…`, con rutas `search`, `company`, `authority` y `method`; `web/src/i18n.ts`). Los nombres de empresas y órganos y los objetos de los contratos se muestran tal como se publican, en español; los códigos oficiales (tipo de contrato, procedimiento) llevan traducción en `web/src/codes.ts`. Un navegador que no está en español entra directamente en la versión en inglés.

No hay servidor, ni base de datos, ni registro de búsquedas, ni coste.

## Decisiones

- **Sin backend.** Los datos cambian una vez al día y son públicos: un servidor encendido solo añadiría coste y un sitio por donde romperse. DuckDB en el navegador agrega sobre todas las adjudicaciones sin pedir nada más al servidor.
- **Agrupar por NIF, no por nombre.** La misma empresa aparece como «EULEN, S.A.», «EULEN SA» o «Eulen S.A.». El NIF se normaliza (mayúsculas, sin guiones, sin prefijo `ES`) y se muestra el nombre más frecuente, avisando si hay variantes.
- **La última versión de cada expediente.** Un expediente se publica una vez por cada cambio de estado; se queda la entrada con la fecha de actualización más reciente.
- **Nada corregido ni estimado.** Los importes son los que publica cada órgano. Si hay un error de origen, se ve. Las fechas imposibles (futuras o anteriores a 2000) no entran en los gráficos por mes, pero el registro sigue ahí.
- **«Una sola oferta» es una señal, no una acusación.** La web lo dice donde aparece y lo explica en *Método*.
- **Un ZIP a medias no rompe nada.** `build.py` lee las cabeceras locales del ZIP en orden, así que procesa todos los ficheros completos de una descarga cortada.

## En local

```sh
pip install -r etl/requirements.txt
python etl/download.py --desde 2026 --dir datos/zip
python etl/build.py datos/zip/*.zip --out web/public/data
python -m unittest discover -s etl -p 'test_*.py'

cd web
npm install
npm run dev
```

## Publicación

La Action [`datos.yml`](.github/workflows/datos.yml) hace todo lo anterior cada noche y publica en GitHub Pages. En el repositorio, *Settings → Pages → Source: GitHub Actions*. Para un dominio propio, se añade en *Settings → Pages → Custom domain* y un registro CNAME en el DNS.

## Límites conocidos

- **Lectura por rangos.** Con DuckDB-WASM 1.33 cada Parquet se baja entero la primera vez que se consulta, aunque el servidor admite `Range` (medido en local con un servidor que registra cada petición; se probaron `registerFileURL` con y sin `directIO`, `reliableHeadRequests` y `read_parquet` sobre la URL). Por eso las adjudicaciones van partidas en cubos por empresa y por órgano, y nada se carga hasta que hace falta. Por la misma razón, la búsqueda por objeto usa su propio índice de palabras (ver arriba).
- **Tamaño y tiempo.** Medido con el ZIP de noviembre de 2026 (192 MB, 122 ficheros ATOM, 60.554 entradas): el ETL tarda 39 s y salen 39.375 expedientes y 31.655 adjudicaciones. `adjudicaciones.parquet` ocupa 1,9 MB (solo las columnas que usa la web y el enlace oficial guardado como su `idEvl`) y cada cubo de empresa, unos 90 KB. `DESDE` en la Action controla cuántos años se publican; la Action imprime el tamaño de cada fichero.

## Alcance

Incluye las tres fuentes: Plataforma, plataformas autonómicas agregadas y contratos menores (`download.py --fuentes`). Con el mes de noviembre de 2026 no comparten ningún expediente ni ningún par órgano-expediente. Juntas, ese mes dan 103.008 expedientes y 98.962 adjudicaciones (68 s de ETL; `adjudicaciones.parquet` 6,3 MB, `contratos.parquet` 9,4 MB). Ese mes ocupa 34 MB en Pages (índice y trozos de la búsqueda, cubos de empresas y órganos), y una búsqueda baja unos cientos de KB. GitHub Pages admite sitios de hasta 1 GB, así que la web cabe para unos dos años con las tres fuentes; el histórico completo (Plataforma desde 2012, agregadas desde 2016, menores desde 2018) no cabe en Pages gratis. `DESDE` es el año en curso; los Parquet completos de la Release sí pueden llevar más años.

Datos reutilizados según la Ley 37/2007 de reutilización de la información del sector público. No es una web oficial.
