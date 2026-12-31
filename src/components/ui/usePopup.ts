"use client";
import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";

/** Presses that only closed a dropdown. A dialog must not also close on them. */
export const closedAPopup = new WeakSet<Event>();

interface PopupOptions {
  open: boolean;
  onClose: () => void;
  anchor: RefObject<HTMLElement | null>;
  /** Tallest the panel may get, in pixels. */
  maxHeight: number;
  matchWidth?: boolean;
}

/**
 * Places a panel in the browser's top layer, below its control or above it when there is more room there.
 * It can never be cut off by a dialog, a scrolling table or the window edge.
 */
export function usePopup({ open, onClose, anchor, maxHeight, matchWidth }: PopupOptions): RefObject<HTMLDivElement | null> {
  const panel = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });

  const place = () => {
    const p = panel.current, a = anchor.current;
    if (!p || !a) return;
    const box = a.getBoundingClientRect();
    p.style.minWidth = matchWidth ? `${Math.max(box.width, 180)}px` : "";
    // Measuring at full height sends the list back to its top, so its place is kept.
    const scrolled = p.scrollTop;
    p.style.maxHeight = "";
    const below = innerHeight - box.bottom - 14, above = box.top - 14;
    const wanted = Math.min(p.scrollHeight + 2, maxHeight), up = below < wanted && above > below;
    p.style.maxHeight = `${Math.min(wanted, up ? above : below)}px`;
    p.scrollTop = scrolled;
    p.style.setProperty("--pop-from", up ? "4px" : "-4px");
    p.style.left = `${Math.max(8, Math.min(box.left, innerWidth - p.offsetWidth - 8))}px`;
    p.style.top = `${up ? box.top - p.offsetHeight - 6 : box.bottom + 6}px`;
  };

  // After every render, because the list may have become longer or shorter.
  useLayoutEffect(() => {
    if (!open || !panel.current) return;
    const opening = !panel.current.matches(":popover-open");
    if (opening) panel.current.showPopover();
    place();
    // A long list opens at what is chosen.
    const chosen = opening && panel.current.querySelector<HTMLElement>('[role="option"][aria-selected="true"]');
    if (chosen) panel.current.scrollTop = chosen.offsetTop - (panel.current.clientHeight - chosen.offsetHeight) / 2;
  });

  useEffect(() => {
    if (!open) return;
    const press = (e: PointerEvent) => {
      const t = e.target as Node;
      if (panel.current?.contains(t) || anchor.current?.contains(t)) return;
      closedAPopup.add(e);
      close.current();
    };
    const scroll = (e: Event) => {
      if (panel.current?.contains(e.target as Node)) return;
      const box = anchor.current?.getBoundingClientRect();
      if (!box || box.bottom < 0 || box.top > innerHeight) close.current(); else place();
    };
    addEventListener("pointerdown", press, true);
    addEventListener("scroll", scroll, true);
    addEventListener("resize", place);
    return () => {
      removeEventListener("pointerdown", press, true);
      removeEventListener("scroll", scroll, true);
      removeEventListener("resize", place);
    };
  }, [open]);

  return panel;
}

export const popupPanel =
  "fixed inset-auto m-0 max-w-[calc(100vw-16px)] overflow-x-hidden overflow-y-auto overscroll-contain rounded-lg border border-line " +
  "bg-raised font-sans text-body text-ink shadow-pop motion-safe:animate-pop";
