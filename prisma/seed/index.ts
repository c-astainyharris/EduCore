// Development seed data. ALL people, schools, phone numbers and amounts are fictional.
// Never runs in production (refuses NODE_ENV=production). Usage: pnpm db:seed
// Every development account uses the password in DEV_PASSWORD (see README).
import "../../scripts/lib/load-dotenv.ts";
import argon2 from "argon2";
import { createPrisma, setContext, withTenant, type Tx } from "@educore/db";
import { ARGON2_PARAMS, PLANS, FEATURE_CODES, uuidv7, DEFAULT_RATING_SCALE } from "@educore/shared";
import { encryptSecret } from "../../apps/api/src/security/mfa.ts";
import {
  allocatePayment,
  DEFAULT_SCHEME,
  display,
  periodResult,
  gradeBand,
  type AssessmentDef,
  type Cell,
} from "@educore/calc";

if (!/^[0-9a-f]{64}$/i.test(process.env.MFA_ENCRYPTION_KEY ?? "")) {
  console.error("Set MFA_ENCRYPTION_KEY (64 hex characters) in .env before seeding.");
  process.exit(1);
}
if (process.env.NODE_ENV === "production") {
  console.error("Refusing to load development seed data with NODE_ENV=production.");
  process.exit(1);
}

import { DEV_PASSWORD, DEV_TOTP_SECRET } from "./constants.ts";
const MFA_KEY = process.env.MFA_ENCRYPTION_KEY ?? "";
const db = createPrisma(process.env.DATABASE_URL!, { max: 4 });
const d = (iso: string) => new Date(`${iso}T00:00:00Z`);
let passwordHash = "";

type Ids = Record<string, string>;

async function main() {
  const existing = await db.schools.findFirst({ where: { code: "SHA" } });
  if (existing) {
    console.log("Seed data already loaded (school SHA exists). Run `pnpm db:reset` to start again.");
    return;
  }
  passwordHash = await argon2.hash(DEV_PASSWORD, ARGON2_PARAMS);

  // ---- EduCore team (super-admin) ----
  const superAdmin = await user("+231770000001", "EduCore Team Admin", {
    is_super_admin: true,
    email: "team@educore.example",
  });

  // ---- School 1: full plan, all five levels ----
  const sha = await school(
    "SHA",
    "Sample Hope Academy",
    "Montserrado",
    "Greater Monrovia",
    "full",
    superAdmin,
    {
      address: "Fictional Road, Paynesville City, Montserrado County",
      phone: "+231770000099",
      email: "office@samplehope.example",
      motto: "Learning for life",
    },
  );
  await seedSchoolOne(sha, superAdmin);
  await branding(sha, {
    template: "split",
    color: "blue",
    welcome_title: "Welcome to Sample Hope Academy",
    welcome_message: "Staff, parents and students sign in here.",
    show_motto: true,
  });

  // ---- School 2: standard plan, used to show that schools never see each other ----
  const rms = await school("RMS", "Riverside Model School", "Bong", "Jorquelleh", "standard", superAdmin, {
    address: "Fictional Lane, Gbarnga, Bong County",
  });
  await seedSchoolTwo(rms);
  await branding(rms, {
    template: "banner",
    color: "maroon",
    welcome_title: "Riverside families, welcome",
    welcome_message: null,
    show_motto: false,
  });

  console.log("\nDevelopment seed loaded. Password for every account:", DEV_PASSWORD);
  console.log("See README.md, 'Development accounts', for who is who.");
}

async function user(
  phone: string,
  fullName: string,
  extra: { is_super_admin?: boolean; email?: string; student_number?: string; mfa?: boolean } = {},
) {
  const id = uuidv7();
  const mfa = extra.mfa || extra.is_super_admin;
  await db.users.create({
    data: {
      id,
      phone: extra.student_number ? null : phone,
      email: extra.email ?? null,
      student_number: extra.student_number ?? null,
      full_name: fullName,
      password_hash: passwordHash,
      is_super_admin: extra.is_super_admin ?? false,
      mfa_enabled: !!mfa,
      mfa_secret_enc: mfa ? encryptSecret(DEV_TOTP_SECRET, MFA_KEY) : null,
    },
  });
  return id;
}

async function school(
  code: string,
  name: string,
  county: string,
  district: string,
  plan: keyof typeof PLANS,
  superAdmin: string,
  extra: { address?: string; phone?: string; email?: string; motto?: string },
) {
  const id = uuidv7();
  await db.schools.create({
    data: {
      id,
      code,
      name,
      county,
      district,
      plan_code: plan,
      ...extra,
      settings: {
        sms_cutoff: "16:00",
        single_approver_mode: false,
        receipt_prefix: "RCP",
        invoice_prefix: "INV",
        students_see_fees: false,
        portal_release_delay_hours: 0,
        sms_price_per_part_minor: 25,
      },
    },
  });
  // Feature switches go through the same security-definer function as the platform API (7.4).
  await db.$transaction(async (tx) => {
    await setContext(tx, { userId: superAdmin });
    const on = new Set<string>(PLANS[plan]);
    for (const f of FEATURE_CODES) {
      await tx.$executeRaw`SELECT platform_set_feature(${id}::uuid, ${f}, ${on.has(f) ? "on" : "off"}::feature_state, NULL::date, ${"Plan " + plan})`;
    }
  });
  // Its own address (D72): the code in lower case, e.g. sha.localhost in development.
  await db.schoolDomains.create({
    data: {
      id: uuidv7(),
      school_id: id,
      kind: "subdomain",
      label: code.toLowerCase(),
      status: "active",
      is_primary: true,
    },
  });
  console.log(`School ${code}: ${name} (${plan} plan)`);
  return id;
}

/** Sign-in branding for a school (D72). The table has forced RLS, so the school context is set. */
async function branding(
  schoolId: string,
  b: {
    template: "classic" | "split" | "banner";
    color: string;
    welcome_title: string | null;
    welcome_message: string | null;
    show_motto: boolean;
  },
) {
  await db.$transaction(async (tx) => {
    await setContext(tx, { schoolId });
    await tx.schoolBranding.create({ data: { school_id: schoolId, ...b } });
  });
}

const ROLE = {
  owner: "00000000-0000-7000-8000-000000000101",
  principal: "00000000-0000-7000-8000-000000000102",
  vice_principal: "00000000-0000-7000-8000-000000000103",
  registrar: "00000000-0000-7000-8000-000000000104",
  finance_officer: "00000000-0000-7000-8000-000000000105",
  teacher: "00000000-0000-7000-8000-000000000106",
  parent: "00000000-0000-7000-8000-000000000107",
  student: "00000000-0000-7000-8000-000000000108",
} as const;

async function member(tx: Tx, schoolId: string, userId: string, name: string, roles: (keyof typeof ROLE)[]) {
  const id = uuidv7();
  await tx.schoolMemberships.create({
    data: { id, school_id: schoolId, user_id: userId, display_name: name },
  });
  for (const r of roles) {
    await tx.membershipRoles.create({
      data: { id: uuidv7(), school_id: schoolId, membership_id: id, role_id: ROLE[r] },
    });
  }
  return id;
}

async function seedSchoolOne(schoolId: string, superAdmin: string) {
  // People (fictional)
  const people = {
    owner: await user("+231770000010", "Martha K. Sumo", { mfa: true }),
    principal: await user("+231770000011", "Joseph T. Kollie", { mfa: true }),
    vp: await user("+231770000012", "Grace M. Doe"),
    registrarFinance: await user("+231770000013", "Patience W. Flomo", { mfa: true }),
    finance: await user("+231770000014", "Emmanuel B. Tarr", { mfa: true }),
    teacherMath: await user("+231770000020", "Samuel K. Johnson"),
    teacherScience: await user("+231770000021", "Moses D. Sackie"),
    teacherNursery: await user("+231770000022", "Comfort Y. Kamara"),
    parent: await user("+231770000050", "Rebecca S. Toe"),
  };
  void superAdmin;

  await withTenant(db, { userId: null, schoolId }, async (tx) => {
    const m: Ids = {
      owner: await member(tx, schoolId, people.owner, "Martha K. Sumo", ["owner"]),
      principal: await member(tx, schoolId, people.principal, "Joseph T. Kollie", ["principal"]),
      vp: await member(tx, schoolId, people.vp, "Grace M. Doe", ["vice_principal", "teacher"]),
      // D41: the registrar is also the Finance Officer.
      registrarFinance: await member(tx, schoolId, people.registrarFinance, "Patience W. Flomo", [
        "registrar",
        "finance_officer",
      ]),
      finance: await member(tx, schoolId, people.finance, "Emmanuel B. Tarr", ["finance_officer"]),
      teacherMath: await member(tx, schoolId, people.teacherMath, "Samuel K. Johnson", ["teacher"]),
      teacherScience: await member(tx, schoolId, people.teacherScience, "Moses D. Sackie", ["teacher"]),
      teacherNursery: await member(tx, schoolId, people.teacherNursery, "Comfort Y. Kamara", ["teacher"]),
      parent: await member(tx, schoolId, people.parent, "Rebecca S. Toe", ["parent"]),
    };

    // School-made role example (5.1): "Accountant" with money reports only.
    const accountant = uuidv7();
    await tx.roles.create({
      data: {
        id: accountant,
        school_id: schoolId,
        kind: "school",
        name: "Accountant",
        description: "Sees money reports only",
      },
    });
    await tx.rolePermissions.create({
      data: {
        id: uuidv7(),
        school_id: schoolId,
        role_id: accountant,
        permission: "finance.read",
        scope: "all",
      },
    });
    await tx.rolePermissions.create({
      data: {
        id: uuidv7(),
        school_id: schoolId,
        role_id: accountant,
        permission: "dashboard.read",
        scope: "all",
      },
    });

    // Academic year 2026/2027 (Liberian calendar shape: 2 semesters × 3 periods + exams)
    const year = uuidv7();
    await tx.academicYears.create({
      data: {
        id: year,
        school_id: schoolId,
        name: "2026/2027",
        starts_on: d("2026-09-07"),
        ends_on: d("2027-07-16"),
        status: "current",
      },
    });
    const sem1 = uuidv7();
    const sem2 = uuidv7();
    await tx.semesters.create({
      data: {
        id: sem1,
        school_id: schoolId,
        year_id: year,
        sequence: 1,
        name: "1st Semester",
        starts_on: d("2026-09-07"),
        ends_on: d("2027-01-29"),
        exam_starts_on: d("2027-01-18"),
        exam_ends_on: d("2027-01-29"),
      },
    });
    await tx.semesters.create({
      data: {
        id: sem2,
        school_id: schoolId,
        year_id: year,
        sequence: 2,
        name: "2nd Semester",
        starts_on: d("2027-02-01"),
        ends_on: d("2027-07-16"),
        exam_starts_on: d("2027-06-21"),
        exam_ends_on: d("2027-07-02"),
      },
    });
    const periods: string[] = [];
    const periodDates: [string, string, string, number][] = [
      [sem1, "2026-09-07", "2026-10-16", 1],
      [sem1, "2026-10-19", "2026-11-27", 2],
      [sem1, "2026-11-30", "2027-01-15", 3],
      [sem2, "2027-02-01", "2027-03-12", 1],
      [sem2, "2027-03-15", "2027-04-23", 2],
      [sem2, "2027-04-26", "2027-06-18", 3],
    ];
    for (const [i, [sem, s, e, seq]] of periodDates.entries()) {
      const id = uuidv7();
      periods.push(id);
      await tx.markingPeriods.create({
        data: {
          id,
          school_id: schoolId,
          semester_id: sem,
          sequence: seq,
          name: `Period ${i + 1}`,
          starts_on: d(s),
          ends_on: d(e),
        },
      });
    }
    for (const [date, label] of [
      ["2026-11-05", "Thanksgiving Day"],
      ["2026-12-21", "Christmas break"],
      ["2026-12-22", "Christmas break"],
      ["2026-12-23", "Christmas break"],
      ["2026-12-24", "Christmas break"],
      ["2026-12-25", "Christmas Day"],
      ["2027-01-01", "New Year's Day"],
      ["2027-02-11", "Armed Forces Day"],
      ["2027-03-10", "Decoration Day"],
    ] as const) {
      await tx.calendarDaysOff.create({
        data: { id: uuidv7(), school_id: schoolId, year_id: year, date: d(date), label },
      });
    }

    // Levels for all five stages (D43)
    const lvl: Ids = {};
    const levelDefs = [
      ["Nursery", "nursery", "rating"],
      ["Kindergarten", "kindergarten", "rating"],
      ["Elementary", "elementary", "number"],
      ["Junior High", "junior_high", "number"],
      ["Senior High", "senior_high", "number"],
    ] as const;
    for (const [i, [name, stage, kind]] of levelDefs.entries()) {
      lvl[stage] = uuidv7();
      await tx.levels.create({
        data: {
          id: lvl[stage]!,
          school_id: schoolId,
          name,
          stage,
          sequence: i + 1,
          grading_kind: kind,
          student_sign_in: stage === "junior_high" || stage === "senior_high",
        },
      });
    }
    const classNames: [string, string][] = [
      ["Nursery 1", "nursery"],
      ["Nursery 2", "nursery"],
      ["K1", "kindergarten"],
      ["K2", "kindergarten"],
      ...[1, 2, 3, 4, 5, 6].map((g) => [`Grade ${g}`, "elementary"] as [string, string]),
      ...[7, 8, 9].map((g) => [`Grade ${g}`, "junior_high"] as [string, string]),
      ...[10, 11, 12].map((g) => [`Grade ${g}`, "senior_high"] as [string, string]),
    ];
    const cls: Ids = {};
    for (const [i, [name, stage]] of classNames.entries()) {
      cls[name] = uuidv7();
      await tx.classes.create({
        data: {
          id: cls[name]!,
          school_id: schoolId,
          level_id: lvl[stage]!,
          name,
          sequence: i + 1,
          is_graduating: name === "Grade 12",
        },
      });
    }
    for (let i = 0; i < classNames.length - 1; i++) {
      await tx.classes.update({
        where: { id: cls[classNames[i]![0]]! },
        data: { next_class_id: cls[classNames[i + 1]![0]]! },
      });
    }
    const sec: Ids = {};
    for (const name of Object.keys(cls)) {
      sec[name] = uuidv7();
      await tx.sections.create({
        data: { id: sec[name]!, school_id: schoolId, class_id: cls[name]!, name: "A" },
      });
    }
    sec["Grade 7B"] = uuidv7();
    await tx.sections.create({
      data: { id: sec["Grade 7B"]!, school_id: schoolId, class_id: cls["Grade 7"]!, name: "B" },
    });

    // Subjects (Liberian school subjects) and skill areas for Nursery and Kindergarten
    const subj: Ids = {};
    const subjects = [
      ["BIB", "Bible / R.E."],
      ["ENG", "English"],
      ["LIT", "Literature"],
      ["MATH", "Mathematics"],
      ["SCI", "Gen. Science"],
      ["HIST", "History"],
      ["CIV", "Civics"],
      ["GEO", "Geography"],
      ["FRE", "French"],
    ] as const;
    for (const [code, name] of subjects) {
      subj[code] = uuidv7();
      await tx.subjects.create({ data: { id: subj[code]!, school_id: schoolId, code, name } });
    }
    const skills = [
      ["LANG", "Language"],
      ["NUM", "Numbers"],
      ["SOC", "Social skills"],
      ["MOT", "Motor skills"],
    ] as const;
    for (const [code, name] of skills) {
      subj[code] = uuidv7();
      await tx.subjects.create({
        data: { id: subj[code]!, school_id: schoolId, code, name, kind: "skill_area" },
      });
    }
    for (const c of Object.keys(cls)) {
      const rating = c.startsWith("Nursery") || c.startsWith("K");
      const list = rating ? skills.map((s) => s[0]) : subjects.map((s) => s[0]);
      for (const [i, code] of list.entries()) {
        await tx.classSubjects.create({
          data: {
            id: uuidv7(),
            school_id: schoolId,
            class_id: cls[c]!,
            subject_id: subj[code]!,
            is_core: rating || ["ENG", "MATH", "SCI"].includes(code),
            sequence: i + 1,
          },
        });
      }
    }

    // Grading rules: number scheme for Grades 1–12, rating scheme for Nursery and KG
    const scheme: Ids = {};
    for (const stage of ["elementary", "junior_high", "senior_high"]) {
      scheme[stage] = uuidv7();
      await tx.gradingSchemes.create({
        data: {
          id: scheme[stage]!,
          school_id: schoolId,
          level_id: lvl[stage]!,
          version: 1,
          kind: "number",
          definition: DEFAULT_SCHEME as object,
        },
      });
    }
    const ratingDefinition = {
      scale: DEFAULT_RATING_SCALE,
      skillAreas: {
        LANG: [
          { key: "letters", label: "Knows letters A to Z" },
          { key: "speaks", label: "Speaks in full sentences" },
        ],
        NUM: [
          { key: "count20", label: "Counts to 20" },
          { key: "shapes", label: "Knows shapes" },
        ],
        SOC: [{ key: "shares", label: "Shares with others" }],
        MOT: [{ key: "pencil", label: "Holds a pencil well" }],
      },
      conductScale: "E/G/S/I/U",
    };
    for (const stage of ["nursery", "kindergarten"]) {
      scheme[stage] = uuidv7();
      await tx.gradingSchemes.create({
        data: {
          id: scheme[stage]!,
          school_id: schoolId,
          level_id: lvl[stage]!,
          version: 1,
          kind: "rating",
          definition: ratingDefinition,
        },
      });
    }

    // Teacher assignments
    const assign = async (
      membership: string,
      section: string,
      subject: string | null,
      classTeacher = false,
    ) =>
      tx.teacherAssignments.create({
        data: {
          id: uuidv7(),
          school_id: schoolId,
          year_id: year,
          membership_id: membership,
          section_id: sec[section]!,
          subject_id: subject,
          is_class_teacher: classTeacher,
        },
      });
    await assign(m.teacherMath!, "Grade 7", null, true);
    await assign(m.teacherMath!, "Grade 7", subj.MATH!);
    await assign(m.teacherMath!, "Grade 7", subj.ENG!);
    await assign(m.teacherScience!, "Grade 7", subj.SCI!);
    await assign(m.teacherScience!, "Grade 10", subj.MATH!);
    await assign(m.vp!, "Grade 10", null, true);
    await assign(m.teacherNursery!, "K1", null, true);
    for (const s of skills) await assign(m.teacherNursery!, "K1", subj[s[0]]!);

    // Students (fictional names)
    const counter = { n: 0 };
    const nextNumber = () => `SHA-2026-${String(++counter.n).padStart(4, "0")}`;
    const grade7 = [
      ["Blessing", "N.", "Jones", "female"],
      ["Joseph", null, "Johnson", "male"],
      ["Mercy", "K.", "Paye", "female"],
      ["Prince", "T.", "Kpoto", "male"],
      ["Hawa", null, "Sirleaf", "female"],
      ["Abraham", "S.", "Flomo", "male"],
      ["Esther", "B.", "Wleh", "female"],
      ["Daniel", null, "Kollie", "male"],
      ["Fatu", "M.", "Kromah", "female"],
      ["Isaac", "D.", "Nyumah", "male"],
      ["Ruth", null, "Gbassie", "female"],
      ["Aaron", "J.", "Toe", "male"],
    ] as const;
    const enroll = async (
      section: string,
      list: readonly (readonly [string, string | null, string, "female" | "male"])[],
      dob: string,
    ) => {
      const ids: string[] = [];
      for (const [first, middle, last, sex] of list) {
        const id = uuidv7();
        await tx.students.create({
          data: {
            id,
            school_id: schoolId,
            admission_number: nextNumber(),
            first_name: first,
            middle_name: middle,
            last_name: last,
            date_of_birth: d(dob),
            sex,
            nationality: "Liberian",
          },
        });
        await tx.enrollments.create({
          data: {
            id: uuidv7(),
            school_id: schoolId,
            student_id: id,
            year_id: year,
            section_id: sec[section]!,
            starts_on: d("2026-09-07"),
          },
        });
        ids.push(id);
      }
      return ids;
    };
    const s7 = await enroll("Grade 7", grade7, "2013-05-14");
    const s10 = await enroll(
      "Grade 10",
      [
        ["Peter", "W.", "Doe", "male"],
        ["Comfort", null, "Massaquoi", "female"],
        ["James", "K.", "Sumo", "male"],
        ["Victoria", "A.", "Kamara", "female"],
      ],
      "2010-03-02",
    );
    const sK1 = await enroll(
      "K1",
      [
        ["Little", "M.", "Toe", "female"],
        ["Junior", null, "Wesseh", "male"],
        ["Kebeh", null, "Saye", "female"],
      ],
      "2021-08-20",
    );
    await enroll(
      "Nursery 1",
      [
        ["Baby", "G.", "Cooper", "female"],
        ["Emmanuel", null, "Mulbah", "male"],
      ],
      "2022-11-01",
    );

    // Guardians: Rebecca S. Toe is the parent of Aaron Toe (Grade 7) and Little M. Toe (K1)
    const rebecca = uuidv7();
    await tx.guardians.create({
      data: {
        id: rebecca,
        school_id: schoolId,
        full_name: "Rebecca S. Toe",
        phone: "+231770000050",
        user_id: people.parent,
      },
    });
    const link = async (studentId: string, guardianId: string, rel: string) =>
      tx.studentGuardians.create({
        data: {
          id: uuidv7(),
          school_id: schoolId,
          student_id: studentId,
          guardian_id: guardianId,
          relationship: rel,
          is_primary: true,
          verified_by: people.registrarFinance,
          verified_at: new Date(),
        },
      });
    await link(s7[11]!, rebecca, "Mother");
    await link(sK1[0]!, rebecca, "Mother");
    for (const [i, sid] of [...s7.slice(0, 11), ...s10, ...sK1.slice(1)].entries()) {
      const g = uuidv7();
      await tx.guardians.create({
        data: {
          id: g,
          school_id: schoolId,
          full_name: `Parent of student ${i + 1}`,
          phone: `+2317700011${String(i).padStart(2, "0")}`,
        },
      });
      await link(sid, g, i % 2 ? "Father" : "Mother");
    }

    // Student sign-in example: Peter W. Doe (Grade 10, Senior High has student sign-in on)
    const peter = await tx.students.findUniqueOrThrow({ where: { id: s10[0]! } });
    const peterUser = await user("", "Peter W. Doe", { student_number: peter.admission_number });
    await tx.students.update({ where: { id: peter.id }, data: { user_id: peterUser } });
    await member(tx, schoolId, peterUser, "Peter W. Doe", ["student"]);

    // Attendance: last week for Grade 7A
    for (const date of ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11"]) {
      const session = uuidv7();
      await tx.attendanceSessions.create({
        data: {
          id: session,
          school_id: schoolId,
          section_id: sec["Grade 7"]!,
          date: d(date),
          submitted_by: people.teacherMath,
          first_applied_at: new Date(`${date}T08:30:00Z`),
        },
      });
      for (const [i, sid] of s7.entries()) {
        const status = (i + Number(date.slice(-1))) % 9 === 0 ? "absent" : i % 7 === 3 ? "late" : "present";
        await tx.attendanceRecords.create({
          data: { id: uuidv7(), school_id: schoolId, session_id: session, student_id: sid, status },
        });
      }
    }

    // Gradesheets for Grade 7A, Period 1: Mathematics released, English sent to principal
    const mkSheet = async (
      subject: string,
      status: "draft" | "submitted" | "released",
      periodIdx: number,
    ) => {
      const id = uuidv7();
      await tx.gradesheets.create({
        data: {
          id,
          school_id: schoolId,
          section_id: sec["Grade 7"]!,
          subject_id: subject,
          type: "period",
          period_id: periods[periodIdx]!,
          scheme_id: scheme.junior_high!,
          teacher_membership_id: m.teacherMath!,
          teacher_user_id: people.teacherMath,
          status: "draft",
        },
      });
      const defs: AssessmentDef[] = [];
      for (const [cat, title, max] of [
        ["Test", "Test 1", 50],
        ["Test", "Test 2", 50],
        ["Quiz", "Quiz 1", 20],
        ["Homework", "Homework", 10],
        ["Participation", "Class work", 10],
      ] as const) {
        const aid = uuidv7();
        defs.push({ id: aid, category: cat, maxScore: max });
        await tx.assessments.create({
          data: { id: aid, school_id: schoolId, gradesheet_id: id, category: cat, title, max_score: max },
        });
      }
      const results: Record<string, number | null> = {};
      for (const [i, sid] of s7.entries()) {
        const cells: Record<string, Cell> = {};
        for (const [j, a] of defs.entries()) {
          const score = Math.min(a.maxScore, Math.round(a.maxScore * (0.62 + ((i * 7 + j * 3) % 37) / 100)));
          cells[a.id] = i === 4 && j === 2 ? { flag: "excused" } : { score };
          const c = cells[a.id]!;
          await tx.assessmentScores.create({
            data: {
              id: uuidv7(),
              school_id: schoolId,
              assessment_id: a.id,
              student_id: sid,
              score: c.flag ? null : c.score!,
              flag: c.flag ?? null,
            },
          });
        }
        const r = periodResult(DEFAULT_SCHEME, defs, cells);
        results[sid] = r ? r.toNumber() : null;
        if (status === "released" && r) {
          await tx.studentResults.create({
            data: {
              id: uuidv7(),
              school_id: schoolId,
              student_id: sid,
              subject_id: subject,
              scope: "period",
              scope_id: periods[periodIdx]!,
              value: r.toFixed(2),
              display: display(r),
              grade: gradeBand(r, DEFAULT_SCHEME.bands),
              scheme_id: scheme.junior_high!,
            },
          });
        }
      }
      if (status !== "draft") {
        await tx.gradesheets.update({
          where: { id },
          data: { status: status === "released" ? "submitted" : status },
        });
        await tx.gradesheetEvents.create({
          data: {
            id: uuidv7(),
            school_id: schoolId,
            gradesheet_id: id,
            action: "submit",
            actor: people.teacherMath,
          },
        });
      }
      if (status === "released") {
        await tx.gradesheets.update({
          where: { id },
          data: {
            status: "released",
            released_by: people.principal,
            released_at: new Date("2026-10-23T12:00:00Z"),
          },
        });
        await tx.gradesheetEvents.create({
          data: {
            id: uuidv7(),
            school_id: schoolId,
            gradesheet_id: id,
            action: "release",
            actor: people.principal,
          },
        });
      }
      return id;
    };
    await mkSheet(subj.MATH!, "released", 0);
    await mkSheet(subj.ENG!, "submitted", 0);
    await mkSheet(subj.MATH!, "draft", 1);

    // Conduct and progress for Period 1 (proposed D53)
    for (const [i, sid] of s7.entries()) {
      await tx.studentPeriodMarks.create({
        data: {
          id: uuidv7(),
          school_id: schoolId,
          student_id: sid,
          period_id: periods[0]!,
          conduct_code: i % 5 === 0 ? "E" : "G",
          progress_code: "S",
          entered_by: people.teacherMath,
        },
      });
    }

    // Fees 2026/2027: Grade 7 tuition in US$, registration in L$ (kept apart)
    const usdStructure = uuidv7();
    const lrdStructure = uuidv7();
    await tx.feeStructures.create({
      data: {
        id: usdStructure,
        school_id: schoolId,
        year_id: year,
        class_id: cls["Grade 7"]!,
        currency: "USD",
        name: "Grade 7 tuition 2026/2027",
      },
    });
    await tx.feeItems.create({
      data: {
        id: uuidv7(),
        school_id: schoolId,
        structure_id: usdStructure,
        name: "Tuition, 1st semester",
        amount_minor: 15000,
        due_on: d("2026-09-30"),
      },
    });
    await tx.feeItems.create({
      data: {
        id: uuidv7(),
        school_id: schoolId,
        structure_id: usdStructure,
        name: "Tuition, 2nd semester",
        amount_minor: 15000,
        due_on: d("2027-02-15"),
      },
    });
    await tx.feeStructures.create({
      data: {
        id: lrdStructure,
        school_id: schoolId,
        year_id: year,
        class_id: cls["Grade 7"]!,
        currency: "LRD",
        name: "Grade 7 registration 2026/2027",
      },
    });
    await tx.feeItems.create({
      data: {
        id: uuidv7(),
        school_id: schoolId,
        structure_id: lrdStructure,
        name: "Registration and exam fee",
        amount_minor: 450000,
        due_on: d("2026-09-15"),
      },
    });

    let invoiceNo = 0;
    let receiptNo = 0;
    const bills: Record<
      string,
      {
        id: string;
        currency: "USD" | "LRD";
        balanceMinor: number;
        dueOn: string;
        issuedOn: string;
        total: number;
      }[]
    > = {};
    for (const sid of s7) {
      bills[sid] = [];
      for (const [structure, currency, items] of [
        [
          usdStructure,
          "USD",
          [
            ["Tuition, 1st semester", 15000],
            ["Tuition, 2nd semester", 15000],
          ],
        ],
        [lrdStructure, "LRD", [["Registration and exam fee", 450000]]],
      ] as const) {
        const id = uuidv7();
        const total = items.reduce((s, [, a]) => s + a, 0);
        await tx.invoices.create({
          data: {
            id,
            school_id: schoolId,
            number: `INV-2026-${String(++invoiceNo).padStart(5, "0")}`,
            student_id: sid,
            year_id: year,
            fee_structure_id: structure,
            currency,
            issued_on: d("2026-09-07"),
            due_on: d(currency === "USD" ? "2026-09-30" : "2026-09-15"),
            total_minor: total,
            balance_minor: total,
          },
        });
        for (const [name, amount] of items)
          await tx.invoiceItems.create({
            data: { id: uuidv7(), school_id: schoolId, invoice_id: id, name, amount_minor: amount },
          });
        bills[sid]!.push({
          id,
          currency,
          balanceMinor: total,
          dueOn: currency === "USD" ? "2026-09-30" : "2026-09-15",
          issuedOn: "2026-09-07",
          total,
        });
      }
    }
    const pay = async (
      sid: string,
      amount: number,
      currency: "USD" | "LRD",
      method: "cash" | "mobile_money",
      ref: string | null,
      on: string,
      recorder: string,
    ) => {
      const id = uuidv7();
      await tx.payments.create({
        data: {
          id,
          school_id: schoolId,
          student_id: sid,
          amount_minor: amount,
          currency,
          method,
          external_reference: ref,
          received_on: d(on),
          recorder_id: recorder,
          status: method === "cash" ? "verified" : "unverified",
          verified_by: method === "cash" ? recorder : null,
          verified_at: method === "cash" ? new Date() : null,
        },
      });
      const { allocations } = allocatePayment(amount, currency, bills[sid]!);
      for (const a of allocations) {
        await tx.paymentAllocations.create({
          data: {
            id: uuidv7(),
            school_id: schoolId,
            payment_id: id,
            invoice_id: a.invoiceId,
            amount_minor: a.amountMinor,
          },
        });
        const b = bills[sid]!.find((x) => x.id === a.invoiceId)!;
        b.balanceMinor -= a.amountMinor;
        await tx.invoices.update({
          where: { id: b.id },
          data: { balance_minor: b.balanceMinor, status: b.balanceMinor === 0 ? "paid" : "partly_paid" },
        });
      }
      await tx.receipts.create({
        data: {
          id: uuidv7(),
          school_id: schoolId,
          number: `RCP-${String(++receiptNo).padStart(6, "0")}`,
          payment_id: id,
        },
      });
    };
    for (const [i, sid] of s7.entries()) {
      if (i % 3 !== 2)
        await pay(sid, i % 2 ? 15000 : 10000, "USD", "cash", null, "2026-09-10", people.finance);
      if (i % 4 === 0)
        await pay(
          sid,
          450000,
          "LRD",
          "mobile_money",
          `MM2026${String(i).padStart(4, "0")}`,
          "2026-09-12",
          people.registrarFinance,
        );
    }
    await tx.documentCounters.createMany({
      data: [
        { school_id: schoolId, kind: "admission", scope_key: "2026", next_value: counter.n + 1 },
        { school_id: schoolId, kind: "invoice", scope_key: "2026", next_value: invoiceNo + 1 },
        { school_id: schoolId, kind: "receipt", scope_key: "", next_value: receiptNo + 1 },
      ],
    });

    await tx.auditLogs.create({
      data: {
        id: uuidv7(),
        school_id: schoolId,
        actor_user_id: null,
        action: "seed.loaded",
        target_type: "school",
        target_id: schoolId,
        reason: "Development seed data",
      },
    });
  });
}

async function seedSchoolTwo(schoolId: string) {
  const owner = await user("+231770000060", "Thomas G. Yarkpawolo", { mfa: true });
  const teacher = await user("+231770000061", "Annie B. Freeman");
  await withTenant(db, { userId: null, schoolId }, async (tx) => {
    await member(tx, schoolId, owner, "Thomas G. Yarkpawolo", ["owner", "principal"]);
    await member(tx, schoolId, teacher, "Annie B. Freeman", ["teacher"]);
    const year = uuidv7();
    await tx.academicYears.create({
      data: {
        id: year,
        school_id: schoolId,
        name: "2026/2027",
        starts_on: d("2026-09-07"),
        ends_on: d("2027-07-16"),
        status: "current",
      },
    });
    const level = uuidv7();
    await tx.levels.create({
      data: {
        id: level,
        school_id: schoolId,
        name: "Junior High",
        stage: "junior_high",
        sequence: 1,
        grading_kind: "number",
      },
    });
    const cls = uuidv7();
    await tx.classes.create({
      data: { id: cls, school_id: schoolId, level_id: level, name: "Grade 8", sequence: 1 },
    });
    const section = uuidv7();
    await tx.sections.create({ data: { id: section, school_id: schoolId, class_id: cls, name: "A" } });
    for (const [i, [first, last]] of [
      ["Zoe", "Gaye"],
      ["Moses", "Barclay"],
      ["Sarah", "Kpadeh"],
    ].entries()) {
      const id = uuidv7();
      await tx.students.create({
        data: {
          id,
          school_id: schoolId,
          admission_number: `RMS-2026-${String(i + 1).padStart(4, "0")}`,
          first_name: first!,
          last_name: last!,
          date_of_birth: d("2012-06-01"),
          sex: i === 1 ? "male" : "female",
          nationality: "Liberian",
        },
      });
      await tx.enrollments.create({
        data: {
          id: uuidv7(),
          school_id: schoolId,
          student_id: id,
          year_id: year,
          section_id: section,
          starts_on: d("2026-09-07"),
        },
      });
    }
  });
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
