// Who is signed in, for which school, with which permissions and features.
// The server decides every access; the UI uses this only to show the right menus.
import { createContext, useCallback, useContext, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  hasPermission,
  widestScope,
  isUsable,
  type FeatureCode,
  type Permission,
  type PermissionSet,
} from "@educore/shared";
import { api, isApiError, setCsrf } from "./api";
import type { Me } from "./types";

interface SessionValue {
  me: Me | null;
  loading: boolean;
  refresh: () => Promise<void>;
  can: (perm: Permission | Permission[]) => boolean;
  /** Holds the permission for the whole school, not only for their own classes. */
  canWholeSchool: (perm: Permission | Permission[]) => boolean;
  feature: (code: FeatureCode) => boolean;
  signOut: () => Promise<void>;
}

const SessionContext = createContext<SessionValue | null>(null);

export function toPermissionSet(me: Me | null): PermissionSet {
  const map = new Map();
  for (const [k, v] of Object.entries(me?.permissionScopes ?? {})) map.set(k, new Set(v));
  return map;
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["me"],
    queryFn: async () => {
      try {
        const me = await api.get<Me>("/auth/me");
        setCsrf(me.csrfToken);
        return me;
      } catch (e) {
        if (isApiError(e) && (e.status === 401 || e.code === "MFA_REQUIRED")) return null;
        throw e;
      }
    },
    staleTime: 60_000,
    retry: false,
  });
  const me = q.data ?? null;
  const set = toPermissionSet(me);
  const can = useCallback(
    (perm: Permission | Permission[]) =>
      (Array.isArray(perm) ? perm : [perm]).some((p) => hasPermission(set, p)),
    [set],
  );
  const canWholeSchool = useCallback(
    (perm: Permission | Permission[]) =>
      (Array.isArray(perm) ? perm : [perm]).some((p) => widestScope(set, p) === "all"),
    [set],
  );
  const feature = useCallback((code: FeatureCode) => isUsable(me?.features ?? {}, code), [me]);
  const refresh = useCallback(async () => {
    await qc.invalidateQueries({ queryKey: ["me"] });
  }, [qc]);
  const signOut = useCallback(async () => {
    try {
      await api.post("/auth/logout");
    } finally {
      qc.clear();
      window.location.assign("/sign-in");
    }
  }, [qc]);
  return (
    <SessionContext.Provider
      value={{ me, loading: q.isLoading, refresh, can, canWholeSchool, feature, signOut }}
    >
      {children}
    </SessionContext.Provider>
  );
}

export function useSession(): SessionValue {
  const v = useContext(SessionContext);
  if (!v) throw new Error("useSession outside SessionProvider");
  return v;
}
