import { ZodError } from "zod";
import { PodcastError } from "./store";

export function sameOrigin(request: Request) {
  if (request.headers.get("sec-fetch-site") === "cross-site") throw new PodcastError("This request did not originate in EtchdPodcasts.", 403);
  const origin = request.headers.get("origin");
  if (!origin) return;
  const configured = process.env.ETCHD_PUBLIC_URL;
  let parsed: URL;
  try { parsed = new URL(origin); } catch { throw new PodcastError("Invalid request origin.", 403); }
  if (configured ? parsed.origin === new URL(configured).origin :
    parsed.host === request.headers.get("host") || parsed.origin === new URL(request.url).origin) return;
  throw new PodcastError("This request did not originate in EtchdPodcasts.", 403);
}

export async function jsonBody(request: Request) {
  if (!request.headers.get("content-type")?.includes("application/json") || !request.body) throw new PodcastError("Expected a JSON request.", 415);
  const stream = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  for (;;) {
    const { done, value } = await stream.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > 65536) {
      await stream.cancel();
      throw new PodcastError("Request is too large.", 413);
    }
    chunks.push(value);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); }
  catch { throw new PodcastError("The request could not be read."); }
}

export function json(result: unknown, status = 200) {
  return Response.json(result, { status, headers: { "Cache-Control": "no-store" } });
}

export function failure(error: unknown) {
  if (error instanceof PodcastError) return json({ error: error.message }, error.status);
  if (error instanceof ZodError) return json({ error: error.issues[0]?.message ?? "Check the information and try again." }, 400);
  console.error("Etchd request failed", error instanceof Error ? error.name : "Error");
  return json({ error: "Something went wrong. Please try again." }, 500);
}
