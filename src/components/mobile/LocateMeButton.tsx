import { useState } from "react";
import { Loader2, LocateFixed } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { resolveDeviceCityDetailed } from "@/lib/deviceLocation";
import { Button } from "@/components/ui/button";
import { savedLocationValues } from "../../../supabase/functions/_shared/savedLocation";

export default function LocateMeButton({ userId }: { userId: string }) {
  const [busy, setBusy] = useState(false);
  const handleClick = async () => {
    setBusy(true);
    try {
      const device = await resolveDeviceCityDetailed();
      const { error } = await supabase.from("profiles").update(savedLocationValues(
        device.label, { lat: device.cityLat, lon: device.cityLon }, device.countryCode, device,
      )).eq("id", userId);
      if (error) throw error;
      toast.success(`Home city set to ${device.label}`);
      window.location.reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save your location.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button type="button" variant="outline" size="sm" onClick={handleClick} disabled={busy}
      aria-label="Set hometown to my current location"
      className="h-auto shrink-0 rounded-sm border-primary/40 bg-primary/10 px-2 py-1.5 font-mono text-[9px] font-bold uppercase text-primary">
      {busy ? <Loader2 className="size-3 animate-spin" /> : <LocateFixed className="size-3" />}
      {busy ? "Locating" : "Locate Me"}
    </Button>
  );
}