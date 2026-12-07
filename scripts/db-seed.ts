/**
 * Données de démonstration : l'agence Triaina, deux sites clients et quelques comptes.
 * Idempotent : peut être relancé sans créer de doublons.
 *
 * Comptes créés (connexion par lien magique, affiché dans la console en dev) :
 * - SEED_OWNER_EMAIL (par défaut agence@triaina.fr) : propriétaire de l'agence
 * - claire@hotel-demo.fr : éditrice de l'Hôtel Démo
 * - hugo@hotel-demo.fr   : éditeur de l'Hôtel Démo
 * - direction@hotel-demo.fr : lecteur de l'Hôtel Démo
 * - chef@bistrot-demo.fr : éditeur du Bistrot Démo
 */
import { createClient } from "@libsql/client";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/libsql";
import { join } from "node:path";
import { organization, organizationMember, schema, site, siteMember, user } from "../src/lib/db/schema";

const DEMO_ROOT = process.env.DEMO_ROOT ?? ".data/repos";

const url = process.env.DATABASE_URL ?? "file:.data/cms.db";
const db = drizzle(createClient({ url }), { schema });

async function ensureUser(email: string, name: string) {
  const [found] = await db.select().from(user).where(eq(user.email, email)).limit(1);
  if (found) return found.id;
  const id = crypto.randomUUID();
  await db.insert(user).values({ id, email, name, emailVerified: false });
  return id;
}

async function main() {
  let [org] = await db.select().from(organization).where(eq(organization.slug, "triaina")).limit(1);
  if (!org) [org] = await db.insert(organization).values({ name: "Triaina", slug: "triaina" }).returning();

  const ownerEmail = (process.env.SEED_OWNER_EMAIL ?? "agence@triaina.fr").toLowerCase();
  const ownerId = await ensureUser(ownerEmail, process.env.SEED_OWNER_NAME ?? "Lucas");
  const [ownerMembership] = await db
    .select()
    .from(organizationMember)
    .where(and(eq(organizationMember.organizationId, org!.id), eq(organizationMember.userId, ownerId)));
  if (!ownerMembership) await db.insert(organizationMember).values({ organizationId: org!.id, userId: ownerId, role: "owner" });

  const sites = [
    {
      slug: "hotel-demo",
      name: "Hôtel Démo",
      url: "https://www.hotel-demo.fr",
      previewUrl: process.env.DEMO_HOST_URL ?? "http://localhost:4321",
      accentColor: "#1f4e5f",
      logoUrl: "site/assets/medias/embleme-hotel-demo.svg",
      localPath: join(DEMO_ROOT, "hotel-demo"),
      members: [
        { email: "claire@hotel-demo.fr", name: "Claire Martin", role: "editor" as const },
        { email: "hugo@hotel-demo.fr", name: "Hugo Bernard", role: "editor" as const },
        { email: "direction@hotel-demo.fr", name: "Sophie Laurent", role: "viewer" as const },
      ],
    },
    {
      slug: "bistrot-demo",
      name: "Bistrot Démo",
      url: "https://www.bistrot-demo.fr",
      previewUrl: null,
      accentColor: "#9a3412",
      logoUrl: null,
      localPath: join(DEMO_ROOT, "bistrot-demo"),
      members: [{ email: "chef@bistrot-demo.fr", name: "Marc Petit", role: "editor" as const }],
    },
  ];

  // En production, seul le compte propriétaire est créé (sauf SEED_DEMO=true).
  const withDemo = process.env.NODE_ENV !== "production" || process.env.SEED_DEMO === "true";
  for (const s of withDemo ? sites : []) {
    let [existing] = await db.select().from(site).where(eq(site.slug, s.slug)).limit(1);
    if (!existing) {
      [existing] = await db
        .insert(site)
        .values({
          organizationId: org!.id,
          slug: s.slug,
          name: s.name,
          url: s.url,
          previewUrl: s.previewUrl,
          // Hébergeur de démonstration sur un autre port que celui de la config (e2e) : adresse saisie, gardée.
          previewUrlOverride: Boolean(s.previewUrl && s.previewUrl !== "http://localhost:4321"),
          accentColor: s.accentColor,
          logoUrl: s.logoUrl,
          storeKind: "local",
          localPath: s.localPath,
          branch: "main",
        })
        .returning();
    }
    for (const m of s.members) {
      const userId = await ensureUser(m.email, m.name);
      const [membership] = await db
        .select()
        .from(siteMember)
        .where(and(eq(siteMember.siteId, existing!.id), eq(siteMember.userId, userId)));
      if (!membership) await db.insert(siteMember).values({ siteId: existing!.id, userId, role: m.role, invitedById: ownerId });
    }
  }

  console.info(
    withDemo
      ? `✓ Données de démonstration prêtes. Connectez-vous avec ${ownerEmail} (lien affiché dans la console).`
      : `✓ Agence et propriétaire créés (${ownerEmail}). Connectez un site depuis le CMS.`,
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
