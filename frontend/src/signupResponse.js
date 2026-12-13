export const NEUTRAL_SIGNUP_MESSAGE =
  "If signup can proceed, check your inbox for a verification code. If no code arrives, you can log in or reset your password.";

async function clearAndConfirmLocalSession(auth) {
  try {
    // Local sign-out removes browser storage before its best-effort server call.
    await auth.signOut({ scope: "local" });
  } catch {
    // A failed server revocation can still have cleared local storage; verify below.
  }

  try {
    const current = await auth.getSession();
    return Boolean(
      current &&
      typeof current === "object" &&
      current.error == null &&
      current.data &&
      typeof current.data === "object" &&
      Object.prototype.hasOwnProperty.call(current.data, "session") &&
      current.data.session === null
    );
  } catch {
    return false;
  }
}

/** Coordinates signup's neutral screen with Supabase session and auth-state behavior. */
export function createSignupFlow() {
  let suppressAuthStateEvents = false;
  let signupOperationPending = false;

  return {
    shouldSuppressAuthStateEvents() {
      return suppressAuthStateEvents;
    },

    releaseAuthStateEvents() {
      if (signupOperationPending) return false;
      suppressAuthStateEvents = false;
      return true;
    },

    isSignupOperationPending() {
      return signupOperationPending;
    },

    async prepareVerification(auth) {
      if (signupOperationPending) return false;
      return await clearAndConfirmLocalSession(auth);
    },

    async verify({ auth, email, token }) {
      if (signupOperationPending) {
        return { error: "Signup is still finishing. Please wait before verifying your email." };
      }
      suppressAuthStateEvents = false;
      try {
        const { error } = await auth.verifyOtp({
          email: email.trim(),
          token: token.trim(),
          type: "signup",
        });
        if (error) return { error: "Invalid or expired verification code. Please request a new email and try again." };
        return { message: "Email confirmed. You can now continue to your workspace." };
      } catch {
        return { error: "Invalid or expired verification code. Please request a new email and try again." };
      }
    },

    async submit({ auth, email, name, password, redirectTo }) {
      suppressAuthStateEvents = true;
      signupOperationPending = true;

      try {
        await auth.signUp({
          email: email.trim(),
          password,
          options: { data: { full_name: name.trim() }, emailRedirectTo: redirectTo },
        });
      } catch {
        // Supabase errors can vary by account state; never surface them here.
      }

      let cleanupConfirmed = false;
      try {
        cleanupConfirmed = await clearAndConfirmLocalSession(auth);
      } finally {
        signupOperationPending = false;
      }

      return {
        signupComplete: true,
        cleanupConfirmed,
        screen: "signup-result",
        message: NEUTRAL_SIGNUP_MESSAGE,
        email: email.trim(),
      };
    },
  };
}

/** The shared auth-state listener policy used by App and the signup flow tests. */
export function applySignupAuthStateEvent({
  event,
  nextSession,
  mounted,
  signupFlow,
  setSession,
  setGuestMode,
  setAuthReady,
  setPage,
}) {
  if (!mounted || (signupFlow.shouldSuppressAuthStateEvents() && event !== "PASSWORD_RECOVERY")) return false;

  setSession(nextSession || null);
  if (nextSession && setGuestMode) setGuestMode(false);
  setAuthReady(true);
  if (event === "PASSWORD_RECOVERY") setPage("reset-password");
  else if (nextSession) {
    setPage((current) => ["landing", "login", "signup"].includes(current) ? "dashboard" : current);
  } else {
    setPage("landing");
  }
  return true;
}

/** State consumed by AuthPage after its signup callback resolves. */
export function signupResultView(result, fallbackEmail) {
  if (!result?.signupComplete) return null;
  return {
    step: "signup-result",
    email: result.email || fallbackEmail,
    message: result.message || NEUTRAL_SIGNUP_MESSAGE,
  };
}
