import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import { clientIp, limited } from "../rate-limit";

export const mcpReadOnly = { readOnlyHint: true, destructiveHint: false, openWorldHint: false, idempotentHint: true };
export const mcpLimit = z.number().int().min(1).max(20).default(8);
export const mcpResponse = (result: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(result) }] });

export function guardMcp(request: Request) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  const sameOrigin = origin && (origin === `https://${host}` || origin === `http://${host}` || origin === process.env.ETCHD_PUBLIC_URL);
  if (origin && !sameOrigin) return new Response(null, { status: 403 });
  if (limited("etchd-mcp:" + clientIp(request), 90, 60_000)) return new Response(null, { status: 429 });
}

export async function serveMcp(request: Request, server: McpServer) {
  const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true, maxRequestBodySize: 16384 });
  try {
    await server.connect(transport);
    return await transport.handleRequest(request);
  } finally { await server.close(); }
}
