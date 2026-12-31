/** The request guard and error mapping shared by every route. */
import { z, ZodError } from "zod";
import { BackupError } from "@/db/backup";
import { RepoError } from "@/db/repo/util";
import type { ApiError } from "@/shared/types";

export class HttpError extends Error {
  constructor(readonly status: number, message: string, readonly code?: string, readonly details?: unknown) {
    super(message);
  }
}

const LOCAL = /^(127\.0\.0\.1|localhost)(:\d{1,5})?$/i;

/** Only this computer's own names (so a rebound DNS name is refused), and writes only from our own pages. */
export function guard(req: Request): void {
  const host = req.headers.get("host") ?? "";
  if (!LOCAL.test(host)) throw new HttpError(403, "This app only answers on 127.0.0.1 or localhost.");
  if (req.method === "GET" || req.method === "HEAD") return;
  const origin = req.headers.get("origin");
  const site = req.headers.get("sec-fetch-site");
  const sameOrigin = origin === null || origin.toLowerCase() === `http://${host}`.toLowerCase();
  if ((origin === null && site === null) || !sameOrigin || (site !== null && site !== "same-origin")) {
    throw new HttpError(403, "Changes can only be made from the app's own pages.");
  }
}

function failure(status: number, error: string, extra: Pick<ApiError, "code" | "details"> = {}): Response {
  return Response.json({ error, ...extra } satisfies ApiError, { status });
}

/** A clear sentence for every known error; never a stack trace or a path. */
export function errorResponse(error: unknown): Response {
  if (error instanceof HttpError) {
    return failure(error.status, error.message, { code: error.code, details: error.details });
  }
  if (error instanceof RepoError) {
    return failure({ not_found: 404, conflict: 409, invalid: 400 }[error.code], error.message);
  }
  if (error instanceof BackupError) {
    return failure(400, error.message.startsWith("The file could not be read")
      ? "The file could not be read. It may be damaged."
      : error.message);
  }
  if (error instanceof ZodError) {
    const issue = error.issues[0]!;
    const field = issue.path.join(".");
    return failure(400, field ? `${field}: ${issue.message}` : issue.message);
  }
  const code = String((error as { code?: unknown } | null)?.code ?? "");
  if (code.startsWith("SQLITE_CONSTRAINT")) {
    if (code === "SQLITE_CONSTRAINT_TRIGGER") return failure(400, `${(error as Error).message}.`);
    if (code === "SQLITE_CONSTRAINT_UNIQUE") return failure(409, "That already exists.");
    return failure(400, "Those values are not allowed together.");
  }
  console.error(error);
  return failure(500, "Something went wrong inside the app. Nothing was changed; please try again.");
}

/** Wraps a handler with the guard and error mapping. A returned value that is not a Response is sent as JSON. */
export function route<C = unknown>(handler: (req: Request, ctx: C) => unknown) {
  return async (req: Request, ctx: C): Promise<Response> => {
    try {
      guard(req);
      const result = await handler(req, ctx);
      const response = result instanceof Response ? result : Response.json(result);
      response.headers.set("Cache-Control", "no-store");
      return response;
    } catch (error) {
      return errorResponse(error);
    }
  };
}

export async function body<T extends z.ZodType>(req: Request, schema: T): Promise<z.output<T>> {
  if (!/^application\/json\s*(;|$)/i.test(req.headers.get("content-type") ?? "")) {
    throw new HttpError(400, "Send the request as JSON.");
  }
  let value: unknown;
  try {
    value = await req.json();
  } catch {
    throw new HttpError(400, "The request is not valid JSON.");
  }
  return schema.parse(value);
}

/** The body, given up on as soon as it passes `limit` bytes. `content-length` is only what the sender says. */
async function readUpTo(req: Request, limit: number): Promise<Blob> {
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  // Leaving the loop early cancels the stream.
  for await (const chunk of (req.body ?? []) as AsyncIterable<Uint8Array<ArrayBuffer>>) {
    size += chunk.byteLength;
    if (size > limit) throw new HttpError(413, "That upload is too large. Send fewer or smaller files.");
    chunks.push(chunk);
  }
  return new Blob(chunks);
}

export async function formData(req: Request, limit: number): Promise<FormData> {
  try {
    const type = req.headers.get("content-type") ?? "";
    return await new Response(await readUpTo(req, limit), { headers: { "content-type": type } }).formData();
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(400, "Send the file as a form upload.");
  }
}

export type Params<K extends string = "id"> = { params: Promise<Record<K, string>> };

export async function idParam<K extends string>(ctx: Params<K>, key: K = "id" as K): Promise<number> {
  const text = (await ctx.params)[key];
  const id = Number(text);
  if (!/^\d+$/.test(text) || !Number.isSafeInteger(id)) throw new HttpError(404, "Not found.");
  return id;
}

/** Query parameters as an object; empty values are left out. */
export const query = (req: Request): Record<string, string> =>
  Object.fromEntries([...new URL(req.url).searchParams].filter(([, v]) => v !== ""));
