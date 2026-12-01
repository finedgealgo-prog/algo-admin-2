import type React from "react";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { useAuth } from "../../context/AuthContext";
import { CheckBox, Field, GoogleButton, In, PasswordInput, SubmitButton, TextInput } from "./AuthFields";
import MobileNumberInput from "./MobileNumberInput";

export default function SignUpForm() {
  const navigate = useNavigate();
  const { register } = useAuth();
  const [isChecked, setIsChecked] = useState(false);
  const [mobile, setMobile] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [referralCode, setReferralCode] = useState("");
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setIsSubmitting(true);
    try {
      await register({
        mobile,
        name,
        email,
        password,
        referral_code: referralCode || undefined,
      });
      navigate("/dashboard");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Registration failed");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <>
      <In d={100}>
        <span className="auth-eyebrow">Get started</span>
        <h1 className="auth-title">
          Create your <em>account</em>
        </h1>
        <p className="auth-sub">Enter your details below to sign up!</p>
      </In>

      <In d={200}>
        <GoogleButton>Sign up with Google</GoogleButton>
        <div className="divider">Or</div>
      </In>

      <form className="auth-form" onSubmit={handleSubmit}>
        {error && <div className="alert error">{error}</div>}
        <In d={280}>
          <Field label="Mobile Number" htmlFor="mobile" required>
            <MobileNumberInput value={mobile} onChange={setMobile} />
          </Field>
        </In>
        <In d={340}>
          <Field label="Name" htmlFor="name" required>
            <TextInput id="name" name="name" type="text" placeholder="Enter your name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
        </In>
        <In d={400}>
          <Field label="Email" htmlFor="email" required>
            <TextInput id="email" name="email" type="email" placeholder="Enter your email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
        </In>
        <In d={460}>
          <Field label="Password" htmlFor="password" required>
            <PasswordInput
              id="password"
              placeholder="Enter your password"
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>
        </In>
        <In d={520}>
          <Field label="Referral Code (optional)" htmlFor="referral_code">
            <TextInput
              id="referral_code"
              name="referral_code"
              type="text"
              placeholder="Enter referral code"
              value={referralCode}
              onChange={(e) => setReferralCode(e.target.value)}
            />
          </Field>
        </In>
        <In d={580}>
          <CheckBox checked={isChecked} onChange={setIsChecked}>
            By creating an account means you agree to the <strong>Terms and Conditions,</strong> and our <strong>Privacy Policy</strong>
          </CheckBox>
        </In>
        <In d={640}>
          <SubmitButton busy={isSubmitting} label="Sign Up" busyLabel="Signing up..." />
        </In>
      </form>

      <In d={700}>
        <p className="auth-switch">
          Already have an account? <Link to="/signin">Sign In</Link>
        </p>
      </In>
    </>
  );
}
