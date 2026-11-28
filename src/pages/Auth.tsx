/**
 * Auth.tsx - single page that hosts four auth flows behind a tabbed UI:
 *   • login   - sign in with email OR username + password
 *   • signup  - create account (with honeypot anti-bot field)
 *   • forgot  - request a password reset email
 *   • resend  - re-request the signup confirmation email
 *
 * Security hardening already applied here:
 *   • Honeypot field on signup silently rejects bots
 *   • Login errors are always the same generic "Invalid credentials" so
 *     attackers can't enumerate which emails/usernames exist
 *   • Password schema enforces ≥8 chars, ≥1 uppercase, ≥1 number
 *   • Username schema only allows [a-zA-Z0-9_] which prevents HTML/SQL
 *     injection at the validation layer
 *   • All redirects after successful auth use hardcoded relative paths
 *     (no open-redirect vector via query params)
 */
import { LegalLinks } from "@/components/legal/LegalLinks";
import { useState, FormEvent } from "react";
import { Helmet } from "react-helmet-async";
import { Link, useNavigate } from "react-router-dom";
import { LogIn, UserPlus, KeyRound, Loader2, ArrowLeft, MailCheck } from "lucide-react";
import { PasswordChecklist } from "@/components/PasswordChecklist";
import { friendlyPasswordError } from "@/lib/passwordRules";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

/**
 * Builds the URL Supabase should redirect users to after they click an
 * email confirmation / password-reset link.
 *
 * When developing on localhost the redirect would land on a URL the
 * Supabase project doesn't allow, so we hard-fall-back to the preview URL.
 * In every other environment we use the current origin.
 */
const CANONICAL_AUTH_REDIRECT_URL = "https://www.stormcircle.net/";

const getAuthRedirectUrl = () => {
  if (typeof window === "undefined") return CANONICAL_AUTH_REDIRECT_URL;

  const { origin, hostname } = window.location;

  if (hostname === "www.stormcircle.net" || hostname === "stormcircle.net") {
    return `${origin}/`;
  }

  return CANONICAL_AUTH_REDIRECT_URL;
};

/** Which form is currently being shown. */
type View = "login" | "signup" | "forgot" | "resend";

// --- Validation schemas (zod) -------------------------------------------------
// All user input runs through these BEFORE we touch Supabase. They double as
// the source of truth for our error messages.
const emailSchema = z.string().trim().email({ message: "Invalid email address" }).max(255);
const usernameSchema = z
  .string()
  .trim()
  .min(3, { message: "Username must be at least 3 characters" })
  .max(32, { message: "Username must be 32 characters or less" })
  // Restricting the alphabet here means usernames can never contain HTML
  // tags, quotes, semicolons, etc. - a free input-sanitization layer.
  .regex(/^[a-zA-Z0-9_]+$/, { message: "Username may only contain letters, numbers, and underscores" });
const passwordSchema = z
  .string()
  .min(8, { message: "Password must be at least 8 characters" })
  .max(128, { message: "Password must be 128 characters or less" })
  .regex(/[A-Z]/, { message: "Password must contain at least 1 uppercase letter" })
  .regex(/[0-9]/, { message: "Password must contain at least 1 number" });

// Same string for every login failure so we don't leak which field was wrong.
const GENERIC_AUTH_ERROR = "Invalid credentials";
const SERVICE_DOWN_ERROR = "Sign-in service is not responding. Please try again in a minute.";
const RATE_LIMIT_ERROR = "Too many attempts. Please wait a few minutes and try again.";

const Auth = () => {
  const navigate = useNavigate();
  const [view, setView] = useState<View>("login");

  // Login state
  const [loginIdentifier, setLoginIdentifier] = useState("");
  const [loginPassword, setLoginPassword] = useState("");

  // Signup state
  const [suUsername, setSuUsername] = useState("");
  const [suEmail, setSuEmail] = useState("");
  const [suPassword, setSuPassword] = useState("");
  const [suConfirm, setSuConfirm] = useState("");
  // Honeypot - real users never fill this; bots typically auto-fill all fields
  const [suHoneypot, setSuHoneypot] = useState("");

  // Forgot state
  const [forgotEmail, setForgotEmail] = useState("");

  // Resend confirmation
  const [resendEmail, setResendEmail] = useState("");

  const [submitting, setSubmitting] = useState(false);


  /**
   * Login flow:
   *   1. Treat input as a username if it has no "@", otherwise as an email
   *   2. If username, look up the matching email in `profiles`
   *   3. Call signInWithPassword with that email
   *
   * Every failure path returns the SAME generic error message - never tell
   * the attacker whether the username/email exists vs the password is wrong.
   */
  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const identifier = loginIdentifier.trim();
      if (!identifier.includes("@")) {
        // Username sign-in: resolved server-side so emails never reach the browser.
        const parsed = usernameSchema.safeParse(identifier);
        if (!parsed.success) {
          toast.error(GENERIC_AUTH_ERROR);
          return;
        }
        const { data, error } = await supabase.functions.invoke("username-login", {
          body: { username: parsed.data, password: loginPassword },
        });
        const status = (error as { context?: Response } | null)?.context?.status ?? 0;
        if (error || !data?.access_token) {
          if (status === 401) toast.error(GENERIC_AUTH_ERROR);
          else if (status === 429) toast.error(RATE_LIMIT_ERROR);
          else toast.error(SERVICE_DOWN_ERROR);
          return;
        }
        const { error: sessionErr } = await supabase.auth.setSession({
          access_token: data.access_token,
          refresh_token: data.refresh_token,
        });
        if (sessionErr) {
          toast.error(SERVICE_DOWN_ERROR);
          return;
        }
      } else {
        const parsed = emailSchema.safeParse(identifier);
        if (!parsed.success) {
          toast.error(GENERIC_AUTH_ERROR);
          return;
        }
        const { error } = await supabase.auth.signInWithPassword({
          email: parsed.data,
          password: loginPassword,
        });
        if (error) {
          const status = (error as { status?: number }).status ?? 0;
          // Outages are reported honestly; credential failures stay generic.
          if (status === 0 || status >= 500) toast.error(SERVICE_DOWN_ERROR);
          else if (status === 429) toast.error(RATE_LIMIT_ERROR);
          else toast.error(GENERIC_AUTH_ERROR);
          return;
        }
      }
      toast.success("Signed in");
      navigate("/");
    } catch {
      toast.error(SERVICE_DOWN_ERROR);
    } finally {
      setSubmitting(false);
    }
  };

  /**
   * Signup flow:
   *   1. Honeypot check - bots fill every input including the hidden one
   *   2. Confirm password matches
   *   3. Validate username/email/password against the schemas above
   *   4. Hand off to Supabase signUp() - the database trigger
   *      `handle_new_user` will auto-create the matching profiles row
   *
   * The username is sent in `options.data` so the trigger can pick it up
   * from `raw_user_meta_data->>'username'`.
   */
  const handleSignUp = async (e: FormEvent) => {
    e.preventDefault();
    // Honeypot check - silently reject bots without telling them why
    if (suHoneypot.trim() !== "") {
      toast.success("Check your email to confirm your account");
      return;
    }
    if (suPassword !== suConfirm) {
      toast.error("Passwords do not match");
      return;
    }
    const username = usernameSchema.safeParse(suUsername);
    if (!username.success) {
      toast.error(username.error.errors[0].message);
      return;
    }
    const email = emailSchema.safeParse(suEmail);
    if (!email.success) {
      toast.error(email.error.errors[0].message);
      return;
    }
    const password = passwordSchema.safeParse(suPassword);
    if (!password.success) {
      toast.error(`Password isn't secure enough: ${password.error.errors[0].message.replace(/^Password /, "it ")}.`);
      return;
    }

    setSubmitting(true);
    try {
      // Pre-check username availability so a collision surfaces as a friendly
      // message rather than a 500 from the profiles trigger's unique-key clash.
      const { data: existing, error: lookupError } = await supabase
        .from("profiles")
        .select("id")
        .eq("username", username.data)
        .maybeSingle();
      if (lookupError) {
        toast.error("Could not verify username availability. Please try again.");
        return;
      }
      if (existing) {
        toast.error("That username is already taken");
        return;
      }

      const { data, error } = await supabase.auth.signUp({
        email: email.data,
        password: password.data,
        options: {
          emailRedirectTo: getAuthRedirectUrl(),
          data: { username: username.data },
        },
      });
      if (error) {
        // Race: another signup grabbed the username between the pre-check
        // and the auth insert - the trigger raises 23505 and Supabase Auth
        // returns a 500 "unexpected_failure". Translate to a friendly msg.
        const raw = error.message ?? "";
        if (
          /profiles_username_key|duplicate key|unexpected_failure|Database error saving new user/i.test(
            raw,
          )
        ) {
          toast.error("That username is already taken");
          return;
        }
        // Supabase returns explicit errors like "User already registered"
        // when anti-enumeration is OFF. Surface a clear message.
        const msg = /already|registered|exists/i.test(raw)
          ? "An account with this email already exists"
          : friendlyPasswordError(error) ?? raw;
        toast.error(msg);
        return;
      }
      // With anti-enumeration ON (default), duplicate signups return success
      // but `identities` is an empty array. Detect and report it.
      if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
        toast.error("An account with this email already exists");
        return;
      }
      toast.success("Check your email to confirm your account");
    } finally {
      setSubmitting(false);
    }
  };


  /** Sends a "reset your password" email via Supabase. */
  const handleForgot = async (e: FormEvent) => {
    e.preventDefault();
    const email = emailSchema.safeParse(forgotEmail);
    if (!email.success) {
      toast.error(email.error.errors[0].message);
      return;
    }
    setSubmitting(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email.data, {
        redirectTo: `${getAuthRedirectUrl().replace(/\/$/, "")}/reset-password`,
      });
      if (error) {
        toast.error(error.message);
        return;
      }
      toast.success("Password reset email sent");
    } finally {
      setSubmitting(false);
    }
  };

  /**
   * Re-sends the signup confirmation email. Supabase silently no-ops if
   * the address is already confirmed, so a successful response here does
   * NOT guarantee an email actually went out.
   */
  const handleResend = async (e: FormEvent) => {
    e.preventDefault();
    const email = emailSchema.safeParse(resendEmail);
    if (!email.success) {
      toast.error(email.error.errors[0].message);
      return;
    }
    setSubmitting(true);
    try {
      const { error } = await supabase.auth.resend({
        type: "signup",
        email: email.data,
        options: { emailRedirectTo: getAuthRedirectUrl() },
      });
      if (error) {
        toast.error(error.message);
        return;
      }
      toast.success("Confirmation email re-sent. Check your inbox.");
    } finally {
      setSubmitting(false);
    }
  };

  const titles: Record<View, { label: string; icon: typeof LogIn }> = {
    login: { label: "Authenticate", icon: LogIn },
    signup: { label: "New Operator", icon: UserPlus },
    forgot: { label: "Recover Access", icon: KeyRound },
    resend: { label: "Resend Confirmation", icon: MailCheck },
  };
  const Icon = titles[view].icon;

  const inputClass =
    "w-full bg-cockpit/60 border border-border focus:border-primary/60 focus:outline-none rounded-sm px-3 py-2 text-sm font-mono text-card-foreground placeholder:text-muted-foreground transition-colors";
  const labelClass = "text-[10px] font-mono uppercase tracking-wider text-muted-foreground";

  return (
    <>
      <Helmet>
        <title>Sign In - StormCircle</title>
        <meta name="robots" content="noindex" />
        <meta
          name="description"
          content="Sign in to StormCircle to join real-time storm reporting, connect with meteorologists, and set your home city."
        />
        <link rel="canonical" href="https://stormcircle.net/auth" />
        <meta property="og:title" content="Sign In - StormCircle" />
        <meta
          property="og:description"
          content="Sign in to StormCircle to join real-time storm reporting, connect with meteorologists, and set your home city."
        />
        <meta property="og:url" content="https://stormcircle.net/auth" />
      </Helmet>
      <main className="min-h-screen w-full bg-background flex items-center justify-center p-6">
        <div className="w-full max-w-md">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider text-muted-foreground hover:text-card-foreground transition-colors mb-4"
          >
            <ArrowLeft className="size-3" />
            Back to Deck
          </Link>

          <div className="glass-panel rounded-sm overflow-hidden">
            {/* Header bar */}
            <div className="border-b border-border bg-cockpit/80 px-5 py-3 flex items-center gap-2">
              <Icon className="size-4 text-primary" />
              <h1 className="text-xs font-mono font-bold uppercase tracking-[0.2em] text-card-foreground">
                {titles[view].label}
              </h1>
              <span className="ml-auto text-[9px] font-mono text-muted-foreground">
                StormCircle - Creating Aware Communities
              </span>
            </div>

            {/* Tabs */}
            <div className="grid grid-cols-4 border-b border-border">
              {(["login", "signup", "forgot", "resend"] as View[]).map((v) => {
                const active = view === v;
                const labels: Record<View, string> = {
                  login: "Login",
                  signup: "Sign Up",
                  forgot: "Recover",
                  resend: "Resend",
                };
                return (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setView(v)}
                    className={`text-[10px] font-mono uppercase tracking-wider py-2.5 transition-colors ${
                      active
                        ? "bg-primary/10 text-primary border-b-2 border-primary"
                        : "text-muted-foreground hover:text-card-foreground border-b-2 border-transparent"
                    }`}
                  >
                    {labels[v]}
                  </button>
                );
              })}
            </div>

            <div className="p-5">
              <p className="text-[10px] font-mono text-muted-foreground text-center mb-4">
                Authentication emails may take up to 5 minutes to arrive
              </p>
              {view === "login" && (
                <form onSubmit={handleLogin} className="space-y-4">
                  <div className="space-y-1.5">
                    <label className={labelClass} htmlFor="login-id">
                      Email or Username
                    </label>
                    <input
                      id="login-id"
                      autoComplete="username"
                      value={loginIdentifier}
                      onChange={(e) => setLoginIdentifier(e.target.value)}
                      className={inputClass}
                      placeholder="operator@strato.ops"
                      required
                      maxLength={255}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className={labelClass} htmlFor="login-pw">
                      Password
                    </label>
                    <input
                      id="login-pw"
                      type="password"
                      autoComplete="current-password"
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      className={inputClass}
                      placeholder="••••••••"
                      required
                      maxLength={128}
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full flex items-center justify-center gap-2 bg-primary text-primary-foreground font-mono text-[11px] font-bold uppercase tracking-wider py-2.5 rounded-sm hover:brightness-110 transition-all neon-glow-amber disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    {submitting ? <Loader2 className="size-3.5 animate-spin" /> : <LogIn className="size-3.5" />}
                    Login
                  </button>
                  <div className="flex items-center justify-between pt-1 text-[10px] font-mono">
                    <button
                      type="button"
                      onClick={() => setView("signup")}
                      className="text-muted-foreground hover:text-primary transition-colors"
                    >
                      Create account →
                    </button>
                    <button
                      type="button"
                      onClick={() => setView("forgot")}
                      className="text-muted-foreground hover:text-primary transition-colors"
                    >
                      Forgot password?
                    </button>
                  </div>
                </form>
              )}

              {view === "signup" && (
                <form onSubmit={handleSignUp} className="space-y-4">
                  {/* Honeypot - hidden from real users; bots will auto-fill it */}
                  <div
                    aria-hidden="true"
                    style={{ position: "absolute", left: "-9999px", width: 1, height: 1, overflow: "hidden" }}
                  >
                    <label htmlFor="su-website">Website</label>
                    <input
                      id="su-website"
                      type="text"
                      name="website"
                      tabIndex={-1}
                      autoComplete="off"
                      value={suHoneypot}
                      onChange={(e) => setSuHoneypot(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className={labelClass} htmlFor="su-username">
                      Username
                    </label>
                    <input
                      id="su-username"
                      value={suUsername}
                      onChange={(e) => setSuUsername(e.target.value)}
                      className={inputClass}
                      placeholder="callsign"
                      required
                      maxLength={32}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className={labelClass} htmlFor="su-email">
                      Email
                    </label>
                    <input
                      id="su-email"
                      type="email"
                      autoComplete="email"
                      value={suEmail}
                      onChange={(e) => setSuEmail(e.target.value)}
                      className={inputClass}
                      placeholder="operator@strato.ops"
                      required
                      maxLength={255}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className={labelClass} htmlFor="su-pw">
                      Password
                    </label>
                    <input
                      id="su-pw"
                      type="password"
                      autoComplete="new-password"
                      value={suPassword}
                      onChange={(e) => setSuPassword(e.target.value)}
                      className={inputClass}
                      placeholder="8+ chars, 1 uppercase, 1 number"
                      required
                      maxLength={128}
                    />
                    <PasswordChecklist password={suPassword} />
                  </div>
                  <div className="space-y-1.5">
                    <label className={labelClass} htmlFor="su-confirm">
                      Confirm Password
                    </label>
                    <input
                      id="su-confirm"
                      type="password"
                      autoComplete="new-password"
                      value={suConfirm}
                      onChange={(e) => setSuConfirm(e.target.value)}
                      className={inputClass}
                      placeholder="repeat password"
                      required
                      maxLength={128}
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full flex items-center justify-center gap-2 bg-primary text-primary-foreground font-mono text-[11px] font-bold uppercase tracking-wider py-2.5 rounded-sm hover:brightness-110 transition-all neon-glow-amber disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    {submitting ? <Loader2 className="size-3.5 animate-spin" /> : <UserPlus className="size-3.5" />}
                    Create Account
                  </button>
                  <div className="text-[10px] font-mono text-center pt-1">
                    <button
                      type="button"
                      onClick={() => setView("login")}
                      className="text-muted-foreground hover:text-primary transition-colors"
                    >
                      ← Already have an account? Login
                    </button>
                  </div>
                </form>
              )}

              {view === "forgot" && (
                <form onSubmit={handleForgot} className="space-y-4">
                  <p className="text-[11px] font-mono text-muted-foreground leading-relaxed">
                    Enter the email associated with your account. We'll send a recovery link.
                  </p>
                  <div className="space-y-1.5">
                    <label className={labelClass} htmlFor="fp-email">
                      Email
                    </label>
                    <input
                      id="fp-email"
                      type="email"
                      autoComplete="email"
                      value={forgotEmail}
                      onChange={(e) => setForgotEmail(e.target.value)}
                      className={inputClass}
                      placeholder="operator@strato.ops"
                      required
                      maxLength={255}
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full flex items-center justify-center gap-2 bg-primary text-primary-foreground font-mono text-[11px] font-bold uppercase tracking-wider py-2.5 rounded-sm hover:brightness-110 transition-all neon-glow-amber disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    {submitting ? <Loader2 className="size-3.5 animate-spin" /> : <KeyRound className="size-3.5" />}
                    Send Reset Link
                  </button>
                  <div className="text-[10px] font-mono text-center pt-1">
                    <button
                      type="button"
                      onClick={() => setView("login")}
                      className="text-muted-foreground hover:text-primary transition-colors"
                    >
                      ← Back to Login
                    </button>
                  </div>
                </form>
              )}

              {view === "resend" && (
                <form onSubmit={handleResend} className="space-y-4">
                  <p className="text-[11px] font-mono text-muted-foreground leading-relaxed">
                    Didn't get the confirmation email? Enter your registered email and we'll send a fresh link.
                  </p>
                  <div className="space-y-1.5">
                    <label className={labelClass} htmlFor="rs-email">
                      Email
                    </label>
                    <input
                      id="rs-email"
                      type="email"
                      autoComplete="email"
                      value={resendEmail}
                      onChange={(e) => setResendEmail(e.target.value)}
                      className={inputClass}
                      placeholder="operator@strato.ops"
                      required
                      maxLength={255}
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full flex items-center justify-center gap-2 bg-primary text-primary-foreground font-mono text-[11px] font-bold uppercase tracking-wider py-2.5 rounded-sm hover:brightness-110 transition-all neon-glow-amber disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    {submitting ? <Loader2 className="size-3.5 animate-spin" /> : <MailCheck className="size-3.5" />}
                    Resend Confirmation
                  </button>
                  <div className="text-[10px] font-mono text-center pt-1">
                    <button
                      type="button"
                      onClick={() => setView("login")}
                      className="text-muted-foreground hover:text-primary transition-colors"
                    >
                      ← Back to Login
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
          <p className="mt-4 text-center text-[10px] font-mono text-muted-foreground">
            By using StormCircle you agree to our
          </p>
          <LegalLinks className="mt-1 justify-center" />
        </div>
      </main>
    </>
  );
};

export default Auth;
