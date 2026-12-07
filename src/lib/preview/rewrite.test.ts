import { describe, expect, it } from "vitest";
import { markdownToHtml } from "./markdown";
import { alternateLinks, normalizePagePath, previewPagePath } from "./path";
import { rewriteCss, rewriteHtml, rewriteSrcset, rewriteUrl } from "./rewrite";

const ctx = { prefix: "/apercu/t", origins: ["https://www.site.fr"] };

describe("réécriture des adresses de l'aperçu", () => {
  it("fait passer les adresses du site par le préfixe, pas les autres", () => {
    expect(rewriteUrl("/assets/a.jpg", ctx)).toBe("/apercu/t/assets/a.jpg");
    expect(rewriteUrl("https://www.site.fr/fr/contact", ctx)).toBe("/apercu/t/fr/contact");
    expect(rewriteUrl("https://www.site.fr", ctx)).toBe("/apercu/t/");
    expect(rewriteUrl("https://cdn.example.com/x.js", ctx)).toBe("https://cdn.example.com/x.js");
    expect(rewriteUrl("//cdn.example.com/x.js", ctx)).toBe("//cdn.example.com/x.js");
    expect(rewriteUrl("images/a.jpg", ctx)).toBe("images/a.jpg");
    expect(rewriteUrl("/apercu/t/deja.css", ctx)).toBe("/apercu/t/deja.css");
  });

  it("réécrit les variantes des scripts de chargement différé (data-srcset-webp, data-back…)", () => {
    const html = rewriteHtml(
      '<img data-srcset-webp="/a.jpg.webp 446w" data-lazy-srcset="https://www.site.fr/b.jpg 2x" data-src-webp="/c.webp" data-id="/pas-une-image"><section data-back="https://www.site.fr/d.jpg" data-back-webp="/d.jpg.webp" data-scroll-speed="-0.5">',
      { ...ctx, headHtml: "", bodyHtml: "" },
    );
    expect(html).toBe(
      '<img data-srcset-webp="/apercu/t/a.jpg.webp 446w" data-lazy-srcset="/apercu/t/b.jpg 2x" data-src-webp="/apercu/t/c.webp" data-id="/pas-une-image"><section data-back="/apercu/t/d.jpg" data-back-webp="/apercu/t/d.jpg.webp" data-scroll-speed="-0.5">',
    );
  });

  it("réécrit srcset et CSS", () => {
    expect(rewriteSrcset("/a-500.jpg 500w, /a-1000.jpg 1000w", ctx)).toBe("/apercu/t/a-500.jpg 500w, /apercu/t/a-1000.jpg 1000w");
    expect(rewriteCss(`@font-face{src:url("/fonts/a.woff2")} .x{background:url(/i.png)} .y{background:url(data:image/png;base64,AA)} @import "/b.css";`, ctx)).toBe(
      `@font-face{src:url("/apercu/t/fonts/a.woff2")} .x{background:url(/apercu/t/i.png)} .y{background:url(data:image/png;base64,AA)} @import "/apercu/t/b.css";`,
    );
  });

  it("réécrit la page, injecte l'aperçu et neutralise ce qui gênerait", () => {
    const html = `<!doctype html><html><head><base href="https://www.site.fr/"><meta http-equiv="Content-Security-Policy" content="script-src 'self'"><link rel="stylesheet" href="/css/site.css"><style>.h{background:url('/h.jpg')}</style></head><body><img src="/a.jpg" srcset="/a.jpg 1x, /a2.jpg 2x" style="background:url(/b.jpg)"><video src="/v.mp4" autoplay muted poster="/p.jpg"></video><script>if (a<b) { x("/api"); }</script></body></html>`;
    const out = rewriteHtml(html, { ...ctx, headHtml: "<!--tête-->", bodyHtml: "<!--pont-->" });
    expect(out).toContain('<head><!--tête--><link rel="stylesheet" href="/apercu/t/css/site.css">');
    expect(out).not.toContain("<base");
    expect(out).not.toContain("Content-Security-Policy");
    expect(out).toContain(`.h{background:url('/apercu/t/h.jpg')}`);
    expect(out).toContain('<img src="/apercu/t/a.jpg" srcset="/apercu/t/a.jpg 1x, /apercu/t/a2.jpg 2x" style="background:url(/apercu/t/b.jpg)">');
    expect(out).toContain('<video preload="none" src="/apercu/t/v.mp4" muted poster="/apercu/t/p.jpg">');
    expect(out).toContain(`<script>if (a<b) { x("/api"); }</script>`);
    expect(out).toMatch(/<!--pont--><\/body><\/html>$/);
  });
});

describe("adresse de la page à prévisualiser", () => {
  it("remplit le gabarit avec les champs, la langue et l'identifiant", () => {
    expect(previewPagePath("{url}", { url: "/fr/a-propos" }, {})).toBe("/fr/a-propos");
    expect(previewPagePath("/{locale}/{slug}", {}, { locale: "fr", slug: "spa" })).toBe("/fr/spa");
    expect(previewPagePath("/{locale}/", {}, { locale: "ar" })).toBe("/ar/");
    expect(previewPagePath("{fields.seo.url}", { seo: { url: "chambres" } }, {})).toBe("/chambres");
  });

  it("n'accepte qu'une adresse du site lui-même, sans remontée de dossier", () => {
    expect(previewPagePath("{url}", { url: "https://www.site.fr/fr/?q=1#top" }, { siteUrls: ["https://www.site.fr"] })).toBe("/fr/?q=1");
    expect(previewPagePath("{url}", { url: "https://autre.fr/x" }, { siteUrls: ["https://www.site.fr"] })).toBeNull();
    expect(previewPagePath("{url}", { url: "/fr/../../etc" }, {})).toBeNull();
    expect(previewPagePath("{url}", { url: "" }, {})).toBeNull();
    expect(previewPagePath(undefined, {}, {})).toBeNull();
  });
});

describe("adresses comparables", () => {
  it("ignore « / » final, .html, index, requête et ancre", () => {
    expect(normalizePagePath("/fr/")).toBe("/fr");
    expect(normalizePagePath("/fr/index.html")).toBe("/fr");
    expect(normalizePagePath("/fr/contact.html?x=1#plan")).toBe("/fr/contact");
    expect(normalizePagePath("/")).toBe("/");
    expect(normalizePagePath("/index.html")).toBe("/");
    expect(normalizePagePath("/fr/caf%C3%A9")).toBe("/fr/café");
  });
});

describe("traductions déclarées par une page", () => {
  it("lit les liens hreflang, quel que soit l'ordre des attributs", () => {
    const html = `<head><link rel="alternate" href="https://www.site.fr/fr/evenements-groupes" hreflang="fr">
      <link hreflang='x-default' rel='alternate' href='/events-groups'><link rel="canonical" href="/x"><link rel="stylesheet" href="/a.css"></head>`;
    expect(alternateLinks(html)).toEqual([
      { hreflang: "fr", path: "/fr/evenements-groupes" },
      { hreflang: "x-default", path: "/events-groups" },
    ]);
  });
});

describe("Markdown de l'aperçu", () => {
  it("convertit l'essentiel et échappe le reste", () => {
    expect(markdownToHtml("## Titre\n\nUn **gras** et *italique* [lien](https://a.fr).\n\n- un\n- deux")).toBe(
      '<h2>Titre</h2><p>Un <strong>gras</strong> et <em>italique</em> <a href="https://a.fr">lien</a>.</p><ul><li>un</li><li>deux</li></ul>',
    );
    expect(markdownToHtml("<script>x</script> [a](javascript:void)")).toBe("<p>&lt;script&gt;x&lt;/script&gt; a</p>");
  });
});
