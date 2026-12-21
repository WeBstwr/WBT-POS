import { useEffect, useState } from "react";
import { Navigate, Outlet, useLocation, useNavigate } from "react-router-dom";
import useUserStore from "../../store/userStore.js";
import useBusinessStore from "../../store/businessStore.js";
import { api } from "../../utils/api.js";
import { clearLocalSession } from "../../utils/session.js";
import { hasModule } from "../../config/businessTypes.js";
import Icon from "../Icon/Icon.jsx";

// Checks the session with the server once on load and whenever a 401 comes back.
export function SessionSync() {
  const navigate = useNavigate();
  const { user, setUser } = useUserStore();
  const { setCurrent, clearBusiness } = useBusinessStore();

  useEffect(() => {
    const onUnauthorized = () => {
      if (!useUserStore.getState().user) return;
      clearLocalSession();
      navigate("/signin", { replace: true });
    };
    window.addEventListener("wbt:unauthorized", onUnauthorized);
    return () => window.removeEventListener("wbt:unauthorized", onUnauthorized);
  }, [navigate]);

  useEffect(() => {
    if (!user) return;
    api("/api/auth/me").then((res) => {
      if (!res.success) return; // 401 is handled by the listener above
      setUser(res.data.user);
      if (res.data.business) setCurrent(res.data.business, res.data.role);
      else clearBusiness();
    });
    // run once per sign-in
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  return null;
}

export function RequireAuth() {
  const user = useUserStore((s) => s.user);
  const location = useLocation();
  if (!user) return <Navigate to="/signin" replace state={{ from: location.pathname }} />;
  return <Outlet />;
}

// Only bounces users who were already signed in when they landed here, so the
// sign-in / sign-up pages can navigate themselves after a successful submit.
export function RequireGuest() {
  const [signedInOnArrival] = useState(() => Boolean(useUserStore.getState().user));
  const business = useBusinessStore((s) => s.business);
  if (signedInOnArrival) return <Navigate to={business ? "/app" : "/businesses"} replace />;
  return <Outlet />;
}

export function RequireBusiness() {
  const business = useBusinessStore((s) => s.business);
  if (!business) return <Navigate to="/businesses" replace />;
  return <Outlet />;
}

// Wraps a page: checks role and module before rendering it.
export function Gate({ roles, module, children }) {
  const { business, role } = useBusinessStore();
  if (roles && !roles.includes(role)) {
    return <Blocked title="No access" text="Your role doesn't have access to this page. Ask the business owner if you need it." />;
  }
  if (module && !hasModule(business, module)) {
    return <Blocked title="Module turned off" text="This module is switched off for your business. The owner can turn it on in Settings." />;
  }
  return children;
}

function Blocked({ title, text }) {
  return (
    <div className="page">
      <div className="card empty">
        <Icon name="lock" />
        <h3>{title}</h3>
        <p>{text}</p>
      </div>
    </div>
  );
}
