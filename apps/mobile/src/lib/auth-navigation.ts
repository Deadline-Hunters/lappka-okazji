const RETURN_ROUTES = {
  "/": "/(tabs)",
  "/deals": "/(tabs)/deals",
  "/coupons": "/(tabs)/coupons",
  "/profile": "/(tabs)/profile",
  "/preferences": "/(tabs)/preferences",
} as const;

export type ReturnPath = keyof typeof RETURN_ROUTES;
type ReturnRoute = (typeof RETURN_ROUTES)[ReturnPath];

export function getReturnPath(path: unknown): ReturnPath {
  switch (path) {
    case "/":
    case "/deals":
    case "/coupons":
    case "/profile":
    case "/preferences":
      return path;
    default:
      return "/";
  }
}

export function getReturnRoute(path: unknown) {
  return RETURN_ROUTES[getReturnPath(path)];
}

export function hasAccount(session: unknown): boolean {
  return session != null;
}

export function createAuthReturnController() {
  let openedFromApp = false;
  let returnInProgress = false;

  return {
    markOpened() {
      openedFromApp = true;
    },
    clear() {
      openedFromApp = false;
      returnInProgress = false;
    },
    returnFromAuth(
      router: {
        canGoBack(): boolean;
        back(): void;
        replace(route: ReturnRoute): void;
      },
      returnTo: unknown,
    ) {
      if (returnInProgress) return;
      returnInProgress = true;
      try {
        const goBack = openedFromApp && router.canGoBack();
        if (goBack) {
          router.back();
        } else {
          router.replace(getReturnRoute(returnTo));
        }
        openedFromApp = false;
      } catch (error) {
        returnInProgress = false;
        throw error;
      }
    },
  };
}
