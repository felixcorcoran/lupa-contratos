// Listas de códigos oficiales de la Plataforma (CODICE). Fuente:
// contrataciondelestado.es/codice/cl/ — ContractCode-2.08,
// SyndicationTenderingProcessCode-2.07 y SyndicationContractFolderStatusCode-2.04.

export const TIPO: Record<string, string> = {
	'1': 'Suministros',
	'2': 'Servicios',
	'3': 'Obras',
	'21': 'Gestión de servicios públicos',
	'22': 'Concesión de servicios',
	'31': 'Concesión de obras públicas',
	'32': 'Concesión de obras',
	'40': 'Colaboración público-privada',
	'7': 'Administrativo especial',
	'8': 'Privado',
	'50': 'Patrimonial',
};

export const PROCEDIMIENTO: Record<string, string> = {
	'1': 'Abierto',
	'2': 'Restringido',
	'3': 'Negociado sin publicidad',
	'4': 'Negociado con publicidad',
	'5': 'Diálogo competitivo',
	'6': 'Contrato menor',
	'7': 'Derivado de acuerdo marco',
	'8': 'Concurso de proyectos',
	'9': 'Abierto simplificado',
	'10': 'Asociación para la innovación',
	'11': 'Derivado de asociación para la innovación',
	'12': 'Sistema dinámico de adquisición',
	'13': 'Licitación con negociación',
	'100': 'Normas internas',
	'999': 'Otros',
};

export const ESTADO: Record<string, string> = {
	PRE: 'Anuncio previo',
	PUB: 'En plazo',
	EV: 'Pendiente de adjudicación',
	ADJ: 'Adjudicada',
	RES: 'Resuelta',
	ANUL: 'Anulada',
};

export const code = (table: Record<string, string>, value: unknown) =>
	value == null ? '—' : (table[String(value)] ?? `Código ${value}`);
