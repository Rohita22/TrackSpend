"use client";

import { useEffect } from "react";
import { ErrorState } from "@/components/ui";

/** Shown in place of a page that broke while it was drawn. The menu stays usable. */
export default function PageError({ error, reset }: { error: Error; reset: () => void }) {
  useEffect(() => { console.error(error); }, [error]);
  return <ErrorState title="This page could not be shown" message="Your data is safe. Try again, or choose another page." onRetry={reset} />;
}
