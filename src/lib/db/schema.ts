import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

/**
 * Base de données du CMS : utilisateurs, organisations, sites, droits et journal.
 * Jamais de contenu ici — le contenu vit dans le dépôt Git de chaque site.
 *
 * Schéma SQLite (local et Cloudflare D1). Les types restent portables vers
 * Postgres : identifiants texte, dates en millisecondes, JSON en texte.
 */

const id = () =>
  text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID());
const createdAt = () =>
  integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date());
const updatedAt = () =>
  integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date())
    .$onUpdateFn(() => new Date());

// ——— Tables de Better Auth ———

export const user = sqliteTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: integer("email_verified", { mode: "boolean" }).notNull().default(false),
  image: text("image"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const session = sqliteTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    token: text("token").notNull().unique(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (t) => [index("session_user_idx").on(t.userId)],
);

export const account = sqliteTable("account", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: integer("access_token_expires_at", { mode: "timestamp_ms" }),
  refreshTokenExpiresAt: integer("refresh_token_expires_at", { mode: "timestamp_ms" }),
  scope: text("scope"),
  password: text("password"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const verification = sqliteTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("verification_identifier_idx").on(t.identifier)],
);

export const rateLimit = sqliteTable("rate_limit", {
  id: text("id").primaryKey(),
  key: text("key").notNull().unique(),
  count: integer("count").notNull(),
  lastRequest: integer("last_request").notNull(),
});

// ——— Triaina CMS ———

export const ORG_ROLES = ["owner", "admin"] as const;
export const SITE_ROLES = ["editor", "viewer"] as const;
export type OrgRole = (typeof ORG_ROLES)[number];
export type SiteRole = (typeof SITE_ROLES)[number];

export const organization = sqliteTable("organization", {
  id: id(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  logoUrl: text("logo_url"),
  createdAt: createdAt(),
});

export const organizationMember = sqliteTable(
  "organization_member",
  {
    id: id(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    role: text("role", { enum: ORG_ROLES }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("org_member_unique").on(t.organizationId, t.userId), index("org_member_user_idx").on(t.userId)],
);

export const STORE_KINDS = ["local", "github"] as const;
export const DEPLOY_STATES = ["pending", "success", "failure", "unknown"] as const;

export const site = sqliteTable(
  "site",
  {
    id: id(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    slug: text("slug").notNull().unique(),
    name: text("name").notNull(),
    url: text("url"),
    previewUrl: text("preview_url"),
    /**
     * Adresse saisie à la main dans le CMS (elle remplace celle de triaina.config.yml). Sinon l'adresse n'est qu'une
     * copie de la configuration, mise à jour quand le dépôt change (voir lib/config/addresses.ts).
     */
    urlOverride: integer("url_override", { mode: "boolean" }).notNull().default(false),
    previewUrlOverride: integer("preview_url_override", { mode: "boolean" }).notNull().default(false),
    logoUrl: text("logo_url"),
    accentColor: text("accent_color"),
    storeKind: text("store_kind", { enum: STORE_KINDS }).notNull(),
    /** LocalStore : chemin du dépôt sur le serveur. */
    localPath: text("local_path"),
    /** GitHubStore */
    repoOwner: text("repo_owner"),
    repoName: text("repo_name"),
    installationId: integer("installation_id"),
    branch: text("branch").notNull().default("main"),
    /** Cache du dernier commit connu (affichage de l'accueil agence). */
    headSha: text("head_sha"),
    headAt: integer("head_at", { mode: "timestamp_ms" }),
    headAuthor: text("head_author"),
    headMessage: text("head_message"),
    deployState: text("deploy_state", { enum: DEPLOY_STATES }),
    deployUrl: text("deploy_url"),
    /** Fenêtre Claude : modèle choisi par l'agence pour ce site (null : modèle par défaut du CMS). */
    assistantModel: text("assistant_model"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    archivedAt: integer("archived_at", { mode: "timestamp_ms" }),
  },
  (t) => [index("site_org_idx").on(t.organizationId)],
);

export const siteMember = sqliteTable(
  "site_member",
  {
    id: id(),
    siteId: text("site_id")
      .notNull()
      .references(() => site.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    role: text("role", { enum: SITE_ROLES }).notNull(),
    invitedById: text("invited_by_id").references(() => user.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("site_member_unique").on(t.siteId, t.userId), index("site_member_user_idx").on(t.userId)],
);

export const githubInstallation = sqliteTable("github_installation", {
  id: integer("id").primaryKey({ autoIncrement: false }),
  organizationId: text("organization_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  accountLogin: text("account_login").notNull(),
  accountType: text("account_type").notNull(),
  createdAt: createdAt(),
});

export const auditLog = sqliteTable(
  "audit_log",
  {
    id: id(),
    organizationId: text("organization_id").references(() => organization.id, { onDelete: "cascade" }),
    siteId: text("site_id").references(() => site.id, { onDelete: "cascade" }),
    actorId: text("actor_id").references(() => user.id, { onDelete: "set null" }),
    /** Nom et e-mail au moment de l'action (conservés si le compte est supprimé). */
    actorLabel: text("actor_label"),
    action: text("action").notNull(),
    target: text("target"),
    commitSha: text("commit_sha"),
    meta: text("meta", { mode: "json" }).$type<Record<string, unknown>>(),
    ip: text("ip"),
    createdAt: createdAt(),
  },
  (t) => [
    index("audit_site_idx").on(t.siteId, t.createdAt),
    index("audit_org_idx").on(t.organizationId, t.createdAt),
    index("audit_action_idx").on(t.action, t.target, t.createdAt),
  ],
);

/** Réglages secrets de l'application (ex. identifiants de la GitHub App), chiffrés en AES-GCM. */
export const appSecret = sqliteTable("app_secret", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: updatedAt(),
});

export const schema = {
  user,
  session,
  account,
  verification,
  rateLimit,
  organization,
  organizationMember,
  site,
  siteMember,
  githubInstallation,
  auditLog,
  appSecret,
};

export type User = typeof user.$inferSelect;
export type Site = typeof site.$inferSelect;
export type Organization = typeof organization.$inferSelect;
export type AuditEntry = typeof auditLog.$inferSelect;
