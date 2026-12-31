import { route } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = route(() => ({ ok: true, app: "trackspend" }));
