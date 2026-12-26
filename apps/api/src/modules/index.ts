import type { RouteDef } from "../http/registry.js";
import { authRoutes } from "./auth/routes.js";
import { platformRoutes } from "./platform/routes.js";
import { schoolRoutes } from "./school/routes.js";
import { rolesRoutes } from "./roles/routes.js";
import { staffRoutes } from "./staff/routes.js";
import { academicsRoutes } from "./academics/routes.js";
import { studentsRoutes } from "./students/routes.js";
import { attendanceRoutes } from "./attendance/routes.js";
import { attendanceReportRoutes } from "./attendance/reports.js";
import { gradesRoutes } from "./grades/routes.js";
import { gradeExtrasRoutes } from "./grades/extras.js";
import { financeRoutes } from "./finance/routes.js";
import { financeExtrasRoutes } from "./finance/extras.js";
import { portalRoutes } from "./portal/routes.js";
import { reportingRoutes } from "./reporting/routes.js";
import { auditRoutes } from "./audit/routes.js";
import { messagingRoutes } from "./messaging/routes.js";
import { notificationRoutes } from "./notifications/routes.js";
import { searchRoutes } from "./search/routes.js";
import { healthRoutes } from "./health/routes.js";
import { fileRoutes } from "./files/links.js";
import { schoolSupportRoutes } from "./platform/support.js";
import { brandingRoutes, siteRoutes } from "./school/branding.js";

/** The single route registry; checked by T12 (every route declares feature and permission). */
export const ROUTES: RouteDef[] = [
  ...healthRoutes,
  ...siteRoutes,
  ...authRoutes,
  ...platformRoutes,
  ...schoolRoutes,
  ...rolesRoutes,
  ...staffRoutes,
  ...academicsRoutes,
  ...studentsRoutes,
  ...attendanceRoutes,
  ...attendanceReportRoutes,
  ...gradesRoutes,
  ...gradeExtrasRoutes,
  ...financeRoutes,
  ...financeExtrasRoutes,
  ...portalRoutes,
  ...reportingRoutes,
  ...auditRoutes,
  ...messagingRoutes,
  ...notificationRoutes,
  ...searchRoutes,
  ...fileRoutes,
  ...schoolSupportRoutes,
  ...brandingRoutes,
];
