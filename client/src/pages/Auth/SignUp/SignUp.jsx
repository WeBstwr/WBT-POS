import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import AuthSide from "../AuthSide.jsx";
import Logo from "../../../components/Logo/Logo.jsx";
import useUserStore from "../../../store/userStore.js";
import { api } from "../../../utils/api.js";
import { toast } from "../../../store/toastStore.js";
import "../auth.css";

export default function SignUp() {
  const setUser = useUserStore((s) => s.setUser);
  const navigate = useNavigate();
  const [form, setForm] = useState({ fullName: "", email: "", phone: "", password: "", confirm: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    if (form.password.length < 6) return setError("Password must be at least 6 characters.");
    if (form.password !== form.confirm) return setError("Passwords don't match.");
    setBusy(true);
    const { confirm, ...body } = form;
    const res = await api("/api/auth/register", { method: "POST", body });
    setBusy(false);
    if (!res.success) return setError(res.message);
    setUser(res.data.user);
    toast.success("Account created. Now let's set up your business.");
    navigate("/businesses/new");
  };

  return (
    <div className="auth">
      <AuthSide />
      <main className="auth-main">
        <form className="auth-form" onSubmit={submit}>
          <Logo />
          <h1>Create your account</h1>
          <p>Takes a minute. You'll set up your business next.</p>
          {error && <div className="form-error">{error}</div>}
          <div className="field">
            <label htmlFor="fullName">Full name</label>
            <input id="fullName" className="input" value={form.fullName} onChange={set("fullName")} autoComplete="name" required />
          </div>
          <div className="field">
            <label htmlFor="email">Email</label>
            <input id="email" className="input" type="email" value={form.email} onChange={set("email")} autoComplete="email" required />
          </div>
          <div className="field">
            <label htmlFor="phone">Phone</label>
            <input id="phone" className="input" type="tel" value={form.phone} onChange={set("phone")} placeholder="07XX XXX XXX" autoComplete="tel" />
          </div>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="password">Password</label>
              <input id="password" className="input" type="password" value={form.password} onChange={set("password")} autoComplete="new-password" required />
            </div>
            <div className="field">
              <label htmlFor="confirm">Confirm password</label>
              <input id="confirm" className="input" type="password" value={form.confirm} onChange={set("confirm")} autoComplete="new-password" required />
            </div>
          </div>
          <button className="btn btn-primary btn-lg btn-block" disabled={busy}>
            {busy ? "Creating account..." : "Create account"}
          </button>
          <p className="auth-alt">
            Already have an account? <Link to="/signin">Sign in</Link>
          </p>
        </form>
      </main>
    </div>
  );
}
