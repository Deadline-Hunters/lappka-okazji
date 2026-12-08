import type { LatLng } from "@/lib/geo";

import type { Deal } from "../types";

export type LiveDealsState = {
  deals: Deal[];
  isLoading: boolean;
  error: string | null;
};

export type SupersededDealsFetchInfo = {
  requestId: number;
  activeRequestId: number;
  center: LatLng;
  aborted: boolean;
};

export type FetchCachedDealsParams = {
  force?: boolean;
  minRefetchDistanceMeters: number;
  distanceInMeters: (a: LatLng, b: LatLng) => number;
  load: (center: LatLng, signal: AbortSignal) => Promise<readonly Deal[]>;
  errorMessage: string;
  onError?: (error: unknown) => void;
  onSuperseded?: (info: SupersededDealsFetchInfo) => void;
};

export function createDealsCache() {
  let liveState: LiveDealsState = {
    deals: [],
    isLoading: true,
    error: null,
  };
  let hasLoadedFromDb = false;
  let lastFetchedCenter: LatLng | null = null;
  let inFlightFetch: Promise<Deal[]> | null = null;
  let inFlightTarget: LatLng | null = null;
  let inFlightController: AbortController | null = null;
  let activeRequestId = 0;
  let supersededCount = 0;
  const sessionSubmittedDeals = new Map<string, Deal>();
  const listeners = new Set<() => void>();

  function notifyListeners() {
    for (const listener of listeners) {
      listener();
    }
  }

  function mergeDealsWithSession(baseDeals: readonly Deal[]): Deal[] {
    const byId = new Map<string, Deal>();

    for (const [id, submitted] of sessionSubmittedDeals) {
      byId.set(id, submitted);
    }

    for (const deal of baseDeals) {
      sessionSubmittedDeals.delete(deal.id);
      byId.set(deal.id, deal);
    }

    return Array.from(byId.values());
  }

  return {
    getState(): LiveDealsState {
      return liveState;
    },

    getSupersededCount(): number {
      return supersededCount;
    },

    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    clear(): void {
      activeRequestId += 1;
      supersededCount = 0;
      inFlightController?.abort();
      inFlightController = null;
      hasLoadedFromDb = false;
      lastFetchedCenter = null;
      inFlightFetch = null;
      inFlightTarget = null;
      sessionSubmittedDeals.clear();
      liveState = {
        deals: [],
        isLoading: true,
        error: null,
      };
      notifyListeners();
    },

    recordSubmittedDeal(deal: Deal): void {
      activeRequestId += 1;
      supersededCount = 0;
      inFlightController?.abort();
      inFlightController = null;
      inFlightFetch = null;
      inFlightTarget = null;
      sessionSubmittedDeals.set(deal.id, deal);
      liveState = {
        deals: [deal, ...liveState.deals.filter((d) => d.id !== deal.id)],
        isLoading: false,
        error: null,
      };
      notifyListeners();
    },

    async fetch(
      center: LatLng,
      params: FetchCachedDealsParams,
    ): Promise<Deal[]> {
      const {
        force = false,
        minRefetchDistanceMeters,
        distanceInMeters,
        load,
        errorMessage,
        onError,
        onSuperseded,
      } = params;

      if (
        !force &&
        hasLoadedFromDb &&
        lastFetchedCenter &&
        distanceInMeters(lastFetchedCenter, center) < minRefetchDistanceMeters
      ) {
        return liveState.deals;
      }

      if (
        !force &&
        inFlightFetch &&
        inFlightTarget &&
        distanceInMeters(inFlightTarget, center) < minRefetchDistanceMeters
      ) {
        return inFlightFetch;
      }

      activeRequestId += 1;
      const requestId = activeRequestId;
      inFlightController?.abort();
      const controller = new AbortController();
      inFlightController = controller;
      inFlightTarget = center;

      const nextIsLoading = !hasLoadedFromDb ? true : liveState.isLoading;
      if (liveState.isLoading !== nextIsLoading || liveState.error !== null) {
        liveState = {
          ...liveState,
          isLoading: nextIsLoading,
          error: null,
        };
        notifyListeners();
      }

      const recordSuperseded = (): Deal[] => {
        supersededCount += 1;
        onSuperseded?.({
          requestId,
          activeRequestId,
          center,
          aborted: controller.signal.aborted,
        });
        return liveState.deals;
      };

      const request = (async () => {
        try {
          const dbDeals = await load(center, controller.signal);

          if (requestId !== activeRequestId) {
            return recordSuperseded();
          }

          hasLoadedFromDb = true;
          lastFetchedCenter = center;
          liveState = {
            deals: mergeDealsWithSession(dbDeals),
            isLoading: false,
            error: null,
          };
          notifyListeners();
          return liveState.deals;
        } catch (err) {
          if (requestId !== activeRequestId) {
            return recordSuperseded();
          }

          onError?.(err);
          liveState = {
            deals: hasLoadedFromDb
              ? liveState.deals
              : mergeDealsWithSession([]),
            isLoading: false,
            error: errorMessage,
          };
          notifyListeners();
          return liveState.deals;
        }
      })();

      inFlightFetch = request;
      try {
        return await request;
      } finally {
        if (inFlightFetch === request) {
          inFlightFetch = null;
          inFlightTarget = null;
          inFlightController = null;
        }
      }
    },
  };
}

export const dealsCache = createDealsCache();

export function getLiveDealsState(): LiveDealsState {
  return dealsCache.getState();
}

export function subscribeDeals(listener: () => void): () => void {
  return dealsCache.subscribe(listener);
}

/**
 * Clears all in-memory deal caches on logout or session reset (KAN-48).
 */
export function clearLiveDealsCache(): void {
  dealsCache.clear();
}

export function recordSubmittedDeal(deal: Deal): void {
  dealsCache.recordSubmittedDeal(deal);
}

export function getSupersededDealsFetchCount(): number {
  return dealsCache.getSupersededCount();
}
