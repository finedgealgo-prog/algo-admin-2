import type React from "react";
import { resolveLandingPath } from "../../utils/appMenus";
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router";
import { useAuth } from "../../context/AuthContext";
import { consumeSessionMessage } from "../../utils/authGuard";
import { CheckBox, Field, GoogleButton, In, PasswordInput, SubmitButton } from "./AuthFields";
import MobileNumberInput from "./MobileNumberInput";

export default function SignInForm() {
  const navigate = useNavigate();
  const { login } = useAuth();
  const [isChecked, setIsChecked] = useState(false);
  const [mobile, setMobile] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Shows the "session expired" flash left by authGuard.ts's forceLogout()
  useEffect(() => {
    const message = consumeSessionMessage();
    if (message) setNotice(message);
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setIsSubmitting(true);
    try {
      const loggedInUser = await login(mobile, password);
      // the landing page set for this login's menu (Admin → Menu Management); the old defaults if none
      const landing = await resolveLandingPath().catch(() => "");
      navigate(landing || (loggedInUser?.is_admin ? "/admin/dashboard" : "/dashboard"));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Login failed");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <>
      <In d={100}>
        <span className="auth-eyebrow">Welcome back</span>
        <h1 className="auth-title">
          Sign in to <em>FinEdgeAlgo</em>
        </h1>
        <p className="auth-sub">Enter your mobile number and password to sign in!</p>
      </In>

      <In d={200}>
        <GoogleButton>Sign in with Google</GoogleButton>
        <div className="divider">Or</div>
      </In>

      <form className="auth-form" onSubmit={handleSubmit}>
        {notice && <div className="alert warning">{notice}</div>}
        {error && <div className="alert error">{error}</div>}
        <In d={300}>
          <Field label="Mobile Number" htmlFor="mobile" required>
            <MobileNumberInput value={mobile} onChange={setMobile} />
          </Field>
        </In>
        <In d={380}>
          <Field label="Password" htmlFor="password" required>
            <PasswordInput
              id="password"
              placeholder="Enter your password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>
        </In>
        <In d={460}>
          <CheckBox checked={isChecked} onChange={setIsChecked}>
            Keep me logged in
          </CheckBox>
        </In>
        <In d={540}>
          <SubmitButton busy={isSubmitting} label="Sign in" busyLabel="Signing in..." />
        </In>
      </form>

      <In d={620}>
        <p className="auth-switch">
          Don&apos;t have an account? <Link to="/signup">Sign Up</Link>
        </p>
      </In>
    </>
  );
}
