import { useRef, useState } from "react";
import { Pressable, Text } from "react-native";

import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { TextField } from "@/components/TextField";
import { supabase } from "@/lib/supabase";
import { Alert } from "@/lib/alert";
import { authMessages } from "@/messages";

import { authStyles } from "../authStyles";
import { authErrorMessage } from "../authErrors";
import { isValidEmail } from "../validation";

export function LoginForm({ onConfirmEmail }: { onConfirmEmail: () => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const isSubmitting = useRef(false);

  async function handleLogin() {
    if (!isValidEmail(email) || !password) {
      Alert.alert(
        authMessages.dialogs.checkData,
        authMessages.validation.login,
      );
      return;
    }
    if (isSubmitting.current) return;

    isSubmitting.current = true;
    setIsLoading(true);
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (error) throw error;
    } catch (error) {
      Alert.alert(authMessages.dialogs.loginFailed, authErrorMessage(error));
    } finally {
      isSubmitting.current = false;
      setIsLoading(false);
    }
  }

  return (
    <Card elevation="sm" bordered={false} style={authStyles.formCard}>
      <TextField
        label={authMessages.fields.email}
        icon="at-outline"
        placeholder={authMessages.fields.emailPlaceholder}
        keyboardType="email-address"
        autoCapitalize="none"
        autoComplete="email"
        value={email}
        onChangeText={setEmail}
      />
      <TextField
        label={authMessages.fields.password}
        icon="lock-closed-outline"
        placeholder={authMessages.fields.passwordPlaceholder}
        secureTextEntry
        autoCapitalize="none"
        autoComplete="current-password"
        value={password}
        onChangeText={setPassword}
      />

      <Pressable
        accessibilityRole="button"
        onPress={onConfirmEmail}
        style={authStyles.confirmEmailLink}
      >
        <Text style={authStyles.link}>{authMessages.actions.confirmEmail}</Text>
      </Pressable>

      <Button
        label={authMessages.actions.login}
        icon="arrow-forward"
        iconPosition="end"
        size="lg"
        onPress={handleLogin}
        loading={isLoading}
        style={authStyles.submitButton}
      />
    </Card>
  );
}
