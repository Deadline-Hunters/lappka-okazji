"use dom";

import type { DOMProps } from "expo/dom";
import type maplibregl from "maplibre-gl";
import { useEffect, useRef, useState } from "react";

import type { LatLng } from "@/lib/geo";

import { cameraCommand } from "./camera";
import { loadMapLibre, type MapLibre } from "./loadMapLibre";
import {
  createClusterElement,
  createMarkerElement,
  createPickedLocationElement,
  createUserElement,
  MAP_CSS,
} from "./mapElements";
import { diffMarkers, markerKey } from "./markerDiff";
import type { CameraTarget, MapMarker } from "./types";
import type { MapBounds } from "./viewportBounds";

// DOM component (Expo "use dom"): this file runs in a WebView on mobile and as a regular component on web.
// Map: MapLibre GL JS + OpenFreeMap vector tiles (OSM data, no API key, no limits).
// MapLibre adds the attribution (OpenFreeMap, OpenMapTiles, OpenStreetMap) automatically from the style.
const STYLE_URL = "https://tiles.openfreemap.org/styles/bright";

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
  const markerRefs = useRef(
    new Map<
      string,
      { marker: maplibregl.Marker; element: HTMLElement; key: string }
    >(),
  );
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

    // Links (e.g. attribution) open in the browser - navigating inside the WebView would replace the map.
    // The listener sits on the map container, not on `document`: on web this component renders inline,
    // and a document-level listener would also swallow Expo Router's tab links.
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
        created.on("click", (event) => {
          // Marker clicks are handled by the marker itself.
          if (
            (event.originalEvent.target as Element | null)?.closest?.(
              ".marker",
            ) ||
            (event.originalEvent.target as Element | null)?.closest?.(
              ".cluster",
            ) ||
            (event.originalEvent.target as Element | null)?.closest?.(
              ".picked-pin",
            )
          ) {
            return;
          }
          const coords = {
            latitude: event.lngLat.lat,
            longitude: event.lngLat.lng,
          };
          void callbacks.current.onMapPress(coords);
        });
        created.on("error", (event) => {
          console.warn(
            "[DealsMap] map error:",
            (event.error as Error | undefined)?.message,
          );
        });

        const mapInstance = created;

        // Report the visible area so the screen can load the deals inside it.
        const emitBounds = () => {
          const bounds = mapInstance.getBounds();
          void callbacks.current.onBoundsChange?.({
            south: bounds.getSouth(),
            west: bounds.getWest(),
            north: bounds.getNorth(),
            east: bounds.getEast(),
          });
        };
        mapInstance.on("load", emitBounds);
        mapInstance.on("moveend", emitBounds);

        const emitZoom = () => {
          const roundedZoom = Math.round(mapInstance.getZoom() * 100) / 100;
          void callbacks.current.onZoomChange?.(roundedZoom);
        };
        mapInstance.on("load", emitZoom);
        mapInstance.on("zoomend", emitZoom);
        // The style shows English names by default ("Krakow", "Cloth Hall") - we want Polish ones.
        mapInstance.on("style.load", () => {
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
        });

        // Some icons referenced by the OpenFreeMap style are missing from its sprite - add a blank image
        // so the logs aren't flooded with warnings.
        mapInstance.on("styleimagemissing", (event) => {
          if (!mapInstance.hasImage(event.id)) {
            mapInstance.addImage(event.id, {
              width: 1,
              height: 1,
              data: new Uint8Array(4),
            });
          }
        });

        setLib(maplibre);
        setMap(created);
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

    // Update markers by id: unchanged pins stay on the map, so loading a new
    // area doesn't make every pin blink.
    const drawn = markerRefs.current;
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
        void callbacks.current.onMarkerPress(data.id);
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
  }, [map, lib, markers]);

  useEffect(() => {
    markerRefs.current.forEach(({ element }, id) => {
      element.classList.toggle("marker--selected", id === selectedMarkerId);
    });
  }, [map, markers, selectedMarkerId]);

  // Handle picked draggable location pin
  useEffect(() => {
    if (!map || !lib) return;

    if (!pickedLocation) {
      pickedMarkerRef.current?.remove();
      pickedMarkerRef.current = null;
      return;
    }

    const lngLat: [number, number] = [
      pickedLocation.longitude,
      pickedLocation.latitude,
    ];

    if (!pickedMarkerRef.current) {
      const element = createPickedLocationElement();
      const marker = new lib.Marker({
        element,
        anchor: "bottom",
        draggable: true,
      })
        .setLngLat(lngLat)
        .addTo(map);

      marker.on("dragend", () => {
        const coords = marker.getLngLat();
        void callbacks.current.onPickedLocationChange?.({
          latitude: coords.lat,
          longitude: coords.lng,
        });
      });

      pickedMarkerRef.current = marker;
    } else {
      pickedMarkerRef.current.setLngLat(lngLat);
    }
  }, [map, lib, pickedLocation]);

  useEffect(() => {
    if (!map || !lib) return;

    if (!userLocation) {
      userMarkerRef.current?.remove();
      userMarkerRef.current = null;
      return;
    }

    const lngLat: [number, number] = [
      userLocation.longitude,
      userLocation.latitude,
    ];
    if (userMarkerRef.current) {
      userMarkerRef.current.setLngLat(lngLat);
    } else {
      userMarkerRef.current = new lib.Marker({ element: createUserElement() })
        .setLngLat(lngLat)
        .addTo(map);
    }
  }, [map, lib, userLocation]);

  useEffect(() => {
    if (!map || !camera) return;

    const command = cameraCommand(camera);
    if (command.kind === "fit") {
      map.fitBounds(
        command.bounds,
        // Room for the search bar on top and for the pins and their labels.
        {
          padding: { top: 120, bottom: 70, left: 50, right: 50 },
          maxZoom: 16,
          duration: 600,
        },
      );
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
