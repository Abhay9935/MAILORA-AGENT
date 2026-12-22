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
import { useState } from "react";
import { api } from "./shared";
export function Brand() {
  return (
    <strong className="brand">
      <img width="34" src="/mark.svg" alt="" />
      Mailora
    </strong>
  );
}
export function Orbit() {
  return (
    <svg className="orbit" viewBox="0 0 580 410" aria-hidden>
      <defs>
        {[
          ["#e6e3ff", "#8975ff", "#3c299a"],
          ["#786ce3", "#453790", "#211b4b"],
          ["#eeeaff", "#c0b5ff", "#8172d2"],
          ["#bcb3ff", "#7564f9", "#5040b7"],
        ].map(([a, b, c], i) => (
          <linearGradient id={"g" + i} key={i} x2=".5" y2="1">
            <stop stopColor={a} />
            <stop offset=".52" stopColor={b} />
            <stop offset="1" stopColor={c} />
          </linearGradient>
        ))}
        <radialGradient id="halo">
          <stop stopColor="#6352fa" stopOpacity=".52" />
          <stop offset="1" stopColor="#594ae4" stopOpacity="0" />
        </radialGradient>
        <path id="star" d="M0-20Q2-2 18 0Q2 2 0 20Q-2 2-18 0Q-2-2 0-20" />
      </defs>
      <ellipse cx="290" cy="205" rx="290" ry="202" fill="url(#halo)" />
      {[0, 1, 2].map((i) => (
        <ellipse
          key={i}
          cx="290"
          cy="210"
          rx={185 + i * 46}
          ry={76 + i * 36}
          transform="rotate(-21 290 210)"
          fill="none"
          stroke="#aca4ff"
          opacity={0.36 - i * 0.09}
          strokeDasharray={i === 1 ? "3 5" : undefined}
        />
      ))}
      {Array.from({ length: 62 }, (_, i) => (
        <circle
          key={i}
          cx={40 + ((i * 131) % 510)}
          cy={30 + ((i * i * 17) % 352)}
          r={i % 7 === 0 ? 1.7 : 0.8}
          fill="#cbc4ff"
          opacity=".65"
        />
      ))}
      <g
        transform="translate(287 224) rotate(-10)"
        stroke="#b4aaff"
        strokeLinejoin="round"
      >
        <path
          d="M-124-52L-12-133Q0-141 12-133L124-52V82Q124 98 108 98H-108Q-124 98-124 82Z"
          fill="url(#g1)"
        />
        <rect
          x="-93"
          y="-104"
          width="186"
          height="174"
          rx="15"
          fill="url(#g2)"
        />
        <use
          href="#star"
          transform="translate(0 -41) scale(1.75)"
          fill="#6551e2"
          stroke="none"
        />
        <use
          href="#star"
          transform="translate(33 -64) scale(.65)"
          fill="#6551e2"
          stroke="none"
        />
        <path
          d="M-124-52L0 32L124-52V81Q124 98 108 98H-108Q-124 98-124 81Z"
          fill="url(#g0)"
        />
        <path
          d="M-120 91L-13 14Q0 4 13 14L120 91Q117 98 108 98H-108Q-117 98-120 91Z"
          fill="url(#g3)"
        />
      </g>
      <use href="#star" x="420" y="100" fill="#e9e5ff" />
      <use href="#star" x="126" y="257" fill="#95e8ff" />
      <circle cx="100" cy="176" r="9" fill="url(#g0)" />
      <circle cx="495" cy="262" r="13" fill="url(#g2)" />
    </svg>
  );
}
export default function Cover({
  google,
  selfSignup,
}: {
  google?: boolean;
  selfSignup?: boolean;
}) {
  const admin =
    location.pathname === "/admin" ||
    (!google &&
      ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname));
  const error = new URLSearchParams(location.search).get("signin");
  const [problem, setProblem] = useState(
    error === "retry"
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
  async function googleLogin(choose = false) {
    if (starting) return;
    start(true);
    try {
      const { url } = await api("/signin", choose ? { choose: true } : {});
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
