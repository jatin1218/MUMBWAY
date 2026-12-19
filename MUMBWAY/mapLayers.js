import L from "leaflet";
import { config } from "./api";
import { ref } from "./transit";

// Start only after the first fit, to request tiles for the visible route.
export function addStreetMap(map) {
  const host = map.getContainer();
  const credit =
    '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>';
  const osm = ["https://tile.openstreetmap.org/{z}/{x}/{y}.png", credit];
  const sources = config.carto
    ? [
        [
          "https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png?key=" +
            encodeURIComponent(config.carto),
          credit + ' © <a href="https://carto.com/attributions">CARTO</a>',
        ],
        osm,
      ]
    : [osm];
  let layer,
    timer,
    stopped = false;
  const local = L.layerGroup();
  for (const codes of Object.values(ref?.lines || {})) {
    const pts = codes
      .map((c) => ref.stations[c])
      .filter(
        (s) => Number.isFinite(s?.latitude) && Number.isFinite(s.longitude),
      )
      .map((s) => [s.latitude, s.longitude]);
    if (pts.length > 1)
      L.polyline(pts, {
        interactive: false,
        color: "#8198ae",
        weight: 2,
        opacity: 0.55,
      }).addTo(local);
  }
  function clear() {
    clearTimeout(timer);
    if (layer) {
      layer.off("tileerror tileload");
      layer.remove();
      layer = null;
    }
    local.remove();
  }
  function show(index) {
    if (stopped) return;
    clear();
    if (!navigator.onLine || !sources[index]) {
      host.dataset.basemap = "rail";
      local.addTo(map);
      local.eachLayer((line) => line.bringToBack());
      return;
    }
    host.dataset.basemap = "loading";
    const [url, attribution] = sources[index];
    const tiles = L.tileLayer(url, {
      attribution,
      maxZoom: 19,
      updateWhenIdle: true,
      keepBuffer: 1,
    });
    layer = tiles;
    let failures = 0;
    const fail = () => {
      if (layer === tiles) show(index + 1);
    };
    timer = setTimeout(fail, 8000);
    tiles.on("tileload", () => {
      if (layer !== tiles) return;
      clearTimeout(timer);
      failures = 0;
      host.dataset.basemap = "street";
    });
    tiles.on("tileerror", () => {
      if (++failures >= 2) {
        clearTimeout(timer);
        timer = setTimeout(fail, 100);
      }
    });
    tiles.addTo(map);
  }
  const refresh = () => show(0);
  window.addEventListener("online", refresh);
  window.addEventListener("offline", refresh);
  map.once("unload", () => {
    stopped = true;
    clearTimeout(timer);
    layer = null;
    window.removeEventListener("online", refresh);
    window.removeEventListener("offline", refresh);
  });
  refresh();
}

// Preserve the complete route stroke. Reveal nearby stops as space opens up.
export function stationVisibility(map, rows) {
  const sorted = rows.slice().sort((a, b) => b.priority - a.priority);
  const visible = new Set();
  function sync() {
    visible.clear();
    const placed = [];
    for (const row of sorted) {
      const pt = map.latLngToContainerPoint(row.marker.getLatLng());
      const gap = map.getZoom() < 11 ? 23 : 14;
      if (placed.some((p) => pt.distanceTo(p) < gap)) {
        if (map.hasLayer(row.marker)) row.marker.remove();
        continue;
      }
      placed.push(pt);
      visible.add(row.id);
      if (!map.hasLayer(row.marker)) row.marker.addTo(map);
    }
  }
  map.on("zoomend", sync);
  sync();
  return visible;
}
