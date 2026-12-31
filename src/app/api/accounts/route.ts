import { getDb } from "@/db";
import { listAccounts } from "@/db/repo/accounts";
import { route } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = route(() => listAccounts(getDb()));
