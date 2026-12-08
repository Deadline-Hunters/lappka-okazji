import { useCallback, useEffect, useRef, useState } from "react";

import type { LatLng } from "@/lib/geo";

import { fitResultsDecision, pointTarget, resultsTarget } from "./camera";
import type { CameraTarget } from "./types";

export const USER_ZOOM = 16;
// Wait until the user stops typing before moving the camera to the search results.
const RESULTS_CAMERA_DELAY_MS = 500;

/** Camera state for DealsMap plus stable `flyTo` / `showResults` commands. */
export function useMapCamera() {
  const [camera, setCamera] = useState<CameraTarget | null>(null);
  const flyTo = useCallback((location: LatLng, zoom?: number) => {
    setCamera((previous) => pointTarget(previous, location, zoom));
  }, []);
  const showResults = useCallback((points: LatLng[]) => {
    setCamera((previous) => resultsTarget(previous, points, USER_ZOOM));
  }, []);
  return { camera, flyTo, showResults };
}

/**
 * Brings search or filter results into view - they can be outside the visible
 * part of the map. Moves only when `key` (the search and the category) changes:
 * `results` also change after every viewport load, which must not pull the
 * camera back while the user pans. Pass a memoized `results` array.
 */
export function useFitResults(
  enabled: boolean,
  key: string,
  results: { location: LatLng }[],
  showResults: (points: LatLng[]) => void,
) {
  const lastFittedKey = useRef<string | null>(null);
  useEffect(() => {
    const decision = fitResultsDecision(
      enabled,
      key,
      lastFittedKey.current,
      results.length,
    );
    if (decision === "reset") {
      lastFittedKey.current = null;
    }
    if (decision !== "move") return;

    const timer = setTimeout(() => {
      lastFittedKey.current = key;
      showResults(results.map((result) => result.location));
    }, RESULTS_CAMERA_DELAY_MS);
    return () => clearTimeout(timer);
  }, [enabled, key, results, showResults]);
}
