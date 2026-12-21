import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import OnbNav from "../OnbNav.jsx";
import Icon from "../../../components/Icon/Icon.jsx";
import useBusinessStore from "../../../store/businessStore.js";
import useCartStore from "../../../store/cartStore.js";
import { api } from "../../../utils/api.js";
import { BUSINESS_TYPES, MODULES } from "../../../config/businessTypes.js";
import "../onboarding.css";

export default function NewBusiness() {
  const navigate = useNavigate();
  const setCurrent = useBusinessStore((s) => s.setCurrent);
  const [type, setType] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const create = async (e) => {
    e.preventDefault();
    setError("");
    if (!type) return setError("Pick what kind of business it is.");
    if (!name.trim()) return setError("Give your business a name.");
    setBusy(true);
    const res = await api("/api/businesses", { method: "POST", body: { name, type } });
    setBusy(false);
    if (!res.success) return setError(res.message);
    useCartStore.getState().clearCart();
    setCurrent(res.data.business, res.data.role);
    navigate("/setup");
  };

  return (
    <div className="onb">
      <OnbNav />
      <main className="onb-main">
        <form onSubmit={create}>
          <div className="onb-title">
            <h1>What kind of business is it?</h1>
            <p>This decides what WBT POS sets up for you. You can change modules later.</p>
          </div>
          <div className="type-grid">
            {Object.entries(BUSINESS_TYPES).map(([key, t]) => (
              <button
                type="button"
                key={key}
                className={`card type-option ${type === key ? "selected" : ""}`}
                onClick={() => setType(key)}
                aria-pressed={type === key}
              >
                {type === key && <span className="tick"><Icon name="check" strokeWidth={3} /></span>}
                <span className="type-ico"><Icon name={t.icon} /></span>
                <span>
                  <h3>{t.label}</h3>
                  <p>{t.tagline}</p>
                  {t.extraModules.length > 0 && (
                    <span className="type-modules">
                      {t.extraModules.map((m) => (
                        <span key={m} className="badge">{MODULES[m].label} · soon</span>
                      ))}
                    </span>
                  )}
                </span>
              </button>
            ))}
          </div>

          <div className="card card-pad" style={{ marginTop: "2.4rem" }}>
            <div className="field">
              <label htmlFor="bizname">Business name</label>
              <input
                id="bizname"
                className="input"
                placeholder={type === "CLUB" ? "e.g. Skyline Lounge" : type === "HOTEL" ? "e.g. Lakeview Hotel" : type === "RESTAURANT" ? "e.g. Mama's Kitchen" : "e.g. Corner Mart"}
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={80}
              />
            </div>
          </div>

          {error && <div className="form-error" style={{ marginTop: "1.6rem" }}>{error}</div>}
          <div className="onb-footer">
            <Link to="/businesses" className="btn btn-ghost"><Icon name="arrowLeft" /> Back</Link>
            <button className="btn btn-primary btn-lg" disabled={busy}>
              {busy ? "Creating..." : "Create & start setup"} <Icon name="arrowRight" />
            </button>
          </div>
        </form>
      </main>
    </div>
  );
}
