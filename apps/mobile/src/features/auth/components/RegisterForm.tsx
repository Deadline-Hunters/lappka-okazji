import { useRef, useState } from "react";

import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { Checkbox } from "@/components/Checkbox";
import { TextField } from "@/components/TextField";
import { Alert } from "@/lib/alert";
import { hasProfanity } from "@/lib/profanity";
import { supabase } from "@/lib/supabase";

import { authStyles } from "../authStyles";
import { authErrorMessage } from "../authErrors";
import { authTexts } from "../authTexts";
import { isValidAge, isValidEmail, isValidPassword } from "../validation";

export function RegisterForm({
  onRegistered,
}: {
  onRegistered: (email: string) => void;
}) {
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [age, setAge] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [marketingEmailConsent, setMarketingEmailConsent] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const isSubmitting = useRef(false);

  async function handleRegister() {
    const trimmedFirstName = firstName.trim();
    const trimmedLastName = lastName.trim();

    if (!trimmedFirstName || trimmedFirstName.length > 60) {
      Alert.alert(
        authTexts.alertTitles.checkData,
        authTexts.validation.firstName,
      );
      return;
    }
    if (hasProfanity(trimmedFirstName)) {
      Alert.alert(
        authTexts.alertTitles.checkData,
        authTexts.validation.firstNameProfanity,
      );
      return;
    }
    if (!trimmedLastName || trimmedLastName.length > 60) {
      Alert.alert(
        authTexts.alertTitles.checkData,
        authTexts.validation.lastName,
      );
      return;
    }
    if (hasProfanity(trimmedLastName)) {
      Alert.alert(
        authTexts.alertTitles.checkData,
        authTexts.validation.lastNameProfanity,
      );
      return;
    }
    if (!isValidAge(age)) {
      Alert.alert(authTexts.alertTitles.checkData, authTexts.validation.age);
      return;
    }
    if (!isValidEmail(email)) {
      Alert.alert(authTexts.alertTitles.checkData, authTexts.validation.email);
      return;
    }
    if (!termsAccepted) {
      Alert.alert(authTexts.alertTitles.checkData, authTexts.validation.terms);
      return;
    }
    if (!isValidPassword(password)) {
      Alert.alert(
        authTexts.alertTitles.checkData,
        authTexts.validation.password,
      );
      return;
    }
    if (password !== confirmPassword) {
      Alert.alert(
        authTexts.alertTitles.checkData,
        authTexts.validation.passwordsMismatch,
      );
      return;
    }
    if (isSubmitting.current) return;

    isSubmitting.current = true;
    setIsLoading(true);
    try {
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          data: {
            first_name: trimmedFirstName,
            last_name: trimmedLastName,
            age: Number(age.trim()),
            terms_accepted: termsAccepted,
            marketing_email_consent: marketingEmailConsent,
          },
        },
      });
      if (error) throw error;
      if (data.session) {
        return;
      }

      Alert.alert(
        authTexts.alertTitles.checkEmail,
        authTexts.notices.registrationConfirmation,
      );
      onRegistered(email.trim());
    } catch (error) {
      Alert.alert(
        authTexts.alertTitles.registrationFailed,
        authErrorMessage(error),
      );
    } finally {
      isSubmitting.current = false;
      setIsLoading(false);
    }
  }

  return (
    <Card elevation="sm" bordered={false} style={authStyles.formCard}>
      <TextField
        label={authTexts.fields.firstName}
        autoCapitalize="words"
        autoComplete="given-name"
        maxLength={60}
        value={firstName}
        onChangeText={setFirstName}
      />
      <TextField
        label={authTexts.fields.lastName}
        autoCapitalize="words"
        autoComplete="family-name"
        maxLength={60}
        value={lastName}
        onChangeText={setLastName}
      />
      <TextField
        label={authTexts.fields.age}
        keyboardType="number-pad"
        maxLength={3}
        value={age}
        onChangeText={setAge}
      />
      <TextField
        label={authTexts.fields.email}
        icon="at-outline"
        placeholder={authTexts.fields.emailPlaceholder}
        keyboardType="email-address"
        autoCapitalize="none"
        autoComplete="email"
        value={email}
        onChangeText={setEmail}
      />
      <TextField
        label={authTexts.fields.password}
        icon="lock-closed-outline"
        placeholder={authTexts.fields.passwordPlaceholder}
        secureTextEntry
        autoCapitalize="none"
        autoComplete="new-password"
        value={password}
        onChangeText={setPassword}
      />
      <TextField
        label={authTexts.fields.confirmPassword}
        icon="lock-closed-outline"
        placeholder={authTexts.fields.passwordPlaceholder}
        secureTextEntry
        autoCapitalize="none"
        autoComplete="new-password"
        value={confirmPassword}
        onChangeText={setConfirmPassword}
      />
      <Checkbox
        checked={termsAccepted}
        onChange={setTermsAccepted}
        label="Akceptuję Regulamin i Politykę prywatności Łappki Okazji."
      />
      <Checkbox
        checked={marketingEmailConsent}
        onChange={setMarketingEmailConsent}
        label="Chcę otrzymywać oferty promocyjne na podany adres e-mail (opcjonalnie)."
      />

      <Button
        label={authTexts.actions.register}
        icon="arrow-forward"
        iconPosition="end"
        size="lg"
        onPress={handleRegister}
        loading={isLoading}
        style={authStyles.submitButton}
      />
    </Card>
  );
}
