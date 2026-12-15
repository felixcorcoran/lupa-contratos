# Lo que falta y solo puedes hacer tú

Todo el código está hecho y probado con datos reales (un mes de la Plataforma). Estos pasos necesitan tu cuenta.

## 1. Repositorio propio (5 min)

La Lupa está dentro del repositorio del portfolio, en `lupa-contratos/`, porque desde esta sesión solo podía escribir ahí. Para sacarla a su repositorio:

```bash
gh repo create felixcorcoran/lupa-contratos --public
```

```bash
git clone https://github.com/felixcorcoran/Portfolio.git /tmp/portfolio && cd /tmp/portfolio && git checkout claude/pensive-shannon-9qq93z
```

```bash
cp -r /tmp/portfolio/lupa-contratos ~/lupa-contratos && cd ~/lupa-contratos && git init -b main && git add . && git commit -m "Lupa de contratos" && git remote add origin https://github.com/felixcorcoran/lupa-contratos.git && git push -u origin main
```

Después, en el portfolio, borra la carpeta `lupa-contratos/` antes de fusionar (o pídemelo).

## 2. Publicar en GitHub Pages (2 min)

En el repositorio nuevo: **Settings → Pages → Source: GitHub Actions**. Luego **Actions → Datos y publicación → Run workflow**. La primera ejecución baja todo desde 2025 (variable `DESDE` en `.github/workflows/datos.yml`): tarda bastante más que las siguientes, que solo bajan lo nuevo.

Comprueba en el registro de la Action el tamaño de `web/public/data`: GitHub Pages admite sitios de hasta 1 GB. La portada baja `empresas`, `organos` y `destacadas`; cada ficha, un cubo de `por_empresa/` o `por_organo/`; y la búsqueda por objeto, `adjudicaciones.parquet` entero (ver «Límites conocidos» en el README). Mira en el registro cuánto pesa ese último: si pasa de unos 20 MB, sube `DESDE` al año en curso.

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
