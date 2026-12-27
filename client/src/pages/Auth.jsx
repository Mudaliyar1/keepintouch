import React, { useState } from "react";
import {
  Link,
  Navigate,
  useNavigate,
  useLocation,
  useParams,
} from "react-router-dom";
import { motion } from "framer-motion";
import {
  ArrowLeft,
  ArrowRight,
  Eye,
  EyeOff,
  Mail,
} from "lucide-react";
import { useDispatch, useSelector } from "react-redux";
import { Brand, Busy, Field, ThemeSelect } from "../components/common";
import { AmbientHero } from "../components/AmbientHero";
import {
  getApiOrigin,
  isNativeAndroidApp,
  isPwaStandalone,
  request,
  errorText,
  session,
  setServerOrigin,
} from "../store";

export function PasswordField({
  name = "password",
  label = "Password",
  ...props
}) {
  const [visible, setVisible] = useState(false);
  return (
    <Field label={label}>
      <div className="password-wrap">
        <input
          className="form-control"
          name={name}
          type={visible ? "text" : "password"}
          required
          {...props}
        />
        <button
          type="button"
          className="icon-button"
          aria-label={visible ? "Hide password" : "Show password"}
          onClick={() => setVisible(!visible)}
        >
          {visible ? <EyeOff size={17} /> : <Eye size={17} />}
        </button>
      </div>
    </Field>
  );
}

const titles = {
  login: [
    "Welcome back",
    "Good to see you again. Let’s pick up where you left off.",
  ],
  register: [
    "Create your account",
    "Step into calmer, smarter conversations.",
  ],
  verify: ["Check your inbox", "Enter the six-digit code sent to your email."],
  forgot: [
    "Forgot your password?",
    "Enter your email to request a recovery code.",
  ],
  reset: [
    "Set a new password",
    "Use the verification code sent to your email.",
  ],
};

export function AuthPage({ mode }) {
  const nativeApk = isNativeAndroidApp();
  const [serverUrl, setServerUrl] = useState(() => getApiOrigin());
  const [showServerConfig, setShowServerConfig] = useState(
    () => nativeApk && !getApiOrigin(),
  );
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [address, setAddress] = useState(
    new URLSearchParams(useLocation().search).get("email") || "",
  );
  const [cooldown, setCooldown] = useState(false);
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const currentUser = useSelector((state) => state.user);
  const invite = sessionStorage.getItem("kit-invite");
  const [title, description] = titles[mode];
  if (
    currentUser &&
    (mode === "login" || mode === "register" || mode === "verify")
  ) {
    return (
      <Navigate
        to={
          invite
            ? `/invite/${invite}`
            : currentUser.role === "admin"
              ? "/admin"
              : "/app/chats"
        }
        replace
      />
    );
  }

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (nativeApk) {
        const appliedOrigin = setServerOrigin(serverUrl);
        if (!appliedOrigin) {
          throw new Error("Please enter your server URL (e.g. https://your-domain.com).");
        }
      }
      const data = Object.fromEntries(new FormData(event.currentTarget));
      if (mode === "register") {
        data.phone = `${data.country}${data.phone.replace(/^0+/, "")}`;
        delete data.country;
        data.terms = Boolean(data.terms);
        await request("post", "/auth/register", data);
        navigate(`/verify?email=${encodeURIComponent(data.email)}`);
      } else {
        if (mode === "login") data.remember = Boolean(data.remember);
        if (mode === "login" || mode === "verify") {
          data.pwa = isPwaStandalone();
          data.apk = isNativeAndroidApp();
        }
        const result = await request("post", `/auth/${mode}`, data);
        if (mode === "login" || mode === "verify") {
          dispatch(session(result));
          navigate(
            invite
              ? `/invite/${invite}`
              : result.user.role === "admin"
                ? "/admin"
                : mode === "verify"
                  ? "/app/profile"
                  : "/app/chats",
            { replace: true },
          );
        } else if (mode === "forgot")
          navigate(`/reset?email=${encodeURIComponent(data.email)}`);
        else navigate("/login");
      }
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function resend() {
    setError("");
    try {
      await request("post", "/auth/resend", {
        email: address,
        purpose: mode === "reset" ? "reset" : "registration",
      });
      setNotice("If eligible, a new code has been sent.");
      setCooldown(true);
      setTimeout(() => setCooldown(false), 60000);
    } catch (err) {
      setError(errorText(err));
    }
  }

  return (
    <div className="auth-layout">
      <aside className="auth-art">
        <AmbientHero variant="auth" />
        <div className="auth-art-inner">
          <div className="auth-art-top">
            <Brand />
            <Link to="/" className="auth-home-pill">
              <ArrowLeft size={15} /> Home
            </Link>
          </div>

          <div className="auth-art-copy">
            <span className="auth-eyebrow">STAY CLOSE</span>
            <h2>
              It’s easy talking to
              <br />
              your friends with
              <br />
              Kit
            </h2>
            <p>
              Real-time messaging, structured chats, and crystal-clear calls —
              all in one warm, focused space.
            </p>
          </div>

          <span className="auth-copyright">
            © {new Date().getFullYear()} Kit
          </span>
        </div>
      </aside>

      <main className="auth-main">
        <div className="auth-top">
          <Link to="/" className="auth-mobile-home">
            <ArrowLeft size={16} /> Home
          </Link>
          <ThemeSelect />
        </div>

        <motion.div
          key={mode}
          className="auth-form-wrap"
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
        >
          <h1>{title}</h1>
          <p className="auth-subtitle">{description}</p>
          <form onSubmit={submit} className="auth-form">
            {mode === "register" && (
              <>
                <Field
                  label="Full name"
                  name="name"
                  autoComplete="name"
                  required
                />
                <Field
                  label="Username"
                  name="username"
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  required
                  minLength={3}
                  maxLength={24}
                  pattern="[A-Za-z0-9_]+"
                  title="3 to 24 characters: letters, numbers, and underscores only"
                />
                <small className="muted auth-field-hint">
                  3–24 characters · letters, numbers, and underscore (_)
                </small>
              </>
            )}
            {mode === "login" ? (
              <Field
                label="Email or username"
                name="identifier"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                maxLength={254}
                required
              />
            ) : (
              <Field
                label="Email address"
                name="email"
                type="email"
                autoComplete="email"
                autoCapitalize="none"
                spellCheck={false}
                maxLength={254}
                value={address}
                onChange={(event) => setAddress(event.target.value)}
                required
              />
            )}
            {mode === "register" && (
              <div className="phone-fields">
                <Field
                  label="Country code"
                  name="country"
                  defaultValue="+91"
                  pattern="\+[0-9]{1,4}"
                  required
                />
                <Field label="Phone number" name="phone" type="tel" required />
              </div>
            )}
            {["verify", "reset"].includes(mode) && (
              <Field
                label="Verification code"
                name="code"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                maxLength={6}
                required
              />
            )}
            {["login", "register", "reset"].includes(mode) && (
              <PasswordField
                autoComplete={
                  mode === "login" ? "current-password" : "new-password"
                }
                minLength={mode === "login" ? 1 : 8}
              />
            )}
            {mode === "register" && (
              <>
                <PasswordField
                  name="confirmPassword"
                  label="Confirm password"
                  autoComplete="new-password"
                />
                <small className="muted mb-2">
                  At least 8 characters, with uppercase, lowercase, number and
                  symbol.
                </small>
                <label className="checkbox-row">
                  <input type="checkbox" name="terms" required />{" "}
                  <span>
                    I accept the <Link to="/terms">Terms</Link> and{" "}
                    <Link to="/privacy">Privacy Policy</Link>.
                  </span>
                </label>
              </>
            )}
            {nativeApk && (
              <div className="mb-2">
                {showServerConfig ? (
                  <Field label="Server URL">
                    <input
                      className="form-control"
                      type="url"
                      placeholder="https://your-domain.com"
                      value={serverUrl}
                      onChange={(e) => setServerUrl(e.target.value)}
                      required
                    />
                  </Field>
                ) : (
                  <button
                    type="button"
                    className="btn btn-sm btn-link px-0 text-decoration-none"
                    onClick={() => setShowServerConfig(true)}
                  >
                    Server: {serverUrl || "Not set"} · Change
                  </button>
                )}
              </div>
            )}
            {mode === "login" && (
              <div className="auth-options">
                <label className="checkbox-row mb-0">
                  <input type="checkbox" name="remember" /> Remember me
                </label>
                <Link to="/forgot">Forgot password?</Link>
              </div>
            )}
            {error && (
              <div className="form-error" role="alert">
                {error}
              </div>
            )}
            {notice && (
              <p className="success-text mb-1" role="status">
                {notice}
              </p>
            )}
            <motion.button
              whileTap={{ scale: 0.98 }}
              className="cream-pill-btn auth-submit"
              disabled={busy}
            >
              {busy
                ? "Please wait…"
                : {
                    login: "Log in",
                    register: "Get Started",
                    verify: "Verify email",
                    forgot: "Send code",
                    reset: "Reset password",
                  }[mode]}{" "}
              <ArrowRight size={18} />
            </motion.button>
            {["verify", "reset"].includes(mode) && (
              <button
                className="btn btn-outline auth-resend"
                type="button"
                disabled={cooldown || !address}
                onClick={resend}
              >
                {cooldown ? "Code sent. Wait 60 seconds" : "Resend code"}
              </button>
            )}
          </form>
          <div className="auth-switch">
            {mode === "login" ? (
              <>
                New to Keep in Touch?{" "}
                <Link to="/register">Create an account</Link>
              </>
            ) : mode === "register" ? (
              <>
                Already a member? <Link to="/login">Log in</Link>
              </>
            ) : (
              <Link to="/login">Back to login</Link>
            )}
          </div>
        </motion.div>
      </main>
    </div>
  );
}

export function Invite() {
  const { token } = useParams();
  const user = useSelector((state) => state.user);
  const navigate = useNavigate();
  const [detail, setDetail] = useState(null);
  const [error, setError] = useState("");
  React.useEffect(() => {
    sessionStorage.setItem("kit-invite", token);
    if (user)
      request("get", `/users/invitations/${token}`)
        .then(setDetail)
        .catch((err) => setError(errorText(err)));
  }, [token, user?._id]);

  async function accept() {
    try {
      await request("post", `/users/invitations/${token}`);
      sessionStorage.removeItem("kit-invite");
      navigate("/app/chats");
    } catch (err) {
      setError(errorText(err));
    }
  }

  return (
    <main className="system-page system-obsidian">
      <AmbientHero variant="auth" />
      <div className="system-card">
        <Brand />
        <div className="empty-icon lavender-icon">
          <Mail />
        </div>
        <h1>You’re invited to connect.</h1>
        {error ? (
          <p className="form-error">{error}</p>
        ) : user ? (
          detail ? (
            <>
              <p>
                {detail.owner?.name} invited you{" "}
                {detail.group ? "to join a group" : "to connect"}.
              </p>
              <button className="cream-pill-btn w-100" onClick={accept}>
                Accept invitation
              </button>
              <Link to="/app/chats" className="text-link">
                Decline
              </Link>
            </>
          ) : (
            <Busy />
          )
        ) : (
          <>
            <p>Join Keep in Touch to review and accept this invitation.</p>
            <Link className="cream-pill-btn w-100" to="/register">
              Get Started
            </Link>
            <Link to="/login" className="text-link">
              Sign in
            </Link>
          </>
        )}
      </div>
    </main>
  );
}
