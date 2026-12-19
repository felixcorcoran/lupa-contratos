// Idioma de la interfaz: español por defecto; inglés bajo #/en/…
// Las rutas internas son las españolas; en inglés cambian solo los nombres.

export type Lang = 'es' | 'en';

export let lang: Lang = 'es';
export const setLang = (l: Lang) => {
	lang = l;
	document.documentElement.lang = l;
};

/** El texto en el idioma actual. */
export const t = (es: string, en: string) => (lang === 'en' ? en : es);

export type Kind = 'buscar' | 'empresa' | 'organo' | 'metodo';
const SLUG: Record<Kind, [string, string]> = {
	buscar: ['buscar', 'search'],
	empresa: ['empresa', 'company'],
	organo: ['organo', 'authority'],
	metodo: ['metodo', 'method'],
};

/** Enlace a una vista; sin `kind`, a la portada. */
export function href(kind?: Kind, arg?: string, l: Lang = lang): string {
	const pre = l === 'en' ? '#/en' : '#';
	if (!kind) return l === 'en' ? '#/en' : '#/';
	return `${pre}/${SLUG[kind][l === 'en' ? 1 : 0]}${arg != null ? `/${encodeURIComponent(arg)}` : ''}`;
}

/** Idioma, vista y argumento de un hash. */
export function parse(hash: string): { l: Lang; kind?: Kind; arg?: string; qs: string } {
	const [path, qs = ''] = (hash.slice(1) || '/').split('?');
	let parts = path.split('/').filter(Boolean).map((p) => decodeURIComponent(p));
	let l: Lang = 'es';
	if (parts[0] === 'en') {
		l = 'en';
		parts = parts.slice(1);
	}
	const kind = (Object.keys(SLUG) as Kind[]).find((k) => SLUG[k][l === 'en' ? 1 : 0] === parts[0]);
	const arg = parts.length > 1 ? parts.slice(1).join('/') : undefined;
	return { l, kind, arg, qs };
}
