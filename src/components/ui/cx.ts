/** Joins class names and drops empty ones. */
export const cx = (...names: (string | false | null | undefined)[]): string => names.filter(Boolean).join(" ");

/** The box shared by every field-like control. */
export const fieldBox =
  "min-h-10 md:min-h-9 w-full min-w-0 rounded-md border border-field bg-surface px-3 py-1.5 text-body text-ink " +
  "hover:border-muted disabled:opacity-45 aria-invalid:border-warn";
