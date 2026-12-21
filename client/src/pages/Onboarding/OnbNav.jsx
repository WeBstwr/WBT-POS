import { useNavigate } from "react-router-dom";
import Logo from "../../components/Logo/Logo.jsx";
import Icon from "../../components/Icon/Icon.jsx";
import useUserStore from "../../store/userStore.js";
import { signOut } from "../../utils/session.js";

export default function OnbNav() {
  const user = useUserStore((s) => s.user);
  const navigate = useNavigate();
  return (
    <header className="onb-nav">
      <Logo />
      <div className="row">
        <span className="muted small">{user?.email}</span>
        <button
          className="btn btn-ghost btn-sm"
          onClick={async () => {
            await signOut();
            navigate("/signin");
          }}
        >
          <Icon name="logout" /> Sign out
        </button>
      </div>
    </header>
  );
}
