import { describe, expect, it } from "vitest";
import { detectType } from "./mime";
import { sanitizeFilename, uniqueFilename } from "./filename";
import { sanitizeSvg } from "./sanitize-svg";
import { sanitizeRichText } from "./sanitize-html";

const enc = (s: string) => new TextEncoder().encode(s);

describe("détection du type MIME", () => {
  it("reconnaît les formats par leur signature", () => {
    expect(detectType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0]))?.mime).toBe("image/jpeg");
    expect(detectType(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))?.mime).toBe("image/png");
    expect(detectType(enc("RIFF\0\0\0\0WEBPVP8 "))?.mime).toBe("image/webp");
    expect(detectType(enc("GIF89a..."))?.mime).toBe("image/gif");
    expect(detectType(enc("\0\0\0\x1cftypavif\0\0"))?.mime).toBe("image/avif");
    expect(detectType(enc("%PDF-1.7\n"))?.mime).toBe("application/pdf");
    expect(detectType(enc('<?xml version="1.0"?>\n<!-- logo -->\n<svg xmlns="http://www.w3.org/2000/svg"></svg>'))?.mime).toBe("image/svg+xml");
  });

  it("refuse un faux fichier (script renommé en .jpg, HTML)", () => {
    expect(detectType(enc("#!/bin/sh\nrm -rf /"))).toBeNull();
    expect(detectType(enc("<html><script>alert(1)</script></html>"))).toBeNull();
    expect(detectType(enc("MZ\x90\0"))).toBeNull();
  });
});

describe("noms de fichiers", () => {
  it("assainit les noms", () => {
    expect(sanitizeFilename("Photo Été 2024 (1).JPG")).toBe("photo-ete-2024-1.jpg");
    expect(sanitizeFilename("../../etc/passwd")).toBe("passwd");
    expect(sanitizeFilename(".htaccess")).toBe("htaccess");
    expect(sanitizeFilename("carte.jpeg", "webp")).toBe("carte.webp");
    expect(sanitizeFilename("x.JPEG")).toBe("x.jpg");
  });
  it("évite les collisions", () => {
    expect(uniqueFilename("lac.webp", new Set(["lac.webp", "lac-2.webp"]))).toBe("lac-3.webp");
  });
});

describe("nettoyage", () => {
  it("retire le JavaScript des SVG", () => {
    const svg = sanitizeSvg(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10" onload="alert(1)"><script>alert(2)</script><a href="javascript:alert(3)"><rect width="10" height="10" fill="red"/></a><foreignObject><iframe src="x"/></foreignObject><use href="https://evil.test/x.svg#a"/><use href="#ok"/><path d="M0 0" style="background:url(javascript:alert(4))"/></svg>`,
    );
    expect(svg).not.toMatch(/script|onload|javascript|foreignObject|iframe|evil|style/i);
    expect(svg).toContain('viewBox="0 0 10 10"');
    expect(svg).toContain('<use href="#ok"');
  });

  it("ne garde que les balises autorisées dans le texte riche", () => {
    expect(sanitizeRichText('<p onclick="x">Salut <a href="javascript:alert(1)">lien</a> <a href="https://ok.fr" target="_blank">ok</a><img src=x onerror=alert(1)></p>')).toBe(
      '<p>Salut <a>lien</a> <a href="https://ok.fr" target="_blank" rel="noopener noreferrer">ok</a></p>',
    );
    expect(sanitizeRichText("À PROPOS DE<br /><em>Hôtel</em>")).toBe("À PROPOS DE<br><em>Hôtel</em>");
  });

  it("garde les <span> de mise en forme du site (classes, data-*) et <small>", () => {
    expect(sanitizeRichText('Le Bain <span class="signature">Relaxant</span>')).toBe('Le Bain <span class="signature">Relaxant</span>');
    expect(sanitizeRichText('<span class="signature x__y" data-scroll data-scroll-speed="-0.5" style="color:red" onclick="a()">T</span>')).toBe(
      '<span class="signature x__y" data-scroll data-scroll-speed="-0.5">T</span>',
    );
    expect(sanitizeRichText('<span class="a&quot;b" style="x">T</span> <small>mentions</small>')).toBe("T <small>mentions</small>");
    expect(sanitizeRichText('<span data-onload="x" onmouseover="alert(1)">T</span>')).toBe('<span data-onload="x">T</span>');
  });

  it("garde la classe et les data-* d'un lien (badge « PDF » des liens documents), pas le reste", () => {
    expect(
      sanitizeRichText('Procédure : <a class="doc-a" data-ext="pdf" href="/pro/wp-content/uploads/DAE.pdf" rel="noopener" target="_blank" onclick="x()" style="color:red">CLIQUEZ ICI</a>.'),
    ).toBe('Procédure : <a class="doc-a" data-ext="pdf" href="/pro/wp-content/uploads/DAE.pdf" target="_blank" rel="noopener noreferrer">CLIQUEZ ICI</a>.');
    expect(sanitizeRichText('<a class="ok x&quot;y" href="javascript:alert(1)">T</a>')).toBe('<a class="ok">T</a>');
  });
});
