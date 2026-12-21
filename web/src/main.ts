import '@fontsource/instrument-serif/400.css';
import '@fontsource/instrument-serif/400-italic.css';
import '@fontsource-variable/archivo';
import '@fontsource/jetbrains-mono/400.css';
import './style.css';

import { announce, empresaFeed, mayoresFeed, organoFeed } from './feeds';
import { drawNet, netHtml, orderRight, type NetRight } from './net';
import { porObjeto } from './search';
import { connect, query, tables, type Row } from './db';
import { code, PROCEDIMIENTO, TIPO } from './codes';
import { href, lang, parse, setLang, t, type Kind, type Lang } from './i18n';

const app = document.querySelector<HTMLElement>('#app')!;

// ---------- formato ----------

const LOCALE: Record<Lang, string> = { es: 'es-ES', en: 'en-GB' };
const formats = new Map<string, Intl.NumberFormat>();
/** Un formato de número por idioma, creado una vez. */
function fmt(kind: 'eur' | 'int' | 'pct' | 'dec'): Intl.NumberFormat {
	const key = `${lang}:${kind}`;
	if (!formats.has(key)) {
		const options = {
			eur: { style: 'currency', currency: 'EUR', maximumFractionDigits: 0, useGrouping: 'always' },
			int: { useGrouping: 'always' },
			pct: { style: 'percent', maximumFractionDigits: 0 },
			dec: { maximumFractionDigits: 1 },
		}[kind] as unknown as Intl.NumberFormatOptions;
		formats.set(key, new Intl.NumberFormat(LOCALE[lang], options));
	}
	return formats.get(key)!;
}

function money(v: unknown): string {
	if (v == null) return '—';
	const n = Number(v);
	if (Math.abs(n) >= 1e9) return t(`${fmt('dec').format(n / 1e9)} mil M€`, `€${fmt('dec').format(n / 1e9)}bn`);
	if (Math.abs(n) >= 1e6) return t(`${fmt('dec').format(n / 1e6)} M€`, `€${fmt('dec').format(n / 1e6)}M`);
	return fmt('eur').format(n);
}
const num = (v: unknown) => (v == null ? '—' : fmt('int').format(Number(v)));
/** «1 órgano», «3 órganos». */
const plural = (v: unknown, one: string, many: string) => `${num(v)} ${Number(v) === 1 ? one : many}`;
const share = (v: unknown) => (v == null ? '—' : fmt('pct').format(Number(v)));
/** «Comillas» en español, “quotes” en inglés. */
const quote = (v: string) => t(`«${v}»`, `“${v}”`);
const AWARDS: [string, string] = ['adjudicación', 'adjudicaciones'];
const awards = (v: unknown) => (lang === 'en' ? plural(v, 'award', 'awards') : plural(v, ...AWARDS));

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

const empresaHref = (nif: unknown) => href('empresa', String(nif));
const organoHref = (name: unknown) => href('organo', String(name));

function date(v: unknown): string {
	if (!v) return '—';
	const [y, m, d] = String(v).slice(0, 10).split('-');
	return `${d}/${m}/${y}`;
}

// ---------- piezas ----------

/** La vista en pantalla, para enlazar la misma en el otro idioma. */
let current: { kind?: Kind; arg?: string; qs: string } = { qs: '' };

function header(active = ''): string {
	const other: Lang = lang === 'en' ? 'es' : 'en';
	const switchTo = href(current.kind, current.arg, other) + (current.qs ? `?${current.qs}` : '');
	return `
	<header class="top">
		<a href="${href()}" class="brand" aria-label="${t('Lupa de contratos, inicio', 'Lupa de contratos, home')}">Lupa<em>${t('de contratos', 'public contracts')}</em></a>
		<nav>
			<a href="${href('buscar')}" ${active === 'buscar' ? 'aria-current="page"' : ''}>${t('Buscar', 'Search')}</a>
			<a href="${href('metodo')}" ${active === 'metodo' ? 'aria-current="page"' : ''}>${t('Método', 'Method')}</a>
			<a href="${switchTo}" lang="${other}" hreflang="${other}" class="lang">${other === 'en' ? '<span aria-hidden="true">EN</span><span class="sr-only">English</span>' : '<span aria-hidden="true">ES</span><span class="sr-only">Español</span>'}</a>
		</nav>
	</header>`;
}

function searchBox(value = ''): string {
	return `
	<form class="search" role="search" data-search>
		<label for="q" class="sr-only">${t('Buscar empresa, CIF, órgano o contrato', 'Search a company, tax ID, contracting authority or contract')}</label>
		<input id="q" name="q" type="search" value="${esc(value)}" autocomplete="off"
			placeholder="${t('Empresa, CIF, órgano u objeto del contrato', 'Company, tax ID, authority or subject')}" />
		<button type="submit">${t('Buscar', 'Search')}</button>
	</form>`;
}

function loading(text = t('Consultando los datos…', 'Querying the data…')): string {
	return `<p class="loading" role="status"><span></span>${esc(text)}</p>`;
}

function empty(text: string): string {
	return `<p class="empty">${esc(text)}</p>`;
}

function stat(label: string, value: string, note = ''): string {
	return `<div class="stat"><dt>${esc(label)}</dt><dd>${value}</dd>${note ? `<p>${esc(note)}</p>` : ''}</div>`;
}

function awardsTable(rows: Row[], { showOrgano = true, showEmpresa = true } = {}): string {
	if (!rows.length) return empty(t('No hay adjudicaciones con estos datos.', 'No awards in this data.'));
	const L = {
		fecha: t('Fecha', 'Date'),
		contrato: t('Contrato', 'Contract'),
		empresa: t('Adjudicataria', 'Winner'),
		organo: t('Órgano', 'Authority'),
		ofertas: t('Ofertas', 'Bids'),
		importe: t('Importe sin IVA', 'Amount excl. VAT'),
	};
	return `
	<div class="table-wrap"><table>
		<thead><tr>
			<th scope="col">${L.fecha}</th>
			<th scope="col">${L.contrato}</th>
			${showEmpresa ? `<th scope="col">${L.empresa}</th>` : ''}
			${showOrgano ? `<th scope="col">${L.organo}</th>` : ''}
			<th scope="col" class="n">${L.ofertas}</th>
			<th scope="col" class="n">${L.importe}</th>
		</tr></thead>
		<tbody>${rows
			.map(
				(r) => `<tr>
			<td class="mono fecha" data-label="${L.fecha}">${date(r.fecha)}</td>
			<td class="objeto">
				${fichaUrl(r.evl) ? `<a href="${esc(fichaUrl(r.evl))}" target="_blank" rel="noopener" title="${t('Ver el expediente en su plataforma oficial', 'See the record on its official platform')}">${esc(r.objeto)}</a>` : esc(r.objeto)}
				<small>${esc(code(TIPO, r.tipo))} · ${esc(code(PROCEDIMIENTO, r.procedimiento))}${r.lote ? ` · ${t('Lote', 'Lot')} ${esc(r.lote)}` : ''}</small>
			</td>
			${showEmpresa ? `<td data-label="${L.empresa}"><a href="${empresaHref(r.adjudicatario_nif)}">${esc(r.adjudicatario)}</a></td>` : ''}
			${showOrgano ? `<td data-label="${L.organo}"><a href="${organoHref(r.organo)}">${esc(r.organo)}</a></td>` : ''}
			<td class="n ${r.ofertas === 1 ? 'flag' : ''}" data-label="${L.ofertas}">${num(r.ofertas)}</td>
			<td class="n mono" data-label="${L.importe}">${money(r.importe)}</td>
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
			return `<rect x="${i * w + w * 0.15}" y="${100 - h}" width="${w * 0.7}" height="${h}"><title>${esc(r.mes)}: ${money(r.importe)} ${t('en', 'in')} ${awards(r.n)}</title></rect>`;
		})
		.join('');
	return `
	<figure class="chart">
		<svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="${t('Importe adjudicado por mes', 'Amount awarded per month')}">${bars}</svg>
		<figcaption><span>${esc(rows[0].mes)}</span><span>${t('Importe adjudicado por mes', 'Amount awarded per month')}</span><span>${esc(rows.at(-1)!.mes)}</span></figcaption>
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

function bajaStat(baja: Row | undefined): string {
	const n = baja?.n ? Number(baja.n) : 0;
	return stat(
		t('Baja mediana', 'Median discount'),
		share(n ? baja!.baja : null),
		n
			? t(`bajo el presupuesto, en ${plural(n, 'expediente', 'expedientes')} sin lotes`, `below the budget, in ${plural(n, 'tender', 'tenders')} without lots`)
			: t('sin expedientes comparables', 'no comparable tenders'),
	);
}

// ---------- RSS ----------

const RSS_ICON = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false"><circle cx="3" cy="13" r="2" fill="currentColor"/><path d="M1 7a8 8 0 0 1 8 8M1 2a13 13 0 0 1 13 13" fill="none" stroke="currentColor" stroke-width="2"/></svg>';

/** El canal que la vista en pantalla quiere anunciar; route() lo comprueba y lo enseña. */
let pendingFeed: { url: string; title: string } | null = null;

function rssLink(note: string): string {
	return `<p class="rss" data-rss hidden><a href="" type="application/rss+xml">${RSS_ICON}<span>${t('Seguir por RSS', 'Follow via RSS')}</span></a><span class="meta">${esc(note)}</span></p>`;
}

/** Enseña el enlace solo si el canal existe (no lo hay, p. ej., sin adjudicaciones fechadas). */
async function enableRss(feed: { url: string; title: string }) {
	const res = await fetch(feed.url, { method: 'HEAD' }).catch(() => null);
	if (!res?.ok || !(res.headers.get('content-type') ?? '').includes('xml')) return;
	const el = app.querySelector<HTMLElement>('[data-rss]');
	if (!el) return;
	el.querySelector('a')!.href = feed.url;
	el.hidden = false;
	announce(feed.url, feed.title);
}

/** Cuántos vecinos directos y de segundo grado se dibujan en la red. */
const RED_IZQ = 8;
const RED_DER = 12;

/** Une las filas de varios cubos de red (cada vecino puede estar en uno distinto). */
async function redRows(view: (key: string) => Promise<string>, col: string, keys: string[]): Promise<Row[]> {
	const parts = await Promise.all(keys.map(async (k) => query(`SELECT * FROM ${await view(k)} WHERE ${col} = ?`, k)));
	return parts.flat();
}

/** Agrupa las uniones de segundo grado y se queda con las más conectadas. */
function segundoGrado(rows: Row[], leftKey: string, rightKey: string, leftIndex: Map<string, number>, skip: string) {
	const acc = new Map<string, { label: string; links: Set<number>; importe: number }>();
	for (const r of rows) {
		const k = String(r[rightKey]);
		if (k === skip) continue;
		const i = leftIndex.get(String(r[leftKey]));
		if (i == null) continue;
		const a = acc.get(k) ?? { label: String(r.nombre ?? k), links: new Set<number>(), importe: 0 };
		a.links.add(i);
		a.importe += Number(r.importe) || 0;
		acc.set(k, a);
	}
	const sorted = [...acc.entries()].sort((a, b) => b[1].links.size - a[1].links.size || b[1].importe - a[1].importe);
	// Primero, los compartidos por varios vecinos; después, por turnos, el mayor
	// de cada vecino de la izquierda, para que ninguno se quede sin uniones.
	const picked = sorted.filter(([, a]) => a.links.size > 1).slice(0, RED_DER);
	const taken = new Set(picked.map(([k]) => k));
	const queues = [...leftIndex.values()].map((i) => sorted.filter(([k, a]) => !taken.has(k) && a.links.has(i)));
	for (let round = 0; picked.length < RED_DER && queues.some((q) => q.length); round++) {
		for (const q of queues) {
			while (q.length && taken.has(q[0][0])) q.shift();
			const next = q.shift();
			if (!next || picked.length >= RED_DER) continue;
			picked.push(next);
			taken.add(next[0]);
		}
	}
	return picked;
}

function netSection(slot: string, title: string): string {
	return `<section class="net-section"><h2>${title}</h2>${placeholder(slot)}</section>`;
}

function fillNet(slot: string, html: string) {
	fill(slot, html);
	const root = app.querySelector<HTMLElement>(`[data-slot="${slot}"] [data-net]`);
	if (root) drawNet(root);
}

const RED_NOTA_EMPRESA = () =>
	t(
		'Cada línea une uno de sus órganos con otra empresa que está entre los 10 mayores proveedores de ese órgano, por importe. Compartir órganos es normal entre empresas del mismo sector: la red enseña el mercado, no prueba nada.',
		'Each line joins one of its authorities with another company among that authority’s 10 largest suppliers by amount. Sharing authorities is normal among companies in the same sector: the network shows the market, it proves nothing.',
	);
const RED_NOTA_ORGANO = () =>
	t(
		'Cada línea une uno de sus proveedores con otro órgano que está entre los 10 que más le adjudican, por importe. Compartir proveedores es normal entre órganos que compran lo mismo: la red enseña el mercado, no prueba nada.',
		'Each line joins one of its suppliers with another authority among the 10 that award it the most by amount. Sharing suppliers is normal among authorities that buy the same things: the network shows the market, it proves nothing.',
	);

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
	`<div data-slot="${slot}" aria-busy="true"><p class="pending">${t('Consultando los datos…', 'Querying the data…')}</p></div>`;

async function home(): Promise<string> {
	const r = await getResumen();
	pendingFeed = { url: mayoresFeed, title: t('Las mayores adjudicaciones de la semana', 'The largest awards of the week') };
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
				<span class="meta">${awards(e.adjudicaciones)} · ${t(plural(e.organos, 'órgano', 'órganos'), plural(e.organos, 'authority', 'authorities'))}</span>
				<span class="val">${money(e.importe)}</span></li>`,
			)
			.join('')}</ol>`);
		fill('solo', `<ol class="rank">${solo
			.map(
				(o, i) => `<li><span class="pos">${i + 1}</span><a href="${organoHref(o.organo)}">${esc(o.organo)}</a>
				<span class="meta">${awards(o.adjudicaciones)} · ${money(o.importe)}</span>
				<span class="val">${share(o.oferta_unica)}</span></li>`,
			)
			.join('')}</ol>`);
		fill('grandes', awardsTable(grandes));
	};
	return `
	${header()}
	<main id="main">
		<section class="hero">
			<p class="kicker">${t('Contratación pública en España · datos abiertos', 'Public procurement in Spain · open data')}</p>
			<h1>${t('¿Quién gana los <em>contratos públicos</em>?', 'Who wins <em>public contracts</em>?')}</h1>
			<p class="lede">${t(
				'Busca una empresa por su nombre o su CIF y mira qué le han adjudicado, quién se lo ha adjudicado y cuántas empresas compitieron. Todo sale de los datos abiertos de la Plataforma de Contratación del Sector Público, de las plataformas autonómicas y de los contratos menores.',
				'Look up a company by name or tax ID and see what it has been awarded, who awarded it and how many companies competed. Everything comes from the open data of Spain’s Public Sector Procurement Platform, the regional platforms and minor contracts.',
			)}</p>
			${searchBox()}
		</section>
		<dl class="stats">
			${stat(t('Adjudicaciones', 'Awards'), num(r.adjudicaciones), t(`de ${num(r.contratos)} expedientes`, `from ${num(r.contratos)} tenders`))}
			${stat(t('Importe adjudicado', 'Amount awarded'), money(r.importe), t('sin IVA, tal como lo publica cada órgano; cada importe cuenta una vez', 'excl. VAT, as each authority publishes it; each amount counts once'))}
			${stat(t('Con una sola oferta', 'Single bid'), share(r.oferta_unica), t('de las adjudicaciones que dicen cuántas ofertas hubo, sin contar menores', 'of the awards that state how many bids there were, excluding minor contracts'))}
			${stat(t('Empresas', 'Companies'), num(r.empresas), t(`y ${num(r.organos)} órganos de contratación`, `and ${num(r.organos)} contracting authorities`))}
		</dl>
		<p class="coverage">${t(
			`Datos de ${plural(r.fuentes.length, 'fichero ZIP', 'ficheros ZIP')} · adjudicaciones fechadas hasta el ${date(r.hasta)} · <a href="${href('metodo')}">qué incluye y qué no</a>`,
			`Data from ${plural(r.fuentes.length, 'ZIP file', 'ZIP files')} · awards dated up to ${date(r.hasta)} · <a href="${href('metodo')}">what is and isn’t included</a>`,
		)}</p>

		<div class="grid2">
			<section>
				<h2>${t('Las que más importe suman', 'Companies with the largest total')}</h2>
				${placeholder('top')}
			</section>
			<section>
				<h2>${t('Órganos donde más se adjudica con una sola oferta', 'Authorities with the most single-bid awards')}</h2>
				<p class="note">${t('Con 10 adjudicaciones o más. Una sola oferta no es una irregularidad: es una señal para mirar el expediente.', 'With 10 awards or more. A single bid is not an irregularity: it is a sign to look at the record.')}</p>
				${placeholder('solo')}
			</section>
		</div>

		<section>
			<h2>${t('Las adjudicaciones más grandes del último mes con datos', 'The largest awards in the latest month of data')}</h2>
			${rssLink(t('las 30 mayores de cada semana, en tu lector de RSS', 'the 30 largest each week, in your RSS reader'))}
			${placeholder('grandes')}
		</section>
	</main>`;
}

async function search(q: string): Promise<string> {
	const term = q.trim();
	if (!term) {
		return `${header('buscar')}<main id="main" class="narrow"><h1 class="page">${t('Buscar', 'Search')}</h1>${searchBox()}
		<p class="note">${t(
			'Escribe el nombre de una empresa, su CIF (B12345678), un órgano («Ayuntamiento de Málaga») o palabras del objeto del contrato («limpieza viaria»).',
			'Type a company name, its tax ID (B12345678), a contracting authority (“Ayuntamiento de Málaga”) or words from the contract subject (“limpieza viaria”). The data is in Spanish, so search in Spanish.',
		)}</p></main>`;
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
		rows.length ? `<ul class="hits">${rows.map(fn).join('')}</ul>` : empty(t('Nada con ese texto.', 'Nothing with that text.'));
	const words = hits.palabras.map((w) => quote(esc(w))).join(', ');
	const all = hits.palabras.length > 1;
	return `
	${header('buscar')}
	<main id="main">
		<h1 class="page">${t('Resultados para', 'Results for')} ${quote(esc(term))}</h1>
		${searchBox(term)}
		<div class="grid2">
			<section><h2>${t('Empresas', 'Companies')} <span class="count">${empresas.length}${empresas.length === 20 ? '+' : ''}</span></h2>
				${list(empresas, (e) => `<li><a href="${empresaHref(e.nif)}">${esc(e.nombre)}</a><span class="meta mono">${esc(e.nif)}</span><span class="val">${money(e.importe)}</span></li>`)}
			</section>
			<section><h2>${t('Órganos', 'Authorities')} <span class="count">${organos.length}${organos.length === 20 ? '+' : ''}</span></h2>
				${list(organos, (o) => `<li><a href="${organoHref(o.organo)}">${esc(o.organo)}</a><span class="meta">${awards(o.adjudicaciones)}</span><span class="val">${money(o.importe)}</span></li>`)}
			</section>
		</div>
		<section><h2>${t('Contratos que lo mencionan', 'Contracts that mention it')} <span class="count">${num(hits.total)}</span></h2>
			${
				!hits.palabras.length
					? empty(t('Para buscar en el objeto del contrato, escribe palabras de tres letras o más.', 'To search contract subjects, type words of three letters or more.'))
					: hits.total
						? `${hits.total > hits.filas.length ? `<p class="note">${t(
								`Las ${num(hits.filas.length)} de mayor importe de ${awards(hits.total)} cuyo objeto tiene ${all ? 'todas estas palabras' : 'esta palabra'}: ${words}.`,
								`The ${num(hits.filas.length)} largest of ${awards(hits.total)} whose subject has ${all ? 'all these words' : 'this word'}: ${words}.`,
							)}</p>` : ''}${awardsTable(hits.filas)}`
						: `<p class="empty">${t(`Ningún objeto de contrato tiene ${all ? 'todas estas palabras' : 'esa palabra'}: ${words}.`, `No contract subject has ${all ? 'all these words' : 'that word'}: ${words}.`)}</p>`
			}
		</section>
	</main>`;
}

async function empresa(nif: string): Promise<string> {
	const [E, A] = await Promise.all([tables.empresas(), tables.deEmpresa(nif)]);
	const [e] = await query(`SELECT *, strftime(primera, '%Y-%m-%d') AS d1, strftime(ultima, '%Y-%m-%d') AS d2 FROM ${E} WHERE nif = ?`, nif);
	if (!e) return `${header()}<main id="main" class="narrow"><h1 class="page">${t('No está en los datos', 'Not in the data')}</h1>${empty(t(`No hay adjudicaciones a ${nif} en los datos cargados.`, `There are no awards to ${nif} in the loaded data.`))}${searchBox()}</main>`;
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
	afterRender = async () => {
		const left = organos.slice(0, RED_IZQ);
		const index = new Map(left.map((o, i) => [String(o.organo), i]));
		const rows = await redRows(tables.redOrgano, 'organo', [...index.keys()]);
		const right: NetRight[] = segundoGrado(rows, 'organo', 'nif', index, nif).map(([k, a]) => ({
			label: a.label,
			href: empresaHref(k),
			meta: `${t(`en ${a.links.size} de estos órganos`, `at ${a.links.size} of these authorities`)} · ${money(a.importe)}`,
			links: [...a.links].sort((x, y) => x - y),
		}));
		fillNet(
			'red',
			right.length
				? netHtml(
						left.map((o) => ({ label: String(o.organo), href: organoHref(o.organo), meta: money(o.importe) })),
						orderRight(right),
						{
							left: t('Sus órganos principales', 'Its main authorities'),
							right: t('Otras empresas entre sus mayores proveedores', 'Other companies among their largest suppliers'),
							caption: RED_NOTA_EMPRESA(),
							linksLabel: (n, c) => (c === 1 ? t(`Con el órgano ${n}`, `With authority ${n}`) : t(`Con los órganos ${n}`, `With authorities ${n}`)),
						},
					)
				: empty(t('Ninguna otra empresa está entre los mayores proveedores de sus órganos.', 'No other company is among the largest suppliers of its authorities.')),
		);
	};
	pendingFeed = { url: empresaFeed(nif), title: `${e.nombre} · Lupa de contratos` };
	const solo = lista.filter((r) => r.ofertas != null && r.fuente !== 'menores');
	const unica = solo.length ? solo.filter((r) => r.ofertas === 1).length / solo.length : null;
	return `
	${header()}
	<main id="main">
		<p class="kicker">${t('Empresa adjudicataria', 'Winning company')} · <span class="mono">${esc(e.nif)}</span></p>
		<h1 class="page">${esc(e.nombre)}</h1>
		${rssLink(t('sus 5 últimas adjudicaciones, en tu lector de RSS; se actualiza cada noche', 'its latest 5 awards in your RSS reader; updated every night'))}
		${nombres.length > 1 ? `<details class="note variants"><summary>${t(`Aparece con ${nombres.length} nombres distintos para el mismo NIF. Se agrupan por NIF, no por nombre.`, `It appears under ${nombres.length} different names for the same tax ID. Awards are grouped by tax ID, not by name.`)}</summary><ul>${nombres.map((n) => `<li>${quote(esc(n.nombre))} <span class="meta">${t(plural(n.n, 'vez', 'veces'), plural(n.n, 'time', 'times'))}</span></li>`).join('')}</ul></details>` : ''}
		<dl class="stats">
			${stat(t('Importe adjudicado', 'Amount awarded'), money(e.importe), t('sin IVA', 'excl. VAT'))}
			${stat(t('Adjudicaciones', 'Awards'), num(e.adjudicaciones), `${date(e.d1)} – ${date(e.d2)}`)}
			${stat(t('Órganos distintos', 'Distinct authorities'), num(e.organos))}
			${stat(t('Con una sola oferta', 'Single bid'), share(unica), solo.length ? t(`en ${num(solo.length)} con nº de ofertas publicado, sin contar menores`, `in ${num(solo.length)} with the number of bids published, excluding minor contracts`) : t('no se publicó el nº de ofertas', 'number of bids not published'))}
			${bajaStat(baja)}
		</dl>
		${monthlyChart(meses)}
		<section>
			<h2>${t('Quién le adjudica', 'Who awards to it')}</h2>
			<ol class="rank bars">${organos
				.map(
					(o, i) => `<li style="--w:${Math.max(0.02, Number(o.peso) || 0).toFixed(3)}"><span class="pos">${i + 1}</span><a href="${organoHref(o.organo)}">${esc(o.organo)}</a>
					<span class="meta">${awards(o.n)} · ${t(`${share(o.peso)} de su importe`, `${share(o.peso)} of its total`)}</span><span class="val">${money(o.importe)}</span></li>`,
				)
				.join('')}</ol>
		</section>
		${netSection('red', t('Con quién comparte órganos', 'Who it shares authorities with'))}
		<section>
			<h2>${t('Adjudicaciones', 'Awards')}${lista.length === 100 ? t(' (las 100 más recientes)', ' (latest 100)') : ''}</h2>
			${awardsTable(lista, { showEmpresa: false })}
		</section>
	</main>`;
}

async function organo(name: string): Promise<string> {
	const [O, A] = await Promise.all([tables.organos(), tables.deOrgano(name)]);
	const [o] = await query(`SELECT * FROM ${O} WHERE organo = ?`, name);
	if (!o) return `${header()}<main id="main" class="narrow"><h1 class="page">${t('No está en los datos', 'Not in the data')}</h1>${empty(t('Ese órgano no aparece en los datos cargados.', 'That authority is not in the loaded data.'))}${searchBox()}</main>`;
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
	pendingFeed = { url: await organoFeed(name), title: `${name} · Lupa de contratos` };
	afterRender = async () => {
		const left = proveedores.slice(0, RED_IZQ);
		const index = new Map(left.map((p, i) => [String(p.nif), i]));
		const rows = await redRows(tables.redEmpresa, 'nif', [...index.keys()]);
		const right: NetRight[] = segundoGrado(rows, 'nif', 'organo', index, name).map(([k, a]) => ({
			label: k,
			href: organoHref(k),
			meta: `${t(`con ${a.links.size} de estos proveedores`, `with ${a.links.size} of these suppliers`)} · ${money(a.importe)}`,
			links: [...a.links].sort((x, y) => x - y),
		}));
		fillNet(
			'red',
			right.length
				? netHtml(
						left.map((p) => ({ label: String(p.nombre), href: empresaHref(p.nif), meta: money(p.importe) })),
						orderRight(right),
						{
							left: t('Sus mayores proveedores', 'Its largest suppliers'),
							right: t('Otros órganos que más les adjudican', 'Other authorities that award them the most'),
							caption: RED_NOTA_ORGANO(),
							linksLabel: (n, c) => (c === 1 ? t(`Con el proveedor ${n}`, `With supplier ${n}`) : t(`Con los proveedores ${n}`, `With suppliers ${n}`)),
						},
					)
				: empty(t('Sus proveedores no están entre los mayores de ningún otro órgano.', 'Its suppliers are not among the largest of any other authority.')),
		);
	};
	return `
	${header()}
	<main id="main">
		<p class="kicker">${t('Órgano de contratación', 'Contracting authority')}${o.nif ? ` · <span class="mono">${esc(o.nif)}</span>` : ''}</p>
		<h1 class="page">${esc(o.organo)}</h1>
		${o.jerarquia ? `<p class="crumbs">${esc(o.jerarquia)}</p>` : ''}
		${rssLink(t('sus 5 últimas adjudicaciones, en tu lector de RSS; se actualiza cada noche', 'its latest 5 awards in your RSS reader; updated every night'))}
		<dl class="stats">
			${stat(t('Importe adjudicado', 'Amount awarded'), money(o.importe), t('sin IVA', 'excl. VAT'))}
			${stat(t('Adjudicaciones', 'Awards'), num(o.adjudicaciones), t(`de ${plural(o.expedientes, 'expediente', 'expedientes')}`, `from ${plural(o.expedientes, 'tender', 'tenders')}`))}
			${stat(t('Con una sola oferta', 'Single bid'), share(o.oferta_unica), t('de las que publican el nº de ofertas, sin contar menores', 'of those publishing the number of bids, excluding minor contracts'))}
			${stat(t('Al primer proveedor', 'To the top supplier'), share(top?.peso), top ? String(top.nombre) : '')}
			${bajaStat(baja)}
		</dl>
		<div class="grid2">
			<section>
				<h2>${t('A quién adjudica', 'Who it awards to')}</h2>
				<ol class="rank bars">${proveedores
					.map(
						(p, i) => `<li style="--w:${Math.max(0.02, Number(p.peso) || 0).toFixed(3)}"><span class="pos">${i + 1}</span><a href="${empresaHref(p.nif)}">${esc(p.nombre)}</a>
						<span class="meta">${awards(p.n)} · ${share(p.peso)}</span><span class="val">${money(p.importe)}</span></li>`,
					)
					.join('')}</ol>
			</section>
			<section>
				<h2>${t('Cómo adjudica', 'How it awards')}</h2>
				<ul class="hits">${porProc
					.map((p) => `<li><span>${esc(code(PROCEDIMIENTO, p.procedimiento))}</span><span class="meta">${awards(p.n)}</span><span class="val">${money(p.importe)}</span></li>`)
					.join('')}</ul>
			</section>
		</div>
		${netSection('red', t('Con quién comparte proveedores', 'Who it shares suppliers with'))}
		<section>
			<h2>${t('Adjudicaciones', 'Awards')}${lista.length === 100 ? t(' (las 100 más recientes)', ' (latest 100)') : ''}</h2>
			${awardsTable(lista, { showOrgano: false })}
		</section>
	</main>`;
}

async function metodo(): Promise<string> {
	const r = await getResumen();
	if (lang === 'en') return `
	${header('metodo')}
	<main id="main" class="narrow prose">
		<h1 class="page">Method</h1>
		<p class="lede">Lupa doesn’t interpret or accuse: it organises what the authorities themselves publish so it can be searched and compared.</p>

		<h2>Where the data comes from</h2>
		<p>From the three open procurement datasets that Spain’s Ministry of Finance publishes as ZIP files in ATOM/CODICE format: tenders from the buyer profiles hosted on the Public Sector Procurement Platform (Plataforma de Contratación del Sector Público), tenders from the regional platforms aggregated into it (Catalonia, Basque Country, Andalusia, Madrid, Galicia, Navarre, La Rioja…) and minor contracts. The three datasets share no records, so they are added up without counting anything twice. This version uses: ${r.fuentes.map((f) => `<code>${esc(f)}</code>`).join(', ')}. Generated on ${date(r.generado)}.</p>
		<p>The data is published in Spanish: company and authority names and contract subjects are shown as published, untranslated. Search contract subjects in Spanish.</p>

		<h2>What is and isn’t included</h2>
		<ul>
			<li>For records from regional platforms, the link goes to the record on that platform.</li>
			<li>Contract subject search looks for whole words of three letters or more, ignoring case and accents, and shows the largest amounts first. The number next to the heading counts every award that has all the words.</li>
			<li>The median discount compares the amount awarded with the tender budget, excluding VAT. It only counts tenders without lots (the budget covers the whole tender) with an amount between zero and the budget.</li>
			<li>Each page’s network uses, by amount, each authority’s 10 largest suppliers and the 10 authorities that award most to each company; it draws up to 8 direct neighbours and 12 second-degree ones, those shared by more than one first. Sharing authorities or suppliers is normal within a sector: it is a way to see the market, not proof of anything.</li>
			<li>Each company and each authority has an RSS feed with its latest 5 awards by date, and another feed lists the 30 largest of the last week. They are rebuilt every night; an RSS reader that checks daily will flag each new award. Feed text is in Spanish, like the data.</li>
			<li>The share of single-bid awards excludes minor contracts, which are awarded without competition by definition.</li>
			<li>The same tender is published many times, once per status change. Only the latest version is kept.</li>
			<li>An award is each result with a winning company identified by its tax ID (NIF). A tender with lots can have several.</li>
			<li>Companies are grouped by normalised tax ID (upper case, no spaces or hyphens). If a company appears under different names, the most frequent one is shown, with a note.</li>
			<li>The amount is the one awarded excluding VAT, as each authority publishes it. If an authority publishes a wrong figure, that error shows here: nothing is corrected or estimated.</li>
			<li>In a framework agreement with several companies, the authority usually publishes the same total for each one. Each company’s page shows that amount as is; in the totals and on the authority’s page, each amount counts once per tender and lot, so it isn’t added up several times.</li>
			<li>Awards dated in the future or before 2000, which are errors at source, are left out of the monthly charts.</li>
		</ul>

		<h2>How to read “single bid”</h2>
		<p>It is the share of awards where the authority declared receiving a single bid, out of those that publish that figure. There are legitimate reasons (markets with few suppliers, extensions, technical exclusivity), so it is a sign to review the record, not a conclusion.</p>

		<h2>Download the data</h2>
		<p>In Parquet: the full <a href="https://github.com/felixcorcoran/lupa-contratos/releases/download/datos/contratos.parquet">tenders</a> (latest version of each) and <a href="https://github.com/felixcorcoran/lupa-contratos/releases/download/datos/adjudicaciones.parquet">awards</a>, updated every night on GitHub; and the ones this page queries, <a href="data/empresas.parquet" download>companies</a> and <a href="data/organos.parquet" download>authorities</a>, plus the <a href="data/resumen.json">summary</a>. Column names are in Spanish. They open with DuckDB, Python or any tool that reads Parquet.</p>

		<h2>How it works</h2>
		<p>A scheduled GitHub Actions job downloads the ZIP files, extracts each record and saves it as Parquet files. This page queries them from your browser with DuckDB compiled to WebAssembly, fetching only the pieces each view needs; every search runs in your own browser. There is no server, no database and no log of what you search, and it costs nothing to run.</p>
	</main>`;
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
			<li>La red de cada ficha usa, por importe, los 10 mayores proveedores de cada órgano y los 10 órganos que más adjudican a cada empresa; dibuja hasta 8 vecinos directos y 12 de segundo grado, primero los que comparten más de uno. Compartir órganos o proveedores es normal dentro de un sector: es una forma de ver el mercado, no una prueba de nada.</li>
			<li>Cada empresa y cada órgano tiene un canal RSS con sus 5 últimas adjudicaciones por fecha, y hay otro con las 30 mayores de la última semana. Se rehacen cada noche; un lector de RSS que los mire a diario avisa de cada adjudicación nueva. Los textos del canal van en español, como los datos.</li>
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
		<p>Una tarea programada en GitHub Actions descarga los ZIP, extrae cada expediente y lo guarda en ficheros Parquet. Esta página los consulta desde tu navegador con DuckDB compilado a WebAssembly, bajando solo las piezas que necesita cada vista; cada búsqueda se resuelve en tu propio navegador. No hay servidor ni base de datos ni registro de lo que buscas, y no cuesta nada mantenerla.</p>
	</main>`;
}

// ---------- rutas ----------

const FOOT: Record<Lang, string> = {
	es: 'Datos abiertos de la Plataforma de Contratación del Sector Público (Ministerio de Hacienda), reutilizados según la Ley 37/2007. La Lupa no es una web oficial. Hecha por <a href="https://dev.felixcorcoran.es">Félix Corcoran</a>.',
	en: 'Open data from Spain’s Public Sector Procurement Platform (Ministry of Finance), reused under Law 37/2007. Lupa is not an official website. Made by <a href="https://dev.felixcorcoran.es">Félix Corcoran</a>.',
};

/** Lo que no pinta ninguna vista: idioma del documento, salto al contenido y pie. */
function chrome() {
	const skip = document.querySelector<HTMLAnchorElement>('.skip');
	if (skip) skip.textContent = t('Saltar al contenido', 'Skip to content');
	const foot = document.querySelector('.foot p');
	if (foot) foot.innerHTML = FOOT[lang];
}

async function route() {
	const { l, kind, arg, qs } = parse(location.hash);
	setLang(l);
	current = { kind, arg, qs: kind === 'buscar' ? qs : '' };
	chrome();
	const site = 'Lupa de contratos';
	let view: Promise<string>;
	let title = site;
	if (kind === 'buscar') {
		const q = new URLSearchParams(qs).get('q') ?? '';
		view = search(q);
		title = q ? `${q} · ${t('Buscar', 'Search')} · ${site}` : `${t('Buscar', 'Search')} · ${site}`;
	} else if (kind === 'empresa' && arg) {
		view = empresa(arg);
		title = `${t('Empresa', 'Company')} ${arg} · ${site}`;
	} else if (kind === 'organo' && arg) {
		view = organo(arg);
		title = `${arg} · ${site}`;
	} else if (kind === 'metodo') {
		view = metodo();
		title = `${t('Método', 'Method')} · ${site}`;
	} else {
		current = { qs: '' };
		view = home();
	}
	document.title = title;
	app.setAttribute('aria-busy', 'true');
	if (!app.querySelector('main')) app.innerHTML = `${header()}<main id="main">${loading(t('Cargando el motor de consultas…', 'Loading the query engine…'))}</main>`;
	else app.querySelector('main')!.insertAdjacentHTML('afterbegin', loading());
	announce(null);
	try {
		afterRender = null;
		pendingFeed = null;
		app.innerHTML = await view;
		const feed = pendingFeed as { url: string; title: string } | null;
		if (feed) enableRss(feed);
		const after = afterRender as (() => Promise<void>) | null;
		if (after) {
			afterRender = null;
			after().catch((err) => {
				console.error(err);
				app.querySelectorAll('[data-slot]').forEach((el) => (el.innerHTML = `<p class="empty">${t('No se han podido leer los datos.', 'The data could not be read.')}</p>`));
			});
		}
	} catch (err) {
		console.error(err);
		app.innerHTML = `${header()}<main id="main" class="narrow"><h1 class="page">${t('No se han podido leer los datos', 'The data could not be read')}</h1>
		<p>${esc(err instanceof Error ? err.message : err)}</p><p><a href="${href()}">${t('Volver al inicio', 'Back to home')}</a></p></main>`;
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
	location.hash = `${href('buscar')}?q=${encodeURIComponent(q)}`;
});

window.addEventListener('hashchange', route);
// Sin ruta y con el navegador en otro idioma que el español: la versión en inglés.
// Un enlace explícito (#/ o #/en) siempre manda.
if (!location.hash && !navigator.languages.some((l) => l.toLowerCase().startsWith('es'))) history.replaceState(null, '', '#/en');
// El motor arranca ya, mientras se pinta la portada con el resumen.
connect().catch(() => {});
route();
