import type { Metadata } from "next";
import Link from "next/link";
import "@fontsource-variable/dm-sans";
import "@fontsource/instrument-serif/400.css";
import "@fontsource/instrument-serif/400-italic.css";
import "./styles.css";

export const metadata: Metadata = {
  title: { default: "EtchdPodcasts — The link your podcast deserves", template: "%s · EtchdPodcasts" },
  description: "Turn your podcast RSS into a sponsor storefront and an AI-searchable episode library.",
  icons: { icon: "/podcast-art/icon.png" },
};
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}<footer className="legal-links"><Link href="/terms">Terms of use</Link><Link href="/privacy">Privacy notice</Link></footer></body></html>;
}
