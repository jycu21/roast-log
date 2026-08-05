/**
 * URL-safe identifiers. Filters carry slugs, never display names — §4 is
 * explicit about it, and a bean called "Guji, Ethiopia" would otherwise break
 * the comma-joined param format outright.
 *
 * In production the API mints and owns slugs. This exists so seed data and the
 * MSW handlers can produce the same ones.
 */
export function slugify(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "") // strip combining accents left by NFKD
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}
