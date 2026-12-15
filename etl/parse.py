"""Lee los ficheros ATOM (formato CODICE) de la Plataforma de Contratación del
Sector Público y devuelve filas planas: una por expediente y una por cada
resultado de adjudicación (lote).

Solo se extrae lo que el expediente dice. Si un campo falta, queda vacío:
nunca se rellena con una suposición.
"""

from __future__ import annotations

import xml.etree.ElementTree as ET
from collections.abc import Iterator
from typing import IO

ATOM = "{http://www.w3.org/2005/Atom}"


def local(tag: str) -> str:
    return tag.rsplit("}", 1)[-1]


def child(el: ET.Element | None, *path: str) -> ET.Element | None:
    """Baja por nombres locales, sin depender de los prefijos de espacio de nombres."""
    for name in path:
        if el is None:
            return None
        el = next((c for c in el if local(c.tag) == name), None)
    return el


def children(el: ET.Element | None, name: str) -> list[ET.Element]:
    if el is None:
        return []
    return [c for c in el if local(c.tag) == name]


def text(el: ET.Element | None, *path: str) -> str | None:
    found = child(el, *path)
    if found is None or found.text is None:
        return None
    value = found.text.strip()
    return value or None


def number(el: ET.Element | None, *path: str) -> float | None:
    value = text(el, *path)
    if value is None:
        return None
    try:
        return float(value)
    except ValueError:
        return None


def integer(el: ET.Element | None, *path: str) -> int | None:
    value = number(el, *path)
    return None if value is None else int(value)


def nif(value: str | None) -> str | None:
    """Normaliza un NIF/CIF: mayúsculas, sin espacios, guiones ni puntos y sin prefijo ES."""
    if not value:
        return None
    clean = "".join(ch for ch in value.upper() if ch.isalnum())
    if clean.startswith("ES") and len(clean) == 11:
        clean = clean[2:]
    return clean or None


def parents(located: ET.Element | None) -> list[str]:
    """Cadena de dependencia del órgano, del más cercano al más general."""
    names = []
    node = child(located, "ParentLocatedParty")
    while node is not None:
        name = text(node, "PartyName", "Name")
        if name:
            names.append(name)
        node = child(node, "ParentLocatedParty")
    return names


def entries(stream: IO[bytes]) -> Iterator[ET.Element]:
    for _, el in ET.iterparse(stream, events=("end",)):
        if el.tag == f"{ATOM}entry":
            yield el
            el.clear()


def parse_entry(entry: ET.Element) -> tuple[dict, list[dict]] | None:
    status = next((c for c in entry if local(c.tag) == "ContractFolderStatus"), None)
    if status is None:
        return None

    entry_id = text(entry, "id")
    link = child(entry, "link")
    party = child(status, "LocatedContractingParty", "Party")
    project = child(status, "ProcurementProject")
    process = child(status, "TenderingProcess")

    organo_id = None
    for ident in children(party, "PartyIdentification"):
        id_el = child(ident, "ID")
        if id_el is not None and (id_el.get("schemeName") or "").upper() == "NIF":
            organo_id = nif(id_el.text)
    cpvs = [
        c.text.strip()
        for cls in children(project, "RequiredCommodityClassification")
        if (c := child(cls, "ItemClassificationCode")) is not None and c.text
    ]

    contrato = {
        "entry_id": entry_id,
        "url": link.get("href") if link is not None else None,
        "actualizado": text(entry, "updated"),
        "expediente": text(status, "ContractFolderID"),
        "estado": text(status, "ContractFolderStatusCode"),
        "organo": text(party, "PartyName", "Name"),
        "organo_nif": organo_id,
        "organo_ciudad": text(party, "PostalAddress", "CityName"),
        "organo_tipo": text(status, "LocatedContractingParty", "ContractingPartyTypeCode"),
        "jerarquia": " > ".join(reversed(parents(child(status, "LocatedContractingParty")))) or None,
        "objeto": text(project, "Name") or text(entry, "title"),
        "tipo": text(project, "TypeCode"),
        "cpv": cpvs[0] if cpvs else None,
        "nuts": text(project, "RealizedLocation", "CountrySubentityCode"),
        "presupuesto": number(project, "BudgetAmount", "TaxExclusiveAmount"),
        "valor_estimado": number(project, "BudgetAmount", "EstimatedOverallContractAmount"),
        "procedimiento": text(process, "ProcedureCode"),
        "urgencia": text(process, "UrgencyCode"),
    }

    resultados = []
    for result in children(status, "TenderResult"):
        winner = child(result, "WinningParty")
        winner_id = None
        for ident in children(winner, "PartyIdentification"):
            winner_id = nif(text(ident, "ID")) or winner_id
        awarded = child(result, "AwardedTenderedProject")
        resultados.append(
            {
                "entry_id": entry_id,
                "lote": text(awarded, "ProcurementProjectLotID"),
                "resultado": text(result, "ResultCode"),
                "fecha": text(result, "AwardDate"),
                "ofertas": integer(result, "ReceivedTenderQuantity"),
                "oferta_min": number(result, "LowerTenderAmount"),
                "oferta_max": number(result, "HigherTenderAmount"),
                "pyme": text(result, "SMEAwardedIndicator"),
                "adjudicatario": text(winner, "PartyName", "Name"),
                "adjudicatario_nif": winner_id,
                "importe": number(awarded, "LegalMonetaryTotal", "TaxExclusiveAmount"),
                "importe_iva": number(awarded, "LegalMonetaryTotal", "PayableAmount"),
            }
        )
    return contrato, resultados
