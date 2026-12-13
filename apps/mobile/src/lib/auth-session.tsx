import { usePathname } from "expo-router";
import { createContext, useCallback, useContext } from "react";
import type { Session } from "@supabase/supabase-js";

import { Alert } from "@/lib/alert";
import { commonMessages, sessionMessages } from "@/messages";
import { getReturnPath, hasAccount, type ReturnPath } from "./auth-navigation";

type AuthSessionContextValue = {
  session: Session | null;
  // Browse-only mode: no account, persisted so the app opens straight to the tabs.
  isGuest: boolean;
  continueAsGuest: () => void;
  exitGuestMode: () => void;
  signOut: () => void;
  openAuth: (returnTo: ReturnPath, mode?: "login" | "register") => void;
  returnFromAuth: (returnTo: unknown) => void;
};

export const GUEST_STORAGE_KEY = "lappka:auth:guest";

export const AuthSessionContext = createContext<AuthSessionContextValue | null>(
  null,
);

export function useAuthSession() {
  const context = useContext(AuthSessionContext);

  if (!context) {
    throw new Error("useAuthSession must be used within AuthSessionContext");
  }

  return context;
}

// Guards actions that need an account. Returns true when the user may proceed;
// guests get a prompt to sign in and false.
export function useRequireAccount() {
  const { session, openAuth } = useAuthSession();
  const pathname = usePathname();

  return useCallback((): boolean => {
    if (hasAccount(session)) {
      return true;
    }

    Alert.alert(
      sessionMessages.dialogs.accountRequiredTitle,
      sessionMessages.dialogs.accountRequiredMessage,
      [
        { text: commonMessages.actions.cancel, style: "cancel" },
        {
          text: commonMessages.actions.signIn,
          onPress: () => {
            openAuth(getReturnPath(pathname));
          },
        },
      ],
    );
    return false;
  }, [session, openAuth, pathname]);
}
