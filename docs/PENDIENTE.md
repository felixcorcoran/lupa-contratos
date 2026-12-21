# Lo que falta y solo puedes hacer tú

Todo el código está hecho y probado con datos reales (un mes de la Plataforma). Estos pasos necesitan tu cuenta.

## 1. Hacer público el repositorio (1 min)

El repositorio `felixcorcoran/lupa-contratos` ya existe con todo el código, pero se creó **privado** (desde la sesión de Claude solo se pueden crear privados). GitHub Pages gratis solo funciona con repositorios públicos, y el portfolio enlaza al código. En **Settings → General → Danger Zone → Change visibility → Public**.

## 2. Publicar en GitHub Pages (2 min)

En el repositorio nuevo: **Settings → Pages → Source: GitHub Actions**. Luego **Actions → Datos y publicación → Run workflow**. (La primera ejecución empezó sola al subir el código; su paso de publicar falla mientras Pages no esté activado: es lo esperado.) La primera ejecución baja las tres fuentes (Plataforma, autonómicas agregadas y contratos menores) desde 2026 (variable `DESDE` en `.github/workflows/datos.yml`): tarda bastante más que las siguientes, que solo bajan lo nuevo.

Comprueba en el registro de la Action el tamaño de `web/public/data`: GitHub Pages admite sitios de hasta 1 GB. La portada baja `empresas`, `organos` y `destacadas`; cada ficha, un cubo de `por_empresa/` o `por_organo/`; cada búsqueda, un cubo de `palabras/` por palabra y unos pocos trozos de `filas/`. Con las tres fuentes, cada mes ocupa unos 34 MB, y el año en curso, unos 400 MB. Al empezar 2027, `DESDE: '2026'` sigue sumando meses: antes de que pase de 1 GB, sube `DESDE`. Los Parquet completos van a la Release `datos`, que la Action crea sola (por eso pide `contents: write`).

## 3. Dominio lupa.felixcorcoran.es (5 min)

- En tu DNS: registro **CNAME** `lupa` → `felixcorcoran.github.io`.
- En **Settings → Pages → Custom domain**: `lupa.felixcorcoran.es` y marca *Enforce HTTPS* cuando aparezca.

Si prefieres otro dominio, cámbialo en `src/data/perfil.ts` (portfolio), en `web/index.html` (og:image) y en `docs/linkedin.md`.

## 4. Portfolio y CV

La rama `claude/pensive-shannon-9qq93z` ya trae:
- la tarjeta y el caso completo en Mis trabajos (`src/data/perfil.ts`, captura en `src/assets/projects/lupa.jpg`);
- la Lupa en el CV en lugar de **Diagnóstico web**, que pasa a la línea «Otros» (el CV tiene que caber en una página);
- DuckDB en Habilidades.

**Fusiona solo cuando lupa.felixcorcoran.es responda**: los enlaces del caso y del CV apuntan ahí y al repositorio nuevo. Al fusionar, la Action del CV regenera los PDF.

## 5. LinkedIn

Textos listos en [`linkedin.md`](linkedin.md). Cambia las cifras marcadas con ⟨…⟩ por las del `resumen.json` publicado.

## Siguiente tanda (sin empezar)

- Hecho: la búsqueda por objeto ya va con índice de palabras y no baja ninguna tabla entera. Límite que queda: Pages admite 1 GB y cada mes con las tres fuentes ocupa unos 34 MB, así que la web cabe para unos dos años; el histórico completo solo cabe en las descargas de la Release `datos`.
- Hecho: red empresa–órgano en las fichas.
- Hecho: canales RSS por empresa, por órgano y de las mayores de la semana. Con los canales, el año completo debería quedar en unos 540 MB en Pages; la Action imprime el tamaño y avisa si pasa de 900 MB.
- Hecho: versión en inglés en `#/en`.
- Importes atípicos: en noviembre de 2026, una obra de rehabilitación de Donostiako Etxegintza (fuente agregada) publica 2.357 M€ adjudicados sobre un presupuesto de 2,5 M€, sin fecha. Es la cifra publicada (el Método avisa de que no se corrige nada), pero infla los totales: valorar marcar o excluir de los totales los importes muy por encima del presupuesto.

## Primera ejecución completa (15-12-2026)

La Action ya genera todo: descarga de los 36 ZIP de 2026 de las tres fuentes en 9 min (con caché), ETL en 14 min, web compilada y Parquet completos subidos a la Release `datos`. Solo falla el paso de publicar, con «Creating Pages deployment failed / Not Found», porque Pages aún no está activado (pasos 1 y 2).

- 1.520.326 entradas leídas; 799.745 expedientes, 938.211 adjudicaciones, 173.078 empresas y 15.833 órganos.
- Con una sola oferta (sin menores): 41 %.
- `web/public/data`: 280 MB, por debajo del 1 GB de Pages.
- Release: `adjudicaciones.parquet` 60 MB, `contratos.parquet` 70 MB.

## Publicada (21-12-2026)

Los pasos 1 y 2 están hechos: el repo es público y la Action ya publica en **https://felixcorcoran.github.io/lupa-contratos/**. Comprobado en el navegador: portada en 1 s y listas en 4,5 s (13,7 MB la primera vez, casi todo el motor DuckDB), búsqueda y fichas en 1,3 s (0,7 MB), red y RSS funcionando, sin errores.

- 950.318 adjudicaciones de 811.226 expedientes, 174.602 empresas y 15.849 órganos; 41 % con una sola oferta (sin menores).
- Sitio: 627 MB en 180.196 ficheros, de ellos 170.019 canales RSS. Por debajo del 1 GB, pero en 2027 crecerá: sube `DESDE` cuando la Action avise de que pasa de 900 MB.

Falta el paso 3: el dominio `lupa.felixcorcoran.es` aún no resuelve. Hasta que esté, los enlaces de los canales RSS (que apuntan a ese dominio) y la imagen de `og:image` no funcionan. Si prefieres no usar el dominio, cambia `SITE` en `etl/build.py` y `og:image` en `web/index.html` por la dirección de github.io.

## Dominio (21-12-2026)

`lupa.felixcorcoran.es` ya apunta a GitHub Pages (CNAME en DonDominio) y sirve la Lupa con HTTPS y certificado válido. Comprobado en el navegador: portada, búsqueda, fichas, red y RSS, sin errores; `og.png` y los canales RSS responden en el dominio.

Queda: marcar **Enforce HTTPS** en Settings → Pages en cuanto GitHub lo permita (ahora `http://` no redirige a `https://`). Después, fusionar la rama del portfolio.
