import type maplibregl from "maplibre-gl";

// OpenFreeMap vector tiles (OSM data, no API key, no limits).
export const STYLE_URL = "https://tiles.openfreemap.org/styles/bright";

/** True when a click target belongs to a deal pin, cluster or draggable picker pin. */
export function isMarkerDomTarget(target: EventTarget | null): boolean {
  const element = target as Element | null;
  return Boolean(
    element?.closest?.(".marker") ||
    element?.closest?.(".cluster") ||
    element?.closest?.(".picked-pin"),
  );
}

/** Overrides default English map labels with Polish names when available. */
export function applyPolishMapLabels(mapInstance: maplibregl.Map): void {
  for (const layer of mapInstance.getStyle().layers) {
    if (
      layer.type === "symbol" &&
      mapInstance.getLayoutProperty(layer.id, "text-field")
    ) {
      mapInstance.setLayoutProperty(layer.id, "text-field", [
        "coalesce",
        ["get", "name:pl"],
        ["get", "name"],
      ]);
    }
  }
}

/** Adds a 1x1 transparent image for missing sprite icons to avoid log spam. */
export function addBlankMissingStyleImage(
  mapInstance: maplibregl.Map,
  imageId: string,
): void {
  if (!mapInstance.hasImage(imageId)) {
    mapInstance.addImage(imageId, {
      width: 1,
      height: 1,
      data: new Uint8Array(4),
    });
  }
}
