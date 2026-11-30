import Link from "next/link";
import { ArrowDown, ArrowRight, ArrowUpRight, AudioLines, CalendarDays, Check, CircleDollarSign, Mic, Rss, Search, Sparkles } from "lucide-react";
import { Artwork } from "@/components/Artwork";
import { Brand, Header } from "@/components/Brand";
import { demoShow } from "@/lib/podcasts/demo";
import { ADULTING_DEMO_SLUG, publicPath } from "@/lib/podcasts/types";

const features = [
  { Icon: Rss, title: "Paste your RSS feed", description: "Your artwork, show notes, and recent episodes populate a page you can share right away." },
  { Icon: CalendarDays, title: "Make sponsorships bookable", description: "Set your prices and episode days. Sponsors choose a date, submit a brief, and pay up front." },
  { Icon: Search, title: "Let listeners ask your show", description: "Share your MCP link so people can find episodes and source quotes in their AI assistant." },
];
const plans = [
  { title: "Free", price: "$0", description: "Everything you need to start taking direct sponsors.", items: ["Public sponsor storefront", "Availability calendar and Stripe Checkout", "Episode and publisher transcript search", "4% platform fee per paid booking"] },
  { title: "Pro", price: "$19", description: "Keep more from every booking and make more of your archive searchable.", items: ["Everything in Free", "0% platform fee on bookings", "Full episode audio transcription", "Search time-stamped audio quotes"] },
];
const bars = [9, 13, 19, 12, 26, 32, 19, 34, 49, 28, 19, 37, 54, 35, 13, 28, 42, 20, 13, 27, 15, 8];
export default function Home() {
  const sample = demoShow(ADULTING_DEMO_SLUG);
  const samplePath = publicPath(sample.slug);
  return <>
    <Header />
    <main>
      <section className="hero">
        <div className="site-width hero-grid">
          <div className="hero-copy">
            <span className="hero-kicker"><AudioLines size={15}/> BUILT FOR INDEPENDENT PODCASTS</span>
            <h1>The link your<br/> podcast <em>deserves.</em></h1>
            <p>Give sponsors a place to book and pay, and give AI assistants a way to find your best episodes. It all starts with your RSS feed.</p>
            <div className="hero-actions">
              <Link href="/podcasts/start" className="button primary large">Create my podcast page <ArrowUpRight size={19}/></Link>
              <Link href={samplePath} className="button ghost large">See an example <ArrowRight size={17}/></Link>
            </div>
            <div className="hero-note"><Check size={15}/> Free to start <span/> No credit card required</div>
          </div>
          <div className="hero-visual">
            <div className="wave" aria-hidden="true">{[...bars, ...bars].map((size,index) => <i key={index} style={{ height: size * 3.25 }} />)}</div>
            <Link href={samplePath} className="example-card" aria-label={`Explore the ${sample.title} example storefront`}>
              <div className="example-address"><span><i/><i/><i/></span><span>{samplePath}</span><ArrowUpRight size={13}/></div>
              <div className="example-intro">
                <Artwork src={sample.artwork} title="" />
                <div><span className="example-label">DEMO STOREFRONT</span><h2>{sample.title}</h2><p>Hosted by Jadah Quick.</p></div>
              </div>
              <div className="example-data"><span><span className="live-dot"/> Sample sponsor packages</span><span>Publisher RSS episodes</span></div>
              <div className="example-offers"><div className="example-offer-title">Sponsor an episode</div>
                <div className="example-offer"><span className="mini-icon plum"><Mic size={17}/></span><span><strong>Host-read mid-roll</strong><small>60 seconds · Mid-roll</small></span><strong>$250</strong></div>
                <div className="example-offer"><span className="mini-icon lilac"><AudioLines size={17}/></span><span><strong>Pre-roll mention</strong><small>30 seconds · Pre-roll</small></span><strong>$125</strong></div>
              </div>
              <div className="example-bottom">View storefront <ArrowUpRight size={14}/></div>
            </Link>
            <div className="float-card float-book" aria-hidden="true"><span className="mini-icon mint"><Check size={19}/></span><span><strong>Demo booking complete</strong><small>No payment collected</small></span></div>
            <div className="float-card float-ai" aria-hidden="true"><span className="mini-icon plum"><Sparkles size={17}/></span><span><strong>AI-ready episode library</strong><small>Search episodes and show notes</small></span></div>
          </div>
        </div>
      </section>
      <section className="site-width workflow" id="how-it-works">
        <span className="section-kicker">HOW IT WORKS</span>
        <h2>One feed. <em>Two ways to grow.</em></h2>
        <p className="section-description">Get discovered through your episodes and paid for the next one.</p>
        <div className="steps">{features.map(({ Icon, title, description }) =>
          <article className="info-card" key={title}><span className="feature-icon"><Icon size={23}/></span><h3>{title}</h3><p>{description}</p></article>
        )}</div>
        <Link href="#pricing" className="section-next">See pricing <ArrowDown size={16}/></Link>
      </section>
      <section className="pricing-section" id="pricing"><div className="site-width">
        <span className="section-kicker"><CircleDollarSign size={16}/> SIMPLE PRICING</span>
        <h2>Start free. <em>Go Pro anytime.</em></h2>
        <div className="plans">{plans.map((plan) => <article className="plan" key={plan.title}>
          <h3>{plan.title}</h3><div className="plan-price">{plan.price}<small> / month</small></div><p>{plan.description}</p>
          <ul>{plan.items.map((item) => <li key={item}><Check size={17}/>{item}</li>)}</ul>
          <Link href={plan.title === "Pro" ? "/podcasts/studio" : "/podcasts/start"} className={`button ${plan.title === "Pro" ? "primary" : "outline"}`}>
            {plan.title === "Pro" ? "Open Studio" : "Start for free"}<ArrowUpRight size={17}/>
          </Link>
        </article>)}</div>
        <p className="price-note">Stripe processing applies on both plans.</p>
      </div></section>
      <footer className="site-width site-footer"><Brand/><Link href="/podcasts/sponsors">Sponsor network</Link><Link href="/podcasts/studio">Creator Studio <ArrowUpRight size={15}/></Link></footer>
    </main>
  </>;
}
