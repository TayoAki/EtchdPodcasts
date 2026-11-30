import { headers } from "next/headers";

export async function blogOrigin() {
  if (process.env.ETCHD_PUBLIC_URL) return new URL(process.env.ETCHD_PUBLIC_URL).origin;
  const h = await headers();
  const host = h.get("host") || "localhost:3000";
  const local = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host);
  return new URL((local && h.get("x-forwarded-proto") !== "https" ? "http://" : "https://") + host).origin;
}
