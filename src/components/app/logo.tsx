import { cn } from "@/lib/utils";

/*
 * Logo du CMS Planète Bordeaux × Triaina.
 * - Le « B grappe » vient du logotype de la charte Bordeaux · Bordeaux Supérieur (V2, janvier 2026) : le B au pinceau
 *   (couleur du texte) et ses quatre raisins aux couleurs des vins (rosé, rouge, blanc, crémant). La charte interdit
 *   d'en modifier la forme ou les couleurs : tracés repris tels quels (sources/logo_svg.html du dépôt du site).
 * - Le trident Triaina (trois barres, barre centrale en bleu Triaina) signe l'outil.
 * Ni l'un ni l'autre n'est soumis à la marque blanche des sites.
 */

const B_PATH =
  "M191.883 40.2827C191.809 40.258 187.399 38.5878 181.327 37.436C182.66 33.6101 183.038 28.7147 180.356 25.4731C177.444 21.9517 171.643 21.0631 163.12 22.8403C158.257 23.8523 154.999 24.6339 152.852 25.2098C157.656 22.47 165.9 17.5253 168.665 14.4893C174.161 8.44204 172.836 4.58332 172.014 3.20109C170.236 0.222711 165.744 -0.764596 160.297 0.617634C155.361 1.87645 150.104 5.47189 145.504 10.754C143.818 12.6957 140.181 17.6158 138.363 20.0923C138.708 16.9082 138.387 11.8565 136.059 8.86987C134.718 7.15031 132.891 6.29465 130.621 6.34401H130.292L129.329 10.7293L129.971 10.5894C132.209 10.0958 133.821 10.4578 134.776 11.6837C136.956 14.4893 135.36 21.277 133.854 24.2883C130.407 31.1995 125.034 41.5333 119.003 51.5462L118.913 51.6943L121.653 62.8509L122.146 61.6826C122.253 61.4275 132.982 36.1607 139.943 25.1522C150.408 8.59836 156.266 5.79277 158.792 4.59154C162.651 2.74857 165.744 2.92135 167.069 5.06052C168.55 7.46296 167.447 12.1198 162.486 16.0278C154.95 21.9517 143.02 28.3034 142.904 28.3692L140.469 29.6609L143.184 29.1508C143.39 29.1097 164.008 25.2674 168.286 25.2674C172.26 25.2674 175.305 26.5344 177.09 28.9287C178.653 31.0267 179.155 33.9146 178.497 36.9752C175.255 36.5062 171.709 36.243 168.179 36.4651C157.944 37.0904 149.536 40.3156 143.176 46.042C140.28 48.6501 138.108 52.9449 139.548 56.0961C140.535 58.2681 143.596 60.613 152.514 59.4776C157.377 58.8605 163.605 56.0878 167.34 53.7841C173.264 50.1146 177.592 45.5236 180.225 40.1099C184.651 41.1877 188.469 42.5699 190.205 43.1952L190.871 43.4338L192.336 40.4555L191.908 40.2909L191.883 40.2827ZM174.186 45.2439C171.084 48.8805 162.897 55.4461 151.84 56.96C148.59 57.4042 144.459 56.5486 143.225 54.0885C142.279 52.188 143.291 49.6374 146.154 46.7084C146.985 45.861 154.505 38.6207 169.142 38.6207C169.595 38.6207 170.047 38.6207 170.508 38.6454C172.845 38.7195 175.296 39.065 177.666 39.5422C176.555 42.282 174.91 44.3882 174.177 45.2521L174.186 45.2439Z";

const GRAPES = [
  { d: "M121.34 39.8466C121.069 39.7068 120.797 39.5833 120.55 39.4435C119.941 39.0897 119.316 38.5302 118.551 38.5302C117.786 38.5302 117.185 39.1226 116.576 39.4764C115.967 39.8302 115.474 40.2827 115.104 40.9162C114.733 41.5497 114.289 42.1503 114.289 42.9073C114.289 43.6642 114.322 44.5281 114.676 45.1452C115.029 45.7622 115.885 46.0667 116.51 46.4287C116.831 46.6179 117.16 46.7578 117.514 46.8565L121.324 39.8466H121.34Z", fill: "#ef8c94" },
  { d: "M123.405 31.7507C123.405 32.6475 123.109 33.388 122.689 34.112C122.27 34.836 121.883 35.6999 121.134 36.136C120.386 36.5721 119.505 36.8436 118.608 36.8436C117.712 36.8436 116.872 36.4322 116.148 36.0126C115.424 35.593 114.75 34.9759 114.322 34.2272C113.894 33.4785 113.738 32.6475 113.738 31.7507C113.738 30.8539 114.108 30.1134 114.528 29.3894C114.947 28.6654 115.408 27.9249 116.148 27.4888C116.889 27.0528 117.703 26.7484 118.6 26.7484C119.497 26.7484 120.262 27.1926 120.978 27.6122C121.694 28.0319 122.36 28.5749 122.788 29.3154C123.216 30.0558 123.38 30.8457 123.38 31.7425L123.405 31.7507Z", fill: "#bf3a2b" },
  { d: "M131.501 21.3593C131.073 20.6106 130.168 19.829 129.419 19.3929C128.671 18.9569 127.79 18.7594 126.894 18.7594C125.997 18.7594 125.223 19.1955 124.499 19.6151C123.775 20.0347 123.076 20.5695 122.648 21.3099C122.22 22.0504 122.13 22.8732 122.13 23.77C122.13 24.6668 122.451 25.3744 122.87 26.0984C123.29 26.8224 123.775 27.4724 124.516 27.9002C125.256 28.328 126.005 28.6736 126.902 28.6736C127.124 28.6736 127.338 28.6489 127.552 28.616L131.509 21.3429L131.501 21.3593Z", fill: "#f6d50d" },
  { d: "M120.509 20.3144C120.509 21.2112 119.991 21.9681 119.579 22.6922C119.168 23.4162 118.584 24.0003 117.843 24.4364C117.103 24.8725 116.362 25.2016 115.466 25.2016C114.569 25.2016 113.795 24.8889 113.071 24.4611C112.347 24.0332 111.862 23.3833 111.434 22.6428C111.006 21.9023 110.29 21.203 110.29 20.3144C110.29 19.4258 111.047 18.7265 111.459 18.0024C111.87 17.2784 112.413 16.7601 113.162 16.324C113.911 15.888 114.569 15.6411 115.457 15.6411C116.346 15.6411 117.218 15.5918 117.934 16.0114C118.65 16.431 119.061 17.2291 119.489 17.9778C119.917 18.7265 120.501 19.4176 120.501 20.3144H120.509Z", fill: "#e0c18c" },
];

/** Le « B grappe » de Planète Bordeaux (cadre carré, le B et ses raisins centrés). */
export function LogoMark({ className, size = 28 }: { className?: string; size?: number }) {
  return (
    <svg viewBox="104 -6 96 76" width={size} height={size} aria-hidden className={cn("shrink-0 text-foreground", className)}>
      <path d={B_PATH} fill="currentColor" />
      {GRAPES.map((g) => (
        <path key={g.d.slice(0, 12)} d={g.d} fill={g.fill} />
      ))}
    </svg>
  );
}

/** Le trident Triaina (charte triaina.fr). */
export function TriainaMark({ className, size = 16 }: { className?: string; size?: number }) {
  return (
    <svg viewBox="0 0 40 40" width={size} height={size} aria-hidden className={cn("shrink-0 text-foreground", className)}>
      <rect x="18" y="5" width="4" height="25" rx="1" fill="#2563eb" />
      <rect x="10" y="12" width="3" height="15" rx="1" fill="currentColor" />
      <rect x="27" y="12" width="3" height="15" rx="1" fill="currentColor" />
    </svg>
  );
}

export function Logo({ className, compact = false }: { className?: string; compact?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-2", className)} role="img" aria-label="Planète Bordeaux × Triaina CMS">
      <LogoMark size={34} />
      {!compact && (
        <span className="flex flex-col leading-none" aria-hidden>
          <span className="font-brand text-[16px] text-foreground">planète bordeaux</span>
          <span className="mt-1 inline-flex items-center gap-1 font-mono text-[9px] tracking-[0.24em] text-accent-text uppercase">
            × <TriainaMark size={11} className="-mx-0.5" /> Triaina · CMS
          </span>
        </span>
      )}
    </span>
  );
}

/**
 * Co-marque des écrans de connexion : « B grappe » + « planète bordeaux » × trident + « Triaina ».
 * `inverse` : sur fond sombre ou photo (B et barres latérales en blanc ; les raisins et la barre bleue gardent
 * leurs couleurs, comme l'exige la charte).
 */
export function CoBrandLockup({ className, inverse = false, size = "md" }: { className?: string; inverse?: boolean; size?: "md" | "lg" }) {
  const lg = size === "lg";
  return (
    <span
      role="img"
      aria-label="Planète Bordeaux × Triaina"
      className={cn("inline-flex shrink-0 items-center", lg ? "gap-4" : "gap-2.5", inverse ? "text-white" : "text-foreground", className)}
    >
      <span className={cn("inline-flex items-center", lg ? "gap-2.5" : "gap-1.5")} aria-hidden>
        <LogoMark size={lg ? 52 : 34} className="text-current" />
        <span className={cn("font-brand leading-none whitespace-nowrap", lg ? "text-[26px]" : "text-[16px]")}>planète bordeaux</span>
      </span>
      <span aria-hidden className={cn("font-light leading-none opacity-50", lg ? "text-2xl" : "text-base")}>×</span>
      <span className={cn("inline-flex items-center", lg ? "gap-1.5" : "gap-1")} aria-hidden>
        <TriainaMark size={lg ? 34 : 22} className="text-current" />
        <span className={cn("font-semibold leading-none tracking-[0.02em]", lg ? "text-[24px]" : "text-[15px]")}>Triaina</span>
      </span>
    </span>
  );
}
