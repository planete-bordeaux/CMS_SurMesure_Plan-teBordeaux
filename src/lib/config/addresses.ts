import type { SiteConfig } from "./schema";

/**
 * Adresses d'un site (publique et de prévisualisation).
 *
 * Par défaut, triaina.config.yml fait foi (site.url, site.preview_url) : l'adresse enregistrée dans le CMS n'en est
 * qu'une copie (affichage du tableau de bord, « Voir le site »), mise à jour quand le dépôt change. Sinon une adresse
 * corrigée dans le dépôt resterait masquée par la copie faite à la connexion du site (aperçu cassé).
 * Exception : une adresse saisie à la main dans le CMS (`…Override`, ex. un autre port en démonstration) est gardée.
 */
export type StoredAddresses = { url: string | null; previewUrl: string | null; urlOverride?: boolean; previewUrlOverride?: boolean };

const clean = (value: string | null | undefined) => value?.trim().replace(/\/+$/, "") || null;

export function siteAddresses(config: Pick<SiteConfig, "site"> | null | undefined, site: StoredAddresses) {
  const configured = { url: clean(config?.site.url), previewUrl: clean(config?.site.preview_url) };
  const pick = (fromConfig: string | null, stored: string | null, override: boolean | undefined) =>
    override ? (clean(stored) ?? fromConfig) : (fromConfig ?? clean(stored));
  const url = pick(configured.url, site.url, site.urlOverride);
  const previewUrl = pick(configured.previewUrl, site.previewUrl, site.previewUrlOverride);
  return {
    url,
    previewUrl,
    /** Adresses indiquées par la configuration du dépôt (null : absente). */
    configured,
    /** D'où vient l'adresse de prévisualisation effective. */
    previewSource: (previewUrl && previewUrl === configured.previewUrl ? "config" : "settings") as "config" | "settings",
  };
}

/**
 * Adresse saisie dans le CMS (réglages, connexion d'un site) : remplace-t-elle celle de la configuration ?
 * Non si elle est vide ou identique : le CMS suit alors la configuration.
 */
export function addressOverride(input: string | null | undefined, configured: string | null): { value: string | null; override: boolean } {
  const value = clean(input);
  if (!configured) return { value, override: false };
  if (!value || value === configured) return { value: configured, override: false };
  return { value, override: true };
}
