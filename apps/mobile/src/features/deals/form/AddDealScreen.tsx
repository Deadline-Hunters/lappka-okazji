import { Stack } from "expo-router";
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { ScreenHeader } from "@/components/ScreenHeader";
import { Toast } from "@/components/Toast";
import { colors, spacing } from "@/theme";

import { Step1Details } from "./Step1Details";
import { Step2Location } from "./Step2Location";
import { Step3Publish } from "./Step3Publish";
import { StepIndicator } from "./StepIndicator";
import { useAddDealForm } from "./useAddDealForm";

export function AddDealScreen() {
  const {
    currentStep,
    formData,
    errors,
    isCheckingStep,
    isSubmitting,
    toast,
    hideToast,
    scrollRef,
    handleBack,
    updateFormData,
    handleNext,
    handleSubmit,
  } = useAddDealForm();

  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <SafeAreaView style={styles.safeArea} edges={["top", "bottom"]}>
        <ScreenHeader
          title="Dodaj okazję"
          onBack={handleBack}
          right={
            <Badge
              label={`Krok ${currentStep} z 3`}
              tone="primary"
              size="md"
              style={styles.stepCounter}
            />
          }
        />

        <StepIndicator currentStep={currentStep} />

        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          style={styles.flex}
        >
          <ScrollView
            ref={scrollRef}
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            showsVerticalScrollIndicator={false}
          >
            {currentStep === 1 ? (
              <Step1Details
                data={formData}
                errors={errors}
                onChange={updateFormData}
              />
            ) : null}

            {currentStep === 2 ? (
              <Step2Location
                data={formData}
                errors={errors}
                onChange={updateFormData}
              />
            ) : null}

            {currentStep === 3 ? (
              <Step3Publish
                data={formData}
                errors={errors}
                isSubmitting={isSubmitting}
                onChange={updateFormData}
                onSubmit={handleSubmit}
              />
            ) : null}

            <View style={styles.navigationRow}>
              {currentStep > 1 ? (
                <Button
                  variant="surface"
                  size="lg"
                  icon="arrow-back"
                  label="Wstecz"
                  onPress={handleBack}
                  disabled={isSubmitting || isCheckingStep}
                  style={styles.navButton}
                />
              ) : null}

              {currentStep < 3 ? (
                <Button
                  variant="primary"
                  size="lg"
                  icon="arrow-forward"
                  iconPosition="end"
                  label="Dalej"
                  onPress={() => void handleNext()}
                  loading={currentStep === 2 && isCheckingStep}
                  disabled={isCheckingStep}
                  style={styles.navButton}
                />
              ) : null}
            </View>
          </ScrollView>
        </KeyboardAvoidingView>

        <Toast
          key={toast?.id ?? "toast"}
          message={toast?.message ?? null}
          onHide={hideToast}
        />
      </SafeAreaView>
    </>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  flex: {
    flex: 1,
  },
  scrollContent: {
    padding: spacing.lg,
    paddingBottom: spacing.xl * 2,
    gap: spacing.lg,
  },
  stepCounter: {
    marginRight: spacing.sm,
  },
  navigationRow: {
    flexDirection: "row",
    gap: spacing.md,
    marginTop: spacing.md,
  },
  navButton: {
    flex: 1,
  },
});
