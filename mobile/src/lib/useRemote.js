import { useCallback, useEffect, useRef, useState } from "react";
import { useFocusEffect } from "@react-navigation/native";

import { errorMessage } from "../api/endpoints";

/**
 * Loads data from the server when the screen opens and again each time it
 * comes back into view (so a change made on another screen shows up).
 * `refresh()` is for pull-to-refresh. Only the latest call's result is kept.
 */
export const useRemote = (load, deps) => {
  const [state, setState] = useState({ data: undefined, error: null, loading: true, refreshing: false });
  const latest = useRef(0);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const loader = useCallback(load, deps);

  const run = useCallback(
    async (mode) => {
      const call = ++latest.current;
      setState((s) => ({ ...s, loading: mode === "load" && s.data === undefined, refreshing: mode === "refresh" }));
      try {
        const data = await loader();
        if (mounted.current && call === latest.current) setState({ data, error: null, loading: false, refreshing: false });
      } catch (error) {
        if (mounted.current && call === latest.current) {
          setState((s) => ({ ...s, error: errorMessage(error), loading: false, refreshing: false }));
        }
      }
    },
    [loader]
  );

  useFocusEffect(
    useCallback(() => {
      run("load");
    }, [run])
  );

  return { ...state, refresh: () => run("refresh"), reload: () => run("load") };
};
