import type { MetadataRoute } from "next";

/** Manifeste PWA : le CMS s'installe comme une application (Dock, écran d'accueil). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "CMS Planète Bordeaux × Triaina",
    short_name: "Planète Bordeaux",
    categories: ["productivity", "business"],
    description: "Modifiez le contenu de votre site, simplement.",
    start_url: "/",
    display: "standalone",
    background_color: "#faf8f5",
    theme_color: "#150e10",
    lang: "fr",
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
      { src: "/apple-icon", sizes: "180x180", type: "image/png" },
    ],
  };
}
