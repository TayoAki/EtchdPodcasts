import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { Studio } from "@/components/Studio";
import { sessionCookie, sessionEmail } from "@/lib/podcasts/auth";

export const metadata = { title: "Manage your show", robots: { index: false } };
export default async function ManageShow({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ stripe?: string; billing?: string }> }) {
  if (!await sessionEmail((await cookies()).get(sessionCookie)?.value)) redirect("/podcasts/login");
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  return <Studio slug={slug} returning={query.stripe === "return" ? "refresh-connect" : query.billing === "return" ? "sync-plan" : undefined}/>;
}
