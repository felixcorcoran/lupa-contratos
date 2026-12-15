# Lo que falta y solo puedes hacer tú

Todo el código está hecho y probado con datos reales (un mes de la Plataforma). Estos pasos necesitan tu cuenta.

## 1. Hacer público el repositorio (1 min)

El repositorio `felixcorcoran/lupa-contratos` ya existe con todo el código, pero se creó **privado** (desde la sesión de Claude solo se pueden crear privados). GitHub Pages gratis solo funciona con repositorios públicos, y el portfolio enlaza al código. En **Settings → General → Danger Zone → Change visibility → Public**.

## 2. Publicar en GitHub Pages (2 min)

En el repositorio nuevo: **Settings → Pages → Source: GitHub Actions**. Luego **Actions → Datos y publicación → Run workflow**. (La primera ejecución empezó sola al subir el código; su paso de publicar falla mientras Pages no esté activado: es lo esperado.) La primera ejecución baja las tres fuentes (Plataforma, autonómicas agregadas y contratos menores) desde 2026 (variable `DESDE` en `.github/workflows/datos.yml`): tarda bastante más que las siguientes, que solo bajan lo nuevo.

Comprueba en el registro de la Action el tamaño de `web/public/data`: GitHub Pages admite sitios de hasta 1 GB. La portada baja `empresas`, `organos` y `destacadas`; cada ficha, un cubo de `por_empresa/` o `por_organo/`; y la búsqueda por objeto, `adjudicaciones.parquet` entero (ver «Límites conocidos» en el README). Mira en el registro cuánto pesa ese último: con las tres fuentes, cada mes suma unos 6 MB a `adjudicaciones.parquet`, así que el año en curso ronda los 70 MB. Es demasiado para que la búsqueda lo baje entero: si la búsqueda va lenta, se puede quitar `menores` con `--fuentes plataforma,agregadas` en `download.py`, hasta partir también la búsqueda.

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

- Partir la búsqueda por objeto en cubos o índices, para poder publicar el histórico completo (Plataforma desde 2012, agregadas desde 2016, menores desde 2018).
- Red empresa–órgano (grafo).
- Alertas por RSS por empresa u órgano.
- Versión en inglés.
- Importes atípicos: en noviembre de 2026, una obra de rehabilitación de Donostiako Etxegintza (fuente agregada) publica 2.357 M€ adjudicados sobre un presupuesto de 2,5 M€, sin fecha. Es la cifra publicada (el Método avisa de que no se corrige nada), pero infla los totales: valorar marcar o excluir de los totales los importes muy por encima del presupuesto.
