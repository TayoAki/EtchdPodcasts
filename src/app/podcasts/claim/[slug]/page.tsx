import Link from "next/link";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { AccessForm, CardShell, FeedOwnership } from "@/components/Access";
import { sessionCookie, sessionEmail } from "@/lib/podcasts/auth";
import { browserShow, publicShow } from "@/lib/podcasts/store";
import { publicPath } from "@/lib/podcasts/types";

export const metadata = { title: "Claim your show", robots: { index: false } };
export default async function Claim({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const found = await publicShow(slug);
  if (!found || found.demo) notFound();
  const show = browserShow(found);
  const email = await sessionEmail((await cookies()).get(sessionCookie)?.value);
  return <CardShell icon="link" title={`Claim ${show.title}`} description="Verify that you control the show to set up packages, publish dates, and connect payouts.">
    {show.claimed ? <p className="access-foot">This show is claimed. <Link href="/podcasts/studio">Open Studio</Link></p> : <>
      <AccessForm mode="claim" show={slug}/>
      {email ? <FeedOwnership slug={slug}/> : <p className="access-foot">No access to the feed owner email? <Link href={`/podcasts/login?show=${slug}`}>Sign in to verify via RSS</Link>.</p>}
    </>}
    <p className="access-foot"><Link href={publicPath(slug)}>Back to podcast page</Link></p>
  </CardShell>;
}
