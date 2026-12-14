"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { useLab } from "@/components/lab-provider";

export default function LoginPage() {
  const { user, authLoading, apiConnected, signIn, signUp, signOut } = useLab();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    document.title = "Account | QueryRoom";
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (mode === "login") {
        await signIn(email, password);
      } else {
        await signUp(email, fullName, password);
      }
      setPassword("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <div className="pageIntro">
        <h1>{user ? "Signed in" : "Account & access"}</h1>
        <p>
          Sign in to save your practice progress across devices. You can also practice as a guest on this browser.
        </p>
      </div>

      <div className="authWrap">
        {authLoading ? (
          <div className="panel box">
            <p className="small">Checking session…</p>
          </div>
        ) : user ? (
          <section className="panel box">
            <div className="titleLine">
              <h2>{user.fullName}</h2>
              <span className={`tag ${user.role === "instructor" ? "lv3" : "lv1"}`}>
                {user.role}
              </span>
            </div>
            <p className="muted">{user.email}</p>
            <p className="small">
              Your problem completions, SQL drafts, and notes automatically sync to your private
              workspace on the backend.
            </p>
            <div className="actions">
              <Link href="/practice" className="primary">
                Go to Practice
              </Link>
              {user.role === "instructor" ? (
                <Link href="/admin" className="btn">
                  Open Admin Dashboard
                </Link>
              ) : null}
              <button type="button" onClick={signOut}>
                Sign out
              </button>
            </div>
          </section>
        ) : (
          <section className="panel box">
            <div className="tableNav" role="tablist" aria-label="Authentication mode">
              <button
                type="button"
                role="tab"
                disabled={submitting}
                aria-selected={mode === "login"}
                className={mode === "login" ? "selected" : undefined}
                onClick={() => {
                  setMode("login");
                  setError(null);
                }}
              >
                Sign in
              </button>
              <button
                type="button"
                role="tab"
                disabled={submitting}
                aria-selected={mode === "register"}
                className={mode === "register" ? "selected" : undefined}
                onClick={() => {
                  setMode("register");
                  setError(null);
                }}
              >
                Create account
              </button>
            </div>

            {!apiConnected ? (
              <p className="rubric">
                Backend API is currently unreachable. You can still use Browser PGlite offline, or
                start the API server and try again.
              </p>
            ) : null}

            <form className="authForm" onSubmit={handleSubmit}>
              {mode === "register" ? (
                <div>
                  <label htmlFor="authName" className="label">
                    Full name
                  </label>
                  <input
                    id="authName"
                    autoComplete="name"
                    maxLength={100}
                    type="text"
                    required
                    minLength={2}
                    placeholder="Siti Rahmawati"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                  />
                </div>
              ) : null}

              <div>
                <label htmlFor="authEmail" className="label">
                  Email
                </label>
                <input
                  id="authEmail"
                  autoComplete="email"
                  type="email"
                  required
                  placeholder="student@campus.edu"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>

              <div>
                <label htmlFor="authPassword" className="label">
                  Password
                </label>
                <input
                  id="authPassword"
                  autoComplete={mode === "register" ? "new-password" : "current-password"}
                  maxLength={128}
                  type="password"
                  required
                  minLength={mode === "register" ? 8 : 1}
                  placeholder={mode === "register" ? "At least 8 characters" : "Enter password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </div>

              {error ? <p className="err" role="alert">{error}</p> : null}

              <div className="actions">
                <button type="submit" className="primary" disabled={submitting}>
                  {submitting
                    ? "Submitting…"
                    : mode === "login"
                      ? "Sign in"
                      : "Create student account"}
                </button>
              </div>
            </form>
          </section>
        )}
      </div>
    </>
  );
}
