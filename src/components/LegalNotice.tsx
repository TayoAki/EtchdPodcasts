import Link from "next/link";
import { Header } from "./Brand";

export function LegalNotice({ title, children }: { title: string; children: React.ReactNode }) {
  const operator = process.env.ETCHD_LEGAL_OPERATOR?.trim();
  const email = process.env.ETCHD_LEGAL_EMAIL?.trim();
  const draft = !operator || !email;
  return <><Header/><main className="site-width legal-notice">
    <header><h1>{title}</h1><p>{draft ? "Preview draft · " : ""}Updated November 30, 2026</p></header>
    {children}
    <section id="contact"><h2>Contact the operator</h2>
      {operator && <p>{operator}</p>}
      {email ? <p>Send a private request to <a href={"mailto:" + email}>{email}</a>.</p>
        : <p>During this private preview, send your request privately to the person who invited you. Include the relevant page URL and the change you are requesting. Leave payment details out of your message.</p>}
      {process.env.ETCHD_LEGAL_ADDRESS && <p>{process.env.ETCHD_LEGAL_ADDRESS}</p>}
    </section>
    <nav aria-label="Legal notices"><Link href="/terms">Terms of use</Link><Link href="/privacy">Privacy notice</Link></nav>
  </main></>;
}
