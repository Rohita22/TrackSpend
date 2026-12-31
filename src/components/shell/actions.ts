"use client";

import { createContext, useContext } from "react";

/** The pop-ups that belong to the whole app: upload, review and summary. */
export interface AppActions {
  /** Opens the upload pop-up; with files (a drop), reading starts at once. */
  openUpload(files?: File[]): void;
  /** Opens the review cards. Without an id: every card that waits. */
  openReview(importId?: number): void;
  openSummary(importIds: number[]): void;
}

export const AppActionsContext = createContext<AppActions | null>(null);

export function useAppActions(): AppActions {
  const actions = useContext(AppActionsContext);
  if (!actions) throw new Error("useAppActions needs the app shell around it.");
  return actions;
}
