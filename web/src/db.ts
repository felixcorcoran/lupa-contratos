import * as duckdb from '@duckdb/duckdb-wasm';
import mvpWasm from '@duckdb/duckdb-wasm/dist/duckdb-mvp.wasm?url';
import mvpWorker from '@duckdb/duckdb-wasm/dist/duckdb-browser-mvp.worker.js?url';
import ehWasm from '@duckdb/duckdb-wasm/dist/duckdb-eh.wasm?url';
import ehWorker from '@duckdb/duckdb-wasm/dist/duckdb-browser-eh.worker.js?url';

export type Row = Record<string, unknown>;

/** Igual que BUCKETS y bucket() en etl/build.py. */
const BUCKETS = 128;

/** FNV-1a de 32 bits sobre UTF-8: el mismo cubo que calcula el ETL. */
export function bucket(key: string): number {
	let h = 0x811c9dc5;
	for (const byte of new TextEncoder().encode(key)) {
		h ^= byte;
		h = Math.imul(h, 0x01000193) >>> 0;
	}
	return h % BUCKETS;
}

let ready: Promise<{ db: duckdb.AsyncDuckDB; conn: duckdb.AsyncDuckDBConnection }> | null = null;
const views = new Map<string, Promise<void>>();

/** Arranca DuckDB en un worker. Con esta versión de DuckDB-WASM cada Parquet
 *  se baja entero la primera vez que se lee (medido en local), así que nada se
 *  carga hasta que una vista lo pide, y las adjudicaciones van partidas en
 *  cubos por empresa y por órgano. contratos.parquet se publica para
 *  descargarlo, pero la web no lo usa. */
export function connect() {
	ready ??= (async () => {
		const bundle = await duckdb.selectBundle({
			mvp: { mainModule: mvpWasm, mainWorker: mvpWorker },
			eh: { mainModule: ehWasm, mainWorker: ehWorker },
		});
		const worker = new Worker(bundle.mainWorker!);
		const db = new duckdb.AsyncDuckDB(new duckdb.VoidLogger(), worker);
		await db.instantiate(bundle.mainModule, bundle.pthreadWorker);
		return { db, conn: await db.connect() };
	})();
	return ready;
}

/** Deja `name` como vista sobre data/<path>, una sola vez. */
async function view(name: string, path: string): Promise<string> {
	if (!views.has(name)) {
		views.set(
			name,
			(async () => {
				const { db, conn } = await connect();
				const url = new URL(`data/${path}`, location.href).href;
				await db.registerFileURL(path, url, duckdb.DuckDBDataProtocol.HTTP, false);
				await conn.query(`CREATE VIEW ${name} AS SELECT * FROM '${path}'`);
			})(),
		);
	}
	await views.get(name);
	return name;
}

/** Los nombres de tabla que se pegan en el SQL salen solo de aquí, nunca de la persona. */
export const tables = {
	empresas: () => view('empresas', 'empresas.parquet'),
	organos: () => view('organos', 'organos.parquet'),
	destacadas: () => view('destacadas', 'destacadas.parquet'),
	/** Las adjudicaciones de una empresa: solo baja su cubo. */
	deEmpresa: (nif: string) => {
		const b = bucket(nif);
		return view(`adj_empresa_${b}`, `por_empresa/${b}.parquet`);
	},
	/** Los 10 mayores proveedores de cada órgano del cubo de `organo`. */
	redOrgano: (organo: string) => {
		const b = bucket(organo);
		return view(`red_organo_${b}`, `red_organo/${b}.parquet`);
	},
	/** Los 10 mayores órganos de cada empresa del cubo de `nif`. */
	redEmpresa: (nif: string) => {
		const b = bucket(nif);
		return view(`red_empresa_${b}`, `red_empresa/${b}.parquet`);
	},
	/** Las adjudicaciones de un órgano: solo baja su cubo. */
	deOrgano: (organo: string) => {
		const b = bucket(organo);
		return view(`adj_organo_${b}`, `por_organo/${b}.parquet`);
	},
};

function plain(value: unknown): unknown {
	if (typeof value === 'bigint') return Number(value);
	return value;
}

/** Consulta con parámetros: lo que escribe la persona nunca se pega en el SQL. */
export async function query(sql: string, ...params: unknown[]): Promise<Row[]> {
	const { conn } = await connect();
	const result = params.length ? await (await conn.prepare(sql)).query(...params) : await conn.query(sql);
	return result.toArray().map((r) => {
		const obj = r.toJSON() as Row;
		for (const k of Object.keys(obj)) obj[k] = plain(obj[k]);
		return obj;
	});
}
