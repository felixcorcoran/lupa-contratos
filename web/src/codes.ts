// Listas de códigos oficiales de la Plataforma (CODICE). Fuente:
// contrataciondelestado.es/codice/cl/ — ContractCode-2.08,
// SyndicationTenderingProcessCode-2.07 y SyndicationContractFolderStatusCode-2.04.
// Cada código lleva su nombre en español (el oficial) y una traducción al inglés.
import { lang } from './i18n';

type Table = Record<string, [string, string]>;

export const TIPO: Table = {
	'1': ['Suministros', 'Supplies'],
	'2': ['Servicios', 'Services'],
	'3': ['Obras', 'Works'],
	'21': ['Gestión de servicios públicos', 'Public service management'],
	'22': ['Concesión de servicios', 'Service concession'],
	'31': ['Concesión de obras públicas', 'Public works concession'],
	'32': ['Concesión de obras', 'Works concession'],
	'40': ['Colaboración público-privada', 'Public-private partnership'],
	'7': ['Administrativo especial', 'Special administrative'],
	'8': ['Privado', 'Private'],
	'50': ['Patrimonial', 'Property'],
};

export const PROCEDIMIENTO: Table = {
	'1': ['Abierto', 'Open'],
	'2': ['Restringido', 'Restricted'],
	'3': ['Negociado sin publicidad', 'Negotiated without prior publication'],
	'4': ['Negociado con publicidad', 'Negotiated with prior publication'],
	'5': ['Diálogo competitivo', 'Competitive dialogue'],
	'6': ['Contrato menor', 'Minor contract'],
	'7': ['Derivado de acuerdo marco', 'Under a framework agreement'],
	'8': ['Concurso de proyectos', 'Design contest'],
	'9': ['Abierto simplificado', 'Simplified open'],
	'10': ['Asociación para la innovación', 'Innovation partnership'],
	'11': ['Derivado de asociación para la innovación', 'Under an innovation partnership'],
	'12': ['Sistema dinámico de adquisición', 'Dynamic purchasing system'],
	'13': ['Licitación con negociación', 'Competitive procedure with negotiation'],
	'100': ['Normas internas', 'Internal rules'],
	'999': ['Otros', 'Other'],
};

export const ESTADO: Table = {
	PRE: ['Anuncio previo', 'Prior notice'],
	PUB: ['En plazo', 'Open for bids'],
	EV: ['Pendiente de adjudicación', 'Pending award'],
	ADJ: ['Adjudicada', 'Awarded'],
	RES: ['Resuelta', 'Resolved'],
	ANUL: ['Anulada', 'Cancelled'],
};

export const code = (table: Table, value: unknown) => {
	if (value == null) return '—';
	const names = table[String(value)];
	if (names) return names[lang === 'en' ? 1 : 0];
	return `${lang === 'en' ? 'Code' : 'Código'} ${value}`;
};
