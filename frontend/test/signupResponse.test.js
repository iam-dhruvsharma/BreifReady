import assert from "node:assert/strict";
import test from "node:test";
import {
  applySignupAuthStateEvent,
  createSignupFlow,
  NEUTRAL_SIGNUP_MESSAGE,
  signupResultView,
} from "../src/signupResponse.js";

function createSignupUiHarness({
  result,
  thrownError,
  signOutError,
  signOutThrows = false,
  clearSessionOnSignOut = true,
  getSessionThrows = false,
  getSessionResponse,
} = {}) {
  const flow = createSignupFlow();
  const calls = [];
  const listeners = [];
  let session = null;
  let signupResult = null;
  const pageHistory = ["signup"];
  const view = { page: "signup", step: "form", message: "", email: "" };

  const auth = {
    async getSession() {
      calls.push(["getSession"]);
      if (getSessionThrows) throw new Error("synthetic storage read diagnostic");
      if (getSessionResponse !== undefined) return getSessionResponse;
      return { data: { session } };
    },
    async signUp(input) {
      calls.push(["signUp", input]);
      if (result?.data?.session) {
        session = result.data.session;
        emit("SIGNED_IN", session);
      }
      if (thrownError) throw thrownError;
      return result;
    },
    async signOut(options) {
      calls.push(["signOut", options]);
      if (clearSessionOnSignOut) {
        session = null;
        emit("SIGNED_OUT", null);
      }
      if (signOutThrows) throw new Error("synthetic local storage removal diagnostic");
      return { error: signOutError || null };
    },
    async verifyOtp(input) {
      calls.push(["verifyOtp", input]);
      session = { user: { id: "verified-synthetic-user" } };
      emit("SIGNED_IN", session);
      return { data: { user: session.user, session }, error: null };
    },
    onAuthStateChange(listener) {
      listeners.push(listener);
    },
  };

  function emit(event, nextSession) {
    for (const listener of listeners) listener(event, nextSession);
  }

  // Uses the same listener policy as App; navigation is represented as the visible page.
  auth.onAuthStateChange((event, nextSession) => applySignupAuthStateEvent({
    event,
    nextSession,
    mounted: true,
    signupFlow: flow,
    setSession: (value) => { view.session = value; },
    setGuestMode: () => {},
    setAuthReady: () => {},
    setPage: (next) => {
      view.page = typeof next === "function" ? next(view.page) : next;
      pageHistory.push(view.page);
    },
  }));

  return {
    auth,
    calls,
    emit,
    flow,
    pageHistory,
    session: () => session,
    view,
    navigate(next) {
      // App.navigate changes pages without releasing a signup guard.
      view.page = next;
      pageHistory.push(next);
    },
    async submit() {
      signupResult = await flow.submit({
        auth,
        email: "reviewer@example.com",
        name: "Synthetic Reviewer",
        password: "synthetic-password",
        redirectTo: "https://briefready.example.test",
      });
      Object.assign(view, { page: "signup" }, signupResultView(signupResult, ""));
      return view;
    },
    async enterVerification() {
      const canContinue = await flow.prepareVerification(auth);
      if (canContinue) view.step = "verify";
      return canContinue;
    },
    result: () => signupResult,
  };
}

const existingAccount = {
  data: { user: { identities: [] }, session: null },
  error: null,
};
const newAccountNeedsVerification = {
  data: { user: { identities: [{ identity_id: "synthetic" }] }, session: null },
  error: null,
};

test("new and existing accounts render the same neutral signup result", async () => {
  const existing = createSignupUiHarness({ result: existingAccount });
  const fresh = createSignupUiHarness({ result: newAccountNeedsVerification });

  await existing.submit();
  await fresh.submit();

  assert.deepEqual(existing.view, fresh.view);
  assert.equal(existing.view.page, "signup");
  assert.equal(existing.view.step, "signup-result");
  assert.equal(existing.view.message, NEUTRAL_SIGNUP_MESSAGE);
  assert.doesNotMatch(existing.view.message, /already exists|registered/i);
});

test("returned and thrown signup errors render the same neutral result without backend details", async () => {
  const returnedError = createSignupUiHarness({
    result: { error: { message: "synthetic backend diagnostic" } },
  });
  const thrownError = createSignupUiHarness({ thrownError: new Error("synthetic backend diagnostic") });
  const successfulNoSession = createSignupUiHarness({ result: newAccountNeedsVerification });

  await returnedError.submit();
  await thrownError.submit();
  await successfulNoSession.submit();

  assert.deepEqual(returnedError.view, successfulNoSession.view);
  assert.deepEqual(thrownError.view, successfulNoSession.view);
  assert.equal(JSON.stringify(returnedError.view).includes("synthetic backend diagnostic"), false);
  assert.equal(JSON.stringify(thrownError.view).includes("synthetic backend diagnostic"), false);
});

test("local sign-out is attempted when getSession fails, and verification stays gated", async () => {
  const harness = createSignupUiHarness({ result: newAccountNeedsVerification, getSessionThrows: true });

  await harness.submit();

  assert.deepEqual(harness.calls.find(([name]) => name === "signOut"), ["signOut", { scope: "local" }]);
  assert.equal(harness.result().cleanupConfirmed, false);
  assert.equal(harness.view.step, "signup-result");
  assert.equal(await harness.enterVerification(), false);
  assert.equal(harness.view.step, "signup-result");
  assert.equal(harness.calls.some(([name]) => name === "verifyOtp"), false);
});

test("verification requires the exact successful no-session response", async () => {
  const harness = createSignupUiHarness({
    result: newAccountNeedsVerification,
    getSessionResponse: { data: { session: null }, error: null },
  });

  await harness.submit();

  assert.equal(harness.result().cleanupConfirmed, true);
  assert.equal(await harness.enterVerification(), true);
  assert.equal(harness.view.step, "verify");
});

test("malformed or failed getSession responses keep verification blocked", async (t) => {
  const invalidResponses = [
    ["missing data", { error: null }],
    ["missing session property", { data: {}, error: null }],
    ["undefined session", { data: { session: undefined }, error: null }],
    ["returned error", { data: { session: null }, error: { message: "synthetic diagnostic" } }],
  ];

  for (const [name, response] of invalidResponses) {
    await t.test(name, async () => {
      const harness = createSignupUiHarness({
        result: newAccountNeedsVerification,
        getSessionResponse: response,
      });

      await harness.submit();

      assert.equal(harness.result().cleanupConfirmed, false);
      assert.equal(await harness.enterVerification(), false);
      assert.equal(harness.view.step, "signup-result");
      assert.equal(harness.calls.some(([call]) => call === "verifyOtp"), false);
    });
  }

  await t.test("rejected promise", async () => {
    const harness = createSignupUiHarness({
      result: newAccountNeedsVerification,
      getSessionThrows: true,
    });

    await harness.submit();

    assert.equal(harness.result().cleanupConfirmed, false);
    assert.equal(await harness.enterVerification(), false);
    assert.equal(harness.view.step, "signup-result");
    assert.equal(harness.calls.some(([call]) => call === "verifyOtp"), false);
  });
});

test("a server revocation error is safe when independent verification confirms local cleanup", async () => {
  const harness = createSignupUiHarness({
    result: { data: { user: { identities: [{ identity_id: "synthetic" }] }, session: { user: { id: "synthetic-user" } } } },
    signOutError: { message: "synthetic server revocation diagnostic" },
  });

  await harness.submit();

  assert.equal(harness.session(), null);
  assert.equal(harness.result().cleanupConfirmed, true);
  assert.equal(JSON.stringify(harness.view).includes("synthetic server revocation diagnostic"), false);
  assert.equal(await harness.enterVerification(), true);
  assert.equal(harness.view.step, "verify");
});

test("local-storage removal failure does not open the verification screen", async () => {
  const immediateSession = { user: { id: "synthetic-user" } };
  const harness = createSignupUiHarness({
    result: { data: { user: { identities: [{ identity_id: "synthetic" }] }, session: immediateSession } },
    signOutThrows: true,
    clearSessionOnSignOut: false,
  });

  await harness.submit();

  assert.equal(harness.session(), immediateSession);
  assert.equal(harness.result().cleanupConfirmed, false);
  assert.equal(harness.view.step, "signup-result");
  assert.equal(await harness.enterVerification(), false);
  assert.equal(harness.view.step, "signup-result");
  assert.equal(harness.calls.some(([name]) => name === "verifyOtp"), false);
});

test("successful cleanup allows a user to open verification and complete OTP sign-in", async () => {
  const harness = createSignupUiHarness({ result: newAccountNeedsVerification });
  await harness.submit();

  assert.equal(harness.result().cleanupConfirmed, true);
  assert.equal(await harness.enterVerification(), true);
  assert.equal(harness.view.step, "verify");

  const result = await harness.flow.verify({
    auth: harness.auth,
    email: " reviewer@example.com ",
    token: " 123456 ",
  });

  assert.equal(result.message, "Email confirmed. You can now continue to your workspace.");
  assert.deepEqual(harness.calls.find(([name]) => name === "verifyOtp"), ["verifyOtp", {
    email: "reviewer@example.com",
    token: "123456",
    type: "signup",
  }]);
  assert.equal(harness.view.page, "dashboard");
});

test("immediate signup sessions clear locally and cannot navigate around the neutral result", async () => {
  const immediateSession = { user: { id: "synthetic-user" } };
  const harness = createSignupUiHarness({
    result: { data: { user: { identities: [{ identity_id: "synthetic" }] }, session: immediateSession } },
  });

  await harness.submit();

  assert.deepEqual(harness.view, {
    page: "signup",
    step: "signup-result",
    message: NEUTRAL_SIGNUP_MESSAGE,
    email: "reviewer@example.com",
  });
  assert.equal(harness.session(), null);
  harness.emit("SIGNED_IN", immediateSession);
  assert.equal(harness.view.page, "signup");
  assert.equal(harness.pageHistory.includes("dashboard"), false);
});

function deferred() {
  let resolve;
  const promise = new Promise((complete) => { resolve = complete; });
  return { promise, resolve };
}

test("navigation during pending signup cannot route on SIGNED_IN before cleanup completes", async () => {
  const flow = createSignupFlow();
  const signupRequest = deferred();
  const signOutRequest = deferred();
  const listeners = [];
  const pageHistory = ["signup"];
  const view = { page: "signup", session: null };
  let session = null;
  const auth = {
    signUp: () => signupRequest.promise.then((result) => {
      if (result.data.session) {
        session = result.data.session;
        emit("SIGNED_IN", session);
      }
      return result;
    }),
    signOut: async () => {
      session = null;
      emit("SIGNED_OUT", null);
      await signOutRequest.promise;
      return { error: null };
    },
    getSession: async () => ({ data: { session } }),
  };
  function emit(event, nextSession) {
    for (const listener of listeners) listener(event, nextSession);
  }
  listeners.push((event, nextSession) => applySignupAuthStateEvent({
    event,
    nextSession,
    mounted: true,
    signupFlow: flow,
    setSession: (value) => { view.session = value; },
    setGuestMode: () => {},
    setAuthReady: () => {},
    setPage: (next) => {
      view.page = typeof next === "function" ? next(view.page) : next;
      pageHistory.push(view.page);
    },
  }));

  const operation = flow.submit({
    auth,
    email: "reviewer@example.com",
    name: "Synthetic Reviewer",
    password: "synthetic-password",
    redirectTo: "https://briefready.example.test",
  });
  assert.equal(flow.isSignupOperationPending(), true);
  assert.equal(flow.releaseAuthStateEvents(), false);
  assert.equal(await flow.prepareVerification(auth), false);

  // This is the visible route change while the signup request is still pending.
  view.page = "landing";
  pageHistory.push("landing");
  const signupSession = { user: { id: "synthetic-signup-user" } };
  emit("SIGNED_IN", signupSession);
  assert.equal(view.page, "landing");
  assert.equal(pageHistory.includes("dashboard"), false);

  signupRequest.resolve({ data: { user: { id: "synthetic-signup-user" }, session: signupSession } });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(flow.isSignupOperationPending(), true);
  emit("SIGNED_IN", signupSession);
  assert.equal(view.page, "landing");
  assert.equal(pageHistory.includes("dashboard"), false);

  signOutRequest.resolve();
  const result = await operation;
  assert.equal(flow.isSignupOperationPending(), false);
  assert.equal(result.cleanupConfirmed, true);
  assert.equal(pageHistory.includes("dashboard"), false);

  // After leaving signup, an explicit login can authenticate and navigate normally.
  view.page = "login";
  pageHistory.push("login");
  const loginSession = { user: { id: "synthetic-login-user" } };
  emit("SIGNED_IN", loginSession); // still guarded until the login request is accepted
  assert.equal(view.page, "login");
  assert.equal(flow.releaseAuthStateEvents(), true);
  view.session = loginSession;
  view.page = "dashboard"; // App sets this after signInWithPassword returns a session
  pageHistory.push("dashboard");
  assert.equal(view.page, "dashboard");
  assert.deepEqual(pageHistory.filter((page) => page === "dashboard"), ["dashboard"]);
});

test("navigation away after completed signup works without releasing the auth guard", async () => {
  const harness = createSignupUiHarness({ result: newAccountNeedsVerification });
  await harness.submit();

  harness.navigate("landing");
  harness.navigate("login");
  assert.deepEqual(harness.pageHistory.slice(-2), ["landing", "login"]);
  harness.emit("SIGNED_IN", { user: { id: "stale-signup-user" } });
  assert.equal(harness.view.page, "login");

  // The real login handler releases only after it receives a valid session.
  harness.flow.releaseAuthStateEvents();
  harness.emit("SIGNED_IN", { user: { id: "logged-in-synthetic-user" } });
  assert.equal(harness.view.page, "dashboard");
});

test("auth-state listener still routes password recovery after leaving signup", async () => {
  const harness = createSignupUiHarness({ result: newAccountNeedsVerification });
  await harness.submit();

  harness.emit("PASSWORD_RECOVERY", null);
  assert.equal(harness.view.page, "reset-password");
});
