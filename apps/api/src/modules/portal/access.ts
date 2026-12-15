// Parent and student access check (spec 13.6.4). Built live on EVERY request inside the
// request transaction; nothing is cached in the session. Anything outside the set is 404.
import type { Tx } from "@educore/db";

const LEFT_GRACE_DAYS = 180; // PRT-07

export async function viewableStudentIds(
  tx: Tx,
  userId: string,
  role: "parent" | "student",
  now: Date,
): Promise<string[]> {
  const cutoff = new Date(now.getTime() - LEFT_GRACE_DAYS * 86_400_000);
  const stillVisible = (s: { status: string; left_on: Date | null }) =>
    s.status === "active" || (s.left_on !== null && s.left_on >= cutoff);
  if (role === "parent") {
    const guardians = await tx.guardians.findMany({ where: { user_id: userId }, select: { id: true } });
    if (!guardians.length) return [];
    const links = await tx.studentGuardians.findMany({
      where: {
        guardian_id: { in: guardians.map((g) => g.id) },
        revoked_at: null,
        verified_at: { not: null },
        portal_access: true,
      },
      select: { student_id: true },
    });
    const students = await tx.students.findMany({
      where: { id: { in: links.map((l) => l.student_id) } },
      select: { id: true, status: true, left_on: true },
    });
    return students.filter(stillVisible).map((s) => s.id);
  }
  const me = await tx.students.findFirst({
    where: { user_id: userId },
    select: { id: true, status: true, left_on: true },
  });
  if (!me || !stillVisible(me)) return [];
  // The student's level must have student sign-in turned on (D48).
  const enr = await tx.enrollments.findFirst({
    where: { student_id: me.id },
    orderBy: { starts_on: "desc" },
  });
  if (!enr) return [];
  const section = await tx.sections.findUnique({ where: { id: enr.section_id } });
  const cls = section && (await tx.classes.findUnique({ where: { id: section.class_id } }));
  const level = cls && (await tx.levels.findUnique({ where: { id: cls.level_id } }));
  return level?.student_sign_in ? [me.id] : [];
}
