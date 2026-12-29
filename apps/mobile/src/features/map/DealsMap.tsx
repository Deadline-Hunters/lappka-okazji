"use dom";

import type { DOMProps } from "expo/dom";
import type maplibregl from "maplibre-gl";
import { useEffect, useRef, useState } from "react";

import type { LatLng } from "@/lib/geo";

import { cameraCommand } from "./camera";
import { loadMapLibre, type MapLibre } from "./loadMapLibre";
import { MAP_CSS } from "./mapElements";
import {
  syncDealMarkers,
  syncPickedLocationMarker,
  syncSelectedMarkerClass,
  syncUserLocationMarker,
  type DrawnMarkerEntry,
} from "./mapMarkerSync";
import {
  addBlankMissingStyleImage,
  applyPolishMapLabels,
  isMarkerDomTarget,
  STYLE_URL,
} from "./mapStyleSetup";
import type { CameraTarget, MapMarker } from "./types";
import type { MapBounds } from "./viewportBounds";

// DOM component (Expo "use dom"): runs in a WebView on mobile and as a regular component on web.
// Map: MapLibre GL JS + OpenFreeMap vector tiles (OSM data, no API key, no limits).
type Props = {
  initialCenter: LatLng;
  initialZoom?: number;
  markers: MapMarker[];
  userLocation: LatLng | null;
  selectedMarkerId: string | null;
  camera: CameraTarget | null;
  onMarkerPress: (id: string) => Promise<void>;
  onMapPress: (coords?: LatLng) => Promise<void>;
  onOpenUrl: (url: string) => Promise<void>;
  pickedLocation?: LatLng | null;
  onPickedLocationChange?: (location: LatLng) => Promise<void>;
  // Visible area after the map loads and after every move (KAN-61).
  onBoundsChange?: (bounds: MapBounds) => Promise<void>;
  // Current zoom after load and zoom changes (used for pin clustering).
  onZoomChange?: (zoom: number) => Promise<void>;
  dom?: DOMProps;
};

export default function DealsMap({
  initialCenter,
  initialZoom = 15,
  markers,
  userLocation,
  selectedMarkerId,
  camera,
  onMarkerPress,
  onMapPress,
  onOpenUrl,
  pickedLocation,
  onPickedLocationChange,
  onBoundsChange,
  onZoomChange,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  // Map kept in state (not a ref) so the marker/camera effects run once MapLibre has loaded.
  const [lib, setLib] = useState<MapLibre | null>(null);
  const [map, setMap] = useState<maplibregl.Map | null>(null);
  const markerRefs = useRef(new Map<string, DrawnMarkerEntry>());
  const userMarkerRef = useRef<maplibregl.Marker | null>(null);
  const pickedMarkerRef = useRef<maplibregl.Marker | null>(null);

  // Callbacks kept in a ref so the map handlers don't need re-binding on every render.
  const callbacks = useRef({
    onMarkerPress,
    onMapPress,
    onOpenUrl,
    onPickedLocationChange,
    onBoundsChange,
    onZoomChange,
  });
  callbacks.current = {
    onMarkerPress,
    onMapPress,
    onOpenUrl,
    onPickedLocationChange,
    onBoundsChange,
    onZoomChange,
  };

  useEffect(() => {
    let cancelled = false;
    let created: maplibregl.Map | null = null;

    // Open external links (e.g. attribution) outside the WebView without swallowing Expo Router links on web.
    const container = containerRef.current;
    function handleLinkClick(event: MouseEvent) {
      const link = (event.target as Element | null)?.closest?.("a");
      if (link && link.href.startsWith("http")) {
        event.preventDefault();
        void callbacks.current.onOpenUrl(link.href);
      }
    }
    container?.addEventListener("click", handleLinkClick, true);

    loadMapLibre()
      .then((maplibre) => {
        if (cancelled || !containerRef.current) {
          return;
        }
        created = new maplibre.Map({
          container: containerRef.current,
          style: STYLE_URL,
          center: [initialCenter.longitude, initialCenter.latitude],
          zoom: initialZoom,
          attributionControl: { compact: false },
        });
        const mapInstance = created;

        mapInstance.on("click", (event) => {
          if (isMarkerDomTarget(event.originalEvent.target)) return;
          void callbacks.current.onMapPress({
            latitude: event.lngLat.lat,
            longitude: event.lngLat.lng,
          });
        });
        mapInstance.on("error", (event) => {
          console.warn(
            "[DealsMap] map error:",
            (event.error as Error | undefined)?.message,
          );
        });

        const emitBounds = () => {
          const bounds = mapInstance.getBounds();
          void callbacks.current.onBoundsChange?.({
            south: bounds.getSouth(),
            west: bounds.getWest(),
            north: bounds.getNorth(),
            east: bounds.getEast(),
          });
        };
        const emitZoom = () => {
          const roundedZoom = Math.round(mapInstance.getZoom() * 100) / 100;
          void callbacks.current.onZoomChange?.(roundedZoom);
        };

        mapInstance.on("load", emitBounds);
        mapInstance.on("moveend", emitBounds);
        mapInstance.on("load", emitZoom);
        mapInstance.on("zoomend", emitZoom);
        mapInstance.on("style.load", () => applyPolishMapLabels(mapInstance));
        mapInstance.on("styleimagemissing", (event) =>
          addBlankMissingStyleImage(mapInstance, event.id),
        );

        setLib(maplibre);
        setMap(mapInstance);
      })
      .catch((error: Error) => console.error("[DealsMap]", error.message));

    return () => {
      cancelled = true;
      container?.removeEventListener("click", handleLinkClick, true);
      created?.remove();
    };
    // The map is created once; the initial center and zoom only matter at startup.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!map || !lib) return;
    syncDealMarkers({
      map,
      lib,
      drawn: markerRefs.current,
      markers,
      onPress: (id) => {
        void callbacks.current.onMarkerPress(id);
      },
    });
  }, [map, lib, markers]);

  useEffect(() => {
    syncSelectedMarkerClass(markerRefs.current, selectedMarkerId);
  }, [map, markers, selectedMarkerId]);

  useEffect(() => {
    if (!map || !lib) return;
    pickedMarkerRef.current = syncPickedLocationMarker({
      map,
      lib,
      current: pickedMarkerRef.current,
      pickedLocation,
      onDragEnd: (coords) => {
        void callbacks.current.onPickedLocationChange?.(coords);
      },
    });
  }, [map, lib, pickedLocation]);

  useEffect(() => {
    if (!map || !lib) return;
    userMarkerRef.current = syncUserLocationMarker({
      map,
      lib,
      current: userMarkerRef.current,
      userLocation,
    });
  }, [map, lib, userLocation]);

  useEffect(() => {
    if (!map || !camera) return;

    const command = cameraCommand(camera);
    if (command.kind === "fit") {
      map.fitBounds(command.bounds, {
        padding: { top: 120, bottom: 70, left: 50, right: 50 },
        maxZoom: 16,
        duration: 600,
      });
      return;
    }

    map.flyTo({
      center: command.center,
      zoom: command.zoom ?? map.getZoom(),
      duration: 600,
    });
    // Animate only for a new target (new id) or when the map has just been created.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, camera?.id]);

  return (
    <>
      <style>{MAP_CSS}</style>
      <div ref={containerRef} className="map" />
    </>
  );
}
