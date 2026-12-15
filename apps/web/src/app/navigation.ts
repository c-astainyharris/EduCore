// Role-aware navigation (spec 16.1). Items appear only when the user holds one of the
// permissions AND the school's feature is usable. The server still checks every request.
import type { LucideIcon } from "lucide-react";
import {
  BarChart3,
  BookOpen,
  CalendarCheck,
  CalendarRange,
  CheckSquare,
  ClipboardList,
  Download,
  FileText,
  LayoutDashboard,
  Layers,
  MessageSquare,
  Package,
  ScrollText,
  Settings,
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
      { word: "nav.students", to: "/students", icon: Users, anyOf: ["student.read"] },
      { word: "nav.admissions", to: "/students/new", icon: UserPlus, anyOf: ["admission.manage"] },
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
        word: "nav.gradesheets",
        to: "/gradesheets",
        icon: ClipboardList,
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
        word: "nav.reportCards",
        to: "/report-cards",
        icon: FileText,
        anyOf: ["report.read"],
        feature: "report_cards",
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
        word: "nav.messages",
        to: "/messages",
        icon: MessageSquare,
        anyOf: ["announcement.send"],
        feature: "sms_announcements",
      },
      {
        word: "nav.reports",
        to: "/reports",
        icon: Download,
        anyOf: ["finance.read", "report.read", "audit.read"],
      },
    ],
  },
  {
    word: "nav.groupSetup",
    items: [
      { word: "nav.academicYears", to: "/setup/years", icon: CalendarRange, anyOf: ["academic.setup"] },
      { word: "nav.levelsClasses", to: "/setup/levels", icon: Layers, anyOf: ["academic.setup"] },
      { word: "nav.subjects", to: "/setup/subjects", icon: BookOpen, anyOf: ["academic.setup"] },
      { word: "nav.staffRoles", to: "/staff", icon: UserCog, anyOf: ["user.manage"] },
      { word: "nav.settings", to: "/settings", icon: Settings, anyOf: ["school.settings.manage"] },
      { word: "nav.plan", to: "/plan", icon: Package, anyOf: ["plan.read"] },
    ],
  },
];

export function filterNav(
  groups: NavGroup[],
  can: (p: Permission[]) => boolean,
  feature: (f: FeatureCode) => boolean,
): NavGroup[] {
  return groups
    .map((g) => ({ ...g, items: g.items.filter((i) => can(i.anyOf) && (!i.feature || feature(i.feature))) }))
    .filter((g) => g.items.length > 0);
}
