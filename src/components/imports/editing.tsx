"use client";
/** Rows of an unsaved upload: they read like any table, and turn into fields when pressed. */
import Decimal from "decimal.js";
import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { AmountField, Button, cx, DateField, Dialog, Dropdown, Field, Table, TBody, Td, TextField, Th, THead, Tr } from "@/components/ui";
import { fieldBox } from "@/components/ui/cx";
import { Problem } from "@/components/transactions/parts";
import type { ParsedStatement } from "@/shared/types";

export type Values = Record<string, string | number | null>;

export interface FieldSpec {
  key: string;
  label: string;
  /** "money" is zero or more, "signed" may be negative, "decimal" is a quantity kept as text. */
  kind: "date" | "text" | "area" | "money" | "signed" | "decimal" | "choice";
  options?: { value: string; label: string }[];
  optional?: boolean;
  /** For "money": zero is not enough. */
  aboveZero?: boolean;
}

export interface Draft {
  /** "row 3", for headings and screen readers. */
  name: string;
  fields: FieldSpec[];
  values: Values;
  /** The whole statement with these values in. */
  apply: (values: Values) => ParsedStatement;
}

export interface EditRow extends Draft {
  key: string | number;
  cells: ReactNode[];
  bad?: boolean;
  remove?: () => ParsedStatement;
  /** A new row just before this one. */
  insert?: () => Draft;
}

export interface Editor {
  /** What is being edited now; only one thing at a time. */
  open: string | null;
  setOpen: (id: string | null) => void;
  /** Sends the corrected statement. False when it was refused. */
  save: (next: ParsedStatement) => Promise<boolean>;
  busy: boolean;
  error: string | null;
}

/** `typed` is what stands in an amount field, which gives no value for text it cannot read. */
function problem(field: FieldSpec, value: Values[string] | undefined, typed = ""): string | null {
  if (value === null || value === undefined || (typeof value === "string" && !value.trim())) {
    if (field.optional && !typed.trim()) return null;
    return field.kind === "money" || field.kind === "signed" ? "Type an amount such as 4.50." : "Fill this in.";
  }
  if (field.aboveZero && Number(value) <= 0) return "Give an amount above zero.";
  if (field.kind === "decimal") {
    try {
      if (!new Decimal(String(value).trim()).isFinite()) return "Type a number.";
    } catch {
      return "Type a number.";
    }
  }
  return null;
}

/** The fields of one row. Enter is Done, Escape is Cancel. */
export function RowForm({ draft, editor, onClose, extra }: {
  draft: Draft; editor: Editor; onClose: () => void; extra?: ReactNode;
}) {
  const [values, setValues] = useState(draft.values);
  const [tried, setTried] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const typed = useRef<Record<string, string>>({});
  const prefix = useId();
  useEffect(() => { form.current?.querySelector<HTMLElement>("input, textarea, [role=combobox]")?.focus(); }, []);

  const set = (key: string, value: Values[string]) => setValues((v) => ({ ...v, [key]: value }));
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setTried(true);
    if (draft.fields.some((f) => problem(f, values[f.key], typed.current[f.key]))) return;
    const clean = Object.fromEntries(draft.fields.map((f) => {
      const v = values[f.key] ?? null;
      return [f.key, f.kind === "decimal" && typeof v === "string" ? v.trim() : v];
    }));
    if (await editor.save(draft.apply({ ...values, ...clean }))) onClose();
  };
  const keys = (e: KeyboardEvent<HTMLFormElement>) => {
    // A dropdown or calendar that was open has already used the key.
    if (e.key === "Escape" && !e.defaultPrevented) { e.preventDefault(); onClose(); }
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); form.current?.requestSubmit(); }
  };

  return (
    <form ref={form} noValidate aria-label={`Correct ${draft.name}`} onSubmit={submit} onKeyDown={keys} className="py-3 font-normal">
      <div className="grid grid-cols-2 gap-x-4 gap-y-3 @2xl:grid-cols-4">
        {draft.fields.map((f) => {
          const id = `${prefix}${f.key}`;
          const value = values[f.key] ?? null;
          const error = tried ? problem(f, value, typed.current[f.key]) : null;
          if (f.kind === "money" || f.kind === "signed") {
            return <AmountField key={f.key} label={f.label} value={value as number | null} allowNegative={f.kind === "signed"}
              error={error} onInput={(e) => { typed.current[f.key] = e.currentTarget.value; }} onChange={(cents) => set(f.key, cents)} />;
          }
          if (f.kind === "date") {
            return (
              <Field key={f.key} label={f.label} htmlFor={id} error={error}>
                <DateField id={id} label={f.label} value={value as string | null} onChange={(d) => set(f.key, d)} className="w-full" />
              </Field>
            );
          }
          if (f.kind === "choice") {
            return (
              <Field key={f.key} label={f.label} htmlFor={id} error={error}>
                <Dropdown id={id} label={f.label} options={f.options!} value={value as string | null} onChange={(v) => set(f.key, v)} className="w-full" />
              </Field>
            );
          }
          if (f.kind === "area") {
            return (
              <Field key={f.key} label={f.label} htmlFor={id} error={error} className="col-span-full">
                <textarea id={id} value={String(value ?? "")} onChange={(e) => set(f.key, e.target.value)} spellCheck={false}
                  rows={Math.min(10, Math.max(3, String(value ?? "").split("\n").length))}
                  className={cx(fieldBox, "w-full py-2 font-mono text-small whitespace-pre")} />
              </Field>
            );
          }
          return <TextField key={f.key} label={f.label} value={String(value ?? "")} error={error} onChange={(t) => set(f.key, t)}
            inputMode={f.kind === "decimal" ? "decimal" : undefined} />;
        })}
      </div>
      <Problem text={editor.error} className="mt-3" />
      <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2">
        <Button type="submit" busy={editor.busy}>Done</Button>
        <Button variant="quiet" onClick={onClose}>Cancel</Button>
        {extra}
      </div>
    </form>
  );
}

/** Once the fields are gone, focus goes back to whatever opened them (it is drawn anew, so it is looked up). */
function useReturnFocus(open: boolean) {
  const box = useRef<HTMLDivElement>(null);
  const from = useRef("");
  const was = useRef(open);
  useEffect(() => {
    if (was.current && !open && (!document.activeElement || document.activeElement === document.body)) {
      box.current?.querySelector<HTMLElement>(`[data-opens="${from.current}"]`)?.focus();
    }
    was.current = open;
  }, [open]);
  return { box, remember: (key: string) => { from.current = key; } };
}

/** Figures that are not in a table, such as the opening balance. */
export function Figures({ id, button, draft, editor }: { id: string; button: string; draft: Draft; editor: Editor }) {
  const open = editor.open === id;
  const focus = useReturnFocus(open);
  return (
    <div ref={focus.box} className="@container mb-2">
      {open ? <RowForm draft={draft} editor={editor} onClose={() => editor.setOpen(null)} />
        : <Button variant="link" data-opens="figures" onClick={() => { focus.remember("figures"); editor.setOpen(id); }}>{button}</Button>}
    </div>
  );
}

export function RowsTable({ id, label, columns, rows, add, editor }: {
  id: string;
  label: string;
  columns: [string, boolean?][];
  rows: EditRow[];
  /** A new row at the end. */
  add?: () => Draft;
  /** null once the statement is saved. */
  editor: Editor | null;
}) {
  const [adding, setAdding] = useState<{ at: number; draft: Draft } | null>(null);
  const [removing, setRemoving] = useState<EditRow | null>(null);
  const mine = editor?.open?.startsWith(`${id}:`) ? editor.open.slice(id.length + 1) : null;
  const focus = useReturnFocus(mine !== null);
  const close = () => { setAdding(null); editor?.setOpen(null); };
  const open = (key: string) => { focus.remember(key); editor!.setOpen(`${id}:${key}`); };

  const form = (draft: Draft, extra?: ReactNode) => (
    <tr className="border-t border-hairline bg-sunken">
      <td colSpan={columns.length}>
        {/* As wide as what is on screen, also when the table scrolls sideways. */}
        <div className="sticky left-0 w-[100cqw] px-3"><RowForm draft={draft} editor={editor!} onClose={close} extra={extra} /></div>
      </td>
    </tr>
  );
  const adder = editor && mine === "new" && adding;

  return (
    <div ref={focus.box} className="@container">
      <Table label={label}>
        <THead>{columns.map(([name, num]) => <Th key={name} num={num}>{name}</Th>)}</THead>
        <TBody>
          {rows.map((r, index) => (
            <RowGroup key={r.key}>
              {adder && adding.at === index && form(adding.draft)}
              {editor && mine === String(r.key) ? form(r, <>
                {r.insert && <Button variant="quiet" onClick={() => { setAdding({ at: index, draft: r.insert!() }); editor.setOpen(`${id}:new`); }}>Add a row above</Button>}
                {r.remove && <Button variant="quiet" className="text-warn" onClick={() => setRemoving(r)}>Remove row</Button>}
              </>) : (
                <Tr bad={r.bad} className={editor ? "cursor-pointer hover:bg-hover" : undefined}
                  onClick={editor ? () => { if (!window.getSelection()?.toString()) open(String(r.key)); } : undefined}>
                  {r.cells.map((cell, i) => (
                    <Td key={columns[i]![0]} num={columns[i]![1]} className="align-top">
                      {i === 0 && editor ? <button type="button" data-opens={r.key} aria-label={`Correct ${r.name}`} className="text-left">{cell}</button> : cell}
                    </Td>
                  ))}
                </Tr>
              )}
            </RowGroup>
          ))}
          {adder && adding.at === rows.length && form(adding.draft)}
        </TBody>
      </Table>
      {rows.length === 0 && !adder && <p className="border-t border-hairline py-2 text-muted">No rows.</p>}
      {editor && add && (
        <Button variant="link" className="mt-1" data-opens="new" onClick={() => { focus.remember("new"); setAdding({ at: rows.length, draft: add() }); editor.setOpen(`${id}:new`); }}>
          Add a row
        </Button>
      )}
      {removing && editor && (
        <Dialog open size="small" title={`Remove ${removing.name}?`} onClose={() => setRemoving(null)}
          footer={<>
            <Button variant="quiet" onClick={() => setRemoving(null)}>Cancel</Button>
            <Button variant="danger" busy={editor.busy} onClick={async () => {
              if (await editor.save(removing.remove!())) { setRemoving(null); close(); }
            }}>Remove</Button>
          </>}>
          <p>It will not be saved with this upload. Your PDF is not changed.</p>
          <Problem text={editor.error} className="mt-3" />
        </Dialog>
      )}
    </div>
  );
}

const RowGroup = ({ children }: { children: ReactNode }) => <>{children}</>;
