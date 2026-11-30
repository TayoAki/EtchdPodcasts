import { lookup } from "node:dns/promises";
import { request as httpRequest, type IncomingMessage } from "node:http";
import { request as httpsRequest } from "node:https";
import ipaddr from "ipaddr.js";

export function webUrl(value: unknown, base?: string) {
  if (typeof value !== "string" || !value.trim() || value.length > 2000) return "";
  try {
    const url = new URL(value, base);
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || url.port) return "";
    url.hash = "";
    return url.href;
  } catch { return ""; }
}

async function publicAddress(url: URL, signal: AbortSignal) {
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const addresses = await new Promise<Awaited<ReturnType<typeof lookupAll>>>((resolve, reject) => {
    const abort = () => reject(new Error("Download timed out."));
    signal.addEventListener("abort", abort, { once: true });
    void lookupAll(host).then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
  });
  if (!addresses.length || addresses.some(({ address }) => ipaddr.process(address).range() !== "unicast")) {
    throw new Error("Use a publicly hosted URL.");
  }
  return addresses.find(({ family }) => family === 4) ?? addresses[0];
}

function lookupAll(host: string) {
  return lookup(host, { all: true });
}

export async function downloadPublic(input: string, limit: number, timeout = 12_000) {
  const signal = AbortSignal.timeout(timeout);
  let current = input;
  for (let attempt = 0; attempt < 5; attempt++) {
    const normalized = webUrl(current);
    if (!normalized) throw new Error("Enter a public HTTP or HTTPS URL.");
    const url = new URL(normalized);
    signal.throwIfAborted();
    const { address, family } = await publicAddress(url, signal);
    const request = url.protocol === "https:" ? httpsRequest : httpRequest;
    const response = await new Promise<IncomingMessage>((resolve, reject) => {
      const req = request(url, {
        signal, agent: false, family,
        headers: { "User-Agent": "EtchdPodcasts/1.0", Accept: "*/*" },
        lookup: (_hostname, _options, callback) => callback(null, address, family),
      }, resolve);
      req.once("error", reject);
      req.end();
    });
    const status = response.statusCode ?? 500;
    if ([301, 302, 303, 307, 308].includes(status) && response.headers.location) {
      response.destroy();
      current = new URL(response.headers.location, url).href;
      continue;
    }
    if (status !== 200 || Number(response.headers["content-length"] ?? 0) > limit) {
      response.destroy();
      throw new Error(status === 200 ? "This file exceeds the download limit." : `The host returned HTTP ${status}.`);
    }
    const chunks: Buffer[] = [];
    let bytes = 0;
    for await (const chunk of response) {
      bytes += chunk.length;
      if (bytes > limit) throw new Error("This file exceeds the download limit.");
      chunks.push(chunk);
    }
    return { body: Buffer.concat(chunks), type: response.headers["content-type"] ?? "", url: url.href };
  }
  throw new Error("The URL redirects too many times.");
}
