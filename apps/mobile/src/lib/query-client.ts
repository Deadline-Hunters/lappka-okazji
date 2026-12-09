import { focusManager, QueryClient } from "@tanstack/react-query";
import { AppState, Platform } from "react-native";

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      retry: 1,
      refetchOnReconnect: true,
    },
  },
});

if (Platform.OS !== "web") {
  focusManager.setEventListener((onFocus) => {
    const subscription = AppState.addEventListener("change", (state) => {
      onFocus(state === "active");
    });
    return () => subscription.remove();
  });
}
