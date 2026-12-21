/** Canales RSS que genera el ETL (etl/build.py, write_feeds). */

/** Nombre de fichero del canal de un órgano: igual que organo_id() en etl/build.py. */
export async function organoId(name: string): Promise<string> {
	const digest = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(name));
	return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 16);
}

export const empresaFeed = (nif: string) => `data/feeds/empresa/${encodeURIComponent(nif)}.xml`;
export const organoFeed = async (name: string) => `data/feeds/organo/${await organoId(name)}.xml`;
export const mayoresFeed = 'data/feeds/mayores.xml';

/** El <link rel="alternate"> que los lectores RSS buscan en la página. */
export function announce(url: string | null, title = '') {
	document.head.querySelector('link[data-feed]')?.remove();
	if (!url) return;
	const link = document.createElement('link');
	link.rel = 'alternate';
	link.type = 'application/rss+xml';
	link.title = title;
	link.href = new URL(url, location.href).href;
	link.dataset.feed = '';
	document.head.append(link);
}
