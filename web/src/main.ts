import '@fontsource/instrument-serif/400.css';
import '@fontsource/instrument-serif/400-italic.css';
import '@fontsource-variable/archivo';
import '@fontsource/jetbrains-mono/400.css';
import './style.css';

import { porObjeto } from './search';
import { connect, query, tables, type Row } from './db';
import { code, ESTADO, PROCEDIMIENTO, TIPO } from './codes';

const app = document.querySelector<HTMLElement>('#app')!;

// ---------- formato ----------

const eur = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0, useGrouping: 'always' } as unknown as Intl.NumberFormatOptions);
const int = new Intl.NumberFormat('es-ES', { useGrouping: 'always' } as unknown as Intl.NumberFormatOptions);
const pct = new Intl.NumberFormat('es-ES', { style: 'percent', maximumFractionDigits: 0 });

function money(v: unknown): string {
	if (v == null) return '—';
	const n = Number(v);
	if (Math.abs(n) >= 1e9) return `${(n / 1e9).toLocaleString('es-ES', { maximumFractionDigits: 1 })} mil M€`;
	if (Math.abs(n) >= 1e6) return `${(n / 1e6).toLocaleString('es-ES', { maximumFractionDigits: 1 })} M€`;
	return eur.format(n);
}
const num = (v: unknown) => (v == null ? '—' : int.format(Number(v)));
/** «1 órgano», «3 órganos». */
const plural = (v: unknown, one: string, many: string) => `${num(v)} ${Number(v) === 1 ? one : many}`;
const share = (v: unknown) => (v == null ? '—' : pct.format(Number(v)));

function esc(v: unknown): string {
	return String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/** Ficha oficial del expediente en la Plataforma, rehecha desde su identificador. */
/** idEvl de la Plataforma, o la URL https de la plataforma autonómica (fuente agregada). */
const fichaUrl = (evl: unknown): string | null => {
	if (typeof evl !== 'string') return null;
	if (/^[A-Za-z0-9%._~-]+$/.test(evl)) return `https://contrataciondelestado.es/wps/poc?uri=deeplink:detalle_licitacion&idEvl=${evl}`;
	try {
		const u = new URL(evl);
		return u.protocol === 'https:' ? u.href : null;
	} catch {
		return null;
	}
};

const empresaHref = (nif: unknown) => `#/empresa/${encodeURIComponent(String(nif))}`;
const organoHref = (name: unknown) => `#/organo/${encodeURIComponent(String(name))}`;

function date(v: unknown): string {
	if (!v) return '—';
	const [y, m, d] = String(v).slice(0, 10).split('-');
	return `${d}/${m}/${y}`;
}

// ---------- piezas ----------

function header(active = ''): string {
	return `
	<header class="top">
		<a href="#/" class="brand" aria-label="Lupa de contratos, inicio">Lupa<em>de contratos</em></a>
		<nav>
			<a href="#/buscar" ${active === 'buscar' ? 'aria-current="page"' : ''}>Buscar</a>
			<a href="#/metodo" ${active === 'metodo' ? 'aria-current="page"' : ''}>Método</a>
		</nav>
	</header>`;
}

function searchBox(value = ''): string {
	return `
	<form class="search" role="search" data-search>
		<label for="q" class="sr-only">Buscar empresa, CIF, órgano o contrato</label>
		<input id="q" name="q" type="search" value="${esc(value)}" autocomplete="off"
			placeholder="Empresa, CIF, órgano u objeto del contrato" />
		<button type="submit">Buscar</button>
	</form>`;
}

function loading(text = 'Consultando los datos…'): string {
	return `<p class="loading" role="status"><span></span>${esc(text)}</p>`;
}

function empty(text: string): string {
	return `<p class="empty">${esc(text)}</p>`;
}

function stat(label: string, value: string, note = ''): string {
	return `<div class="stat"><dt>${esc(label)}</dt><dd>${value}</dd>${note ? `<p>${esc(note)}</p>` : ''}</div>`;
}

function awardsTable(rows: Row[], { showOrgano = true, showEmpresa = true } = {}): string {
	if (!rows.length) return empty('No hay adjudicaciones con estos datos.');
	return `
	<div class="table-wrap"><table>
		<thead><tr>
			<th scope="col">Fecha</th>
			<th scope="col">Contrato</th>
			${showEmpresa ? '<th scope="col">Adjudicataria</th>' : ''}
			${showOrgano ? '<th scope="col">Órgano</th>' : ''}
			<th scope="col" class="n">Ofertas</th>
			<th scope="col" class="n">Importe sin IVA</th>
		</tr></thead>
		<tbody>${rows
			.map(
				(r) => `<tr>
			<td class="mono fecha" data-label="Fecha">${date(r.fecha)}</td>
			<td class="objeto">
				${fichaUrl(r.evl) ? `<a href="${esc(fichaUrl(r.evl))}" target="_blank" rel="noopener" title="Ver el expediente en su plataforma oficial">${esc(r.objeto)}</a>` : esc(r.objeto)}
				<small>${esc(code(TIPO, r.tipo))} · ${esc(code(PROCEDIMIENTO, r.procedimiento))}${r.lote ? ` · Lote ${esc(r.lote)}` : ''}</small>
			</td>
			${showEmpresa ? `<td data-label="Adjudicataria"><a href="${empresaHref(r.adjudicatario_nif)}">${esc(r.adjudicatario)}</a></td>` : ''}
			${showOrgano ? `<td data-label="Órgano"><a href="${organoHref(r.organo)}">${esc(r.organo)}</a></td>` : ''}
			<td class="n ${r.ofertas === 1 ? 'flag' : ''}" data-label="Ofertas">${num(r.ofertas)}</td>
			<td class="n mono" data-label="Importe sin IVA">${money(r.importe)}</td>
		</tr>`,
			)
			.join('')}</tbody>
	</table></div>`;
}

/** Barras por mes, en SVG, con el importe en el título de cada barra. */
function monthlyChart(found: Row[]): string {
	if (found.length < 2) return '';
	// Todos los meses entre el primero y el último, también los vacíos: si no, el eje engaña.
	const byMonth = new Map(found.map((r) => [String(r.mes), r]));
	const rows: Row[] = [];
	let [y, m] = String(found[0].mes).split('-').map(Number);
	const last = String(found.at(-1)!.mes);
	for (let guard = 0; guard < 600; guard++) {
		const key = `${y}-${String(m).padStart(2, '0')}`;
		rows.push(byMonth.get(key) ?? { mes: key, n: 0, importe: 0 });
		if (key === last) break;
		if (++m > 12) {
			m = 1;
			y++;
		}
	}
	const max = Math.max(...rows.map((r) => Number(r.importe) || 0)) || 1;
	const w = 100 / rows.length;
	const bars = rows
		.map((r, i) => {
			const h = Math.max(1, ((Number(r.importe) || 0) / max) * 100);
			return `<rect x="${i * w + w * 0.15}" y="${100 - h}" width="${w * 0.7}" height="${h}"><title>${esc(r.mes)}: ${money(r.importe)} en ${num(r.n)} adjudicaciones</title></rect>`;
		})
		.join('');
	return `
	<figure class="chart">
		<svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Importe adjudicado por mes">${bars}</svg>
		<figcaption><span>${esc(rows[0].mes)}</span><span>Importe adjudicado por mes</span><span>${esc(rows.at(-1)!.mes)}</span></figcaption>
	</figure>`;
}

// ---------- vistas ----------

type Resumen = {
	contratos: number;
	adjudicaciones: number;
	importe: number;
	empresas: number;
	organos: number;
	desde: string;
	hasta: string;
	oferta_unica: number;
	generado: string;
	fuentes: string[];
};

let resumen: Promise<Resumen> | null = null;
const getResumen = (): Promise<Resumen> => (resumen ??= fetch("data/resumen.json").then((r) => r.json() as Promise<Resumen>));

const AWARD_COLS = `strftime(fecha, '%Y-%m-%d') AS fecha, objeto, tipo, procedimiento, lote, evl,
	adjudicatario, adjudicatario_nif, organo, ofertas, importe, fuente`;

/** Baja: cuánto por debajo del presupuesto se adjudicó. Solo expedientes sin
 * lotes (el presupuesto es del expediente entero) y con importes coherentes. */
const BAJA = (where: string, table: string) =>
	`SELECT median(1 - importe / presupuesto) AS baja, count(*) AS n FROM ${table}
	WHERE ${where} AND coalesce(lote, '') = '' AND presupuesto > 0 AND importe > 0 AND importe <= presupuesto`;

/** Lo que una vista deja por hacer después de pintarse (p. ej. rellenar listas). */
let afterRender: (() => Promise<void>) | null = null;

function fill(slot: string, html: string) {
	const el = app.querySelector<HTMLElement>(`[data-slot="${slot}"]`);
	if (el) {
		el.innerHTML = html;
		el.removeAttribute('aria-busy');
	}
}

const placeholder = (slot: string) =>
	`<div data-slot="${slot}" aria-busy="true"><p class="pending">Consultando los datos…</p></div>`;

async function home(): Promise<string> {
	const r = await getResumen();
	afterRender = async () => {
		const [E, O, D] = await Promise.all([tables.empresas(), tables.organos(), tables.destacadas()]);
		const [top, solo, grandes] = await Promise.all([
			query(`SELECT nif, nombre, adjudicaciones, importe, organos FROM ${E} ORDER BY importe DESC NULLS LAST LIMIT 8`),
			query(`SELECT organo, adjudicaciones, oferta_unica, importe FROM ${O}
				WHERE adjudicaciones >= 10 AND oferta_unica IS NOT NULL
				ORDER BY oferta_unica DESC, adjudicaciones DESC LIMIT 8`),
			query(`SELECT ${AWARD_COLS} FROM ${D} ORDER BY importe DESC NULLS LAST`),
		]);
		fill('top', `<ol class="rank">${top
			.map(
				(e, i) => `<li><span class="pos">${i + 1}</span><a href="${empresaHref(e.nif)}">${esc(e.nombre)}</a>
				<span class="meta">${plural(e.adjudicaciones, 'adjudicación', 'adjudicaciones')} · ${plural(e.organos, 'órgano', 'órganos')}</span>
				<span class="val">${money(e.importe)}</span></li>`,
			)
			.join('')}</ol>`);
		fill('solo', `<ol class="rank">${solo
			.map(
				(o, i) => `<li><span class="pos">${i + 1}</span><a href="${organoHref(o.organo)}">${esc(o.organo)}</a>
				<span class="meta">${plural(o.adjudicaciones, 'adjudicación', 'adjudicaciones')} · ${money(o.importe)}</span>
				<span class="val">${share(o.oferta_unica)}</span></li>`,
			)
			.join('')}</ol>`);
		fill('grandes', awardsTable(grandes));
	};
	return `
	${header()}
	<main id="main">
		<section class="hero">
			<p class="kicker">Contratación pública en España · datos abiertos</p>
			<h1>¿Quién gana los <em>contratos públicos</em>?</h1>
			<p class="lede">Busca una empresa por su nombre o su CIF y mira qué le han adjudicado, quién se lo ha adjudicado y cuántas empresas compitieron. Todo sale de los datos abiertos de la Plataforma de Contratación del Sector Público, de las plataformas autonómicas y de los contratos menores.</p>
			${searchBox()}
		</section>
		<dl class="stats">
			${stat('Adjudicaciones', num(r.adjudicaciones), `de ${num(r.contratos)} expedientes`)}
			${stat('Importe adjudicado', money(r.importe), 'sin IVA, tal como lo publica cada órgano; cada importe cuenta una vez')}
			${stat('Con una sola oferta', share(r.oferta_unica), 'de las adjudicaciones que dicen cuántas ofertas hubo')}
			${stat('Empresas', num(r.empresas), `y ${num(r.organos)} órganos de contratación`)}
		</dl>
		<p class="coverage">Datos de ${esc(r.fuentes.length)} fichero${r.fuentes.length === 1 ? '' : 's'} mensual${r.fuentes.length === 1 ? '' : 'es'} · adjudicaciones fechadas hasta el ${date(r.hasta)} · <a href="#/metodo">qué incluye y qué no</a></p>

		<div class="grid2">
			<section>
				<h2>Las que más importe suman</h2>
				${placeholder('top')}
			</section>
			<section>
				<h2>Órganos donde más se adjudica con una sola oferta</h2>
				<p class="note">Con 10 adjudicaciones o más. Una sola oferta no es una irregularidad: es una señal para mirar el expediente.</p>
				${placeholder('solo')}
			</section>
		</div>

		<section>
			<h2>Las adjudicaciones más grandes del último mes con datos</h2>
			${placeholder('grandes')}
		</section>
	</main>`;
}

async function search(q: string): Promise<string> {
	const term = q.trim();
	if (!term) {
		return `${header('buscar')}<main id="main" class="narrow"><h1 class="page">Buscar</h1>${searchBox()}
		<p class="note">Escribe el nombre de una empresa, su CIF (B12345678), un órgano («Ayuntamiento de Málaga») o palabras del objeto del contrato («limpieza viaria»).</p></main>`;
	}
	const like = `%${term}%`;
	const nif = term.toUpperCase().replace(/[^A-Z0-9]/g, '');
	const [E, O] = await Promise.all([tables.empresas(), tables.organos()]);
	const [empresas, organos, hits] = await Promise.all([
		query(
			`SELECT nif, nombre, adjudicaciones, importe FROM ${E}
			WHERE nif = ? OR nombre ILIKE ? ORDER BY (nif = ?) DESC, importe DESC NULLS LAST LIMIT 20`,
			nif, like, nif,
		),
		query(`SELECT organo, adjudicaciones, importe FROM ${O} WHERE organo ILIKE ? ORDER BY importe DESC NULLS LAST LIMIT 20`, like),
		porObjeto(term, 30),
	]);
	const list = (rows: Row[], fn: (r: Row) => string) =>
		rows.length ? `<ul class="hits">${rows.map(fn).join('')}</ul>` : empty('Nada con ese texto.');
	return `
	${header('buscar')}
	<main id="main">
		<h1 class="page">Resultados para «${esc(term)}»</h1>
		${searchBox(term)}
		<div class="grid2">
			<section><h2>Empresas <span class="count">${empresas.length}${empresas.length === 20 ? '+' : ''}</span></h2>
				${list(empresas, (e) => `<li><a href="${empresaHref(e.nif)}">${esc(e.nombre)}</a><span class="meta mono">${esc(e.nif)}</span><span class="val">${money(e.importe)}</span></li>`)}
			</section>
			<section><h2>Órganos <span class="count">${organos.length}${organos.length === 20 ? '+' : ''}</span></h2>
				${list(organos, (o) => `<li><a href="${organoHref(o.organo)}">${esc(o.organo)}</a><span class="meta">${plural(o.adjudicaciones, 'adjudicación', 'adjudicaciones')}</span><span class="val">${money(o.importe)}</span></li>`)}
			</section>
		</div>
		<section><h2>Contratos que lo mencionan <span class="count">${num(hits.total)}</span></h2>
			${
				!hits.palabras.length
					? empty('Para buscar en el objeto del contrato, escribe palabras de tres letras o más.')
					: hits.total
						? `${hits.total > hits.filas.length ? `<p class="note">Las ${num(hits.filas.length)} de mayor importe de ${plural(hits.total, 'adjudicación', 'adjudicaciones')} cuyo objeto tiene ${hits.palabras.length > 1 ? 'todas estas palabras' : 'esta palabra'}: ${hits.palabras.map((w) => `«${esc(w)}»`).join(', ')}.</p>` : ''}${awardsTable(hits.filas)}`
						: empty(`Ningún objeto de contrato tiene ${hits.palabras.length > 1 ? 'todas estas palabras' : 'esa palabra'}: ${hits.palabras.map((w) => `«${w}»`).join(', ')}.`)
			}
		</section>
	</main>`;
}

async function empresa(nif: string): Promise<string> {
	const [E, A] = await Promise.all([tables.empresas(), tables.deEmpresa(nif)]);
	const [e] = await query(`SELECT *, strftime(primera, '%Y-%m-%d') AS d1, strftime(ultima, '%Y-%m-%d') AS d2 FROM ${E} WHERE nif = ?`, nif);
	if (!e) return `${header()}<main id="main" class="narrow"><h1 class="page">No está en los datos</h1>${empty(`No hay adjudicaciones a ${nif} en los datos cargados.`)}${searchBox()}</main>`;
	const [nombres, organos, meses, lista, [baja]] = await Promise.all([
		query(`SELECT adjudicatario AS nombre, count(*) AS n FROM ${A} WHERE adjudicatario_nif = ? GROUP BY 1 ORDER BY 2 DESC`, nif),
		query(
			`SELECT organo, count(*) AS n, sum(importe) AS importe,
				sum(importe) / (SELECT sum(importe) FROM ${A} WHERE adjudicatario_nif = ?) AS peso
			FROM ${A} WHERE adjudicatario_nif = ? GROUP BY 1 ORDER BY importe DESC NULLS LAST LIMIT 12`,
			nif, nif,
		),
		query(
			`SELECT strftime(date_trunc('month', fecha), '%Y-%m') AS mes, count(*) AS n, sum(importe) AS importe
			FROM ${A} WHERE adjudicatario_nif = ? AND fecha <= current_date AND fecha >= DATE '2000-01-01' GROUP BY 1 ORDER BY 1`,
			nif,
		),
		query(`SELECT ${AWARD_COLS} FROM ${A} WHERE adjudicatario_nif = ? ORDER BY fecha DESC NULLS LAST LIMIT 100`, nif),
		query(BAJA('adjudicatario_nif = ?', A), nif),
	]);
	const solo = lista.filter((r) => r.ofertas != null && r.fuente !== 'menores');
	const unica = solo.length ? solo.filter((r) => r.ofertas === 1).length / solo.length : null;
	return `
	${header()}
	<main id="main">
		<p class="kicker">Empresa adjudicataria · <span class="mono">${esc(e.nif)}</span></p>
		<h1 class="page">${esc(e.nombre)}</h1>
		${nombres.length > 1 ? `<details class="note variants"><summary>Aparece con ${nombres.length} nombres distintos para el mismo NIF. Se agrupan por NIF, no por nombre.</summary><ul>${nombres.map((n) => `<li>«${esc(n.nombre)}» <span class="meta">${plural(n.n, 'vez', 'veces')}</span></li>`).join('')}</ul></details>` : ''}
		<dl class="stats">
			${stat('Importe adjudicado', money(e.importe), 'sin IVA')}
			${stat('Adjudicaciones', num(e.adjudicaciones), `${date(e.d1)} – ${date(e.d2)}`)}
			${stat('Órganos distintos', num(e.organos))}
			${stat('Con una sola oferta', share(unica), solo.length ? `en ${num(solo.length)} con nº de ofertas publicado, sin contar menores` : 'no se publicó el nº de ofertas')}
			${stat('Baja mediana', share(baja?.n ? baja.baja : null), baja?.n ? `bajo el presupuesto, en ${plural(baja.n, 'expediente', 'expedientes')} sin lotes` : 'sin expedientes comparables')}
		</dl>
		${monthlyChart(meses)}
		<section>
			<h2>Quién le adjudica</h2>
			<ol class="rank bars">${organos
				.map(
					(o, i) => `<li style="--w:${Math.max(0.02, Number(o.peso) || 0).toFixed(3)}"><span class="pos">${i + 1}</span><a href="${organoHref(o.organo)}">${esc(o.organo)}</a>
					<span class="meta">${plural(o.n, 'adjudicación', 'adjudicaciones')} · ${share(o.peso)} de su importe</span><span class="val">${money(o.importe)}</span></li>`,
				)
				.join('')}</ol>
		</section>
		<section>
			<h2>Adjudicaciones${lista.length === 100 ? ' (las 100 más recientes)' : ''}</h2>
			${awardsTable(lista, { showEmpresa: false })}
		</section>
	</main>`;
}

async function organo(name: string): Promise<string> {
	const [O, A] = await Promise.all([tables.organos(), tables.deOrgano(name)]);
	const [o] = await query(`SELECT * FROM ${O} WHERE organo = ?`, name);
	if (!o) return `${header()}<main id="main" class="narrow"><h1 class="page">No está en los datos</h1>${empty('Ese órgano no aparece en los datos cargados.')}${searchBox()}</main>`;
	const [proveedores, porProc, lista, [baja]] = await Promise.all([
		query(
			`SELECT adjudicatario_nif AS nif, any_value(adjudicatario) AS nombre, count(*) AS n, sum(importe) AS importe
			FROM ${A} WHERE organo = ? GROUP BY 1 ORDER BY importe DESC NULLS LAST LIMIT 12`,
			name,
		),
		query(
			`SELECT procedimiento, count(*) AS n, sum(importe) AS importe FROM ${A} WHERE organo = ? GROUP BY 1 ORDER BY 2 DESC`,
			name,
		),
		query(`SELECT ${AWARD_COLS} FROM ${A} WHERE organo = ? ORDER BY fecha DESC NULLS LAST LIMIT 100`, name),
		query(BAJA('organo = ?', A), name),
	]);
	// El peso de cada proveedor, sobre el importe del órgano contado una vez por
	// expediente y lote (en acuerdos marco cada empresa lleva el total).
	const total = Number(o.importe) || 0;
	for (const prov of proveedores) prov.peso = total ? Math.min(1, (Number(prov.importe) || 0) / total) : null;
	const top = proveedores[0];
	return `
	${header()}
	<main id="main">
		<p class="kicker">Órgano de contratación${o.nif ? ` · <span class="mono">${esc(o.nif)}</span>` : ''}</p>
		<h1 class="page">${esc(o.organo)}</h1>
		${o.jerarquia ? `<p class="crumbs">${esc(o.jerarquia)}</p>` : ''}
		<dl class="stats">
			${stat('Importe adjudicado', money(o.importe), 'sin IVA')}
			${stat('Adjudicaciones', num(o.adjudicaciones), `de ${num(o.expedientes)} expedientes`)}
			${stat('Con una sola oferta', share(o.oferta_unica), 'de las que publican el nº de ofertas')}
			${stat('Al primer proveedor', share(top?.peso), top ? String(top.nombre) : '')}
			${stat('Baja mediana', share(baja?.n ? baja.baja : null), baja?.n ? `bajo el presupuesto, en ${plural(baja.n, 'expediente', 'expedientes')} sin lotes` : 'sin expedientes comparables')}
		</dl>
		<div class="grid2">
			<section>
				<h2>A quién adjudica</h2>
				<ol class="rank bars">${proveedores
					.map(
						(p, i) => `<li style="--w:${Math.max(0.02, Number(p.peso) || 0).toFixed(3)}"><span class="pos">${i + 1}</span><a href="${empresaHref(p.nif)}">${esc(p.nombre)}</a>
						<span class="meta">${plural(p.n, 'adjudicación', 'adjudicaciones')} · ${share(p.peso)}</span><span class="val">${money(p.importe)}</span></li>`,
					)
					.join('')}</ol>
			</section>
			<section>
				<h2>Cómo adjudica</h2>
				<ul class="hits">${porProc
					.map((p) => `<li><span>${esc(code(PROCEDIMIENTO, p.procedimiento))}</span><span class="meta">${plural(p.n, 'adjudicación', 'adjudicaciones')}</span><span class="val">${money(p.importe)}</span></li>`)
					.join('')}</ul>
			</section>
		</div>
		<section>
			<h2>Adjudicaciones${lista.length === 100 ? ' (las 100 más recientes)' : ''}</h2>
			${awardsTable(lista, { showOrgano: false })}
		</section>
	</main>`;
}

async function metodo(): Promise<string> {
	const r = await getResumen();
	return `
	${header('metodo')}
	<main id="main" class="narrow prose">
		<h1 class="page">Método</h1>
		<p class="lede">La Lupa no interpreta ni acusa: ordena lo que los propios órganos publican para que se pueda buscar y comparar.</p>

		<h2>De dónde salen los datos</h2>
		<p>De los tres conjuntos de datos abiertos de contratación que el Ministerio de Hacienda publica en ficheros ZIP con formato ATOM/CODICE: las licitaciones de los perfiles del contratante alojados en la Plataforma de Contratación del Sector Público, las de las plataformas autonómicas que se agregan a ella (Cataluña, País Vasco, Andalucía, Madrid, Galicia, Navarra, La Rioja…) y los contratos menores. Los tres conjuntos no comparten expedientes, así que se suman sin contar nada dos veces. Esta versión usa: ${r.fuentes.map((f) => `<code>${esc(f)}</code>`).join(', ')}. Generada el ${date(r.generado)}.</p>

		<h2>Qué incluye y qué no</h2>
		<ul>
			<li>En los expedientes de plataformas autonómicas, el enlace lleva a la ficha en esa plataforma.</li>
			<li>La búsqueda en el objeto del contrato busca palabras enteras de tres letras o más, sin distinguir mayúsculas ni tildes, y muestra primero las de mayor importe. El número junto al título cuenta todas las que tienen todas las palabras.</li>
			<li>La baja mediana compara el importe adjudicado con el presupuesto base de licitación, sin IVA. Solo cuenta expedientes sin lotes (el presupuesto es del expediente entero) y con importe entre cero y el presupuesto.</li>
			<li>El porcentaje de adjudicaciones con una sola oferta no cuenta los contratos menores, que se adjudican sin concurrencia por definición.</li>
			<li>Un mismo expediente se publica muchas veces, una por cada cambio de estado. Se guarda solo la versión más reciente.</li>
			<li>Una adjudicación es cada resultado con empresa ganadora identificada por NIF. Un expediente con lotes puede tener varias.</li>
			<li>Las empresas se agrupan por NIF, normalizado (mayúsculas, sin espacios ni guiones). Si una empresa aparece con nombres distintos, se muestra el más frecuente y se avisa.</li>
			<li>El importe es el adjudicado sin IVA, tal como lo publica cada órgano. Si un órgano publica una cifra con un error, aquí se ve ese error: no se corrige ni se estima nada.</li>
			<li>En un acuerdo marco con varias empresas, el órgano suele publicar el mismo importe total para cada una. En la ficha de cada empresa se ve ese importe tal cual; en los totales y en la ficha del órgano, cada importe se cuenta una sola vez por expediente y lote, para no sumarlo varias veces.</li>
			<li>Las adjudicaciones con fecha futura o anterior al año 2000, que son errores de origen, no cuentan para los gráficos por mes.</li>
		</ul>

		<h2>Cómo leer «una sola oferta»</h2>
		<p>Es el porcentaje de adjudicaciones en las que el órgano declaró haber recibido una única oferta, sobre las que publican ese dato. Hay motivos legítimos (mercados con pocos proveedores, prórrogas, exclusividad técnica), así que es una señal para revisar el expediente, no una conclusión.</p>

		<h2>Descargar los datos</h2>
		<p>En Parquet: <a href="https://github.com/felixcorcoran/lupa-contratos/releases/download/datos/contratos.parquet">expedientes</a> (la última versión de cada uno) y <a href="https://github.com/felixcorcoran/lupa-contratos/releases/download/datos/adjudicaciones.parquet">adjudicaciones</a> completos, que se actualizan cada noche en GitHub; y los que consulta esta página, <a href="data/empresas.parquet" download>empresas</a> y <a href="data/organos.parquet" download>órganos</a>, y el <a href="data/resumen.json">resumen</a>. Se abren con DuckDB, Python o cualquier herramienta que lea Parquet.</p>

		<h2>Cómo funciona</h2>
		<p>Una tarea programada en GitHub Actions descarga los ZIP, extrae cada expediente y lo guarda en ficheros Parquet. Esta página los consulta desde tu navegador con DuckDB compilado a WebAssembly, que se descargan una vez al entrar; a partir de ahí, cada búsqueda se resuelve en tu propio navegador. No hay servidor ni base de datos ni registro de lo que buscas, y no cuesta nada mantenerla.</p>
	</main>`;
}

// ---------- rutas ----------

async function route() {
	const [path, qs = ''] = (location.hash.slice(1) || '/').split('?');
	const parts = path.split('/').filter(Boolean).map((p) => decodeURIComponent(p));
	let view: Promise<string>;
	let title = 'Lupa de contratos';
	if (parts[0] === 'buscar') {
		const q = new URLSearchParams(qs).get('q') ?? '';
		view = search(q);
		title = q ? `${q} · Buscar · Lupa de contratos` : 'Buscar · Lupa de contratos';
	} else if (parts[0] === 'empresa' && parts[1]) {
		view = empresa(parts.slice(1).join('/'));
		title = `Empresa ${parts[1]} · Lupa de contratos`;
	} else if (parts[0] === 'organo' && parts[1]) {
		view = organo(parts.slice(1).join('/'));
		title = `${parts.slice(1).join('/')} · Lupa de contratos`;
	} else if (parts[0] === 'metodo') {
		view = metodo();
		title = 'Método · Lupa de contratos';
	} else {
		view = home();
	}
	document.title = title;
	app.setAttribute('aria-busy', 'true');
	if (!app.querySelector('main')) app.innerHTML = `${header()}<main id="main">${loading('Cargando el motor de consultas…')}</main>`;
	else app.querySelector('main')!.insertAdjacentHTML('afterbegin', loading());
	try {
		afterRender = null;
		app.innerHTML = await view;
		const after = afterRender as (() => Promise<void>) | null;
		if (after) {
			afterRender = null;
			after().catch((err) => {
				console.error(err);
				app.querySelectorAll('[data-slot]').forEach((el) => (el.innerHTML = '<p class="empty">No se han podido leer los datos.</p>'));
			});
		}
	} catch (err) {
		console.error(err);
		app.innerHTML = `${header()}<main id="main" class="narrow"><h1 class="page">No se han podido leer los datos</h1>
		<p>${esc(err instanceof Error ? err.message : err)}</p><p><a href="#/">Volver al inicio</a></p></main>`;
	}
	app.removeAttribute('aria-busy');
	window.scrollTo({ top: 0 });
	const h1 = app.querySelector<HTMLElement>('h1');
	if (h1 && location.hash.length > 2) {
		h1.tabIndex = -1;
		h1.focus({ preventScroll: true });
	}
}

app.addEventListener('submit', (ev) => {
	const form = (ev.target as HTMLElement).closest('[data-search]') as HTMLFormElement | null;
	if (!form) return;
	ev.preventDefault();
	const q = new FormData(form).get('q')?.toString().trim() ?? '';
	location.hash = `#/buscar?q=${encodeURIComponent(q)}`;
});

window.addEventListener('hashchange', route);
// El motor arranca ya, mientras se pinta la portada con el resumen.
connect().catch(() => {});
route();
