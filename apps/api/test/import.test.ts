// Spreadsheet import (9.5, STU-15..17; D65). Files are built here with the same library schools'
// Excel files are read with. New students go into Grade 5 so other tests' classes stay the same.
import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { adminSql, PHONES, signIn } from "./helpers.js";

const HEAD = [
  "Student number",
  "First name*",
  "Middle name",
  "Last name*",
  "Date of birth*",
  "Sex*",
  "Class*",
  "Nationality",
  "Parent 1 name*",
  "Parent 1 relationship*",
  "Parent 1 phone*",
  "Parent 2 name",
  "Parent 2 relationship",
  "Parent 2 phone",
];
type Cell = string | Date | { formula: string } | null;

async function file(rows: Cell[][]): Promise<string> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Students");
  ws.addRow(HEAD);
  for (const r of rows) ws.addRow(r);
  return Buffer.from(await wb.xlsx.writeBuffer()).toString("base64");
}

const ROWS: Cell[][] = [
  // 2: new, EduCore gives the student number; the date is a real Excel date
  [
    null,
    "Comfort",
    "",
    "Importa",
    new Date(Date.UTC(2015, 8, 14)),
    "F",
    "Grade 5",
    "Liberian",
    "Mary Importa",
    "Mother",
    "0886 501 001",
    "",
    "",
    "",
  ],
  // 3: new, keeps the school's old number, with two parents
  [
    "old-0042",
    "Moses",
    "T.",
    "Importa",
    "02/03/2014",
    "male",
    "grade 5",
    "",
    "James Importa",
    "Father",
    "0886 501 002",
    "Ruth Importa",
    "Mother",
    "0777 501 003",
  ],
  // 4: wrong date form
  [
    null,
    "Esther",
    "",
    "Importa",
    "2015-14-09",
    "F",
    "Grade 5",
    "",
    "Ann Importa",
    "Aunt",
    "0886 501 004",
    "",
    "",
    "",
  ],
  // 5: no such class
  [
    null,
    "Isaac",
    "",
    "Importa",
    "01/01/2013",
    "M",
    "Grade 99",
    "",
    "Paul Importa",
    "Uncle",
    "0886 501 005",
    "",
    "",
    "",
  ],
  // 6: no parent phone, and parent 2 half filled
  [
    null,
    "Ruth",
    "",
    "Importa",
    "01/01/2013",
    "F",
    "Grade 5",
    "",
    "Paul Importa",
    "Uncle",
    "",
    "Sarah",
    "",
    "",
  ],
  // 7: already in EduCore (seeded student number)
  [
    "SHA-2026-0001",
    "Blessing",
    "",
    "Jones",
    "05/05/2013",
    "F",
    "Grade 7A",
    "",
    "Anybody",
    "Mother",
    "0886 501 007",
    "",
    "",
    "",
  ],
  // 8: a formula as a name is kept as text, never run; the class is wrong so it lands in the errors file
  [
    null,
    { formula: 'HYPERLINK("http://bad.example","click")' },
    "",
    "Importa",
    "01/01/2013",
    "M",
    "Nowhere",
    "",
    "X Importa",
    "Father",
    "0886 501 008",
    "",
    "",
    "",
  ],
  // 9: the same person twice in the file
  [
    null,
    "Comfort",
    "",
    "Importa",
    "14/09/2015",
    "F",
    "Grade 5",
    "",
    "Mary Importa",
    "Mother",
    "0886 501 001",
    "",
    "",
    "",
  ],
];

let importId = "";

describe("spreadsheet import (STU-15..17)", () => {
  it("the template has the columns and this school's class names", async () => {
    const r = await signIn(PHONES.registrarFinance);
    const res = await r
      .get("/imports/template")
      .buffer(true)
      .parse((resp, cb) => {
        const chunks: Buffer[] = [];
        resp.on("data", (c: Buffer) => chunks.push(c));
        resp.on("end", () => cb(null, Buffer.concat(chunks)));
      });
    expect(res.status).toBe(200);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.body as unknown as ArrayBuffer);
    expect((wb.getWorksheet("Students")!.getRow(1).values as unknown[]).slice(1)).toEqual(HEAD);
    const classes = (wb.getWorksheet("Classes")!.getColumn(1).values as unknown[]).map(String);
    expect(classes).toContain("Grade 7A");
    expect(classes).toContain("Grade 5");
    const t = await signIn(PHONES.teacherMath);
    expect((await t.get("/imports/template")).status).toBe(403);
  });

  it("checks every row and writes nothing yet; problems name the row, column and what to do", async () => {
    const r = await signIn(PHONES.registrarFinance);
    const [before] = await adminSql<{ n: string }>(
      `SELECT count(*) AS n FROM students WHERE last_name = 'Importa'`,
    );
    const res = await r.post("/imports", { fileName: "register.xlsx", contentBase64: await file(ROWS) });
    expect(res.status).toBe(201);
    importId = res.body.id;
    expect(res.body.counts).toEqual({ rows: 8, new: 2, matched: 1, error: 5, written: 0 });
    const find = (row: number, column: string) =>
      res.body.errors.find((e: { row: number; column: string }) => e.row === row && e.column === column)
        ?.message;
    expect(find(4, "Date of birth")).toBe("Use day/month/year, for example 14/09/2015");
    expect(find(5, "Class")).toContain('No class called "Grade 99"');
    expect(find(6, "Parent 1 phone")).toBe("This box is empty");
    expect(find(6, "Parent 2 phone")).toBe("Parent 2 has no phone");
    expect(find(9, "First name")).toContain("already higher up");
    const [after] = await adminSql<{ n: string }>(
      `SELECT count(*) AS n FROM students WHERE last_name = 'Importa'`,
    );
    expect(after!.n).toBe(before!.n);
  });

  it("confirm writes only the valid new rows, with parents and a class; the old number is kept", async () => {
    const r = await signIn(PHONES.registrarFinance);
    const res = await r.post(`/imports/${importId}/confirm`);
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("done");
    expect(res.body.counts.written).toBe(2);
    const rows = await adminSql<{
      first_name: string;
      admission_number: string;
      class_name: string;
      parents: string;
      confirmed: string;
    }>(
      `SELECT s.first_name, s.admission_number, c.name AS class_name,
              (SELECT count(*) FROM student_guardians g WHERE g.student_id = s.id) AS parents,
              (SELECT count(*) FROM student_guardians g WHERE g.student_id = s.id AND g.verified_at IS NOT NULL) AS confirmed
       FROM students s JOIN enrollments e ON e.student_id = s.id JOIN sections x ON x.id = e.section_id JOIN classes c ON c.id = x.class_id
       WHERE s.last_name = 'Importa' ORDER BY s.first_name`,
    );
    expect(rows.map((x) => [x.first_name, x.class_name, Number(x.parents), Number(x.confirmed)])).toEqual([
      ["Comfort", "Grade 5", 1, 1],
      ["Moses", "Grade 5", 2, 2],
    ]);
    expect(rows.find((x) => x.first_name === "Moses")!.admission_number).toBe("OLD-0042");
    expect(rows.find((x) => x.first_name === "Comfort")!.admission_number).toMatch(/^SHA-2026-\d{4}$/);
    // Confirming again changes nothing.
    expect((await r.post(`/imports/${importId}/confirm`)).body.counts.written).toBe(2);
  });

  it("the same file again adds nobody: every good row is matched (STU-16)", async () => {
    const r = await signIn(PHONES.registrarFinance);
    const res = await r.post("/imports", { fileName: "register.xlsx", contentBase64: await file(ROWS) });
    // Rows 2, 3 and 7, and row 9 too: its person is now in EduCore, so it matches instead of being a repeat.
    expect(res.body.counts).toMatchObject({ new: 0, matched: 4, error: 4 });
  });

  it("a formula in a cell is kept as text and made safe in the errors download (STU-17)", async () => {
    const r = await signIn(PHONES.registrarFinance);
    const csv = await r.get(`/imports/${importId}/errors?format=csv`).buffer(true);
    expect(csv.status).toBe(200);
    expect(csv.text).toContain(`'=HYPERLINK(""http://bad.example"",""click"")`);
    expect(csv.text).toContain("Problem");
    const [log] = await adminSql<{ n: string }>(
      `SELECT count(*) AS n FROM data_export_logs WHERE what = 'import.errors'`,
    );
    expect(Number(log!.n)).toBeGreaterThanOrEqual(1);
  });

  it("refuses more than 5,000 rows or a file over 5 MB (STU-15)", async () => {
    const r = await signIn(PHONES.registrarFinance);
    const many = Array.from(
      { length: 5001 },
      (_, i) =>
        [null, `N${i}`, "", "Big", "01/01/2013", "F", "Grade 5", "", "P", "Mother", "0886 501 001"] as Cell[],
    );
    const rows = await r.post("/imports", { fileName: "big.xlsx", contentBase64: await file(many) });
    expect(rows.status).toBe(413);
    expect(rows.body.error.code).toBe("IMPORT_TOO_LARGE");
    const huge = await r.post("/imports", {
      fileName: "huge.xlsx",
      contentBase64: "A".repeat(7.5 * 1024 * 1024),
    });
    expect(huge.status).toBe(413);
    expect(huge.body.error.code).toBe("IMPORT_TOO_LARGE");
    const notExcel = await r.post("/imports", {
      fileName: "notes.xlsx",
      contentBase64: Buffer.from("hello").toString("base64"),
    });
    expect(notExcel.status).toBe(400);
  });
});
