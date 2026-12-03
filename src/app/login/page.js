"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  signInWithGoogle,
  loginWithEmail,
  registerWithEmail,
} from "../lib/auth";
import ThemeToggle from "../components/ThemeToggle";
import ThapelloLogo from "../components/ThapelloLogo";

export default function LoginPage() {
  const router = useRouter();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const handleEmailLogin = async () => {
    try {
      await loginWithEmail(email, password);
      router.push("/");
    } catch (err) {
      alert(err.message);
    }
  };

  const handleRegister = async () => {
    try {
      await registerWithEmail(email, password);
      router.push("/");
    } catch (err) {
      alert(err.message);
    }
  };

  const handleGoogle = async () => {
    try {
      await signInWithGoogle();
      router.push("/");
    } catch (err) {
      alert(err.message);
    }
  };

  return (
    <main className="login-page">
      <section className="login-card" aria-labelledby="login-title">
        <div className="login-brand">
          <ThapelloLogo variant="full" className="login-brand__logo" />
          <span>Cost intelligence workspace</span>
          <ThemeToggle />
        </div>
        <div className="section-kicker">Secure workspace access</div>
        <h1 id="login-title">Sign in</h1>

        <input
          className="login-input"
          type="email"
          autoComplete="email"
          placeholder="Email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />

        <input
          className="login-input"
          placeholder="Password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />

        <div className="login-actions">
          <button className="button-primary" onClick={handleEmailLogin}>Sign in</button>
          <button className="button-secondary" onClick={handleRegister}>Register</button>
        </div>

        <div className="login-divider"><span>or continue with</span></div>

        <button className="login-google" onClick={handleGoogle}>Sign in with Google</button>
      </section>
    </main>
  );
}
