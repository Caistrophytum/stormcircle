import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import type { Geom } from "../../supabase/functions/_shared/geo";

/** Shared query dedupes mobile/desktop consumers; city changes cannot reuse a stale outline. */
export function useHometownBoundary(): Geom | null {
  const { user, profile } = useAuth();
  const { data } = useQuery({
    queryKey: ["hometown-boundary", user?.id, profile?.location],
    enabled: Boolean(user && profile?.location),
    staleTime: 90 * 86400_000,
    retry: 1,
    queryFn: async () => {
      const { data, error } = await supabase.functions.invoke("city-boundary", {
        body: {}, signal: AbortSignal.timeout(15_000),
      });
      if (error) throw error;
      return (data?.geometry ?? null) as Geom | null;
    },
  });
  return data ?? null;
}