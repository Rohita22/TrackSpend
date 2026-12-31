"use client";

import { useState, useSyncExternalStore } from "react";
import { createUploadController } from "./uploadController";

/** Keep this above the pop-up (in the layout), so closing it does not forget the files. */
export function useUpload() {
  const [controller] = useState(() => createUploadController());
  const state = useSyncExternalStore(controller.subscribe, controller.getState, controller.getState);
  return { state, controller };
}
