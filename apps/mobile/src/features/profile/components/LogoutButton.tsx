import { StyleSheet } from "react-native";

import { Button } from "@/components/Button";
import { useAuthSession } from "@/lib/auth-session";
import { Alert } from "@/lib/alert";
import { commonMessages, profileMessages } from "@/messages";
import { spacing } from "@/theme";

export function LogoutButton() {
  const { signOut } = useAuthSession();

  const handlePress = () => {
    Alert.alert(
      profileMessages.dialogs.logoutTitle,
      profileMessages.dialogs.logoutMessage,
      [
        { text: commonMessages.actions.cancel, style: "cancel" },
        {
          text: profileMessages.dialogs.logoutConfirm,
          style: "destructive",
          onPress: signOut,
        },
      ],
      { cancelable: true },
    );
  };

  return (
    <Button
      label="Wyloguj się"
      icon="log-out-outline"
      variant="surface"
      onPress={handlePress}
      style={styles.button}
    />
  );
}

const styles = StyleSheet.create({
  button: {
    alignSelf: "center",
    marginTop: spacing.sm,
  },
});
