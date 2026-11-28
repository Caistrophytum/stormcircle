/**
 * useAuth - thin selector over the shared DataProvider.
 *
 * One auth subscription per page (in DataProvider) instead of one per
 * consuming component. The provider also catches "refresh_token_not_found"
 * and network errors during getSession() so `loading` resolves immediately
 * instead of leaving the UI in a half-rendered state.
 */
import { useAuthSlice } from "@/providers/DataProvider";

export interface Profile {
  id: string;
  username: string;
  email: string;
  badge: string;
  meteorologist_applied: boolean;
  location: string | null;
  lat: number | null;
  lon: number | null;
  city_lat: number | null;
  city_lon: number | null;
  location_country_code: string | null;
  created_at: string | null;
}

export function useAuth() {
  return useAuthSlice();
}
