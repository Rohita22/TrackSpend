/** Loading with error and refresh states, where only the newest request may answer. No React. */
import { errorMessage, isAbort } from "./api";

export interface LoadState<T> {
  data: T | null;
  error: string | null;
  /** True until there is something to show. */
  loading: boolean;
  /** True while older data stays on screen and newer data is on its way. */
  refreshing: boolean;
}

export const initialLoad = { data: null, error: null, loading: true, refreshing: false } as const;

export function createLoader<T>(onState: (state: LoadState<T>) => void) {
  let state: LoadState<T> = initialLoad;
  let current: AbortController | null = null;
  const set = (next: LoadState<T>) => onState((state = next));

  return {
    async run(load: (signal: AbortSignal) => Promise<T>): Promise<void> {
      current?.abort();
      const mine = (current = new AbortController());
      const had = state.data !== null;
      set({ data: state.data, error: null, loading: !had, refreshing: had });
      try {
        const data = await load(mine.signal);
        if (mine === current) set({ data, error: null, loading: false, refreshing: false });
      } catch (error) {
        if (mine !== current || isAbort(error)) return;
        // Old numbers under a new filter would mislead, so they go.
        set({ data: null, error: errorMessage(error), loading: false, refreshing: false });
      }
    },
    cancel() {
      current?.abort();
      current = null;
    },
  };
}
