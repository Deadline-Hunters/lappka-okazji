import { router } from "expo-router";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentRef,
} from "react";
import { BackHandler, Platform, type ScrollView } from "react-native";

import { Alert } from "@/lib/alert";
import { useAuthSession, useRequireAccount } from "@/lib/auth-session";
import { dealsMessages } from "@/messages";

import {
  checkDuplicateDeal,
  submitDeal,
} from "../services/dealSubmissionService";
import {
  INITIAL_FORM_DATA,
  validateAll,
  validateStep1,
  validateStep2,
  type DealFormData,
  type DealFormErrors,
} from "../validation/dealFormValidation";

export type AddDealStep = 1 | 2 | 3;

export type ToastState = {
  id: number;
  message: string;
};

const REDIRECT_DELAY_MS = 1500;

function isFormDirty(formData: DealFormData): boolean {
  return (
    formData.title.trim() !== "" ||
    formData.category !== null ||
    formData.imageUri !== null ||
    formData.price != null ||
    formData.discountPercentage != null ||
    formData.selectedStoreId !== null ||
    formData.storeName.trim() !== "" ||
    formData.storeAddress.trim() !== "" ||
    formData.applyToAllChainStores ||
    formData.expirationType !== "today" ||
    formData.description.trim() !== ""
  );
}

/**
 * State, step navigation, duplicate pre-checks, hardware back confirmation
 * and submission lifecycle for the 3-step `/add-deal` flow.
 */
export function useAddDealForm() {
  const { session } = useAuthSession();
  const requireAccount = useRequireAccount();

  const [currentStep, setCurrentStep] = useState<AddDealStep>(1);
  const [formData, setFormData] = useState<DealFormData>(INITIAL_FORM_DATA);
  const [errors, setErrors] = useState<DealFormErrors>({});
  const [isCheckingStep, setIsCheckingStep] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);

  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const checkingStepRef = useRef(false);
  const submittingRef = useRef(false);
  const redirectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastIdRef = useRef(0);

  const showToast = useCallback((message: string) => {
    toastIdRef.current += 1;
    setToast({ id: toastIdRef.current, message });
  }, []);

  const hideToast = useCallback(() => setToast(null), []);

  useEffect(() => {
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [currentStep]);

  useEffect(() => {
    return () => {
      if (redirectTimerRef.current) {
        clearTimeout(redirectTimerRef.current);
      }
    };
  }, []);

  const isDirty = isFormDirty(formData);

  const handleBack = useCallback(() => {
    if (submittingRef.current || checkingStepRef.current) return;

    if (currentStep > 1) {
      setCurrentStep((prev) => (prev - 1) as AddDealStep);
      return;
    }

    if (isDirty) {
      Alert.alert(
        dealsMessages.dialogs.leaveFormTitle,
        dealsMessages.dialogs.leaveFormMessage,
        [
          { text: dealsMessages.dialogs.leaveFormStay, style: "cancel" },
          {
            text: dealsMessages.dialogs.leaveFormConfirm,
            style: "destructive",
            onPress: () => router.back(),
          },
        ],
      );
    } else {
      router.back();
    }
  }, [currentStep, isDirty]);

  useEffect(() => {
    if (Platform.OS === "web") return;

    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => {
        handleBack();
        return true;
      },
    );
    return () => subscription.remove();
  }, [handleBack]);

  const updateFormData = (updates: Partial<DealFormData>) => {
    setFormData((prev) => ({ ...prev, ...updates }));
    setErrors((prev) => {
      const next = { ...prev };
      for (const key of Object.keys(updates)) {
        delete next[key as keyof DealFormErrors];
      }
      return next;
    });
  };

  const handleNext = async () => {
    if (currentStep === 1) {
      const validation = validateStep1(formData);
      if (!validation.isValid) {
        setErrors(validation.errors);
        return;
      }
      setErrors({});
      setCurrentStep(2);
      return;
    }

    if (currentStep === 2) {
      const validation = validateStep2(formData);
      if (!validation.isValid) {
        setErrors(validation.errors);
        return;
      }
      if (checkingStepRef.current) return;

      checkingStepRef.current = true;
      setIsCheckingStep(true);
      try {
        const duplicate = await checkDuplicateDeal(formData);
        if (duplicate) {
          const message = dealsMessages.errors.duplicateDealWithTitle(
            duplicate.title,
          );
          setErrors({ location: message });
          showToast(message);
          return;
        }
      } catch (err) {
        console.error("[AddDealScreen] Failed to check duplicate deal:", err);
      } finally {
        checkingStepRef.current = false;
        setIsCheckingStep(false);
      }

      setErrors({});
      setCurrentStep(3);
    }
  };

  const handleSubmit = async () => {
    // Synchronous guard prevents duplicate submissions on rapid taps or during redirect delay.
    if (submittingRef.current) return;
    if (!requireAccount()) return;

    const fullValidation = validateAll(formData);
    if (!fullValidation.isValid) {
      setErrors(fullValidation.errors);
      showToast(dealsMessages.validation.checkFormFields);
      return;
    }

    const userId = session?.user.id;
    if (!userId) return;

    submittingRef.current = true;
    setIsSubmitting(true);

    try {
      const result = await submitDeal(formData, userId);

      showToast(dealsMessages.info.published);

      redirectTimerRef.current = setTimeout(() => {
        router.replace({
          pathname: "/(tabs)",
          params: {
            dealId: result.dealId,
            ...(formData.selectedStoreId
              ? { locationId: formData.selectedStoreId }
              : {}),
            focusNonce: String(Date.now()),
          },
        });
      }, REDIRECT_DELAY_MS);
    } catch (err) {
      console.error("[AddDealScreen] Failed to publish deal:", err);
      submittingRef.current = false;
      setIsSubmitting(false);

      const errorMessage =
        err instanceof Error && err.message
          ? err.message
          : dealsMessages.errors.publishFailed;
      showToast(errorMessage);
    }
  };

  return {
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
  };
}
