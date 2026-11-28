import { useAuth } from "@/hooks/useAuth";
import { useHometownCoords } from "@/hooks/useHometownCoords";
import { warningPoint } from "../../supabase/functions/_shared/savedLocation";

/** Warnings use saved GPS, or the selected city centre, never a guessed city outline. */
export function useWarningCoords() {
  const { profile } = useAuth();
  const city = useHometownCoords();
  return profile?.location ? warningPoint(profile, city) : null;
}