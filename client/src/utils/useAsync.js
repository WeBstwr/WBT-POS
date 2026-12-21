import { useEffect, useState } from "react";

// Runs an api() call and tracks loading / data / error. Re-runs when deps change or reload() is called.
export function useAsync(fn, deps) {
  const [state, setState] = useState({ loading: true, data: null, error: "" });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    setState((s) => ({ ...s, loading: true }));
    fn().then((res) => {
      if (!alive) return;
      setState({ loading: false, data: res.success ? res.data : null, error: res.success ? "" : res.message });
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);
  return { ...state, reload: () => setTick((t) => t + 1), setData: (data) => setState((s) => ({ ...s, data })) };
}
