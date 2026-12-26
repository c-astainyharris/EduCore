// Role-aware navigation (spec 16.1). Items appear only when the user holds one of the
// permissions AND the school's feature is usable. The server still checks every request.
import type { LucideIcon } from "lucide-react";
import {
  BadgeCheck,
  BarChart3,
  BookOpen,
  ClipboardCheck,
  CalendarCheck,
  CalendarRange,
  CheckSquare,
  ClipboardList,
  Download,
  FileText,
  KeyRound,
  Layers,
  LayoutDashboard,
  LifeBuoy,
  Palette,
  MessageSquare,
  MessageSquareText,
  Package,
  Receipt,
  Rocket,
  ScrollText,
  Settings,
  Settings2,
  TrendingUp,
  UserCog,
  UserPlus,
  Users,
  Wallet,
} from "lucide-react";
import type { FeatureCode, Permission } from "@educore/shared";
import type { WordKey } from "@/words";

export interface NavItem {
  word: WordKey;
  to: string;
  icon: LucideIcon;
  anyOf: Permission[];
  feature?: FeatureCode;
  /** Only for people who hold the permission for the whole school (not a teacher's own classes). */
  wholeSchool?: boolean;
}

export interface NavGroup {
  word: WordKey;
  items: NavItem[];
}

export const SCHOOL_NAV: NavGroup[] = [
  {
    word: "nav.groupSchool",
    items: [
      { word: "nav.overview", to: "/", icon: LayoutDashboard, anyOf: ["dashboard.read"] },
      { word: "nav.calendar", to: "/calendar", icon: CalendarRange, anyOf: ["dashboard.read", "academic.setup"] },
      { word: "nav.students", to: "/students", icon: Users, anyOf: ["student.read"] },
      { word: "nav.admissions", to: "/admissions", icon: UserPlus, anyOf: ["admission.manage"] },
      {
        word: "nav.portalAccounts",
        to: "/portal-accounts",
        icon: KeyRound,
        anyOf: ["portal.manage"],
        feature: "parent_portal",
      },
      {
        word: "nav.approvals",
        to: "/approvals",
        icon: CheckSquare,
        anyOf: [
          "reversal.approve",
          "discount.approve",
          "invoice.void.approve",
          "correction.approve",
          "grades.release",
        ],
      },
      { word: "nav.reports", to: "/reports", icon: Download, anyOf: ["finance.read", "report.read", "student.read"] },
      { word: "nav.auditLog", to: "/audit-log", icon: ClipboardCheck, anyOf: ["audit.read"] },
      {
        word: "nav.messages",
        to: "/messages",
        icon: MessageSquare,
        anyOf: ["announcement.send"],
        feature: "sms_announcements",
      },
    ],
  },
  {
    word: "nav.groupTeaching",
    items: [
      {
        word: "nav.attendance",
        to: "/attendance",
        icon: CalendarCheck,
        anyOf: ["attendance.mark"],
        feature: "attendance",
      },
      {
        word: "nav.attendanceReports",
        to: "/attendance/reports",
        icon: CalendarCheck,
        anyOf: ["attendance.mark"],
        feature: "attendance",
      },
      {
        word: "nav.gradesheets",
        to: "/gradesheets",
        icon: ClipboardList,
        anyOf: ["grades.enter", "grades.release"],
        feature: "grades",
      },
      {
        word: "nav.classReports",
        to: "/class-reports",
        icon: MessageSquareText,
        anyOf: ["grades.enter", "grades.release"],
        feature: "grades",
      },
      {
        word: "nav.results",
        to: "/results",
        icon: BarChart3,
        anyOf: ["grades.release", "report.read"],
        feature: "grades",
      },
      {
        word: "nav.promotions",
        to: "/promotions",
        icon: TrendingUp,
        anyOf: ["promotion.decide"],
        feature: "grades",
      },
      {
        word: "nav.reportCards",
        to: "/report-cards",
        icon: FileText,
        anyOf: ["report.read"],
        feature: "report_cards",
        wholeSchool: true,
      },
      {
        word: "nav.transcripts",
        to: "/transcripts",
        icon: ScrollText,
        anyOf: ["report.read"],
        feature: "transcripts",
      },
    ],
  },
  {
    word: "nav.groupMoney",
    items: [
      {
        word: "nav.fees",
        to: "/fees",
        icon: Wallet,
        anyOf: ["payment.record", "finance.read", "fee.setup"],
        feature: "fees",
      },
      {
        word: "nav.bills",
        to: "/bills",
        icon: Receipt,
        anyOf: ["invoice.create", "finance.read"],
        feature: "fees",
      },
      {
        word: "nav.checking",
        to: "/fees/checking",
        icon: BadgeCheck,
        anyOf: ["payment.verify"],
        feature: "fees",
      },
      { word: "nav.feeSetup", to: "/fees/setup", icon: Settings2, anyOf: ["fee.setup"], feature: "fees" },
      {
        word: "nav.financeReports",
        to: "/fees/reports",
        icon: BarChart3,
        anyOf: ["finance.read", "day.close"],
        feature: "fees",
      },
    ],
  },
  {
    word: "nav.groupPeople",
    items: [{ word: "nav.staffRoles", to: "/staff", icon: UserCog, anyOf: ["user.manage"] }],
  },
  {
    word: "nav.groupSetup",
    items: [
      { word: "nav.academicYears", to: "/setup/years", icon: CalendarRange, anyOf: ["academic.setup"] },
      { word: "nav.levelsClasses", to: "/setup/levels", icon: Layers, anyOf: ["academic.setup"] },
      { word: "nav.yearStart", to: "/setup/year-start", icon: Rocket, anyOf: ["enrollment.manage"] },
      { word: "nav.subjects", to: "/setup/subjects", icon: BookOpen, anyOf: ["academic.setup"] },
      { word: "nav.settings", to: "/settings", icon: Settings, anyOf: ["school.settings.manage"] },
      { word: "nav.branding", to: "/setup/branding", icon: Palette, anyOf: ["school.settings.manage"] },
      { word: "nav.plan", to: "/plan", icon: Package, anyOf: ["plan.read"] },
      { word: "nav.supportAccess", to: "/support-access", icon: LifeBuoy, anyOf: ["support.grant"] },
    ],
  },
];

export function filterNav(
  groups: NavGroup[],
  can: (p: Permission[]) => boolean,
  feature: (f: FeatureCode) => boolean,
  canWholeSchool: (p: Permission[]) => boolean = can,
): NavGroup[] {
  return groups
    .map((g) => ({
      ...g,
      items: g.items.filter(
        (i) => (i.wholeSchool ? canWholeSchool(i.anyOf) : can(i.anyOf)) && (!i.feature || feature(i.feature)),
      ),
    }))
    .filter((g) => g.items.length > 0);
}

/** The nav item a path belongs to (longest match), for the top bar's section label. */
export function activeNav(groups: NavGroup[], pathname: string) {
  // A class's own page lives under /setup/classes but belongs to "Levels & classes".
  const p = pathname.startsWith("/setup/classes") ? "/setup/levels" : pathname;
  let best: { group: NavGroup; item: NavItem } | null = null;
  for (const group of groups)
    for (const item of group.items) {
      const hit = item.to === "/" ? p === "/" : p === item.to || p.startsWith(`${item.to}/`);
      if (hit && (!best || item.to.length > best.item.to.length)) best = { group, item };
    }
  return best;
}
