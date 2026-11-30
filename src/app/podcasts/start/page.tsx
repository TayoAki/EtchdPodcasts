import Link from "next/link";
import { AccessForm, CardShell } from "@/components/Access";
export const metadata = { title: "Import your podcast" };
export default function Start() {
  return <CardShell icon="rss" title="Add your podcast" description="Paste your public RSS feed to create a shareable preview with your artwork and episodes.">
    <AccessForm mode="start"/>
    <p className="access-foot">Want to look around first? <Link href="/@the-good-signal">See an example</Link></p>
  </CardShell>;
}
