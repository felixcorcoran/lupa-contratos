import io
import unittest

from parse import entries, nif, parse_entry

FEED = b"""<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom"
  xmlns:cbc="urn:dgpe:names:draft:codice:schema:xsd:CommonBasicComponents-2"
  xmlns:cac="urn:dgpe:names:draft:codice:schema:xsd:CommonAggregateComponents-2"
  xmlns:cac-place-ext="urn:dgpe:names:draft:codice-place-ext:schema:xsd:CommonAggregateComponents-2"
  xmlns:cbc-place-ext="urn:dgpe:names:draft:codice-place-ext:schema:xsd:CommonBasicComponents-2">
 <entry>
  <id>https://example/1</id>
  <link href="https://contrataciondelestado.es/x"/>
  <title>Titulo de respaldo</title>
  <updated>2026-11-30T20:07:41.554+01:00</updated>
  <cac-place-ext:ContractFolderStatus>
   <cbc:ContractFolderID>EXP-1</cbc:ContractFolderID>
   <cbc-place-ext:ContractFolderStatusCode>RES</cbc-place-ext:ContractFolderStatusCode>
   <cac-place-ext:LocatedContractingParty>
    <cbc:ContractingPartyTypeCode>3</cbc:ContractingPartyTypeCode>
    <cac:Party>
     <cac:PartyIdentification><cbc:ID schemeName="DIR3">L0</cbc:ID></cac:PartyIdentification>
     <cac:PartyIdentification><cbc:ID schemeName="NIF">P4611200I</cbc:ID></cac:PartyIdentification>
     <cac:PartyName><cbc:Name>Ayuntamiento de Prueba</cbc:Name></cac:PartyName>
    </cac:Party>
    <cac-place-ext:ParentLocatedParty>
     <cac:PartyName><cbc:Name>Ayuntamientos</cbc:Name></cac:PartyName>
     <cac-place-ext:ParentLocatedParty>
      <cac:PartyName><cbc:Name>Sector Publico</cbc:Name></cac:PartyName>
     </cac-place-ext:ParentLocatedParty>
    </cac-place-ext:ParentLocatedParty>
   </cac-place-ext:LocatedContractingParty>
   <cac:ProcurementProject>
    <cbc:TypeCode>2</cbc:TypeCode>
    <cac:BudgetAmount><cbc:TaxExclusiveAmount currencyID="EUR">1000.50</cbc:TaxExclusiveAmount></cac:BudgetAmount>
   </cac:ProcurementProject>
   <cac:TenderResult>
    <cbc:ResultCode>9</cbc:ResultCode>
    <cbc:AwardDate>2026-10-21</cbc:AwardDate>
    <cbc:ReceivedTenderQuantity>1</cbc:ReceivedTenderQuantity>
    <cac:WinningParty>
     <cac:PartyIdentification><cbc:ID schemeName="NIF">es-b96.584.131</cbc:ID></cac:PartyIdentification>
     <cac:PartyName><cbc:Name>Empresa, S.L.</cbc:Name></cac:PartyName>
    </cac:WinningParty>
    <cac:AwardedTenderedProject>
     <cbc:ProcurementProjectLotID>2</cbc:ProcurementProjectLotID>
     <cac:LegalMonetaryTotal><cbc:TaxExclusiveAmount>900</cbc:TaxExclusiveAmount></cac:LegalMonetaryTotal>
    </cac:AwardedTenderedProject>
   </cac:TenderResult>
   <cac:TenderResult>
    <cbc:ResultCode>3</cbc:ResultCode>
   </cac:TenderResult>
  </cac-place-ext:ContractFolderStatus>
 </entry>
 <entry><id>https://example/sin-estado</id></entry>
</feed>"""


class ParseTest(unittest.TestCase):
    def setUp(self):
        self.parsed = [p for e in entries(io.BytesIO(FEED)) if (p := parse_entry(e))]

    def test_one_contract_entries_without_status_are_skipped(self):
        self.assertEqual(len(self.parsed), 1)

    def test_contract_fields(self):
        c, _ = self.parsed[0]
        self.assertEqual(c["expediente"], "EXP-1")
        self.assertEqual(c["organo_nif"], "P4611200I")  # el NIF, no el DIR3
        self.assertEqual(c["jerarquia"], "Sector Publico > Ayuntamientos")
        self.assertEqual(c["objeto"], "Titulo de respaldo")  # sin nombre, usa el título
        self.assertEqual(c["presupuesto"], 1000.5)
        self.assertIsNone(c["cpv"])  # lo que falta queda vacío

    def test_results(self):
        _, r = self.parsed[0]
        self.assertEqual(len(r), 2)
        self.assertEqual(r[0]["adjudicatario_nif"], "B96584131")
        self.assertEqual(r[0]["ofertas"], 1)
        self.assertEqual(r[0]["lote"], "2")
        self.assertEqual(r[0]["importe"], 900.0)
        self.assertIsNone(r[1]["adjudicatario_nif"])  # desierto: sin ganador

    def test_nif(self):
        self.assertEqual(nif(" b-12.345.678 "), "B12345678")
        self.assertEqual(nif("ESB12345678"), "B12345678")
        self.assertIsNone(nif(""))



class ZipTest(unittest.TestCase):
    def test_complete_and_truncated_zip(self):
        import tempfile
        import zipfile
        from pathlib import Path

        from build import atom_files

        with tempfile.TemporaryDirectory() as t:
            z = Path(t) / "m.zip"
            with zipfile.ZipFile(z, "w", zipfile.ZIP_DEFLATED) as f:
                f.writestr("a.atom", FEED)
                f.writestr("b.atom", FEED * 3)
            self.assertEqual([n for n, _ in atom_files(z)], ["a.atom", "b.atom"])
            # Cortado a mitad del segundo fichero: el primero se sigue leyendo entero.
            data = z.read_bytes()
            cut = Path(t) / "cut.zip"
            cut.write_bytes(data[: len(data) - 200])
            got = list(atom_files(cut))
            self.assertEqual([n for n, _ in got], ["a.atom"])
            self.assertEqual(got[0][1], FEED)


class PalabrasTest(unittest.TestCase):
    def test_normaliza(self):
        from build import palabras, bucket

        # Mismo resultado que palabras() en web/src/search.ts.
        self.assertEqual(
            palabras("Limpieza VIARIA del Área de Málaga, año 2026 (lote 1) limpieza"),
            ["limpieza", "viaria", "area", "malaga", "ano", "2026", "lote"],
        )
        self.assertEqual(palabras(None), [])
        # FNV-1a, igual que bucket() en web/src/db.ts.
        self.assertEqual(bucket("limpieza"), 80)


class FeedsTest(unittest.TestCase):
    def test_canal(self):
        import datetime as dt
        import xml.dom.minidom

        from build import item, organo_id, rss

        # Mismo resultado que organoId() en web/src/feeds.ts (SHA-1, 16 hex).
        self.assertEqual(organo_id("Pleno del Ayuntamiento de Boadilla del Monte"), "69f7b4adb7659af5")
        row = {
            "fecha": dt.date(2026, 11, 3), "objeto": "Obras <urgentes> & reparación\x07", "evl": "abc%3D",
            "lote": None, "adjudicatario_nif": "B1", "importe": 1000.0,
        }
        doc = rss("Prueba & más", "https://x/#/", "https://x/f.xml", "d", [item(row, "A · 1.000 €", "https://x/")], "Tue, 03 Nov 2026 00:00:00 +0000")
        dom = xml.dom.minidom.parseString(doc.encode())
        self.assertEqual(dom.getElementsByTagName("title")[1].firstChild.data, "Obras <urgentes> & reparación")
        self.assertIn("idEvl=abc%3D", dom.getElementsByTagName("link")[1].firstChild.data)


if __name__ == "__main__":
    unittest.main()
