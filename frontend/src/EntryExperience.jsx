import { useState } from "react";
import {
  ArrowRight, ArrowUpRight, Check, CircleHelp, ClipboardCheck, Eye, EyeOff,
  FileText, MessageCircle, Sparkles
} from "lucide-react";
import "./entry.css";

function EntryMark() {
  return <span className="entry-mark" aria-hidden="true">
    <svg viewBox="0 0 24 24" width="19" height="19" fill="none">
      <path d="M8 4.5a3.5 3.5 0 1 0 0 7h8a3.5 3.5 0 1 0-3.5-3.5v8a3.5 3.5 0 1 0 3.5-3.5H8a3.5 3.5 0 1 0 3.5 3.5v-8A3.5 3.5 0 1 0 8 11.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"/>
    </svg>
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
  return <div className="entry-preview-wrap" id="preview" aria-label="Illustration of the BriefReady workflow">
    <div className="entry-preview-glow" aria-hidden="true"/>
    <article className="entry-preview-card">
      <header className="entry-preview-header">
        <div className="entry-preview-brand"><EntryMark/><span>brief<span className="entry-brand-light">ready</span></span></div>
        <span className="entry-preview-tag"><i/> WORKFLOW PREVIEW</span>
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
      <footer className="entry-preview-footer"><span><FileText size={13}/> A brief that stays grounded in the conversation</span><ArrowUpRight size={14}/></footer>
    </article>
    <div className="entry-preview-facts" aria-label="Brief preview details">
      <div className="entry-float-note"><span><ClipboardCheck size={14}/></span><div><strong>Clear the Next Steps</strong><small>Ready to review</small></div></div>
      <div className="entry-float-note"><span><Check size={13}/></span><div><strong>Source Lead</strong><small>Client words stay connected</small></div></div>
    </div>
  </div>;
}

function LandingPage({ navigate, onGuest }) {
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
        <a href="#preview">The workspace</a>
      </nav>
      <div className="entry-nav-actions">
        <button className="entry-nav-login" type="button" onClick={onGuest}>Try without account</button>
        <button className="entry-nav-login" type="button" onClick={() => navigate("login")}>Log in</button>
        <EntryButton onClick={() => navigate("signup")} icon={ArrowRight}>Get started</EntryButton>
      </div>
    </header>

    <main>
      <section className="entry-hero">
        <div className="entry-hero-copy">
          <div className="entry-eyebrow"><span className="entry-live-dot"/> CLARITY BEFORE YOU CREATE</div>
          <h1>Turn client conversations into <em>clear direction.</em></h1>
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

      <section className="entry-cta">
        <div><span className="entry-kicker">MAKE ROOM FOR BETTER PROJECTS</span><h2>Start with a clearer brief.</h2></div>
        <EntryButton onClick={() => navigate("signup")} icon={ArrowRight}>Get started</EntryButton>
      </section>
    </main>
  </div>;
}

function PasswordField({ label, name, ...inputProps }) {
  const [visible, setVisible] = useState(false);
  const inputId = `entry-${name}`;
  const Icon = visible ? EyeOff : Eye;

  return <div className="entry-password-field">
    <label htmlFor={inputId}>{label}</label>
    <div className="entry-password-input">
      <input {...inputProps} id={inputId} name={name} type={visible ? "text" : "password"}/>
      <button type="button" aria-label={`${visible ? "Hide" : "Show"} ${label.toLowerCase()}`} aria-controls={inputId} onClick={() => setVisible(value => !value)}>
        <Icon size={16} aria-hidden="true"/>
      </button>
    </div>
  </div>;
}

const emailPattern = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;
const commonEmailTypos = new Set([
  "gmail.co", "gmail.con", "gmail.cm", "gmal.com", "gmial.com", "gmai.com", "gamil.com", "gnail.com", "gmaill.com",
  "yahoo.co", "yahoo.cm", "yaho.com", "hotmal.com", "hotmai.com", "outlook.co", "outlook.cm", "outlok.com"
]);
const recognizedEmailDomains = new Set([
  "gmail.com", "googlemail.com", "yahoo.com", "yahoo.co.in", "outlook.com", "hotmail.com", "live.com", "msn.com",
  "icloud.com", "me.com", "mac.com", "proton.me", "protonmail.com", "aol.com", "zoho.com", "mail.com", "gmx.com",
  "gmx.de", "yandex.com", "fastmail.com", "tuta.com", "tutanota.com", "hey.com"
]);

function isValidEmail(value) {
  if (!emailPattern.test(value) || value.includes("..")) return false;
  const [localPart, domain] = value.split("@");
  if (!localPart || localPart.startsWith(".") || localPart.endsWith(".")) return false;
  const normalizedDomain = domain.toLowerCase();
  return recognizedEmailDomains.has(normalizedDomain) && !commonEmailTypos.has(normalizedDomain);
}

function ResetPasswordPage({ navigate, onUpdatePassword }) {
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    setError("");
    if (password.length < 6) {
      setError("Your password must be at least 6 characters.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Your passwords don’t match yet.");
      return;
    }
    setBusy(true);
    try {
      await onUpdatePassword(password);
    } catch (failure) {
      setError(failure?.message || "We couldn’t update your password. Please request a new link.");
    } finally {
      setBusy(false);
    }
  };

  return <div className="entry-page entry-auth-page">
    <div className="entry-atmosphere" aria-hidden="true"><i/><i/><span/></div>
    <header className="entry-auth-nav"><EntryBrand onClick={() => navigate("landing")}/><button className="entry-back-home" type="button" onClick={() => navigate("landing")}><ArrowUpRight size={14}/> Back to home</button></header>
    <main className="entry-auth-layout">
      <section className="entry-auth-aside"><span className="entry-eyebrow"><span className="entry-live-dot"/> YOUR NEXT PROJECT STARTS HERE</span><h1>Set a new<br/><em>password.</em></h1><p>Choose a new password and get back to your workspace.</p></section>
      <section className="entry-auth-card" aria-labelledby="entry-reset-title"><div className="entry-auth-card-heading"><span className="entry-kicker">WELCOME BACK</span><h2 id="entry-reset-title">Reset your password</h2><p>Use at least six characters.</p></div><form className="entry-auth-form" onSubmit={submit}><PasswordField label="New password" name="new-password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Create a new password" required minLength={6}/><PasswordField label="Confirm password" name="confirm-new-password" autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} placeholder="Enter it once more" required minLength={6}/>{error && <p className="entry-auth-error" role="alert">{error}</p>}<EntryButton type="submit" disabled={busy} icon={ArrowRight}>{busy ? "Please wait…" : "Save new password"}</EntryButton></form></section>
    </main>
  </div>;
}

function AuthPage({ mode, navigate, onAuthenticate, onVerifySignup, onRequestPasswordReset, onGuest }) {
  const isSignup = mode === "signup";
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [verificationPending, setVerificationPending] = useState(false);
  const [verificationCode, setVerificationCode] = useState("");
  const [busy, setBusy] = useState(false);

  const requestReset = async () => {
    setError("");
    const normalizedEmail = email.trim();
    if (!isValidEmail(normalizedEmail)) {
      setError("Enter the email address used for your workspace.");
      return;
    }
    setBusy(true);
    try {
      await onRequestPasswordReset(normalizedEmail);
      setNotice("If an account uses this email, we’ll send a password reset link.");
    } catch (failure) {
      setError(failure?.message || "We couldn’t send a reset link. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const submit = async (event) => {
    event.preventDefault();
    setError("");
    if (isSignup && password !== confirmPassword) {
      setError("Your passwords don’t match yet.");
      return;
    }
    const normalizedEmail = email.trim();
    if (!isValidEmail(normalizedEmail)) {
      setError("Use a Gmail, Yahoo, Outlook, or other supported email address.");
      return;
    }
    setBusy(true);
    setNotice("");
    try {
      const result = await onAuthenticate({ email: normalizedEmail, password, name: name.trim(), isSignup });
      if (result?.alreadyRegistered) {
        setError("This email is already registered or awaiting verification. Try Log in.");
        return;
      }
      if (result?.requiresVerification) {
        setEmail(normalizedEmail);
        setVerificationPending(true);
        setNotice("Check your email for a verification code, then enter it here.");
      } else {
        setNotice(result?.notice || "");
      }
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  };

  const verifyCode = async (event) => {
    event.preventDefault();
    setError("");
    const token = verificationCode.trim();
    if (!/^\d{6,8}$/.test(token)) {
      setError("Enter the 6–8 digit code from your email.");
      return;
    }
    setBusy(true);
    try {
      await onVerifySignup({ email: email.trim(), token });
    } catch (failure) {
      const message = failure?.message || "";
      setError(/invalid|expired|token|otp/i.test(message)
        ? "Invalid or expired verification code. Check your email and try again."
        : message || "We couldn’t verify that code. Please try again.");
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
        <span className="entry-eyebrow"><span className="entry-live-dot"/> YOUR NEXT PROJECT STARTS HERE</span>
        <h1>{isSignup ? <>Make space for<br/><em>clearer work.</em></> : <>Good to have<br/><em>you back.</em></>}</h1>
        <p>{isSignup ? "Bring your client conversations, decisions and next steps into one calm workspace." : "Pick up where your conversations become clear, considered project briefs."}</p>
        <div className="entry-auth-aside-note"><span><Check size={14}/></span><div><strong>Thoughtful by design</strong><small>Original client language stays part of the process.</small></div></div>
      </section>
      <section className="entry-auth-card" aria-labelledby="entry-auth-title">
        <div className="entry-auth-card-heading">
          <span className="entry-kicker">{isSignup ? "START YOUR WORKSPACE" : "WELCOME BACK"}</span>
          <h2 id="entry-auth-title">{isSignup ? "Create your account" : "Log in to BriefReady"}</h2>
          <p>{isSignup ? "A clearer brief is a good place to begin." : "Your project workspace is ready when you are."}</p>
        </div>
        {verificationPending ? <form className="entry-auth-form" onSubmit={verifyCode}>
          <p className="entry-auth-code-copy">We sent a verification code to <strong>{email}</strong>. You can open the email on your phone and enter the code here.</p>
          <label>Verification code<input type="text" inputMode="numeric" autoComplete="one-time-code" value={verificationCode} onChange={(event) => setVerificationCode(event.target.value.replace(/\D/g, "").slice(0, 8))} placeholder="Enter verification code" maxLength={8} required/></label>
          {error && <p className="entry-auth-error" role="alert">{error}</p>}
          <p className="entry-auth-help">You can also use the confirmation link in the email if you prefer.</p>
          <EntryButton type="submit" disabled={busy} icon={ArrowRight}>{busy ? "Please wait…" : "Verify email"}</EntryButton>
        </form> : <form className="entry-auth-form" onSubmit={submit}>
          {isSignup && <label>Full name<input type="text" name="name" autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} placeholder="Your name" required/></label>}
          <label>Email address<input type="email" name="email" autoComplete="email" value={email} onChange={(event) => { setEmail(event.target.value); setNotice(""); }} placeholder="Please enter a valid email" required/></label>
          <PasswordField key={mode} label="Password" name="password" autoComplete={isSignup ? "new-password" : "current-password"} value={password} onChange={(event) => setPassword(event.target.value)} placeholder={isSignup ? "Create a password" : "Enter your password"} required minLength={6}/>
          {!isSignup && <button className="entry-forgot-link" type="button" onClick={requestReset} disabled={busy}>Forgot password?</button>}
          {isSignup && <PasswordField label="Confirm password" name="confirm-password" autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} placeholder="Enter it once more" required minLength={6}/>}
          {error && <p className="entry-auth-error" role="alert">{error}</p>}
          {notice && <p role="status">{notice}</p>}
          <EntryButton type="submit" disabled={busy} icon={ArrowRight}>{busy ? "Please wait…" : isSignup ? "Create account" : "Log in"}</EntryButton>
        </form>
        }
        <div className="entry-auth-switch">{isSignup ? "Already have a workspace?" : "New to BriefReady?"}<button type="button" onClick={() => navigate(isSignup ? "login" : "signup")}>{isSignup ? "Log in" : "Create an account"}</button></div>
        <button className="entry-guest-link" type="button" onClick={onGuest}>Continue without an account</button>
      </section>
    </main>
  </div>;
}

export default function EntryExperience({ page, navigate, onAuthenticate, onVerifySignup, onRequestPasswordReset, onUpdatePassword, onGuest }) {
  if (page === "landing") return <LandingPage navigate={navigate} onGuest={onGuest}/>;
  if (page === "reset-password") return <ResetPasswordPage navigate={navigate} onUpdatePassword={onUpdatePassword}/>;
  return <AuthPage mode={page} navigate={navigate} onAuthenticate={onAuthenticate} onVerifySignup={onVerifySignup} onRequestPasswordReset={onRequestPasswordReset} onGuest={onGuest}/>;
}
