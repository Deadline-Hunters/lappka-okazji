import { useRef, useState } from "react";

import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { TextField } from "@/components/TextField";
import { supabase } from "@/lib/supabase";
import { Alert } from "@/lib/alert";
import { authMessages } from "@/messages";

import { authErrorMessage } from "../authErrors";
import { authStyles } from "../authStyles";
import { isValidEmail } from "../validation";

export function ConfirmEmailForm({
  initialEmail,
  onBack,
}: {
  initialEmail: string;
  onBack: () => void;
}) {
  const [email, setEmail] = useState(initialEmail);
  const [code, setCode] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const isSubmitting = useRef(false);

  async function runRequest(request: () => Promise<void>) {
    if (isSubmitting.current) return;
    isSubmitting.current = true;
    setIsLoading(true);
    try {
      await request();
    } finally {
      isSubmitting.current = false;
      setIsLoading(false);
    }
  }

  function showError(title: string, error: unknown) {
    Alert.alert(title, authErrorMessage(error));
  }

  async function confirmEmail() {
    if (!isValidEmail(email) || !/^\d{6}$/.test(code)) {
      Alert.alert(
        authMessages.dialogs.checkData,
        authMessages.validation.emailAndCode,
      );
      return;
    }

    await runRequest(async () => {
      try {
        const { error } = await supabase.auth.verifyOtp({
          email: email.trim(),
          token: code,
          type: "signup",
        });
        if (error) throw error;
      } catch (error) {
        showError(authMessages.dialogs.confirmEmailFailed, error);
      }
    });
  }

  async function resendCode() {
    if (!isValidEmail(email)) {
      Alert.alert(
        authMessages.dialogs.checkData,
        authMessages.validation.email,
      );
      return;
    }

    await runRequest(async () => {
      try {
        const { error } = await supabase.auth.resend({
          type: "signup",
          email: email.trim(),
        });
        if (error) throw error;
        Alert.alert(
          authMessages.dialogs.checkEmail,
          authMessages.info.confirmationCodeSent,
        );
      } catch (error) {
        showError(authMessages.dialogs.sendCodeFailed, error);
      }
    });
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
        label={authMessages.fields.confirmationCode}
        icon="key-outline"
        keyboardType="number-pad"
        maxLength={6}
        value={code}
        onChangeText={setCode}
      />
      <Button
        label={authMessages.actions.confirmEmail}
        onPress={confirmEmail}
        loading={isLoading}
        size="lg"
        style={authStyles.submitButton}
      />
      <Button
        label={authMessages.actions.resendCode}
        variant="surface"
        onPress={resendCode}
        disabled={isLoading}
      />
      <Button
        label={authMessages.actions.backToLogin}
        variant="surface"
        onPress={onBack}
        disabled={isLoading}
      />
    </Card>
  );
}
