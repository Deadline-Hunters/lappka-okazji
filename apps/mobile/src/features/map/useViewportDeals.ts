import { useCallback, useEffect, useRef, useState } from "react";

import { mapDealsNearRow } from "@/features/deals/services/dealSubmissionService";
import type { Deal } from "@/features/deals/types";
import { useAuthSession } from "@/lib/auth-session";
import { supabase } from "@/lib/supabase";

import {
  boundsCenter,
  isValidBounds,
  needsFetch,
  padBounds,
  roundBounds,
  type LoadedArea,
  type MapBounds,
} from "./viewportBounds";

// Wait until the map stops moving before asking the database.
const DEBOUNCE_MS = 300;
// Load a bit more than the screen, so small pans need no request.
const AREA_PADDING = 0.5;
// Pins per request. One extra row tells us the area has more.
const DEALS_LIMIT = 300;

export const ZOOM_IN_MESSAGE = "Przybliż mapę, żeby zobaczyć więcej okazji.";
const LOAD_ERROR =
  "Nie udało się pobrać okazji z tego obszaru. Sprawdź połączenie.";

type ViewportDealsState = {
  deals: Deal[];
  // The area currently covered by `deals`.
  area: MapBounds | null;
  isLoading: boolean;
  error: string | null;
  hasMore: boolean;
};

/**
 * Deals inside the visible map area, from the `deals_in_bounds` RPC (KAN-60).
 *
 * Feed it the map bounds after every move. It debounces, cancels outdated
 * requests and skips the request when the new view fits in what is already
 * loaded. The previous pins stay while the next area loads, so nothing blinks.
 */
export function useViewportDeals() {
  const [state, setState] = useState<ViewportDealsState>({
    deals: [],
    area: null,
    isLoading: false,
    error: null,
    hasMore: false,
  });
  const loaded = useRef<LoadedArea | null>(null);
  const lastView = useRef<MapBounds | null>(null);
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlight = useRef<AbortController | null>(null);
  const userId = useAuthSession().session?.user.id ?? null;
  const previousUser = useRef(userId);

  const load = useCallback(async (view: MapBounds, force = false) => {
    if (!force && !needsFetch(loaded.current, view)) {
      return;
    }

    inFlight.current?.abort();
    const controller = new AbortController();
    inFlight.current = controller;

    const area = padBounds(view, AREA_PADDING);
    const center = boundsCenter(view);
    setState((previous) => ({ ...previous, isLoading: true, error: null }));

    const { data, error } = await supabase
      .rpc("deals_in_bounds", {
        p_min_lat: area.south,
        p_min_lng: area.west,
        p_max_lat: area.north,
        p_max_lng: area.east,
        p_limit: DEALS_LIMIT + 1,
        p_center_lat: center.latitude,
        p_center_lng: center.longitude,
      })
      .abortSignal(controller.signal);

    // A newer request (or unmount) replaced this one.
    if (controller.signal.aborted || inFlight.current !== controller) {
      return;
    }
    inFlight.current = null;

    if (error) {
      console.warn("[useViewportDeals] deals_in_bounds failed:", error.message);
      setState((previous) => ({
        ...previous,
        isLoading: false,
        error: LOAD_ERROR,
      }));
      return;
    }

    const rows = data ?? [];
    const hasMore = rows.length > DEALS_LIMIT;
    loaded.current = { area, view, hasMore };
    setState({
      deals: rows.slice(0, DEALS_LIMIT).map(mapDealsNearRow),
      area,
      isLoading: false,
      error: null,
      hasMore,
    });
  }, []);

  // Async, because DealsMap is a DOM component and its function props must be.
  const onBoundsChange = useCallback(
    async (bounds: MapBounds) => {
      const view = roundBounds(bounds);
      if (!isValidBounds(view)) {
        return;
      }
      lastView.current = view;
      if (debounce.current) {
        clearTimeout(debounce.current);
      }
      debounce.current = setTimeout(() => {
        debounce.current = null;
        void load(view);
      }, DEBOUNCE_MS);
    },
    [load],
  );

  /** Reloads the current view, e.g. after an error or a manual refresh. */
  const refresh = useCallback(async () => {
    if (lastView.current) {
      await load(lastView.current, true);
    }
  }, [load]);

  // Another account (e.g. a guest who just signed in): drop what was loaded
  // and reload the current view with the new session.
  useEffect(() => {
    if (previousUser.current === userId) {
      return;
    }
    previousUser.current = userId;
    loaded.current = null;
    if (lastView.current) {
      void load(lastView.current, true);
    }
  }, [userId, load]);

  useEffect(
    () => () => {
      if (debounce.current) {
        clearTimeout(debounce.current);
      }
      inFlight.current?.abort();
    },
    [],
  );

  return { ...state, onBoundsChange, refresh };
}
