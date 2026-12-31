"use client";
import { useEffect, useRef, useSyncExternalStore } from "react";

export interface ToastOptions { /** One step the user can take from the message, such as "Undo". */ action?: { label: string; run: () => void } }
interface Message extends ToastOptions { id: number; text: string }

let current: Message | null = null, count = 0;
const listeners = new Set<() => void>();
const set = (next: Message | null) => { current = next; listeners.forEach((run) => run()); };
const subscribe = (run: () => void) => { listeners.add(run); return () => { listeners.delete(run); }; };

/** Shows one short message at the bottom, in place of the one before it. Inside a dialog, write the message in the dialog instead. */
export function toast(text: string, options: ToastOptions = {}): void {
  set({ id: ++count, text, ...options });
}

/** Put this once in the root layout. */
export function Toaster() {
  const message = useSyncExternalStore(subscribe, () => current, () => null);
  const box = useRef<HTMLDivElement>(null), paused = useRef(false);
  useEffect(() => {
    const el = box.current;
    if (!el || !message) return;
    if (el.matches(":popover-open")) el.hidePopover();
    paused.current = false; // the last message may have gone while the pointer was on it
    el.showPopover(); // again each time, so it lies above a dialog that opened later
    const end = () => { if (paused.current) timer = setTimeout(end, 1000); else if (current?.id === message.id) set(null); };
    let timer = setTimeout(end, message.action ? 8000 : 4000);
    return () => clearTimeout(timer);
  }, [message]);
  return (
    <>
      <div role="status" className="sr-only">{message?.text}</div>
      {message && (
        <div ref={box} popover="manual" onPointerEnter={() => { paused.current = true; }} onPointerLeave={() => { paused.current = false; }}
          className="fixed inset-auto bottom-6 left-1/2 m-0 w-max max-w-[calc(100vw-32px)] -translate-x-1/2 items-center gap-4 rounded-md bg-tip px-4 py-2.5 text-tip-ink shadow-pop [--pop-from:8px] motion-safe:animate-pop open:flex">
          <span aria-hidden>{message.text}</span>
          {message.action && <button type="button" className="font-semibold underline underline-offset-3" onClick={() => { message.action!.run(); set(null); }}>{message.action.label}</button>}
        </div>
      )}
    </>
  );
}
