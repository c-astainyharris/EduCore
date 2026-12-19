// What this address is (D72): the platform, a school (with its sign-in branding), a paused school,
// or nothing. Asked once per page load; the address does not change while the page is open.
import { useQuery } from "@tanstack/react-query";
import { api } from "@/services/api";
import type { SiteInfo } from "@/services/types";

export function useSite() {
  return useQuery({
    queryKey: ["site"],
    queryFn: () => api.get<SiteInfo>("/site"),
    staleTime: Infinity,
    gcTime: Infinity,
    retry: 1,
  });
}

/** The link to another school's own address, keeping this page's protocol and port. */
export function schoolUrl(address: string, path = "/sign-in"): string {
  const port = window.location.port ? `:${window.location.port}` : "";
  return `${window.location.protocol}//${address}${port}${path}`;
}
