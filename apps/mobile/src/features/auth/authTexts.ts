import { authMessages } from "@/messages";

export const authTexts = {
  fields: {
    firstName: "Imię",
    lastName: "Nazwisko",
    age: "Wiek",
    email: "E-mail",
    emailPlaceholder: "np. email@gmail.com",
    password: "Hasło",
    passwordPlaceholder: "••••••••",
    confirmPassword: "Powtórz hasło",
    confirmationCode: "Kod potwierdzający z wiadomości",
  },
  actions: {
    login: "Zaloguj się",
    register: "Utwórz darmowe konto",
    confirmEmail: "Potwierdź e-mail",
    resendCode: "Wyślij kod ponownie",
    backToLogin: "Wróć do logowania",
  },
  alertTitles: authMessages.dialogs,
  validation: authMessages.validation,
  notices: authMessages.info,
  errors: authMessages.errors,
} as const;
