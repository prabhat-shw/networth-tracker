import { describe, expect, it } from "vitest";
import { cellRef, excelSerialToIso, readXlsx, XlsxError } from "./xlsx";
import { ZIP_CAPS, ZipError } from "./zip";
import { type FixtureEntry, makeZip } from "./zip-fixture";

const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
const R =
  'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';

const WORKBOOK = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook ${NS} ${R}><workbookPr/><sheets>
<sheet name="Holdings" sheetId="1" r:id="rId1"/>
<sheet name="Monthly totals" sheetId="2" r:id="rId2"/>
</sheets></workbook>`;

const RELS = `<?xml version="1.0"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="…/worksheet" Target="worksheets/sheet1.xml"/>
<Relationship Id="rId2" Type="…/worksheet" Target="/xl/worksheets/sheet2.xml"/>
<Relationship Id="rId3" Type="…/sharedStrings" Target="sharedStrings.xml"/>
</Relationships>`;

const SHARED = `<sst ${NS} count="5" uniqueCount="5">
<si><t>Name</t></si>
<si><t>Current value ₹</t></si>
<si><r><t>HDFC </t></r><r><rPr><b/></rPr><t>Flexi&amp;Cap</t></r><rPh sb="0" eb="1"><t>ignored</t></rPh></si>
<si><t xml:space="preserve"> Me 50; Asha 50 </t></si>
<si/>
</sst>`;

const SHEET1 = `<worksheet ${NS}><sheetData>
<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="D1" t="inlineStr"><is><t>Owners</t></is></c></row>
<row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2"><v>125000.5</v></c><c r="C2" s="3"/><c r="D2" t="s"><v>3</v></c></row>
<row r="4"><c r="A4" t="inlineStr"><is><t>Gold &lt;24k&gt;</t></is></c><c r="B4" t="b"><v>1</v></c><c r="C4" t="str"><f>A4&amp;""</f><v>x</v></c><c r="E4" t="e"><v>#N/A</v></c></row>
</sheetData></worksheet>`;

const SHEET2 = `<worksheet ${NS}><sheetData>
<row><c><v>45627</v></c><c t="s"><v>4</v></c><c><v>-3</v></c></row>
<row><c r="B2"><v>60</v></c></row>
</sheetData></worksheet>`;

function book(
  over: Record<string, string | undefined> = {},
): Promise<Uint8Array> {
  const parts: Record<string, string | undefined> = {
    "[Content_Types].xml": "<Types/>",
    "xl/workbook.xml": WORKBOOK,
    "xl/_rels/workbook.xml.rels": RELS,
    "xl/sharedStrings.xml": SHARED,
    "xl/worksheets/sheet1.xml": SHEET1,
    "xl/worksheets/sheet2.xml": SHEET2,
    ...over,
  };
  const entries: FixtureEntry[] = Object.entries(parts)
    .filter((e): e is [string, string] => e[1] !== undefined)
    .map(([name, data], i) => ({ name, data, deflate: i % 2 === 1 }));
  return makeZip(entries);
}

describe("readXlsx", () => {
  it("reads every sheet in workbook order into a rectangular string grid", async () => {
    const wb = await readXlsx(await book());
    expect(wb.date1904).toBe(false);
    expect(wb.sheets.map((s) => s.name)).toEqual([
      "Holdings",
      "Monthly totals",
    ]);
    expect(wb.sheets[0].rows).toEqual([
      ["Name", "Current value ₹", "", "Owners", ""],
      ["HDFC Flexi&Cap", "125000.5", "", " Me 50; Asha 50 ", ""],
      ["", "", "", "", ""],
      ["Gold <24k>", "TRUE", "x", "", "#N/A"],
    ]);
    expect(wb.sheets[1].rows).toEqual([
      ["45627", "", "-3"],
      ["", "60", ""],
    ]);
  });

  it("reads the 1904 date flag, a sheet without shared strings and a prefixed namespace", async () => {
    const wb = await readXlsx(
      await book({
        "xl/workbook.xml": WORKBOOK.replace(
          "<workbookPr/>",
          '<workbookPr date1904="1"/>',
        ),
        "xl/sharedStrings.xml": undefined,
        "xl/worksheets/sheet1.xml": `<x:worksheet xmlns:x="urn:x"><x:sheetData><x:row r="2"><x:c r="AB2"><x:v>7</x:v></x:c></x:row></x:sheetData></x:worksheet>`,
        "xl/worksheets/sheet2.xml": `<worksheet ${NS}><sheetData/></worksheet>`,
      }),
    );
    expect(wb.date1904).toBe(true);
    expect(wb.sheets[0].rows).toHaveLength(2);
    expect(wb.sheets[0].rows[1][27]).toBe("7");
    expect(wb.sheets[1].rows).toEqual([]);
  });

  it("refuses a zip that isn't a workbook, or one missing a sheet part", async () => {
    await expect(
      readXlsx(await book({ "xl/workbook.xml": undefined })),
    ).rejects.toThrow(/xl\/workbook\.xml is missing/);
    await expect(
      readXlsx(await book({ "xl/worksheets/sheet2.xml": undefined })),
    ).rejects.toThrow(new XlsxError('sheet "Monthly totals" is missing'));
  });

  it("passes container errors through as ZipError", async () => {
    await expect(readXlsx(new Uint8Array([1, 2, 3]))).rejects.toThrow(ZipError);
    const caps = { ...ZIP_CAPS, maxTotalBytes: 500 };
    await expect(readXlsx(await book(), caps)).rejects.toThrow(ZipError);
  });

  it("refuses malformed XML, bad references and oversized sheets", async () => {
    const sheet = (rows: string) =>
      book({
        "xl/worksheets/sheet1.xml": `<worksheet><sheetData>${rows}</sheetData></worksheet>`,
      });
    await expect(readXlsx(await sheet("<row>"))).rejects.toThrow(
      /malformed workbook/,
    );
    await expect(
      readXlsx(await sheet('<row r="1"><c r="A1" t="s"><v>99</v></c></row>')),
    ).rejects.toThrow(/shared string 99/);
    await expect(
      readXlsx(await sheet('<row r="1"><c r="A2"><v>1</v></c></row>')),
    ).rejects.toThrow(/outside its row/);
    await expect(
      readXlsx(await sheet('<row r="1"><c r="XFE1"><v>1</v></c></row>')),
    ).rejects.toThrow(/out of range/);
    await expect(
      readXlsx(
        await sheet('<row r="1000000"><c r="ZZ1000000"><v>1</v></c></row>'),
      ),
    ).rejects.toThrow(/too large/);
  });
});

describe("cellRef", () => {
  it("maps references to zero-based row and column", () => {
    expect(cellRef("A1")).toEqual([0, 0]);
    expect(cellRef("Z9")).toEqual([8, 25]);
    expect(cellRef("AB12")).toEqual([11, 27]);
    expect(cellRef("XFD1048576")).toEqual([1048575, 16383]);
    expect(() => cellRef("a1")).toThrow(XlsxError);
  });
});

describe("excelSerialToIso", () => {
  it("converts 1900-system serials, keeping the Lotus leap-year bug", () => {
    expect(excelSerialToIso(1)).toBe("1900-01-01");
    expect(excelSerialToIso(59)).toBe("1900-02-28");
    expect(excelSerialToIso(60)).toBeNull(); // the fake 1900-02-29
    expect(excelSerialToIso(61)).toBe("1900-03-01");
    expect(excelSerialToIso("45627")).toBe("2024-12-01");
    expect(excelSerialToIso("46362.75")).toBe("2026-12-06");
    expect(excelSerialToIso(2958465)).toBe("9999-12-31");
  });

  it("converts 1904-system serials", () => {
    expect(excelSerialToIso(0, true)).toBe("1904-01-01");
    expect(excelSerialToIso(44165, true)).toBe("2024-12-01");
  });

  it("returns null for anything that isn't a date", () => {
    for (const v of [0, -1, 2958466, Number.NaN, "", "  ", "abc", "1e400"])
      expect(excelSerialToIso(v), String(v)).toBeNull();
  });
});
