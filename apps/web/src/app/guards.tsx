// Route guards: decide which area a signed-in person lands in. The server still checks
// every request; these only avoid showing pages a person cannot use.
import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router-dom";
import type { FeatureCode, Permission } from "@educore/shared";
import { useSession } from "@/services/session";
import { Spinner } from "@/components/ui/feedback";
import { NotReady } from "@/components/ui/page";
import { t } from "@/words";
import { Alert } from "@/components/ui/feedback";

export function homePath(me: NonNullable<ReturnType<typeof useSession>["me"]>): string {
  if (me.session.mfaRequired) return "/security-code";
  if (!me.school)
    return me.user.isSuperAdmin ? "/platform" : me.schools.length ? "/choose-school" : "/sign-in";
  return me.session.isPortal || me.portalRole ? "/p" : "/";
}

function Gate({ children, area }: { children: ReactNode; area: "school" | "portal" | "platform" }) {
  const { me, loading } = useSession();
  const location = useLocation();
  if (loading)
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Spinner />
      </div>
    );
  if (!me) return <Navigate to="/sign-in" replace state={{ from: location.pathname }} />;
  const home = homePath(me);
  if (me.session.mfaRequired) return <Navigate to="/security-code" replace />;
  if (area === "platform") return me.user.isSuperAdmin ? <>{children}</> : <Navigate to={home} replace />;
  if (!me.school) return <Navigate to={home} replace />;
  const isPortal = me.session.isPortal || !!me.portalRole;
  if (area === "portal" && !isPortal) return <Navigate to="/" replace />;
  if (area === "school" && isPortal) return <Navigate to="/p" replace />;
  return <>{children}</>;
}

export const SchoolGate = ({ children }: { children: ReactNode }) => <Gate area="school">{children}</Gate>;
export const PortalGate = ({ children }: { children: ReactNode }) => <Gate area="portal">{children}</Gate>;
export const PlatformGate = ({ children }: { children: ReactNode }) => (
  <Gate area="platform">{children}</Gate>
);

/** Page-level check: a missing permission or a switched-off feature shows a plain message. */
export function Need({
  perm,
  feature,
  wholeSchool,
  children,
}: {
  perm?: Permission | Permission[];
  feature?: FeatureCode;
  /** The permission must cover the whole school, not only a teacher's own classes. */
  wholeSchool?: boolean;
  children: ReactNode;
}) {
  const { can, canWholeSchool, feature: has } = useSession();
  if (feature && !has(feature))
    return (
      <Alert tone="warning" title={t("error.FEATURE_OFF")}>
        {t("feature.offHelp")}
      </Alert>
    );
  if (perm && !(wholeSchool ? canWholeSchool(perm) : can(perm)))
    return <Alert tone="warning">{t("error.FORBIDDEN")}</Alert>;
  return <>{children}</>;
}

export { NotReady };
