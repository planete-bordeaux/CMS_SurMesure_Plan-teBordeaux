import { cn } from "@/lib/utils";
import { mediaUrl } from "@/lib/media-url";
import { accentTokens } from "@/lib/color";

/** Logo d'un site (URL absolue ou média du dépôt) ou, à défaut, monogramme à sa couleur. */
export function SiteAvatar({
  site,
  size = 32,
  className,
}: {
  site: { slug: string; name: string; logoUrl?: string | null; accentColor?: string | null };
  size?: number;
  className?: string;
}) {
  const src = site.logoUrl
    ? /^https?:\/\//.test(site.logoUrl)
      ? site.logoUrl
      : mediaUrl(site.slug, site.logoUrl)
    : null;
  const tokens = accentTokens(site.accentColor);
  if (src) {
    return (
      <span
        className={cn("grid shrink-0 place-items-center overflow-hidden rounded-lg ring-1 ring-border", className)}
        style={{ width: size, height: size }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt="" className="size-full object-cover" />
      </span>
    );
  }
  return (
    <span
      className={cn("grid shrink-0 place-items-center rounded-lg font-display select-none", className)}
      style={{ width: size, height: size, background: tokens["--brand"], color: tokens["--brand-foreground"], fontSize: size * 0.55 }}
      aria-hidden
    >
      {site.name.replace(/^(hôtel|hotel|le|la|les)\s+/i, "").slice(0, 1).toUpperCase()}
    </span>
  );
}
