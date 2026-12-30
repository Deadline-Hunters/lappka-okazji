import type maplibregl from "maplibre-gl";

import type { LatLng } from "@/lib/geo";

import type { MapLibre } from "./loadMapLibre";
import {
  createClusterElement,
  createMarkerElement,
  createPickedLocationElement,
  createUserElement,
} from "./mapElements";
import { diffMarkers, markerKey } from "./markerDiff";
import type { MapMarker } from "./types";

export type DrawnMarkerEntry = {
  marker: maplibregl.Marker;
  element: HTMLElement;
  key: string;
};

/**
 * Incrementally updates deal and cluster markers by id so unchanged pins stay
 * mounted and do not blink when loading adjacent map bounds.
 */
export function syncDealMarkers({
  map,
  lib,
  drawn,
  markers,
  onPress,
}: {
  map: maplibregl.Map;
  lib: MapLibre;
  drawn: Map<string, DrawnMarkerEntry>;
  markers: readonly MapMarker[];
  onPress: (id: string) => void;
}): void {
  const { remove, add } = diffMarkers(
    new Map(Array.from(drawn, ([id, { key }]) => [id, key])),
    markers,
  );

  for (const id of remove) {
    drawn.get(id)?.marker.remove();
    drawn.delete(id);
  }

  for (const data of add) {
    const element = data.cluster
      ? createClusterElement(data)
      : createMarkerElement(data);
    element.addEventListener("click", (event) => {
      event.stopPropagation();
      onPress(data.id);
    });
    // Circular clusters sit centered on their center of gravity; teardrops point with their bottom tip.
    const marker = new lib.Marker({
      element,
      anchor: data.cluster ? "center" : "bottom",
    })
      .setLngLat([data.longitude, data.latitude])
      .addTo(map);
    drawn.set(data.id, { marker, element, key: markerKey(data) });
  }
}

export function syncSelectedMarkerClass(
  drawn: ReadonlyMap<string, DrawnMarkerEntry>,
  selectedMarkerId: string | null,
): void {
  drawn.forEach(({ element }, id) => {
    element.classList.toggle("marker--selected", id === selectedMarkerId);
  });
}

export function syncPickedLocationMarker({
  map,
  lib,
  current,
  pickedLocation,
  onDragEnd,
}: {
  map: maplibregl.Map;
  lib: MapLibre;
  current: maplibregl.Marker | null;
  pickedLocation: LatLng | null | undefined;
  onDragEnd: (coords: LatLng) => void;
}): maplibregl.Marker | null {
  if (!pickedLocation) {
    current?.remove();
    return null;
  }

  const lngLat: [number, number] = [
    pickedLocation.longitude,
    pickedLocation.latitude,
  ];
  if (current) {
    current.setLngLat(lngLat);
    return current;
  }

  const marker = new lib.Marker({
    element: createPickedLocationElement(),
    anchor: "bottom",
    draggable: true,
  })
    .setLngLat(lngLat)
    .addTo(map);

  marker.on("dragend", () => {
    const coords = marker.getLngLat();
    onDragEnd({ latitude: coords.lat, longitude: coords.lng });
  });

  return marker;
}

export function syncUserLocationMarker({
  map,
  lib,
  current,
  userLocation,
}: {
  map: maplibregl.Map;
  lib: MapLibre;
  current: maplibregl.Marker | null;
  userLocation: LatLng | null;
}): maplibregl.Marker | null {
  if (!userLocation) {
    current?.remove();
    return null;
  }

  const lngLat: [number, number] = [
    userLocation.longitude,
    userLocation.latitude,
  ];
  if (current) {
    current.setLngLat(lngLat);
    return current;
  }

  return new lib.Marker({ element: createUserElement() })
    .setLngLat(lngLat)
    .addTo(map);
}
