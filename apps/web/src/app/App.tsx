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
import { AccountSetupPage, ChooseSchoolPage, SecurityCodePage, SignInPage } from "@/pages/auth";
import { OverviewPage } from "@/pages/Overview";
import { AdmissionPage, StudentProfilePage, StudentsPage } from "@/pages/students";
import { LevelsPage, SubjectsPage, YearsPage } from "@/pages/setup";
import { AttendancePage } from "@/pages/attendance";
import { GradesheetPage, GradesheetsPage } from "@/pages/gradesheets";
import { ApprovalsPage, FeesPage } from "@/pages/fees";
import {
  MessagesPage,
  NotFoundPage,
  PlanPage,
  ReportsPage,
  ResultsPage,
  SettingsPage,
  StaffPage,
} from "@/pages/misc";
import { PortalHomePage, PortalStudentPage } from "@/pages/portal";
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
        <Route
          path="students"
          element={
            <Need perm="student.read">
              <StudentsPage />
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
        <Route path="approvals" element={<ApprovalsPage />} />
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
          path="results"
          element={
            <Need feature="grades">
              <ResultsPage />
            </Need>
          }
        />
        <Route
          path="report-cards"
          element={
            <Need feature="report_cards">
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
        <Route path="messages" element={<MessagesPage />} />
        <Route path="reports" element={<ReportsPage />} />
        <Route path="setup/years" element={<YearsPage />} />
        <Route path="setup/levels" element={<LevelsPage />} />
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
