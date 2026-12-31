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
        // A file with nothing to answer, such as a Tiger statement, does not bring back older cards.
        onSaved={(ids, cards) => setFlow(cards ? { step: "review", uploaded: ids } : { step: "summary", importIds: ids })} />
    );
  }
  return flow.step === "review"
    ? <ReviewFlow importId={flow.importId} importIds={flow.uploaded ?? []} onClose={close} />
    : <ReviewFlow importIds={flow.importIds} summaryOnly onClose={close} />;
}
