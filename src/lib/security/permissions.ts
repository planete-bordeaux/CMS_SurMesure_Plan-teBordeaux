/**
 * Rôles et permissions.
 *
 * - owner (agence)  : tous les droits.
 * - admin (agence)  : sites et membres (sauf les propriétaires), contenus.
 * - editor (client) : contenus et médias de ses sites.
 * - viewer          : lecture seule.
 *
 * Les rôles agence s'appliquent à tous les sites de l'organisation ;
 * les rôles client sont donnés site par site.
 */

export type Role = "owner" | "admin" | "editor" | "viewer";

export type Permission =
  | "site:read"
  | "content:write"
  | "media:write"
  | "history:restore"
  | "members:read"
  | "members:manage"
  | "site:settings"
  | "config:write"
  | "site:create"
  | "org:manage";

const MATRIX: Record<Role, readonly Permission[]> = {
  owner: [
    "site:read",
    "content:write",
    "media:write",
    "history:restore",
    "members:read",
    "members:manage",
    "site:settings",
    "config:write",
    "site:create",
    "org:manage",
  ],
  admin: [
    "site:read",
    "content:write",
    "media:write",
    "history:restore",
    "members:read",
    "members:manage",
    "site:settings",
    "config:write",
    "site:create",
  ],
  editor: ["site:read", "content:write", "media:write", "history:restore"],
  viewer: ["site:read"],
};

export function can(role: Role | null | undefined, permission: Permission): boolean {
  return role ? MATRIX[role].includes(permission) : false;
}

export function isAgencyRole(role: Role | null | undefined): role is "owner" | "admin" {
  return role === "owner" || role === "admin";
}

/** Rôles qu'un rôle donné peut attribuer à d'autres personnes. */
export function assignableRoles(role: Role): Role[] {
  if (role === "owner") return ["owner", "admin", "editor", "viewer"];
  if (role === "admin") return ["admin", "editor", "viewer"];
  return [];
}

export const ROLE_LABELS: Record<Role, string> = {
  owner: "Propriétaire",
  admin: "Administrateur",
  editor: "Éditeur",
  viewer: "Lecteur",
};

export const ROLE_DESCRIPTIONS: Record<Role, string> = {
  owner: "Tous les droits sur l'agence et ses sites.",
  admin: "Gère les sites, les membres et les contenus.",
  editor: "Modifie les contenus et les médias.",
  viewer: "Consulte le site sans rien modifier.",
};
