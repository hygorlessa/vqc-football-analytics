#!/usr/bin/env python3
"""Independent XLSX structure+cell content regression validator (stdlib only)."""
import decimal
import hashlib
import json
import pathlib
import sys
import xml.etree.ElementTree as ET
from zipfile import ZipFile

S = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
R = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"
P = "{http://schemas.openxmlformats.org/package/2006/relationships}"

V4 = [
    "VOCAB", "README", "SNAPS_MASTER", "RAW_OBSERVATIONS",
    "TACTICAL_ANALYSIS", "REVISION_LOG", "PLAYERS", "TENDENCIES",
    "VULNERABILITIES", "ST_SNAPS", "DATA_DICTIONARY", "DASHBOARD",
]
V5 = V4 + [
    "ENGINE_CONFIG", "RULE_LIBRARY", "AUTO_TENDENCY_ENGINE",
    "CUSTOM_PATTERN_LAB", "AUTO_GAME_PLAN", "FIELD_CONFIDENCE",
]


def workbook_signature(filename):
    with ZipFile(filename) as z:
        assert z.testzip() is None, "Corrupted ZIP member"
        xml = ET.fromstring(z.read("xl/workbook.xml"))
        rels = ET.fromstring(z.read("xl/_rels/workbook.xml.rels"))
        targets = {r.attrib["Id"]: r.attrib["Target"] for r in rels.findall(P + "Relationship")}
        strings = []
        if "xl/sharedStrings.xml" in z.namelist():
            root = ET.fromstring(z.read("xl/sharedStrings.xml"))
            for si in root.findall(S + "si"):
                strings.append("".join(t.text or "" for t in si.iter(S + "t")))

        result = []
        for sheet in xml.findall(S + "sheets/" + S + "sheet"):
            name = sheet.attrib["name"]
            target = targets[sheet.attrib[R + "id"]]
            if target.startswith("/"):
                part = target.lstrip("/")
            elif target.startswith("xl/"):
                part = target
            else:
                part = "xl/" + target
            root = ET.fromstring(z.read(part))
            cells = []
            for cell in root.findall(".//" + S + "sheetData/" + S + "row/" + S + "c"):
                position = cell.attrib["r"]
                formula = cell.find(S + "f")
                assert formula is None, f"Unexpected formula at {name}!{position}"
                value = cell.find(S + "v")
                typ = cell.attrib.get("t", "n")
                if typ == "inlineStr":
                    inline = cell.find(S + "is")
                    val = "".join(t.text or "" for t in inline.iter(S + "t")) if inline is not None else ""
                    kind = "s"
                elif typ == "s":
                    val = strings[int(value.text)]
                    kind = "s"
                elif typ in ("str", "e"):
                    val = value.text if value is not None else ""
                    kind = typ
                elif typ == "b":
                    val = value.text
                    kind = "b"
                else:
                    if value is None or value.text is None:
                        continue
                    val = str(decimal.Decimal(value.text).normalize())
                    kind = "n"
                cells.append([position, kind, val])
            result.append([name, cells])
        return result


def assert_semantics(label, sheets):
    names = [name for name, _ in sheets]
    assert names == (V4 if label == "v4" else V5), f"{label} canonical tabs changed: {names}"
    sheetmap = {n: dict((ref, (typ, val)) for ref, typ, val in cells) for n, cells in sheets}
    assert len(sheetmap["SNAPS_MASTER"]) >= 15
    assert any(val == "SYN-001" for _, val in sheetmap["SNAPS_MASTER"].values())
    assert any(val == "SYNTHETIC ONLY" for _, val in sheetmap["SNAPS_MASTER"].values())
    assert any(val == "=SUM(1,1)" and typ in ("s", "str")
               for typ, val in sheetmap["RAW_OBSERVATIONS"].values()), (
        "Formula-like untrusted observation must remain plain text: "
        + repr(sheetmap["RAW_OBSERVATIONS"]))
    assert any(val == "SYN-TEND-01" for _, val in sheetmap["TENDENCIES"].values())
    assert any(val == "SYN-VULN-01" for _, val in sheetmap["VULNERABILITIES"].values())
    assert any(val == "Total Snaps" for _, val in sheetmap["DASHBOARD"].values())
    if label == "v5":
        assert any(val == "SYN-RULE" for _, val in sheetmap["RULE_LIBRARY"].values())
        assert any(val == "SYN-TEND-01" for _, val in sheetmap["AUTO_TENDENCY_ENGINE"].values())
        assert any(val == "SYNTHETIC STRUCTURE" for _, val in sheetmap["AUTO_GAME_PLAN"].values())
        assert any(val == "coverage" for _, val in sheetmap["FIELD_CONFIDENCE"].values())


def main():
    directory = pathlib.Path(sys.argv[1])
    expected = pathlib.Path(sys.argv[2]) if len(sys.argv) > 2 else None
    actual = {}
    for label in ("v4", "v5"):
        sheets = workbook_signature(directory / (label + ".xlsx"))
        assert_semantics(label, sheets)
        data = json.dumps(sheets, separators=(",", ":"), ensure_ascii=False).encode()
        actual[label] = {"sha256": hashlib.sha256(data).hexdigest(),
                         "tabs": len(sheets),
                         "cells": sum(len(cells) for _, cells in sheets)}
    print("VQC_XLSX_SEMANTIC_SIGNATURE " + json.dumps(actual, sort_keys=True))
    if expected is not None:
        baseline = json.loads(expected.read_text())
        assert actual == baseline, "V4/V5 workbook semantic regression vs legacy export baseline"


if __name__ == "__main__":
    main()
