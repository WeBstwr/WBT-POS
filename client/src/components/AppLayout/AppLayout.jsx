import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import Icon from "../Icon/Icon.jsx";
import Logo from "../Logo/Logo.jsx";
import { RoleBadge } from "../StatusBadge/StatusBadge.jsx";
import useUserStore from "../../store/userStore.js";
import useBusinessStore from "../../store/businessStore.js";
import { NAV_ITEMS } from "../../config/navigation.js";
import { hasModule, typeInfo } from "../../config/businessTypes.js";
import { initials } from "../../utils/format.js";
import { signOut } from "../../utils/session.js";
import "./appLayout.css";

export default function AppLayout() {
  const user = useUserStore((s) => s.user);
  const { business, role } = useBusinessStore();
  const [open, setOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => setOpen(false), [location.pathname]);

  const items = NAV_ITEMS.filter(
    (i) => i.roles.includes(role) && (!i.module || hasModule(business, i.module)),
  );

  const handleSignOut = async () => {
    await signOut();
    navigate("/signin");
  };

  return (
    <div className={`shell ${open ? "nav-open" : ""}`}>
      <aside className="sidebar no-print">
        <div className="sidebar-brand">
          <Logo light />
        </div>
        <button className="biz-switch" onClick={() => navigate("/businesses")} title="Switch business">
          <span className="biz-icon">
            <Icon name={typeInfo(business?.type).icon} />
          </span>
          <span className="biz-text">
            <strong>{business?.name}</strong>
            <small>{typeInfo(business?.type).label}</small>
          </span>
          <Icon name="switch" className="biz-switch-icon" />
        </button>
        <nav className="nav">
          {items.map((i) => (
            <NavLink key={i.to} to={i.to} end={i.end} className="nav-link">
              <Icon name={i.icon} />
              <span>{i.label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-foot">
          <button className="nav-link" onClick={handleSignOut}>
            <Icon name="logout" />
            <span>Sign out</span>
          </button>
        </div>
      </aside>
      <div className="nav-scrim no-print" onClick={() => setOpen(false)} />

      <div className="main">
        <header className="topbar no-print">
          <button className="btn btn-ghost btn-icon menu-btn" onClick={() => setOpen(true)} aria-label="Open menu">
            <Icon name="menu" />
          </button>
          <div className="topbar-title">{business?.name}</div>
          <div className="topbar-user">
            <div className="user-meta">
              <strong>{user?.fullName}</strong>
              <RoleBadge role={role} />
            </div>
            <span className="avatar">{initials(user?.fullName)}</span>
          </div>
        </header>
        <main className="content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
