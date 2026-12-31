"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { changes } from "./changes";
import { createLoader, initialLoad, type LoadState } from "./loader";

export type Loaded<T> = LoadState<T> & { refresh: () => void };

/**
 * Loads on mount, when `key` changes, and after any change in the app. `key` must name everything `load`
 * depends on; null loads nothing.
 */
export function useLoad<T>(key: string | null, load: (signal: AbortSignal) => Promise<T>): Loaded<T> {
  const [state, setState] = useState<LoadState<T>>(initialLoad);
  const loader = useRef<ReturnType<typeof createLoader<T>> | null>(null);
  const latest = useRef(load);
  latest.current = load;

  const refresh = useCallback(() => {
    loader.current ??= createLoader<T>(setState);
    void loader.current.run((signal) => latest.current(signal));
  }, []);

  useEffect(() => {
    if (key === null) return;
    refresh();
    const stop = changes.subscribe(refresh);
    return () => {
      stop();
      loader.current?.cancel();
    };
  }, [key, refresh]);

  return { ...state, refresh };
}
