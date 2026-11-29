import "leaflet/dist/leaflet.css";
import L from "leaflet";
import { forwardRef, MutableRefObject, useEffect, useRef } from "react";
import { CircleMarker, MapContainer, TileLayer, useMap } from "react-leaflet";
import { Maximize2, Minimize2 } from "lucide-react";
import { RadarStation, RADAR_STATIONS } from "@/config/radarStations";
import RadarControls from "./RadarControls";
import { ProductCode, SelectedCity } from "@/hooks/useRadar";
import { useWarningPolygons } from "@/hooks/useWarningPolygons";
import { useRefreshTick } from "@/hooks/useRefreshTick";
import { useRadarStationStatus } from "@/hooks/useRadarStationStatus";
import { getLastEuFrameTimeMs } from "@/lib/euRadar";
import WarningPolygons, { WarningPolygonsHandle } from "./WarningPolygons";

/** Custom Leaflet pane name for radar station markers. Sits above the
 *  default overlay pane (where warning polygons render) so the clickable
 *  station "buttons" are never occluded by warning shapes. */
const RADAR_MARKERS_PANE = "radar-markers-pane";
const RADAR_MARKERS_PANE_Z = 660; // above radar tiles (650) and warnings (400)

interface Props {
  expanded: boolean;
  onCollapse: () => void;
  selectedCity: SelectedCity | null;
  setSelectedCity: (c: SelectedCity) => void;
  selectedStation: RadarStation | null;
  setSelectedStation: (s: RadarStation) => void;
  onStationMarkerSelect: (s: RadarStation) => void;
  stationDistanceKm: number | null;
  selectedProduct: ProductCode | null;
  setSelectedProduct: (p: ProductCode) => void;
  tileUrl: string | null;
  warningsRef?: MutableRefObject<WarningPolygonsHandle | null>;
}

const DEFAULT_CENTER: [number, number] = [39.5, -98.35];
const DEFAULT_ZOOM = 4;
const STATION_ZOOM = 8;

const Recenter = forwardRef<unknown, { station: RadarStation | null }>(function Recenter(
  { station },
  _ref,
) {
  const map = useMap();

  useEffect(() => {
    if (station) {
      map.setView([station.lat, station.lon], STATION_ZOOM);
    }
  }, [station, map]);

  return null;
});

interface RadarOverlayLayerProps {
  tileUrl: string | null;
  onTileRequest?: (url: string) => void;
  /** European composite: upstream tiles only exist up to z7, above that the
   *  service returns a "Zoom Level Not Supported" placeholder. Upsample the
   *  z7 tile instead so the echoes stay visible when zoomed in. */
  euMode?: boolean;
}

const RadarOverlayLayer = forwardRef<unknown, RadarOverlayLayerProps>(function RadarOverlayLayer(
  { tileUrl, onTileRequest, euMode },
  _ref,
) {
  const map = useMap();
  // Shared 60s clock: only used to re-evaluate the version below; tiles are
  // re-downloaded only when the radar image actually changes.
  const tick = useRefreshTick();
  const layerRef = useRef<L.TileLayer | null>(null);
  const liveLayers = useRef<Set<L.TileLayer>>(new Set());
  const onTileRequestRef = useRef(onTileRequest);
  useEffect(() => { onTileRequestRef.current = onTileRequest; }, [onTileRequest]);

  // EU frames carry their scan timestamp in the URL, so the URL itself is the
  // version. NEXRAD tiles use a fixed URL that IEM refreshes about every 5
  // minutes, so bust in 5-minute buckets instead of every minute.
  const version = euMode ? "" : String(Math.floor(Date.now() / 300_000));
  void tick;
  const fullUrl = tileUrl
    ? version
      ? tileUrl + (tileUrl.includes("?") ? "&" : "?") + "_t=" + version
      : tileUrl
    : null;

  // Double-buffered swap: build the new frame as a hidden layer, show it only
  // once its tiles have loaded, then drop the old one. A stalled update keeps
  // the previous frame visible instead of leaving blank tiles.
  useEffect(() => {
    if (!fullUrl) return;
    const layer = L.tileLayer(fullUrl, {
      opacity: 0,
      tms: false,
      detectRetina: false,
      minZoom: 1,
      // EU composite (RainViewer) natively tops out at z7; cap at 12 so the
      // upscaled imagery stays legible. NEXRAD keeps its full range.
      maxZoom: euMode ? 12 : 20,
      ...(euMode ? { maxNativeZoom: 7 } : {}),
      zIndex: 650,
      attribution: euMode
        ? "RainViewer / EUMETNET OPERA members"
        : "IEM NEXRAD / Iowa State",
      updateWhenIdle: true,
      updateWhenZooming: false,
      keepBuffer: 1,
    });

    layer.on("tileloadstart", (e: L.TileEvent) => {
      onTileRequestRef.current?.((e.tile as HTMLImageElement).src);
    });
    // Retry a failed tile once after a short pause (no retry storms).
    layer.on("tileerror", (e: L.TileErrorEvent) => {
      const img = e.tile as HTMLImageElement;
      if (img.dataset.retried) return;
      img.dataset.retried = "1";
      const src = img.src;
      window.setTimeout(() => {
        if (map.hasLayer(layer)) img.src = src + (src.includes("?") ? "&" : "?") + "r=1";
      }, 3000);
    });

    const previous = layerRef.current;
    let shown = false;
    const show = () => {
      if (shown) return;
      shown = true;
      layer.setOpacity(0.7);
      // Drop every older radar frame still on the map.
      for (const old of liveLayers.current) {
        if (old !== layer) map.removeLayer(old);
      }
      liveLayers.current = new Set([layer]);
    };
    liveLayers.current.add(layer);
    layer.once("load", show);
    // If some tiles never arrive, still switch after 20s so the map keeps up.
    const fallback = window.setTimeout(show, previous ? 20_000 : 0);

    layer.addTo(map);
    layer.bringToFront();
    layerRef.current = layer;

    return () => {
      window.clearTimeout(fallback);
      layer.off("load", show);
      // Kept on the map until the next frame has loaded (see show()).
    };
  }, [map, fullUrl, euMode]);

  useEffect(() => () => {
    for (const old of liveLayers.current) map.removeLayer(old);
    liveLayers.current.clear();
    layerRef.current = null;
  }, [map]);

  return null;
});

interface RadarStationMarkersProps {
  selectedStation: RadarStation | null;
  onStationSelect: (station: RadarStation) => void;
  onProductSelect: (product: ProductCode) => void;
}


/** Creates a dedicated Leaflet pane for the radar station markers so they
 *  always render above the warning polygon overlay pane. */
const EnsureRadarMarkersPane = () => {
  const map = useMap();
  useEffect(() => {
    if (!map.getPane(RADAR_MARKERS_PANE)) {
      const pane = map.createPane(RADAR_MARKERS_PANE);
      pane.style.zIndex = String(RADAR_MARKERS_PANE_Z);
      pane.style.pointerEvents = "auto";
    }
  }, [map]);
  return null;
};

const RadarStationMarkers = ({
  selectedStation,
  onStationSelect,
  onProductSelect,
}: RadarStationMarkersProps) => {
  const lastReceived = useRadarStationStatus();
  const now = Date.now();
  const STALE_MS = 20 * 60 * 1000;
  const stations = RADAR_STATIONS;
  return (
    <>
      <EnsureRadarMarkersPane />
      {stations.map((station) => {
        const isSelected = selectedStation?.id === station.id;
        const ts = lastReceived[station.id];
        const isStale = ts !== undefined && now - ts > STALE_MS;
        const baseColor = isSelected ? "#00ffff" : isStale ? "#ff3838" : "#4af";
        const fillColor = isSelected ? "#00ffff" : isStale ? "#aa1111" : "#1a6aaa";

        return (
          <CircleMarker
            key={station.id}
            center={[station.lat, station.lon]}
            radius={isSelected ? 14 : 10}
            pane={RADAR_MARKERS_PANE}
            pathOptions={{
              color: baseColor,
              fillColor: fillColor,
              fillOpacity: isSelected ? 0.9 : 0.6,
              weight: isSelected ? 2 : 1,
            }}
            eventHandlers={{
              click: (e) => {
                L.DomEvent.stopPropagation(e);
                onStationSelect(station);
                onProductSelect("N0B");
              },
            }}
          />

        );
      })}
    </>
  );
};

/** Small overlay showing when the displayed radar scan was taken. */
export const LastScanBadge = ({ station, euMode, inline }: { station: RadarStation | null; euMode?: boolean; inline?: boolean }) => {
  useRefreshTick(); // re-render each minute so the "ago" text stays fresh
  const lastReceived = useRadarStationStatus();
  const ts = euMode ? getLastEuFrameTimeMs() : station ? lastReceived[station.id] : undefined;
  let label = "--";
  if (ts) {
    const mins = Math.max(0, Math.round((Date.now() - ts) / 60000));
    const clock = new Date(ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    label = `${clock} (${mins < 1 ? "just now" : `${mins} min ago`})`;
  }
  const stale = ts ? Date.now() - ts > 20 * 60 * 1000 : false;
  return (
    <div className={`${inline ? "" : "absolute bottom-2 left-2 z-[1001]"} pointer-events-none rounded-sm border border-border bg-background/80 px-2 py-1 font-mono text-[10px] uppercase tracking-wider text-muted-foreground`}>
      Last scan: <span className={stale ? "text-destructive" : "text-primary"}>{label}</span>
    </div>
  );
};

interface LeafletMapProps {
  station: RadarStation | null;
  tileUrl: string | null;
  interactive: boolean;
  onTileRequest?: (url: string) => void;
  warningsRef?: MutableRefObject<WarningPolygonsHandle | null>;
  selectedStation: RadarStation | null;
  onStationMarkerSelect: (s: RadarStation) => void;
  setSelectedProduct: (p: ProductCode) => void;
  onMap?: (m: L.Map) => void;
  /** European composite mode: hide the CONUS-only NEXRAD station markers
   *  and the US state boundaries overlay. */
  euMode?: boolean;
  /** When true, skip the US-states + dark-labels overlay tile grids to
   *  reduce network/render load on phones. Visual context is preserved by
   *  the basemap + radar layers. */
  mobile?: boolean;
}

const MapRefCapture = ({ onMap }: { onMap: (m: L.Map) => void }) => {
  const map = useMap();
  useEffect(() => {
    onMap(map);
  }, [map, onMap]);
  return null;
};

export const LeafletRadar = ({
  station,
  tileUrl,
  interactive,
  onTileRequest,
  warningsRef,
  selectedStation,
  onStationMarkerSelect,
  setSelectedProduct,
  onMap,
  mobile,
  euMode,
}: LeafletMapProps) => {
  const center: [number, number] = station ? [station.lat, station.lon] : DEFAULT_CENTER;
  const zoom = station ? STATION_ZOOM : DEFAULT_ZOOM;
  const { polygons } = useWarningPolygons();

  // Common tile options that meaningfully help slower devices.
  const tileOpts = {
    updateWhenIdle: true,
    updateWhenZooming: false,
    keepBuffer: 1,
  } as const;

  return (
    <MapContainer
      center={center}
      zoom={zoom}
      className="w-full h-full"
      zoomControl={false}
      dragging={interactive}
      scrollWheelZoom={interactive}
      doubleClickZoom={interactive}
      touchZoom={interactive}
      boxZoom={interactive}
      keyboard={interactive}
      attributionControl={interactive}
      preferCanvas
      style={{ background: "#1a1a2e" }}
    >
      {/* Basemap: Esri dark gray canvas. CARTO basemaps now require an API key
          and stamp "API KEY REQUIRED" over the tiles, so we use Esri's
          key-free service instead. */}
      <TileLayer
        attribution='&copy; <a href="https://www.esri.com/">Esri</a>, HERE, Garmin, &copy; OpenStreetMap contributors'
        url="https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}"
        maxZoom={20}
        maxNativeZoom={16}
        {...tileOpts}
      />

      {interactive && !mobile && !euMode && (
        <TileLayer
          url="https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/usstates/{z}/{x}/{y}.png"
          opacity={0.6}
          attribution=""
          {...tileOpts}
        />
      )}
      {interactive && !euMode && (
        <RadarStationMarkers
          selectedStation={selectedStation}
          onStationSelect={onStationMarkerSelect}
          onProductSelect={setSelectedProduct}
        />
      )}

      <RadarOverlayLayer tileUrl={tileUrl} onTileRequest={onTileRequest} euMode={euMode} />
      {interactive && <WarningPolygons ref={warningsRef} polygons={polygons} />}
      {interactive && (
        <TileLayer
          url="https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}"
          opacity={0.9}
          attribution=""
          zIndex={1000}
          maxZoom={20}
          maxNativeZoom={16}
          {...tileOpts}
        />
      )}

      {interactive && !mobile && <LastScanBadge station={station} euMode={euMode} />}
      <Recenter station={station} />
      {onMap && <MapRefCapture onMap={onMap} />}
    </MapContainer>
  );
};

const RadarMiniMap = ({
  expanded,
  onCollapse,
  selectedCity,
  setSelectedCity,
  selectedStation,
  setSelectedStation,
  onStationMarkerSelect,
  stationDistanceKm,
  selectedProduct,
  setSelectedProduct,
  tileUrl,
  warningsRef,
}: Props) => {
  const noopTileRequest = () => {};
  if (!expanded) {
    const circleSize = "clamp(160px, 18vw, 240px)";

    return (
      <div
        className="relative"
        style={{ width: circleSize, height: circleSize }}
      >
        <div
          onClick={onCollapse}
          className="absolute inset-0 rounded-full glass-panel overflow-hidden cursor-pointer group hover:border-primary/50 transition-colors"
        >
          <div className="absolute inset-1 overflow-hidden" style={{ borderRadius: "50%" }}>
            <LeafletRadar
              station={selectedStation}
              tileUrl={tileUrl}
              interactive={false}
              onTileRequest={noopTileRequest}
              selectedStation={selectedStation}
              onStationMarkerSelect={onStationMarkerSelect}
              setSelectedProduct={setSelectedProduct}
            />
          </div>
          <Maximize2 className="absolute top-2 left-2 size-3 text-primary opacity-0 group-hover:opacity-100 transition-opacity z-[400]" />
        </div>
      </div>
    );
  }

  return (
    <div className="flex gap-3" style={{ height: "min(65vw, 620px)" }}>
      <div className="w-[220px] shrink-0 glass-panel p-3 flex flex-col gap-3">
        <span className="text-[10px] font-mono text-muted-foreground uppercase tracking-wider">Radar Controls</span>
        <RadarControls
          selectedCity={selectedCity}
          onCityChange={setSelectedCity}
          selectedStation={selectedStation}
          stationDistanceKm={stationDistanceKm}
          selectedProduct={selectedProduct}
          onProductChange={setSelectedProduct}
        />
      </div>

      <div className="glass-panel p-4 flex flex-col" style={{ width: "min(65vw, 620px)", height: "100%" }}>
        <div className="flex justify-between items-center mb-3">
          <div className="flex items-center gap-3">
            <span className="text-[13px] font-mono text-muted-foreground uppercase tracking-wider">NEXRAD</span>
            {selectedStation && (
              <span className="text-[11px] font-mono text-primary/80 bg-primary/10 px-2 py-0.5 rounded-sm">
                {selectedStation.id} - {selectedStation.name}
              </span>
            )}
          </div>
          <button onClick={onCollapse} aria-label="Minimize radar" className="glass-panel p-1 hover:border-primary/50 transition-colors hidden lg:block">
            <Minimize2 className="size-4 text-primary" />
          </button>
        </div>

        <div className="flex-1 relative bg-background/60 rounded-sm overflow-hidden">
          <LeafletRadar station={selectedStation} tileUrl={tileUrl} interactive onTileRequest={noopTileRequest} warningsRef={warningsRef} selectedStation={selectedStation} onStationMarkerSelect={onStationMarkerSelect} setSelectedProduct={setSelectedProduct} />
        </div>
      </div>
    </div>
  );
};

export default RadarMiniMap;
