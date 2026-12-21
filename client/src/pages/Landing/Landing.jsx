import { Link } from "react-router-dom";
import Logo from "../../components/Logo/Logo.jsx";
import Icon from "../../components/Icon/Icon.jsx";
import { BUSINESS_TYPES } from "../../config/businessTypes.js";
import "./landing.css";

const FEATURES = [
  { icon: "cart", title: "Fast register", text: "Search or scan, adjust quantities, take cash, M-Pesa, card or a mix, and print the receipt." },
  { icon: "sparkle", title: "Knows what's running low", text: "Watches how fast each item sells and tells you what to restock before you run out, and how much." },
  { icon: "users", title: "Staff accounts", text: "Owners, managers and cashiers each get their own login and only see what their role allows." },
  { icon: "chart", title: "Clear reports", text: "Revenue by day, best sellers, payment methods and sales per cashier, for any date range." },
];

export default function Landing() {
  return (
    <div className="landing">
      <header className="landing-nav">
        <Logo />
        <div className="row">
          <Link to="/signin" className="btn btn-ghost">Sign in</Link>
          <Link to="/signup" className="btn btn-primary">Get started</Link>
        </div>
      </header>

      <section className="hero">
        <div className="hero-copy">
          <span className="badge badge-primary">One POS for every kind of business</span>
          <h1>
            Run your till. <span>Let it tell you</span> what to restock.
          </h1>
          <p>
            WBT POS sets itself up around your business. Tell it whether you run a shop, a bar, a
            restaurant or a hotel, and a guided setup switches on exactly what you need.
          </p>
          <div className="row wrap">
            <Link to="/signup" className="btn btn-primary btn-lg">
              Create your business <Icon name="arrowRight" />
            </Link>
            <Link to="/signin" className="btn btn-lg">I have an account</Link>
          </div>
        </div>
        <div className="hero-card card" aria-hidden="true">
          <div className="hero-card-head">
            <strong>Running low</strong>
            <span className="badge badge-warning">3 items</span>
          </div>
          {[
            ["Sugar 1kg", "2 days left", "Reorder 18", "badge-danger"],
            ["Cooking Oil 1L", "4 days left", "Reorder 10", "badge-warning"],
            ["Bread 400g", "5 days left", "Reorder 24", "badge-warning"],
          ].map(([n, d, r, c]) => (
            <div className="hero-row" key={n}>
              <div>
                <strong>{n}</strong>
                <small>{d}</small>
              </div>
              <span className={`badge ${c}`}>{r}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="types">
        {Object.entries(BUSINESS_TYPES).map(([key, t]) => (
          <div className="type-tile" key={key}>
            <Icon name={t.icon} />
            <strong>{t.label}</strong>
            <small>{t.tagline}</small>
          </div>
        ))}
      </section>

      <section className="features">
        {FEATURES.map((f) => (
          <div className="feature" key={f.title}>
            <span className="feature-icon"><Icon name={f.icon} /></span>
            <h3>{f.title}</h3>
            <p>{f.text}</p>
          </div>
        ))}
      </section>

      <footer className="landing-foot">
        <Logo size="sm" />
        <span className="muted small">© {new Date().getFullYear()} WBT POS</span>
      </footer>
    </div>
  );
}
