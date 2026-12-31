import { EmptyState } from "@/components/ui";

export const OneMonth = ({ height }: { height: number }) => (
  <div style={{ minHeight: height }}>
    <EmptyState compact title="One month so far. The trend starts with your second statement." />
  </div>
);
