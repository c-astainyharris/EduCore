import { lazy, Suspense, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { isApiError } from "@/services/api";
import { SessionProvider, useSession } from "@/services/session";
import { ToastProvider } from "@/components/ui/toast";
import { Spinner } from "@/components/ui/feedback";
import { AppShell } from "@/layouts/AppShell";
import { PortalShell } from "@/layouts/PortalShell";
import { PlatformShell } from "@/layouts/PlatformShell";
import {
  AccountSetupPage,
  ChooseSchoolPage,
  ForgotPasswordPage,
  SecurityCodePage,
  SignInPage,
} from "@/pages/auth";
import { OverviewPage } from "@/pages/Overview";
import { AdmissionPage, StudentProfilePage, StudentsPage } from "@/pages/students";
import { AdmissionsPage } from "@/pages/admissions";
import { LevelsPage, SubjectsPage, YearsPage } from "@/pages/setup";
import { ClassSetupPage } from "@/pages/setupClasses";
import { YearStartPage } from "@/pages/newYear";
import { ImportStudentsPage } from "@/pages/importStudents";
import { AttendancePage } from "@/pages/attendance";
import { AttendanceReportsPage } from "@/pages/attendanceReports";
import { GradesheetPage, GradesheetsPage } from "@/pages/gradesheets";
import { ApprovalsPage, FeesPage } from "@/pages/fees";
import { MessagesPage, NotFoundPage, PlanPage, ReportsPage, SettingsPage } from "@/pages/misc";
import { ResultsPage } from "@/pages/results";
import { ClassReportsPage } from "@/pages/classReports";
import { PromotionsPage } from "@/pages/promotions";
import { StaffPage } from "@/pages/staff";
import { PortalAccountsPage } from "@/pages/portalAccounts";
import { BillsPage, CheckingPage, FeeSetupPage } from "@/pages/bills";
import { FinanceReportsPage } from "@/pages/financeReports";
import { PortalHomePage, PortalStudentPage } from "@/pages/portal";
import { AccountPage } from "@/pages/account";
import { CalendarPage } from "@/pages/CalendarPage";
import { SupportAccessPage } from "@/pages/supportAccess";
import { BrandingPage } from "@/pages/branding";
import { AuditLogsPage } from "@/pages/auditLogs";
import { ErrorBoundary } from "./ErrorBoundary";
import { homePath, Need, PlatformGate, PortalGate, SchoolGate } from "./guards";

// Print layouts and EduCore team pages are loaded only when opened.
const ReportCardsPage = lazy(() => import("@/pages/documents").then((m) => ({ default: m.ReportCardsPage })));
const TranscriptsPage = lazy(() => import("@/pages/documents").then((m) => ({ default: m.TranscriptsPage })));
const PlatformSchoolsPage = lazy(() =>
  import("@/pages/platform").then((m) => ({ default: m.PlatformSchoolsPage })),
);
const PlatformPlansPage = lazy(() =>
  import("@/pages/platform").then((m) => ({ default: m.PlatformPlansPage })),
);
const PlatformSupportPage = lazy(() =>
  import("@/pages/platform").then((m) => ({ default: m.PlatformSupportPage })),
);
const Lazy = ({ children }: { children: ReactNode }) => (
  <Suspense fallback={<Spinner />}>{children}</Suspense>
);

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
      // Do not retry permission or validation answers; retry network trouble once.
      retry: (count, e) => count < 1 && !(isApiError(e) && e.status >= 400 && e.status < 500),
    },
  },
});

/** Public pages send a signed-in person straight to their own area. */
function PublicOnly({ children }: { children: JSX.Element }) {
  const { me, loading } = useSession();
  if (loading)
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Spinner />
      </div>
    );
  if (me && !me.session.mfaRequired && (me.school || me.user.isSuperAdmin))
    return <Navigate to={homePath(me)} replace />;
  return children;
}

export function AppRoutes() {
  return (
    <Routes>
      <Route
        path="/sign-in"
        element={
          <PublicOnly>
            <SignInPage />
          </PublicOnly>
        }
      />
      <Route
        path="/parent/sign-in"
        element={
          <PublicOnly>
            <SignInPage variant="parent" />
          </PublicOnly>
        }
      />
      <Route
        path="/student/sign-in"
        element={
          <PublicOnly>
            <SignInPage variant="student" />
          </PublicOnly>
        }
      />
      <Route path="/account-setup" element={<AccountSetupPage />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/security-code" element={<SecurityCodePage />} />
      <Route path="/choose-school" element={<ChooseSchoolPage />} />

      <Route
        element={
          <SchoolGate>
            <AppShell />
          </SchoolGate>
        }
      >
        <Route index element={<OverviewPage />} />
        <Route path="calendar" element={<CalendarPage />} />
        <Route
          path="students"
          element={
            <Need perm="student.read">
              <StudentsPage />
            </Need>
          }
        />
        <Route
          path="students/import"
          element={
            <Need perm="import.run">
              <ImportStudentsPage />
            </Need>
          }
        />
        <Route
          path="admissions"
          element={
            <Need perm="admission.manage">
              <AdmissionsPage />
            </Need>
          }
        />
        <Route
          path="students/new"
          element={
            <Need perm="admission.manage">
              <AdmissionPage />
            </Need>
          }
        />
        <Route
          path="students/:id"
          element={
            <Need perm="student.read">
              <StudentProfilePage />
            </Need>
          }
        />
        <Route
          path="portal-accounts"
          element={
            <Need perm="portal.manage" feature="parent_portal">
              <PortalAccountsPage />
            </Need>
          }
        />
        <Route path="approvals" element={<ApprovalsPage />} />
        <Route
          path="attendance/reports"
          element={
            <Need perm="attendance.mark" feature="attendance">
              <AttendanceReportsPage />
            </Need>
          }
        />
        <Route
          path="attendance"
          element={
            <Need perm="attendance.mark" feature="attendance">
              <AttendancePage />
            </Need>
          }
        />
        <Route
          path="gradesheets"
          element={
            <Need feature="grades">
              <GradesheetsPage />
            </Need>
          }
        />
        <Route
          path="gradesheets/:id"
          element={
            <Need feature="grades">
              <GradesheetPage />
            </Need>
          }
        />
        <Route
          path="class-reports"
          element={
            <Need perm={["grades.enter", "grades.release"]} feature="grades">
              <ClassReportsPage />
            </Need>
          }
        />
        <Route
          path="promotions"
          element={
            <Need perm="promotion.decide" feature="grades">
              <PromotionsPage />
            </Need>
          }
        />
        <Route
          path="results"
          element={
            <Need perm={["grades.release", "report.read"]} feature="grades">
              <ResultsPage />
            </Need>
          }
        />
        <Route
          path="report-cards"
          element={
            <Need perm="report.read" wholeSchool feature="report_cards">
              <Lazy>
                <ReportCardsPage />
              </Lazy>
            </Need>
          }
        />
        <Route
          path="transcripts"
          element={
            <Need feature="transcripts">
              <Lazy>
                <TranscriptsPage />
              </Lazy>
            </Need>
          }
        />
        <Route
          path="fees"
          element={
            <Need perm={["finance.read", "payment.record"]} feature="fees">
              <FeesPage />
            </Need>
          }
        />
        <Route
          path="bills"
          element={
            <Need perm={["invoice.create", "finance.read"]} feature="fees">
              <BillsPage />
            </Need>
          }
        />
        <Route
          path="fees/checking"
          element={
            <Need perm="payment.verify" feature="fees">
              <CheckingPage />
            </Need>
          }
        />
        <Route
          path="fees/setup"
          element={
            <Need perm="fee.setup" feature="fees">
              <FeeSetupPage />
            </Need>
          }
        />
        <Route
          path="fees/reports"
          element={
            <Need perm={["finance.read", "day.close"]} feature="fees">
              <FinanceReportsPage />
            </Need>
          }
        />
        <Route path="messages" element={<MessagesPage />} />
        <Route path="reports" element={<ReportsPage />} />
        <Route
          path="audit-log"
          element={
            <Need perm="audit.read">
              <AuditLogsPage />
            </Need>
          }
        />
        <Route path="setup/years" element={<YearsPage />} />
        <Route path="setup/levels" element={<LevelsPage />} />
        <Route
          path="setup/year-start"
          element={
            <Need perm="enrollment.manage">
              <YearStartPage />
            </Need>
          }
        />
        <Route
          path="setup/classes/:id"
          element={
            <Need perm={["academic.setup", "user.manage"]}>
              <ClassSetupPage />
            </Need>
          }
        />
        <Route path="setup/subjects" element={<SubjectsPage />} />
        <Route
          path="staff"
          element={
            <Need perm="user.manage">
              <StaffPage />
            </Need>
          }
        />
        <Route path="settings" element={<SettingsPage />} />
        <Route
          path="setup/branding"
          element={
            <Need perm="school.settings.manage">
              <BrandingPage />
            </Need>
          }
        />
        <Route path="account" element={<AccountPage />} />
        <Route
          path="support-access"
          element={
            <Need perm="support.grant">
              <SupportAccessPage />
            </Need>
          }
        />
        <Route
          path="plan"
          element={
            <Need perm="plan.read">
              <PlanPage />
            </Need>
          }
        />
        <Route path="*" element={<NotFoundPage />} />
      </Route>

      <Route
        path="/p"
        element={
          <PortalGate>
            <PortalShell />
          </PortalGate>
        }
      >
        <Route index element={<PortalHomePage />} />
        <Route path="students/:id" element={<PortalStudentPage />} />
        <Route path="account" element={<AccountPage />} />
      </Route>

      <Route
        path="/platform"
        element={
          <PlatformGate>
            <PlatformShell />
          </PlatformGate>
        }
      >
        <Route
          index
          element={
            <Lazy>
              <PlatformSchoolsPage />
            </Lazy>
          }
        />
        <Route
          path="plans"
          element={
            <Lazy>
              <PlatformPlansPage />
            </Lazy>
          }
        />
        <Route
          path="support"
          element={
            <Lazy>
              <PlatformSupportPage />
            </Lazy>
          }
        />
        <Route path="account" element={<AccountPage />} />
      </Route>
    </Routes>
  );
}

export function App() {
  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <BrowserRouter>
            <SessionProvider>
              <AppRoutes />
            </SessionProvider>
          </BrowserRouter>
        </ToastProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}
