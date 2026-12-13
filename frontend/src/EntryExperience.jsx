import { useState } from "react";
import {
  ArrowRight, ArrowUpRight, Check, CircleHelp, ClipboardCheck,
  Eye, EyeOff, MessageCircle, Sparkles
} from "lucide-react";
import { NEUTRAL_SIGNUP_MESSAGE, signupResultView } from "./signupResponse.js";
import "./entry.css";

function EntryMark() {
  return <span className="entry-mark" aria-hidden="true">
    <img src="/briefready-logo.jpg" alt="" />
  </span>;
}

function EntryBrand({ onClick }) {
  return <button className="entry-brand" type="button" onClick={onClick} aria-label="BriefReady home">
    <EntryMark/><span>brief<span className="entry-brand-light">ready</span></span>
  </button>;
}

function EntryButton({ children, variant = "primary", onClick, icon: Icon, type = "button", disabled = false }) {
  return <button className={`entry-button entry-button-${variant}`} type={type} onClick={onClick} disabled={disabled}>
    <span>{children}</span>{Icon && <Icon size={15} aria-hidden="true"/>}
  </button>;
}

function WorkflowPreview() {
  return <div className="entry-preview-wrap" aria-label="Illustration of the BriefReady workflow">
    <div className="entry-preview-glow" aria-hidden="true"/>
    <article className="entry-preview-card">
      <header className="entry-preview-header">
        <div className="entry-preview-brand"><EntryMark/><span>brief<span className="entry-brand-light">ready</span></span></div>
      </header>
      <div className="entry-preview-intro">
        <span className="entry-kicker">FROM CONVERSATION TO CLARITY</span>
        <strong>Keep the important details in view.</strong>
      </div>
      <div className="entry-preview-source">
        <div className="entry-preview-source-icon"><MessageCircle size={15}/></div>
        <div><span>CLIENT MESSAGE</span><p>“We need a clear scope, an agreed timeline, and a way to review progress.”</p></div>
      </div>
      <div className="entry-preview-connector" aria-hidden="true"><span/></div>
      <div className="entry-preview-findings">
        <span className="entry-kicker">REQUIREMENTS AT A GLANCE</span>
        <div className="entry-finding entry-finding-confirmed"><span><Check size={12}/></span><div><strong>Confirmed</strong><small>Keep the original wording close</small></div><i/></div>
        <div className="entry-finding entry-finding-unclear"><span><CircleHelp size={12}/></span><div><strong>Unclear</strong><small>Prepare the next useful question</small></div><i/></div>
        <div className="entry-finding entry-finding-missing"><span><Sparkles size={12}/></span><div><strong>Missing</strong><small>Bring open decisions forward</small></div><i/></div>
      </div>
    </article>
  </div>;
}

function LandingPage({ navigate }) {
  const workflow = [
    { icon: MessageCircle, number: "01", title: "Paste", copy: "Bring the client’s message into one clear workspace." },
    { icon: Sparkles, number: "02", title: "Analyse", copy: "See what’s confirmed, what needs a question and what’s missing." },
    { icon: ClipboardCheck, number: "03", title: "Generate", copy: "Shape the conversation into an editable brief and checklist." },
  ];

  return <div className="entry-page entry-landing">
    <div className="entry-atmosphere" aria-hidden="true"><i/><i/><span/></div>
    <header className="entry-nav">
      <EntryBrand onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}/>
      <nav className="entry-nav-links" aria-label="Main navigation">
        <a href="#workflow">How it works</a>
      </nav>
    </header>

    <main>
      <section className="entry-hero">
        <div className="entry-hero-copy">
          <h1>Turn client conversations into <em>clear directions.</em></h1>
          <p className="entry-hero-description">BriefReady helps you organise requirements, surface open questions and shape a project brief that stays true to what your client said.</p>
          <div className="entry-hero-actions">
            <EntryButton onClick={() => navigate("signup")} icon={ArrowRight}>Create your workspace</EntryButton>
            <EntryButton variant="quiet" onClick={() => navigate("login")}>Log in</EntryButton>
          </div>
          <div className="entry-hero-caption"><span className="entry-caption-line"/>A calmer start to every project.</div>
        </div>
        <WorkflowPreview/>
      </section>

      <section className="entry-workflow" id="workflow">
        <div className="entry-section-heading">
          <span className="entry-kicker">A SIMPLE WAY FORWARD</span>
          <h2>From first message to <em>shared understanding.</em></h2>
          <p>Keep the source, the decisions and what happens next in one thoughtful workflow.</p>
        </div>
        <div className="entry-steps">
          {workflow.map(({ icon: Icon, number, title, copy }) => <article className="entry-step" key={number}>
            <div className="entry-step-top"><span>{number}</span><Icon size={17} aria-hidden="true"/></div>
            <h3>{title}</h3><p>{copy}</p>
          </article>)}
        </div>
      </section>

    </main>
  </div>;
}

function AuthPage({ mode, navigate, onAuthenticate, onVerifySignup, onPrepareSignupVerification, onRequestPasswordReset, onUpdatePassword, authNotice, supabaseConfigured }) {
  const isSignup = mode === "signup";
  const isForgot = mode === "forgot";
  const isReset = mode === "reset-password";
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [verificationCode, setVerificationCode] = useState("");
  const [verificationEmail, setVerificationEmail] = useState("");
  const [step, setStep] = useState(isReset ? "reset" : mode === "verify" ? "verify" : "form");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState(authNotice || "");
  const [busy, setBusy] = useState(false);
  const verificationStep = step === "verify";
  const signupResultStep = step === "signup-result";

  const beginSignupVerification = async () => {
    setBusy(true);
    try {
      if (await onPrepareSignupVerification()) setStep("verify");
    } catch {
      // Keep the neutral result screen if the local session cannot be confirmed cleared.
    } finally {
      setBusy(false);
    }
  };

  const submit = async (event) => {
    event.preventDefault();
    setError("");
    setMessage("");
    if (verificationStep) {
      if (!/^\d{6,8}$/.test(verificationCode.trim())) {
        setError("Enter the 6–8 digit verification code from your email.");
        return;
      }
      setBusy(true);
      try {
        const result = await onVerifySignup({ email: verificationEmail || email, token: verificationCode });
        if (result?.error) setError(result.error);
        if (result?.message) setMessage(result.message);
        if (!result?.error) setStep("form");
      } catch (verificationError) {
        setError(verificationError.message || "That verification code could not be accepted.");
      } finally {
        setBusy(false);
      }
      return;
    }
    if (isForgot) {
      if (!email.trim()) { setError("Enter your account email first."); return; }
      setBusy(true);
      try {
        const result = await onRequestPasswordReset(email);
        if (result?.error) setError(result.error);
        if (result?.message) setMessage(result.message);
      } catch (resetError) {
        setError(resetError.message || "The reset email could not be sent.");
      } finally {
        setBusy(false);
      }
      return;
    }
    if (isReset && password !== confirmPassword) {
      setError("Your passwords don’t match yet.");
      return;
    }
    setBusy(true);
    try {
      const result = isReset
        ? await onUpdatePassword(password)
        : await onAuthenticate({ mode, name, email, password });
      if (result?.error) setError(result.error);
      if (result?.message) setMessage(result.message);
      const signupView = signupResultView(result, email);
      if (signupView) {
        setVerificationEmail(signupView.email);
        setStep(signupView.step);
        setMessage(signupView.message);
      }
    } catch (authError) {
      if (isSignup) {
        setVerificationEmail(email);
        setStep("signup-result");
        setMessage(NEUTRAL_SIGNUP_MESSAGE);
      } else {
        setError(authError.message || "Authentication failed. Please try again.");
      }
    } finally {
      setBusy(false);
    }
  };

  return <div className="entry-page entry-auth-page">
    <div className="entry-atmosphere" aria-hidden="true"><i/><i/><span/></div>
    <header className="entry-auth-nav">
      <EntryBrand onClick={() => navigate("landing")}/>
      <button className="entry-back-home" type="button" onClick={() => navigate("landing")}><ArrowUpRight size={14}/> Back to home</button>
    </header>
    <main className="entry-auth-layout">
      <section className="entry-auth-aside">
        <h1>{isSignup ? <>Make space for<br/><em>clearer work.</em></> : <>Good to have<br/><em>you back.</em></>}</h1>
        <p>{isSignup ? "Bring your client conversations, decisions and next steps into one calm workspace." : "Pick up where your conversations become clear, considered project briefs."}</p>
      </section>
      <section className="entry-auth-card" aria-labelledby="entry-auth-title">
        <div className={`entry-auth-card-heading${isSignup ? " is-signup" : ""}`}>
          {!isSignup && <span className="entry-kicker">WELCOME BACK</span>}
          <h2 id="entry-auth-title">{verificationStep ? "Verify your email" : signupResultStep ? "Check your next step" : isForgot ? "Reset your password" : isReset ? "Choose a new password" : isSignup ? "Create your account" : "Log in to BriefReady"}</h2>
          <p>{verificationStep ? `If signup can proceed, a verification code may have been sent to ${verificationEmail || email}.` : isForgot ? "We’ll send a secure reset link if the account exists." : isReset ? "Choose a password you have not used before." : isSignup ? "A clearer brief is a good place to begin." : "Your project workspace is ready when you are."}</p>
        </div>
        <form className="entry-auth-form" onSubmit={submit}>
          {verificationStep && <label>Email address<input type="email" value={verificationEmail || email} onChange={(event) => setVerificationEmail(event.target.value)} placeholder="Enter your email" required/></label>}
          {verificationStep && <label>Verification code<input inputMode="numeric" pattern="[0-9]{6,8}" maxLength={8} value={verificationCode} onChange={(event) => setVerificationCode(event.target.value.replace(/\D/g, "").slice(0, 8))} placeholder="Enter your 6–8 digit code" required/></label>}
          {!verificationStep && !signupResultStep && isSignup && <label>Full name<input type="text" name="name" autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} placeholder="Your name" required/></label>}
          {!verificationStep && !signupResultStep && <label>Email address<input type="email" name="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="Please enter a valid email" required/></label>}
          {!verificationStep && !signupResultStep && !isForgot && <label>Password<span className="password-input-wrap"><input type={showPassword ? "text" : "password"} name="password" autoComplete={isSignup || isReset ? "new-password" : "current-password"} value={password} onChange={(event) => setPassword(event.target.value)} placeholder={isSignup || isReset ? "Create a password" : "Enter your password"} required minLength={6}/><button type="button" className="password-toggle" onClick={() => setShowPassword((visible) => !visible)} aria-label={showPassword ? "Hide password" : "Show password"}>{showPassword ? <EyeOff size={16}/> : <Eye size={16}/>}</button></span></label>}
          {!verificationStep && !signupResultStep && (isSignup || isReset) && <label>Confirm password<span className="password-input-wrap"><input type={showConfirmPassword ? "text" : "password"} name="confirm-password" autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} placeholder="Enter it once more" required minLength={6}/><button type="button" className="password-toggle" onClick={() => setShowConfirmPassword((visible) => !visible)} aria-label={showConfirmPassword ? "Hide password confirmation" : "Show password confirmation"}>{showConfirmPassword ? <EyeOff size={16}/> : <Eye size={16}/>}</button></span></label>}
          {error && <p className="entry-auth-error" role="alert">{error}</p>}
          {message && <p className="entry-auth-message" role="status">{message}</p>}
          {!signupResultStep && <EntryButton type="submit" onClick={undefined} disabled={busy || !supabaseConfigured} icon={ArrowRight}>{busy ? "Please wait…" : verificationStep ? "Verify email" : isForgot ? "Send reset link" : isReset ? "Update password" : isSignup ? "Create account" : "Continue"}</EntryButton>}
        </form>
        {signupResultStep && <EntryButton type="button" onClick={beginSignupVerification} disabled={busy || !supabaseConfigured} icon={ArrowRight}>{busy ? "Please wait…" : "Enter verification code"}</EntryButton>}
        {!verificationStep && !isForgot && !isReset && !isSignup && <button type="button" className="forgot-password-link" onClick={() => navigate("forgot")}>Forgot password?</button>}
        {verificationStep && <button type="button" className="forgot-password-link" onClick={() => { setStep("form"); setError(""); }}>Back to sign up</button>}
        {verificationStep && <div className="entry-auth-switch">Already have an account?<button type="button" onClick={() => navigate("login")}>Log in</button></div>}
        {!verificationStep && !isReset && <div className="entry-auth-switch">{isForgot ? "Remembered your password?" : isSignup ? "Already have a workspace?" : "New to BriefReady?"}<button type="button" onClick={() => navigate(isForgot ? "login" : isSignup ? "login" : "signup")}>{isForgot || isSignup ? "Log in" : "Create an account"}</button></div>}
      </section>
    </main>
  </div>;
}

export default function EntryExperience({ page, navigate, onAuthenticate, onVerifySignup, onPrepareSignupVerification, onRequestPasswordReset, onUpdatePassword, authNotice = "", supabaseConfigured = false }) {
  if (page === "landing") return <LandingPage navigate={navigate}/>;
  return <AuthPage mode={page} navigate={navigate} onAuthenticate={onAuthenticate} onVerifySignup={onVerifySignup} onPrepareSignupVerification={onPrepareSignupVerification} onRequestPasswordReset={onRequestPasswordReset} onUpdatePassword={onUpdatePassword} authNotice={authNotice} supabaseConfigured={supabaseConfigured}/>;
}
