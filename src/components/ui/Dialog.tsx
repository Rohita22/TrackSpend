"use client";
import { useEffect, useId, useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import { IconButton } from "./Button";
import { cx } from "./cx";
import { useMediaQuery } from "./useMediaQuery";
import { closedAPopup } from "./usePopup";

const FOCUSABLE = "button:not(:disabled), input:not(:disabled), textarea:not(:disabled), a[href], summary, [tabindex='0']";

interface ModalProps {
  onClose: () => void;
  labelledBy: string;
  escapeLeavesField?: boolean;
  className: string;
  children: ReactNode;
}

/** A native modal dialog: everything behind it is out of reach, focus stays inside and goes back when it closes. */
function Modal({ onClose, labelledBy, escapeLeavesField, className, children }: ModalProps) {
  const box = useRef<HTMLDialogElement>(null), pressedOutside = useRef(false);
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });

  useLayoutEffect(() => {
    const d = box.current!;
    d.showModal();
    (d.querySelector<HTMLElement>("[data-autofocus]") ?? d).focus({ preventScroll: true });
    // The browser may close a dialog by itself on a second Escape. Then the page has to know.
    const closed = () => { if (d.isConnected && !d.open) close.current(); };
    d.addEventListener("close", closed);
    return () => { d.removeEventListener("close", closed); d.close(); };
  }, []);

  const onKeyDown = (e: KeyboardEvent<HTMLDialogElement>) => {
    const target = e.target as HTMLElement, d = e.currentTarget;
    // Used by a dropdown already, or meant for a dialog on top of this one.
    if (e.defaultPrevented || target.closest("dialog") !== d) return;
    if (e.key === "Escape") {
      e.preventDefault();
      if (escapeLeavesField && target.matches("input, textarea")) d.focus({ preventScroll: true });
      else onClose();
    }
    if (e.key === "Tab") {
      const all = [...d.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.tabIndex >= 0 && x.checkVisibility() && x.closest("dialog") === d);
      const first = all[0], last = all.at(-1);
      if (!first || !last) return e.preventDefault();
      if (e.shiftKey && (target === first || target === d)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && target === last) { e.preventDefault(); first.focus(); }
    }
  };
  return (
    <dialog ref={box} tabIndex={-1} aria-labelledby={labelledBy} onKeyDown={onKeyDown}
      onCancel={(e) => { if (e.target === e.currentTarget) { e.preventDefault(); onClose(); } }}
      onPointerDown={(e) => { pressedOutside.current = e.target === e.currentTarget && !closedAPopup.has(e.nativeEvent); }}
      onClick={(e) => { if (e.target === e.currentTarget && pressedOutside.current) onClose(); }}
      className={cx("max-w-none border-0 bg-surface p-0 text-ink outline-none", className)}>
      {children}
    </dialog>
  );
}

export interface DialogProps {
  open: boolean;
  /** Called by the cross, Escape and a press outside. */
  onClose: () => void;
  title: ReactNode;
  /** "small" for a question, "medium" for a form or the upload, "large" for the review card and the summary. */
  size?: "small" | "medium" | "large";
  /** A quiet title, such as "12 of 31" on the review card, where the content is the headline. */
  quietTitle?: boolean;
  /** Stays in view at the bottom while the content scrolls. Buttons go here, the main one last. */
  footer?: ReactNode;
  /** Escape in a text field first leaves the field, and only the next Escape closes. */
  escapeLeavesField?: boolean;
  children: ReactNode;
}

const SIZES = { small: "md:w-110", medium: "md:w-155", large: "md:w-240" };

export function Dialog({ open, ...rest }: DialogProps) {
  return open ? <OpenDialog {...rest} /> : null;
}

function OpenDialog({ onClose, title, size = "medium", quietTitle, footer, escapeLeavesField, children }: Omit<DialogProps, "open">) {
  const titleId = useId();
  return (
    <Modal onClose={onClose} labelledBy={titleId} escapeLeavesField={escapeLeavesField}
      className={cx("m-auto mb-0 max-h-[calc(100dvh-14px)] w-full rounded-t-xl shadow-dialog motion-safe:animate-dialog md:mb-auto md:max-h-[calc(100dvh-24px)] md:max-w-[calc(100vw-32px)] md:rounded-xl open:flex open:flex-col", SIZES[size])}>
      <header className="flex flex-none items-center justify-between gap-3 px-4 pt-4 pb-2 md:px-7.5 md:pt-5">
        <h2 id={titleId} className={quietTitle ? "text-body font-medium text-muted" : "text-dialog tracking-tight"}>{title}</h2>
        <IconButton icon="close" label="Close" onClick={onClose} className="-mr-2" />
      </header>
      <div className="min-h-0 flex-1 scroll-pb-4 overflow-y-auto overscroll-contain px-4 pb-5 md:px-7.5">{children}</div>
      {footer && <footer className="flex flex-none flex-wrap items-center justify-end gap-x-5 gap-y-1 border-t border-hairline px-4 py-3 md:px-7.5">{footer}</footer>}
    </Modal>
  );
}

export interface SidePanelProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  subtitle?: ReactNode;
  /** From 1280px wide it sits beside the page and the page stays usable. Below that, and without this, it covers the page. */
  dock?: boolean;
  children: ReactNode;
}

/** The transactions behind a number, or the details of one transaction. */
export function SidePanel({ open, dock, ...rest }: SidePanelProps) {
  const wide = useMediaQuery("(min-width: 1280px)");
  if (!open) return null;
  return dock && wide ? <DockedPanel {...rest} /> : <DrawerPanel {...rest} />;
}

type PanelBody = Omit<SidePanelProps, "open" | "dock">;
function PanelContent({ onClose, title, subtitle, children, titleId }: PanelBody & { titleId: string }) {
  return (
    <>
      <header className="relative pr-10">
        <h2 id={titleId} className="text-[1.125rem] leading-tight tracking-tight">{title}</h2>
        {subtitle && <p className="mt-0.5 text-muted">{subtitle}</p>}
        <IconButton icon="close" label="Close" onClick={onClose} className="absolute -top-1.5 -right-2" />
      </header>
      <div className="mt-4">{children}</div>
    </>
  );
}
function DockedPanel(p: PanelBody) {
  const titleId = useId();
  return (
    <aside aria-labelledby={titleId} className="sticky top-0 h-dvh w-85 flex-none overflow-y-auto border-l border-hairline bg-canvas px-5.5 py-6.5 motion-safe:animate-panel"
      onKeyDown={(e) => { if (e.key === "Escape" && !e.defaultPrevented) { e.preventDefault(); p.onClose(); } }}>
      <PanelContent {...p} titleId={titleId} />
    </aside>
  );
}
function DrawerPanel(p: PanelBody) {
  const titleId = useId();
  return (
    <Modal onClose={p.onClose} labelledBy={titleId} className="my-0 mr-0 ml-auto h-dvh max-h-none w-[min(440px,100vw)] overflow-y-auto rounded-l-lg shadow-dialog motion-safe:animate-panel">
      <div className="min-h-full px-4 py-5 md:px-6 md:py-6"><PanelContent {...p} titleId={titleId} /></div>
    </Modal>
  );
}
