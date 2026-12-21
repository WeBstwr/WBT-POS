import { useCallback, useEffect, useRef, useState } from "react";

// Runs an api() call and tracks loading / data / error. Re-runs when deps change.
// reload() re-runs it and returns a promise that settles when the new data is in.
export function useAsync(fn, deps) {
  const [state, setState] = useState({ loading: true, data: null, error: "" });
  const [tick, setTick] = useState(0);
  const waiters = useRef([]);

  useEffect(() => {
    let alive = true;
    setState((s) => ({ ...s, loading: true }));
    fn().then((res) => {
      if (!alive) return;
      setState({ loading: false, data: res.success ? res.data : null, error: res.success ? "" : res.message });
      waiters.current.splice(0).forEach((resolve) => resolve(res));
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);

  const reload = useCallback(
    () =>
      new Promise((resolve) => {
        waiters.current.push(resolve);
        setTick((t) => t + 1);
      }),
    [],
  );
  const setData = useCallback((data) => setState((s) => ({ ...s, data })), []);

  return { ...state, reload, setData };
}
