import "./logo.css";

export default function Logo({ light = false, size = "md" }) {
  return (
    <span className={`logo logo-${size} ${light ? "logo-light" : ""}`}>
      <svg viewBox="0 0 32 32" className="logo-mark" aria-hidden="true">
        <rect width="32" height="32" rx="8" fill="var(--primary)" />
        <path d="M8 10h16v3H8zM8 15h10v3H8zM8 20h16v3H8z" fill="#fff" />
        <circle cx="23" cy="16.5" r="2" fill="var(--accent)" />
      </svg>
      <span className="logo-text">
        WBT <span>POS</span>
      </span>
    </span>
  );
}
