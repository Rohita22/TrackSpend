/** Runs the upload reducer against the API. No React. */
import type { ParsedStatement } from "@/shared/types";
import { api as defaultApi, errorMessage, type Api } from "./api";
import { canSaveAll, drafts, initialUpload, uploadReducer, type UploadAction, type UploadState } from "./uploadSession";

export function createUploadController(api: Api = defaultApi) {
  let state: UploadState = initialUpload;
  const listeners = new Set<() => void>();
  let saving = false;

  const dispatch = (action: UploadAction) => {
    state = uploadReducer(state, action);
    listeners.forEach((l) => l());
  };
  const find = (id: string) => state.files.find((f) => f.id === id);

  async function check(id: string, load: () => ReturnType<Api["getImport"]>) {
    try {
      dispatch({ type: "preview", id, preview: await load() });
    } catch (error) {
      dispatch({ type: "problem", id, message: errorMessage(error) });
    }
  }
  const checkNew = () => Promise.all(
    state.files.filter((f) => f.status === "checking").map((f) => check(f.id, () => api.getImport(f.importId!))));

  return {
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },

    async add(files: File[]) {
      if (!files.length) return;
      const first = state.nextId;
      dispatch({ type: "added", names: files.map((f) => f.name) });
      const ids = files.map((_, i) => `f${first + i}`);
      try {
        dispatch({ type: "results", ids, results: await api.uploadStatements(files) });
      } catch (error) {
        dispatch({ type: "uploadFailed", ids, message: errorMessage(error) });
        return;
      }
      await checkNew();
    },

    /** Sends corrected rows; the new checks come back with them. */
    async correct(id: string, statement: ParsedStatement) {
      const file = find(id);
      if (file?.importId != null) await check(id, () => api.updateStatement(file.importId!, statement));
    },

    override: (id: string, reason: string | null) => dispatch({ type: "override", id, reason }),

    /** Saves every draft in turn. True when all of them are saved, so review can start. */
    async saveAll(): Promise<boolean> {
      if (saving || !canSaveAll(state)) return false;
      saving = true;
      try {
        for (const file of drafts(state)) {
          dispatch({ type: "saving", id: file.id });
          try {
            const reason = file.overrideReason?.trim();
            const { unreviewed } = await api.saveImport(file.importId!, reason ? { override: true, reason } : {});
            dispatch({ type: "saved", id: file.id, unreviewed });
          } catch (error) {
            // Show the checks as the server sees them now.
            await check(file.id, () => api.getImport(file.importId!));
            dispatch({ type: "problem", id: file.id, message: errorMessage(error) });
          }
        }
      } finally {
        saving = false;
      }
      return drafts(state).length === 0;
    },

    /** Takes a file off the list, discarding its draft. */
    async remove(id: string) {
      const file = find(id);
      if (!file || file.status === "saving") return;
      if (file.importId !== null && file.status !== "saved") {
        try {
          await api.discardImport(file.importId);
        } catch (error) {
          dispatch({ type: "problem", id, message: errorMessage(error) });
          return;
        }
      }
      dispatch({ type: "removed", id });
    },

    async loadLeftovers() {
      dispatch({ type: "leftovers", imports: await api.listImports() });
    },
    async resume(importIds: number[]) {
      dispatch({ type: "resume", importIds });
      await checkNew();
    },
    async discard(importId: number) {
      await api.discardImport(importId);
      dispatch({ type: "discarded", importId });
    },
    /** After the summary, or to choose other files. Drafts stay on the server. */
    reset: () => dispatch({ type: "reset" }),
  };
}

export type UploadController = ReturnType<typeof createUploadController>;
