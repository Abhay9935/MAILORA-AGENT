import Install from "./Install";
import { motion } from "motion/react";
import { useForm } from "react-hook-form";
import {
  ArrowRight,
  Eye,
  EyeOff,
  LockKeyhole,
  ShieldCheck,
} from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "./shared";
import { Brand, Orbit } from "./Brand";
export default function Cover({
  ticket,
  google,
  selfSignup,
}: {
  ticket?: string;
  google?: boolean;
  selfSignup?: boolean;
}) {
  const admin =
    location.pathname === "/admin" ||
    (!google &&
      ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname));
  const error = new URLSearchParams(location.search).get("signin");
  const [problem, setProblem] = useState(
    error === "unavailable"
      ? "Your workspace is temporarily unavailable. Try again later from the main Mailora site."
      : error === "retry"
        ? "Account setup is already in progress. Please try signing in again."
        : error === "invite"
          ? selfSignup
            ? "This account cannot sign in. Contact the administrator."
            : "Ask the admin to add your Google email first."
          : error
            ? "Sign-in did not finish. Please try again."
            : "",
  );
  const [starting, start] = useState(false);
  useEffect(() => {
    if (!ticket) return;
    if (google) void googleLogin(false, ticket);
    else setProblem("Your workspace is temporarily unavailable.");
  }, [google, ticket]);
  async function googleLogin(choose = false, ticket?: string) {
    if (starting) return;
    if (
      location.origin === "https://mailora-secondary.edgeone.dev" &&
      !ticket
    ) {
      location.assign("https://mailora-agent.pages.dev/");
      return;
    }
    start(true);
    try {
      const { url } = await api(
        "/signin",
        ticket ? { ticket } : choose ? { choose: true } : {},
      );
      location.assign(url);
    } catch {
      setProblem("Could not start Google sign-in. Try again.");
      start(false);
    }
  }
  const [visible, toggle] = useState(false);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<{ password: string }>();
  return (
    <main className="cover">
      <a href="/" className="homeLogo">
        <Brand />
      </a>
      <motion.section initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
        <div className="art">
          <Orbit />
          <h1>
            Your inbox.
            <br />
            <span>Organized by you.</span>
          </h1>
        </div>
        <form
          onSubmit={handleSubmit(async (data) => {
            try {
              await api("/login", data);
              sessionStorage.clear();
              location.reload();
            } catch (e) {
              setError("password", { message: (e as Error).message });
            }
          })}
        >
          <div className="seal">
            <LockKeyhole size={23} />
          </div>
          <h2>{!admin ? "Welcome to Mailora" : "Unlock Mailora"}</h2>
          {!admin && !google && (
            <p role="alert">Google sign-in is unavailable. Try again later.</p>
          )}
          {!admin && google && (
            <>
              <p className="notice">
                Mailora is a beta for evaluation. Google verification is
                pending. Try a test mailbox first. Signing in does not connect
                Gmail. You choose separately whether to connect it.
              </p>
              {!selfSignup && <p>Use the Google account your admin added.</p>}
              <button
                className="btn primary"
                type="button"
                disabled={starting}
                onClick={() => googleLogin()}
              >
                {starting ? "Opening Google…" : "Continue with Google"}{" "}
                <ArrowRight />
              </button>
              <button
                type="button"
                disabled={starting}
                className="secondaryAccount"
                onClick={() => googleLogin(true)}
              >
                Use another Google account
              </button>
              {problem && <p role="alert">{problem}</p>}
              <a href="/privacy">How we use your data</a>
              <ul className="value">
                <li>Find important messages in Gmail.</li>
                <li>
                  Review and approve replies. Only auto-reply rules you enable
                  send your approved text automatically to addresses you choose.
                  Stop them in Integrations.
                </li>
                <li>Turn emails into tasks and follow-ups.</li>
                <li>Disconnect Gmail or erase your workspace anytime.</li>
              </ul>
            </>
          )}
          <div className="flex flex-wrap gap-4 text-sm mt-3">
            <a href="/about">About Mailora</a>
            <a href="/terms">Terms</a>
            <a href="/pricing">Pricing</a>
          </div>
          <Install />
          {admin && (
            <details open>
              <summary>Admin login</summary>
              <label htmlFor="password">Owner password</label>
              <div className="password">
                <input
                  id="password"
                  required
                  autoComplete="current-password"
                  placeholder="Enter your password"
                  type={visible ? "text" : "password"}
                  {...register("password")}
                />
                <button
                  type="button"
                  aria-label="Toggle password visibility"
                  onClick={() => toggle(!visible)}
                >
                  {visible ? <EyeOff /> : <Eye />}
                </button>
              </div>
              {errors.password && <p role="alert">{errors.password.message}</p>}
              <button disabled={isSubmitting} className="btn primary">
                Unlock workspace <ArrowRight />
              </button>
            </details>
          )}
        </form>
      </motion.section>
      <footer>
        <ShieldCheck size={16} /> Private workspaces · Encrypted storage
        <span>For help, use the support email on Google’s consent screen.</span>
      </footer>
    </main>
  );
}
