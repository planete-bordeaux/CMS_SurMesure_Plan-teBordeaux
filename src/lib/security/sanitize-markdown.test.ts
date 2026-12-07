import { marked } from "marked";
import { describe, expect, it } from "vitest";
import { isSafeUrl, sanitizeMarkdown } from "./sanitize-markdown";

/**
 * Nettoyage Markdown par analyse : ce qui contournait l'ancien filtrage par expressions régulières
 * (balises imbriquées, entités, liens automatiques, définitions, HTML en bloc) est neutralisé,
 * et un texte sain ressort à l'octet près.
 */

/**
 * Ce que produit un moteur Markdown à partir du texte nettoyé : adresses (décodées comme par un navigateur,
 * via l'analyseur d'URL standard) et attributs d'événements. Vérification indépendante du nettoyage.
 */
function dangers(markdown: string): string[] {
  const html = marked.parse(markdown, { async: false, gfm: true });
  const found: string[] = [];
  for (const match of html.matchAll(/\s(href|src)\s*=\s*"([^"]*)"/gi)) {
    const decoded = match[2]!
      .replace(/&#x([0-9a-f]+);?/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
      .replace(/&#(\d+);?/g, (_, d: string) => String.fromCodePoint(parseInt(d, 10)))
      .replace(/&colon;/gi, ":")
      .replace(/&amp;/g, "&");
    const protocol = new URL(decoded, "https://site.example/").protocol;
    if (!["https:", "http:", "mailto:", "tel:"].includes(protocol)) found.push(`${match[1]}=${match[2]}`);
  }
  for (const match of html.matchAll(/<[a-z][^>]*\son[a-z]+\s*=/gi)) found.push(match[0]);
  for (const match of html.matchAll(/<(script|iframe|object|embed|svg|math|style|form)\b/gi)) found.push(match[0]);
  return found;
}

describe("sanitizeMarkdown", () => {
  it("garde un texte sain à l'identique (syntaxe, HTML autorisé, entités, retours à la ligne)", () => {
    const md = [
      "# Bienvenue",
      "",
      "> Une **citation** avec un [lien](https://exemple.fr/a?b=1&c=2 \"titre\") et un [ancre](#plan).",
      "",
      "- Café & thé, prix < 5 €",
      "- Écrire à [l'accueil](mailto:accueil@exemple.fr) ou au [standard](tel:+33100000000)",
      "",
      "Texte <strong>gras</strong>, <br> retour, ![photo](/medias/chambre.webp) et <img src=\"/medias/a.webp\" alt=\"A\">",
      "",
      "<div class=\"encart\">",
      "Caf&eacute; offert",
      "</div>",
      "",
      "```html",
      "<p>exemple de code</p>",
      "```",
      "",
    ].join("\n");
    expect(sanitizeMarkdown(md)).toBe(md);
  });

  it("retire les scripts, y compris imbriqués pour tromper un filtrage en un seul passage", () => {
    for (const md of ["Texte <script>alert(1)</script> fin", "<scr<script>ipt>alert(1)</scr</script>ipt>", "<SCRIPT SRC=//evil.example/x.js></SCRIPT>"]) {
      const out = sanitizeMarkdown(md);
      expect(out, md).not.toBeNull();
      expect(out!.toLowerCase(), md).not.toMatch(/<\s*script/);
      expect(dangers(out!), md).toEqual([]);
    }
  });

  it("retire les gestionnaires d'événements et les balises actives, garde le reste de la balise", () => {
    expect(sanitizeMarkdown("Voir <img src=\"/a.webp\" onerror=\"alert(1)\" alt=\"A\"> ici")).toBe('Voir <img src="/a.webp" alt="A"> ici');
    expect(sanitizeMarkdown('Texte <span onmouseover="a>b">x</span>')).toBe("Texte <span>x</span>");
    expect(sanitizeMarkdown("<iframe src=\"https://evil.example\"></iframe>\n\nsuite")).not.toMatch(/iframe/);
    expect(sanitizeMarkdown("<svg onload=alert(1)>")).not.toMatch(/svg|onload/);
    const block = sanitizeMarkdown("<div onclick=\"alert(1)\">\nbonjour\n</div>\n\nsuite")!;
    expect(block).not.toMatch(/onclick/);
    expect(block).toContain("bonjour");
    expect(block).toContain("suite");
  });

  it("neutralise les liens javascript sous toutes leurs formes, en gardant le texte du lien", () => {
    const cases = [
      "[cliquez](javascript:alert(1))",
      "[cliquez](JaVaScRiPt:alert(1))",
      "[cliquez](<javascript:alert(1)>)",
      "[cliquez](&#106;avascript:alert(1))",
      "[cliquez](&#x6A;avascript&colon;alert(1))",
      "[cliquez](javascript\\:alert(1))",
      "<javascript:alert(1)>",
      "[cliquez][1]\n\n[1]: javascript:alert(1)",
      "![image](javascript:alert(1))",
      "> citation [cliquez](vbscript:msgbox(1))",
      '<a href="&#106;avascript:alert(1)">cliquez</a>',
      "[cliquez](data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==)",
    ];
    for (const md of cases) {
      expect(dangers(md), `le cas « ${md} » doit être dangereux sans nettoyage`).not.toEqual([]);
      const out = sanitizeMarkdown(md);
      expect(out, md).not.toBeNull();
      expect(dangers(out!), md).toEqual([]);
    }
    expect(sanitizeMarkdown("Avant [cliquez](javascript:alert(1)) après")).toBe("Avant cliquez après");
  });

  it("refuse plutôt que d'enregistrer ce qu'il ne sait pas isoler", () => {
    // Lien coupé sur deux lignes d'une citation : le texte vu par le moteur n'existe pas tel quel dans le fichier.
    expect(sanitizeMarkdown("> [cliquez\n> ici](javascript:alert(1))")).toBeNull();
  });
});

describe("isSafeUrl", () => {
  it("accepte http(s), mailto, tel et les adresses relatives", () => {
    for (const url of ["https://exemple.fr", "http://exemple.fr", "mailto:a@b.fr", "tel:+33100000000", "/chambres", "#plan", "?q=1", "chambres/suite", "./a:b"]) {
      expect(isSafeUrl(url), url).toBe(true);
    }
  });

  it("refuse les autres schémas, même déguisés", () => {
    for (const url of ["javascript:alert(1)", " javascript:alert(1)", "java\nscript:x", "&#106;avascript:x", "&#0000106avascript:x", "javascript&colon;x", "data:text/html,x", "vbscript:x", "&unknown;javascript:x"]) {
      expect(isSafeUrl(url), url).toBe(false);
    }
  });
});
