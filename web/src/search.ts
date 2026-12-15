/**
 * Búsqueda por el objeto del contrato sin bajar todas las adjudicaciones.
 *
 * El ETL (etl/build.py, write_search) numera las adjudicaciones por importe,
 * de mayor a menor, y las guarda en trozos de FILAS_POR_TROZO. Cada palabra del
 * objeto apunta a la lista completa de números donde aparece, en
 * palabras/{cubo}.json.gz. Aquí se bajan los cubos de las palabras buscadas,
 * se cruzan las listas (todas las palabras deben estar) y se bajan solo los
 * trozos de las filas que se enseñan.
 */
import { bucket } from './db';

/** Igual que FILAS_POR_TROZO en etl/build.py. */
const FILAS_POR_TROZO = 100;

/** Igual que STOP en etl/build.py. */
const STOP = new Set('del las los para por con una uno sus que como sin entre sobre the and'.split(' '));

/** Igual que palabras() en etl/build.py: minúsculas, sin tildes, 3 letras o más. */
export function palabras(text: string): string[] {
	const plain = text.toLowerCase().normalize('NFD').replace(/\p{Mn}/gu, '');
	const out = new Set<string>();
	for (const w of plain.match(/[a-z0-9]+/g) ?? []) if (w.length >= 3 && !STOP.has(w)) out.add(w);
	return [...out];
}

async function gz<T>(path: string): Promise<T> {
	const res = await fetch(path);
	if (!res.ok) throw new Error(`No se pudo bajar ${path}`);
	const bytes = new Uint8Array(await res.arrayBuffer());
	// Algunos servidores ya lo descomprimen (Content-Encoding: gzip); otros, como
	// GitHub Pages, lo sirven tal cual. Se mira la firma gzip (1f 8b).
	if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return JSON.parse(new TextDecoder().decode(bytes)) as T;
	const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
	return (await new Response(stream).json()) as T;
}

const cache = new Map<string, Promise<unknown>>();
const once = <T>(path: string) => {
	if (!cache.has(path)) cache.set(path, gz<T>(path).catch((err) => (cache.delete(path), Promise.reject(err))));
	return cache.get(path) as Promise<T>;
};

/** Números de las adjudicaciones que tienen todas las palabras, ya de mayor a menor importe. */
function intersect(lists: number[][]): number[] {
	const [first, ...rest] = [...lists].sort((a, b) => a.length - b.length);
	if (!first) return [];
	const sets = rest.map((l) => new Set(l));
	return first.filter((id) => sets.every((s) => s.has(id)));
}

export type Hits = { palabras: string[]; total: number; filas: Record<string, unknown>[] };

/** Las `limit` adjudicaciones de mayor importe cuyo objeto tiene todas las palabras. */
export async function porObjeto(q: string, limit = 30): Promise<Hits> {
	const words = palabras(q);
	if (!words.length) return { palabras: [], total: 0, filas: [] };
	const indices = await Promise.all(words.map((w) => once<Record<string, number[]>>(`data/palabras/${bucket(w)}.json.gz`)));
	const lists = words.map((w, i) => indices[i][w] ?? []);
	const ids = intersect(lists).sort((a, b) => a - b);
	const shown = ids.slice(0, limit);
	const trozos = [...new Set(shown.map((id) => Math.floor(id / FILAS_POR_TROZO)))];
	const rows = await Promise.all(trozos.map((t) => once<Record<string, unknown>[]>(`data/filas/${t}.json.gz`)));
	const byTrozo = new Map(trozos.map((t, i) => [t, rows[i]]));
	const filas = shown.map((id) => byTrozo.get(Math.floor(id / FILAS_POR_TROZO))![id % FILAS_POR_TROZO]);
	return { palabras: words, total: ids.length, filas };
}
