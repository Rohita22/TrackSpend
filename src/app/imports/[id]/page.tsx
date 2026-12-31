import { ImportPreviewScreen } from "@/components/imports/ImportPreviewScreen";

export const metadata = { title: "Upload, Trackspend" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <ImportPreviewScreen id={Number((await params).id)} />;
}
