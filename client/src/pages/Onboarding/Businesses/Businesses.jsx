import { useState } from "react";
import { useNavigate } from "react-router-dom";
import OnbNav from "../OnbNav.jsx";
import Icon from "../../../components/Icon/Icon.jsx";
import { RoleBadge } from "../../../components/StatusBadge/StatusBadge.jsx";
import useUserStore from "../../../store/userStore.js";
import { api } from "../../../utils/api.js";
import { useAsync } from "../../../utils/useAsync.js";
import { enterBusiness } from "../../../utils/session.js";
import { typeInfo } from "../../../config/businessTypes.js";
import { toast } from "../../../store/toastStore.js";
import "../onboarding.css";

export default function Businesses() {
  const user = useUserStore((s) => s.user);
  const navigate = useNavigate();
  const { data, loading, error } = useAsync(() => api("/api/businesses"), []);
  const [entering, setEntering] = useState(null);

  const open = async (b) => {
    setEntering(b.id);
    const res = await enterBusiness(b.id);
    setEntering(null);
    if (!res.success) return toast.error(res.message);
    navigate(!b.setupCompleted && b.role === "OWNER" ? "/setup" : "/app");
  };

  return (
    <div className="onb">
      <OnbNav />
      <main className="onb-main">
        <div className="onb-title">
          <h1>
            {data && data.length === 0
              ? `Welcome, ${user?.fullName?.split(" ")[0]}`
              : `Hi ${user?.fullName?.split(" ")[0]}, which business today?`}
          </h1>
          <p>
            {data && data.length === 0
              ? "You're not part of any business yet. Create your own, or ask your employer to add you as staff."
              : "Pick a business to open its till, or create a new one."}
          </p>
        </div>
        {loading && <div className="loading-block"><div className="spinner" /></div>}
        {error && <div className="form-error">{error}</div>}
        {data && (
          <div className="biz-list">
            {data.map((b) => (
              <button key={b.id} className="card biz-card" onClick={() => open(b)} disabled={entering === b.id}>
                <div className="biz-card-top">
                  <span className="type-ico"><Icon name={typeInfo(b.type).icon} /></span>
                  <RoleBadge role={b.role} />
                </div>
                <div>
                  <h3>{b.name}</h3>
                  <span className="muted small">{typeInfo(b.type).label}</span>
                </div>
                {!b.setupCompleted && b.role === "OWNER" ? (
                  <span className="badge badge-warning">Setup not finished</span>
                ) : (
                  <span className="small" style={{ color: "var(--primary)", fontWeight: 700 }}>
                    {entering === b.id ? "Opening..." : "Open →"}
                  </span>
                )}
              </button>
            ))}
            <button className="card biz-card new" onClick={() => navigate("/businesses/new")}>
              <Icon name="plus" size="2.8rem" />
              New business
            </button>
          </div>
        )}
      </main>
    </div>
  );
}
