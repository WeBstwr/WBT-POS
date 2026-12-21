import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import AuthSide from "../AuthSide.jsx";
import Logo from "../../../components/Logo/Logo.jsx";
import useUserStore from "../../../store/userStore.js";
import { api } from "../../../utils/api.js";
import { enterBusiness } from "../../../utils/session.js";
import { useMock } from "../../../utils/config.js";
import { toast } from "../../../store/toastStore.js";
import "../auth.css";

export default function SignIn() {
  const setUser = useUserStore((s) => s.setUser);
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    const res = await api("/api/auth/login", { method: "POST", body: { email, password } });
    if (!res.success) {
      setBusy(false);
      setError(res.message);
      return;
    }
    const { user, businesses } = res.data;
    // With exactly one business, go straight in.
    if (businesses.length === 1) {
      const entered = await enterBusiness(businesses[0].id);
      setUser(user);
      toast.success(`Welcome back, ${user.fullName.split(" ")[0]}!`);
      navigate(entered.success ? (businesses[0].setupCompleted || businesses[0].role !== "OWNER" ? "/app" : "/setup") : "/businesses");
      return;
    }
    setUser(user);
    toast.success(`Welcome back, ${user.fullName.split(" ")[0]}!`);
    navigate("/businesses");
  };

  return (
    <div className="auth">
      <AuthSide />
      <main className="auth-main">
        <form className="auth-form" onSubmit={submit}>
          <Logo />
          <h1>Sign in</h1>
          <p>Welcome back. Sign in to open your till.</p>
          {error && <div className="form-error">{error}</div>}
          <div className="field">
            <label htmlFor="email">Email</label>
            <input id="email" className="input" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </div>
          <div className="field">
            <label htmlFor="password">Password</label>
            <input id="password" className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </div>
          <button className="btn btn-primary btn-lg btn-block" disabled={busy}>
            {busy ? "Signing in..." : "Sign in"}
          </button>
          <p className="auth-alt">
            New here? <Link to="/signup">Create an account</Link>
          </p>
          {useMock && (
            <div className="demo-hint">
              <strong>Demo mode.</strong> Owner: demo@wbtpos.com · Cashier: cashier@wbtpos.com · password demo1234
              <div>
                <button type="button" className="btn btn-sm" onClick={() => { setEmail("demo@wbtpos.com"); setPassword("demo1234"); }}>
                  Fill demo owner
                </button>
              </div>
            </div>
          )}
        </form>
      </main>
    </div>
  );
}
