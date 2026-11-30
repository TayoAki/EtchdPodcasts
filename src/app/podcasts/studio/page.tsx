import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { StudioHome } from "@/components/Studio";
import { sessionCookie, sessionEmail } from "@/lib/podcasts/auth";

export const metadata = { title: "Creator Studio", robots: { index: false } };
export default async function StudioPage() {
  if (!await sessionEmail((await cookies()).get(sessionCookie)?.value)) redirect("/podcasts/login");
  return <StudioHome />;
}
