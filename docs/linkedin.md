# Lupa de contratos · textos para LinkedIn

Antes de publicar, cambia las cifras marcadas con ⟨…⟩ por las de `resumen.json` de la versión publicada (la Action lo genera cada noche). Las de abajo salen solo de noviembre de 2026 (39.375 expedientes, 31.655 adjudicaciones) y no valen para el total.

---

## Publicación (español)

¿Quién gana los contratos públicos en España?

Todos se publican. Pero si quieres saber qué le ha adjudicado un ayuntamiento a una empresa, y si compitió alguien más, te encuentras con ZIP mensuales de ficheros ATOM en formato CODICE, cada expediente repetido una vez por cada cambio de estado y la misma empresa escrita de cinco maneras.

Así que he construido la Lupa de contratos: buscas una empresa por su nombre o su CIF, un órgano o lo que se contrató, y ves cuánto se le ha adjudicado, quién, con qué procedimiento y cuántas ofertas hubo.

Cómo está hecha:
🔹 Una GitHub Action baja cada noche los ZIP de Hacienda y un ETL en Python los convierte a Parquet: la última versión de cada expediente y las empresas agrupadas por NIF, no por nombre.
🔹 No hay servidor ni base de datos. DuckDB compilado a WebAssembly consulta los Parquet en el propio navegador: cada búsqueda se resuelve en tu máquina.
🔹 Nada corregido ni estimado: si un órgano publica un importe con un error, se ve. Y «una sola oferta» se presenta como una señal para mirar el expediente, no como una acusación.
🔹 Coste: 0 €.

En los datos cargados, el ⟨40 %⟩ de las adjudicaciones que dicen cuántas ofertas hubo se resolvieron con una sola.

👉 ⟨lupa.felixcorcoran.es⟩
Código: github.com/felixcorcoran/lupa-contratos

#DatosAbiertos #Transparencia #DuckDB #Python #WebAssembly #ContrataciónPública

---

## Publicación (inglés)

Who wins public contracts in Spain?

They’re all published, but as monthly ZIPs of ATOM files in CODICE format, with each record repeated once per status change and the same company spelled five different ways.

So I built Lupa de contratos: search a company by name or tax ID, a public body or a contract subject, and see what was awarded, by whom, through which procedure and with how many bids.

How it works:
🔹 A nightly GitHub Action downloads the Treasury’s ZIPs and a Python ETL turns them into Parquet: the latest version of each record, companies grouped by tax ID rather than by name.
🔹 No server, no database. DuckDB compiled to WebAssembly queries the Parquet files right in the browser: every search runs on your own machine.
🔹 Nothing corrected or estimated, and a “single bid” is shown as a signal to check the record, not an accusation.
🔹 Running cost: €0.

👉 ⟨lupa.felixcorcoran.es⟩
Code: github.com/felixcorcoran/lupa-contratos

#OpenData #Transparency #DuckDB #Python #WebAssembly

---

## Sección «Proyectos» del perfil

**Nombre:** Lupa de contratos

**Descripción (ES):**
Web pública para consultar la contratación pública en España: buscas una empresa por nombre o CIF, o un órgano de contratación, y ves qué se ha adjudicado, a quién, por cuánto, con qué procedimiento y cuántas ofertas hubo. Un ETL en Python, programado en GitHub Actions, convierte cada noche los datos abiertos de contratación del Ministerio de Hacienda (Plataforma de Contratación del Sector Público, plataformas autonómicas agregadas y contratos menores; ATOM/CODICE) a Parquet. La web consulta esos ficheros desde el navegador con DuckDB-WASM, sin servidor ni base de datos, con coste cero.

**Description (EN):**
Public website to explore public procurement in Spain: search a company by name or tax ID, or a public body, and see what was awarded, to whom, for how much, through which procedure and with how many bids. A Python ETL scheduled on GitHub Actions turns the Public Sector Procurement Platform’s open data (ATOM/CODICE) into Parquet every night. The site queries those files in the browser with DuckDB-WASM, with no server or database and zero running cost.

**Aptitudes:** Python · DuckDB · Apache Parquet · TypeScript · WebAssembly · GitHub Actions · ETL · Datos abiertos

**Enlace:** ⟨https://lupa.felixcorcoran.es⟩

---

## Titular (opcional, si quieres sumar «datos»)

Desarrollador Full-Stack · Integración de IA, automatización y datos abiertos · Python, TypeScript, Spring Boot
