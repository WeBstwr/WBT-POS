import Logo from "../../components/Logo/Logo.jsx";
import Icon from "../../components/Icon/Icon.jsx";

export default function AuthSide() {
  return (
    <aside className="auth-side">
      <Logo light size="lg" />
      <div>
        <h2>
          One point of sale, <span>shaped to your business.</span>
        </h2>
        <p>Shops, bars, restaurants and hotels: pick yours and WBT POS sets up the rest with you.</p>
      </div>
      <div className="auth-points">
        <div><Icon name="check" /> Cash, M-Pesa, card and split payments</div>
        <div><Icon name="check" /> Low-stock alerts with reorder suggestions</div>
        <div><Icon name="check" /> Staff logins with roles</div>
      </div>
    </aside>
  );
}
