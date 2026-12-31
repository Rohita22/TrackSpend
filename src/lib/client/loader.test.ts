import { describe, expect, it, vi } from "vitest";
import { createSignal } from "./changes";
import { createLoader, type LoadState } from "./loader";

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

describe("loader", () => {
  it("shows loading, then refreshing over old data, and lets only the newest request answer", async () => {
    const seen: LoadState<string>[] = [];
    const loader = createLoader<string>((s) => seen.push(s));
    await loader.run(async () => "one");
    expect(seen[0]).toMatchObject({ loading: true, data: null });
    expect(seen.at(-1)).toMatchObject({ data: "one", loading: false, refreshing: false });

    const slow = deferred<string>();
    let signal!: AbortSignal;
    const first = loader.run((s) => { signal = s; return slow.promise; });
    expect(seen.at(-1)).toMatchObject({ data: "one", loading: false, refreshing: true });
    await loader.run(async () => "three");
    expect(signal.aborted).toBe(true);
    slow.resolve("two");
    await first;
    expect(seen.at(-1)!.data).toBe("three");
  });

  it("reports errors and drops old data; cancelled work says nothing", async () => {
    const onState = vi.fn();
    const loader = createLoader<number>(onState);
    await loader.run(async () => 1);
    await loader.run(async () => { throw new Error("No such category."); });
    expect(onState).toHaveBeenLastCalledWith({ data: null, error: "No such category.", loading: false, refreshing: false });

    const slow = deferred<number>();
    const pending = loader.run(() => slow.promise);
    loader.cancel();
    const calls = onState.mock.calls.length;
    slow.reject(new Error("late"));
    await pending;
    expect(onState.mock.calls.length).toBe(calls);
  });

  it("tells every subscriber about a change until it leaves", () => {
    const signal = createSignal();
    const listener = vi.fn();
    const stop = signal.subscribe(listener);
    signal.emit();
    stop();
    signal.emit();
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
