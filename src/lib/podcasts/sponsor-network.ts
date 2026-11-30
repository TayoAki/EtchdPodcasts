import { sessionEmail } from "./auth";
import { db, hasDatabase } from "./db";
import seed from "./sponsor-seed.json";

type Contact = { kind: string; label: string; target: string; source: string };
type Brand = Omit<typeof seed[number], "contact"> & { route: string };
type Filters = Partial<Record<"q" | "format" | "category" | "route" | "page", string>>;
const unlisted = "No listed contact";
const pageSize = 12;

export async function sponsorNetwork(filters: Filters, session?: string) {
  const sql = hasDatabase() ? await db() : null;
  const brands: Brand[] = sql
    ? await sql.query<Brand>(`SELECT id,name,category,description,checked::text,placements,
        coalesce(contact->>'kind',$1) AS route FROM etchd_sponsor_brands ORDER BY lower(name), id`, [unlisted])
    : seed.map(({ contact, ...brand }) => ({ ...brand, route: contact?.kind ?? unlisted }));
  const signedIn = Boolean(await sessionEmail(session));
  const query = (filters.q ?? "").trim().slice(0, 160).toLowerCase();
  const matches = brands.filter((brand) => {
    if (filters.category && brand.category !== filters.category) return false;
    if (filters.route && brand.route !== filters.route) return false;
    const placements = brand.placements.filter((p) => !filters.format || p.format === filters.format);
    if (!placements.length) return false;
    const searchable = [brand.name, brand.category, brand.description, ...placements.map((p) => p.publisher + " " + p.note)];
    return searchable.some((field) => field.toLowerCase().includes(query));
  });
  const pages = Math.max(1, Math.ceil(matches.length / pageSize));
  const page = Math.max(1, Math.min(pages, Number.parseInt(filters.page || "1", 10) || 1));
  const visible = matches.slice((page - 1) * pageSize, page * pageSize);
  const contacts = new Map<string, Contact>();
  if (sql && signedIn && visible.length) {
    const rows = await sql.query<{ id: string; contact: Contact }>(
      "SELECT id,contact FROM etchd_sponsor_brands WHERE contact IS NOT NULL AND id IN (SELECT jsonb_array_elements_text($1::jsonb))",
      [JSON.stringify(visible.map((b) => b.id))]);
    for (const row of rows) contacts.set(row.id, row.contact);
  }
  return {
    signedIn, accountsAvailable: Boolean(sql), page, pages, count: matches.length,
    brands: visible.map((brand) => ({ ...brand, contact: contacts.get(brand.id) })),
    categories: [...new Set(brands.map((b) => b.category))].sort(),
    formats: [...new Set(brands.flatMap((b) => b.placements.map((p) => p.format)))].sort(),
    routes: [...new Set(brands.map((b) => b.route))].sort(),
  };
}
