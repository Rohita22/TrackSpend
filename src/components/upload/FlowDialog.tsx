"use client";

import type { UploadController } from "@/lib/client/uploadController";
import type { UploadState } from "@/lib/client/uploadSession";
import { ReviewFlow } from "../review/ReviewFlow";
import { UploadFlow } from "./UploadFlow";

export type Flow =
  | { step: "upload" }
  | { step: "review"; importId?: number; uploaded?: number[] }
  | { step: "summary"; importIds: number[] };

export function FlowDialog({ flow, setFlow, upload, controller, dragging }: {
  flow: Flow;
  setFlow: (flow: Flow | null) => void;
  upload: UploadState;
  controller: UploadController;
  dragging: boolean;
}) {
  const close = () => setFlow(null);
  if (flow.step === "upload") {
    return (
      <UploadFlow state={upload} controller={controller} dragging={dragging} onClose={close}
        onSaved={(uploaded) => setFlow({ step: "review", uploaded })} />
    );
  }
  return flow.step === "review"
    ? <ReviewFlow importId={flow.importId} importIds={flow.uploaded ?? []} onClose={close} />
    : <ReviewFlow importIds={flow.importIds} summaryOnly onClose={close} />;
}
