import Link from "next/link";
import { AudioLines, ArrowUpRight } from "lucide-react";

export function Brand() {
  return <Link href="/" className="brand" aria-label="EtchdPodcasts home">
    <span className="brand-icon"><AudioLines size={20} strokeWidth={2.4} /></span><span>Etchd<span>Podcasts</span></span>
  </Link>;
}

export function Header() {
  return <header className="site-header"><div className="site-width header-inner">
    <Brand />
    <nav className="header-nav" aria-label="Primary">
      <Link href="/#how-it-works">How it works</Link><Link href="/#pricing">Pricing</Link><Link href="/podcasts/directory" className="directory-nav">MCP directory</Link>
      <Link href="/podcasts/sponsors">Sponsor network</Link>
    </nav>
    <div className="header-actions"><Link href="/podcasts/studio" className="sign-link">Sign in</Link>
      <Link href="/podcasts/start" className="button primary small">Get started <ArrowUpRight size={15} /></Link></div>
  </div></header>;
}
