"use client";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { PageHeader } from "@/components/shell";
import {
  Button, CategoryIcon, ColorSwatches, Dialog, Dropdown, ErrorState, Field, NEW_CATEGORY_SLOTS, nextCategoryColor,
  Segmented, TextField, toast,
} from "@/components/ui";
import { categoryOption, Loading, Problem, useSave } from "@/components/transactions/parts";
import { api } from "@/lib/client/api";
import { plural } from "@/lib/client/format";
import { useCategories } from "@/lib/client/queries";
import { useLoad } from "@/lib/client/useLoad";
import { transactionsHref } from "@/lib/client/urlState";
import type { Category, CategoryKind } from "@/shared/types";

const GROUPS: { kind: CategoryKind; title: string }[] = [{ kind: "spending", title: "Spending" }, { kind: "income", title: "Money in" }];
const PAGE = 10000;

/** How many transactions use each category; a split one counts for each of its parts. */
const useCounts = () => useLoad("category counts", async (signal) => {
  const counts = new Map<number, number>();
  for (let offset = 0; ; offset += PAGE) {
    const { rows, total } = await api.listTransactions({}, { limit: PAGE, offset }, signal);
    for (const row of rows) {
      const ids = row.splits.length ? new Set(row.splits.map((s) => s.categoryId)) : [row.categoryId];
      for (const id of ids) if (id !== null) counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    if (offset + PAGE >= total) return counts;
  }
});

export function CategoriesScreen() {
  const categories = useCategories();
  const counts = useCounts();
  const [openId, setOpenId] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const [archived, setArchived] = useState(false);
  const error = categories.error ?? counts.error;
  const all = categories.data;
  const open = all?.find((c) => c.id === openId);
  const hidden = all?.filter((c) => c.archived) ?? [];

  const grid = (list: Category[]) => (
    <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(210px,100%),1fr))] gap-x-4 gap-y-1">
      {list.map((c) => (
        <li key={c.id}>
          <button type="button" onClick={() => setOpenId(c.id)} className="flex w-full items-center gap-3 rounded-md p-2 text-left hover:bg-hover">
            <CategoryIcon category={c} size={46} />
            <span className="min-w-0 leading-tight">
              <span className="block wrap-anywhere">{c.name}</span>
              <span className="block text-small text-muted">{counts.data ? plural(counts.data.get(c.id) ?? 0, "transaction") : ""}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );

  return (
    <>
      <PageHeader title="Categories">{all && <Button onClick={() => setAdding(true)}>Add a category</Button>}</PageHeader>
      {error ? <ErrorState message={error} onRetry={() => { categories.refresh(); counts.refresh(); }} />
        : !all ? <Loading rows={8} /> : (
          <div className="space-y-11">
            {GROUPS.map((g) => (
              <section key={g.kind} aria-label={g.title}>
                <h2 className="mb-3 text-body">{g.title}</h2>
                {grid(all.filter((c) => c.kind === g.kind && !c.archived))}
              </section>
            ))}
            {hidden.length > 0 && (
              <section aria-label="Archived">
                <Button variant="link" aria-expanded={archived} onClick={() => setArchived(!archived)}>
                  {archived ? "Hide archived" : `Show archived (${hidden.length})`}
                </Button>
                {archived && <div className="mt-3">{grid(hidden)}</div>}
              </section>
            )}
          </div>
        )}
      {open && <EditCategory key={open.id} category={open} all={all!} onClose={() => setOpenId(null)} />}
      {adding && all && <NewCategory all={all} onClose={() => setAdding(false)} />}
    </>
  );
}

function NewCategory({ all, onClose }: { all: Category[]; onClose: () => void }) {
  const [name, setName] = useState("");
  const [kind, setKind] = useState<CategoryKind>("spending");
  const [color, setColor] = useState(() => nextCategoryColor(all));
  const save = useSave();
  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!name.trim()) return save.setError("Give the category a name.");
    if (await save.run(() => api.createCategory({ name: name.trim(), kind, color }))) {
      toast(`Added ${name.trim()}.`);
      onClose();
    }
  };
  return (
    <Dialog open onClose={onClose} size="small" title="Add a category"
      footer={<>
        <Button variant="quiet" onClick={onClose}>Cancel</Button>
        <Button variant="primary" busy={save.busy} notReady={!name.trim()} onClick={() => void submit()}>Add category</Button>
      </>}>
      <form onSubmit={submit} className="space-y-4">
        <Segmented label="Group" value={kind} onChange={setKind}
          options={[{ value: "spending", label: "Spending" }, { value: "income", label: "Money in" }]} />
        <TextField label="Name" value={name} onChange={setName} data-autofocus maxLength={200} />
        <ColorSwatches colors={NEW_CATEGORY_SLOTS} value={color} onChange={setColor} />
        <Problem text={save.error} />
      </form>
    </Dialog>
  );
}

function EditCategory({ category: c, all, onClose }: { category: Category; all: Category[]; onClose: () => void }) {
  const [name, setName] = useState(c.name);
  const [color, setColor] = useState(c.color);
  const [mergeId, setMergeId] = useState<number | null>(null);
  const save = useSave();
  const fixed = c.systemKey !== null;
  const group = all.filter((x) => x.kind === c.kind && !x.archived);
  const at = group.findIndex((x) => x.id === c.id);
  const into = all.find((x) => x.id === mergeId);
  const [first] = useState(c.color);
  const colors = [...new Set([first, ...NEW_CATEGORY_SLOTS])];
  const dirty = (name.trim() !== c.name && name.trim() !== "") || color !== c.color;

  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!name.trim()) return save.setError("Give the category a name.");
    if (!dirty) return onClose();
    if (await save.run(() => api.editCategory(c.id, { name: name.trim(), color }))) {
      toast("Saved.");
      onClose();
    }
  };
  const move = (by: number) => {
    const next = [...group];
    next.splice(at, 1);
    next.splice(at + by, 0, c);
    void save.run(async () => {
      for (const [index, item] of next.entries()) if (item.sort !== index + 1) await api.editCategory(item.id, { sort: index + 1 });
    });
  };
  const archive = async (archived: boolean) => {
    if (await save.run(() => api.editCategory(c.id, { archived }))) {
      toast(archived ? `Archived ${c.name}.` : `Brought back ${c.name}.`);
      onClose();
    }
  };

  if (into) {
    return (
      <Dialog open onClose={() => setMergeId(null)} size="small" title={`Merge into ${into.name}?`}
        footer={<>
          <Button variant="quiet" onClick={() => setMergeId(null)}>Cancel</Button>
          <Button variant="primary" busy={save.busy} onClick={async () => {
            if (await save.run(() => api.mergeCategory(c.id, into.id))) {
              toast(`${c.name} is now part of ${into.name}.`);
              onClose();
            }
          }}>Merge</Button>
        </>}>
        <p>Every transaction and rule in {c.name} moves to {into.name}.</p>
        <Problem text={save.error} className="mt-3" />
      </Dialog>
    );
  }

  return (
    <Dialog open onClose={onClose} size="small" title={c.name}
      footer={<>
        <Button variant="quiet" onClick={onClose}>Cancel</Button>
        <Button variant="primary" busy={save.busy} onClick={() => void submit()}>Save</Button>
      </>}>
      <form onSubmit={submit} className="space-y-4">
        <TextField label="Name" value={name} onChange={setName} maxLength={200} />
        <ColorSwatches colors={colors} value={color} onChange={setColor} />
        {!c.archived && (
          <div className="flex flex-wrap items-center gap-2">
            <Button icon="left" disabled={at <= 0} busy={save.busy} onClick={() => move(-1)}>Move earlier</Button>
            <Button icon="right" disabled={at >= group.length - 1} busy={save.busy} onClick={() => move(1)}>Move later</Button>
            <span className="text-small text-muted">{at + 1} of {group.length}</span>
          </div>
        )}
        {!fixed && !c.archived && (
          <Field label="Merge with" htmlFor="merge-category">
            <Dropdown id="merge-category" label="Merge with" className="w-full" placeholder="Choose a category" value={mergeId} onChange={setMergeId}
              options={group.filter((x) => x.id !== c.id && x.systemKey !== "investment").map(categoryOption)} />
          </Field>
        )}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link href={transactionsHref({ categoryId: c.id })} className="text-accent-ink underline-offset-3 hover:underline">
            See its transactions
          </Link>
          {!fixed && <Button busy={save.busy} onClick={() => void archive(!c.archived)}>{c.archived ? "Bring back" : "Archive"}</Button>}
        </div>
        <Problem text={save.error} />
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}
