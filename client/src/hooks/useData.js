import { useEffect, useCallback, useRef, useState } from "react";
import { useSelector } from "react-redux";
import { request, errorText, showError } from "../store";
import { readCachedValue, writeCachedValue } from "../services/localCache";

export function useData(url, initial = []) {
  const userId = useSelector((state) => state.user?._id || "");
  const [data, setData] = useState(initial);
  const [loading, setLoading] = useState(Boolean(url));
  const [error, setError] = useState("");
  const active = useRef(null);

  const reload = useCallback(() => {
    if (!url) return;
    if (active.current?.url !== url) active.current = { url, loaded: false };
    const state = active.current;
    if (state.pending) {
      state.queued = true;
      return state.pending;
    }
    if (!state.loaded) setLoading(true);
    state.pending = (async () => {
      do {
        state.queued = false;
        try {
          const result = await request("get", url);
          if (active.current !== state) return;
          setData(result);
          setError("");
          state.loaded = true;
          if (userId) writeCachedValue(userId, `data:${url}`, result);
        } catch (err) {
          if (active.current === state && !state.loaded) {
            setError(errorText(err));
          }
        } finally {
          if (active.current === state) setLoading(false);
        }
      } while (state.queued && active.current === state);
    })().finally(() => {
      state.pending = null;
    });
    return state.pending;
  }, [url, userId]);

  useEffect(() => {
    let cancelled = false;
    if (!url) {
      active.current = null;
      setLoading(false);
      return () => {
        cancelled = true;
      };
    }
    if (userId) {
      readCachedValue(userId, `data:${url}`).then((cached) => {
        if (
          cancelled ||
          cached === null ||
          cached === undefined ||
          active.current?.url !== url ||
          active.current?.loaded
        ) {
          return;
        }
        setData(cached);
        setLoading(false);
        if (active.current) active.current.loaded = true;
      });
    }
    reload();
    return () => {
      cancelled = true;
      active.current = null;
    };
  }, [reload, url, userId]);

  return { data, setData, loading, error, reload };
}

export async function action(method, url, data, reload) {
  try {
    const result = await request(method, url, data);
    await reload?.();
    return result;
  } catch (err) {
    showError(err);
    throw err;
  }
}
