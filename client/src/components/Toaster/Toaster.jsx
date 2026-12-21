import useToastStore from "../../store/toastStore.js";
import Icon from "../Icon/Icon.jsx";
import "./toaster.css";

const ICONS = { success: "check", error: "alert", info: "sparkle" };

export default function Toaster() {
  const { toasts, dismiss } = useToastStore();
  return (
    <div className="toaster no-print" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast toast-${t.type}`} onClick={() => dismiss(t.id)} role="status">
          <Icon name={ICONS[t.type]} />
          <span>{t.message}</span>
        </div>
      ))}
    </div>
  );
}
