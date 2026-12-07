import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pinnedRequest, resolveTarget, type Resolver } from "./pinned-fetch";

/** Requêtes sortantes de l'aperçu : adresse vérifiée puis connexion figée sur elle (pas de « DNS rebinding »). */

let server: http.Server;
let port = 0;
const seen: Array<{ host?: string; url?: string }> = [];

beforeAll(async () => {
  server = http.createServer((req, res) => {
    seen.push({ host: req.headers.host, url: req.url });
    if (req.url === "/redirige") {
      res.writeHead(302, { location: "http://ailleurs.test/" });
      res.end();
      return;
    }
    if (req.url === "/gros") {
      res.writeHead(200, { "content-type": "text/plain" });
      res.end("x".repeat(5000));
      return;
    }
    res.writeHead(200, { "content-type": "text/html" });
    res.end("<p>page du site</p>");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = (server.address() as AddressInfo).port;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

describe("resolveTarget", () => {
  it("refuse un nom qui pointe, même en partie, vers une adresse interne", async () => {
    const resolver: Resolver = async () => [
      { address: "93.184.216.34", family: 4 },
      { address: "10.0.0.5", family: 4 },
    ];
    expect(await resolveTarget(new URL("https://site-client.test/"), { resolver })).toBeNull();
  });

  it("accepte un nom qui ne pointe que vers des adresses publiques", async () => {
    const resolver: Resolver = async () => [{ address: "93.184.216.34", family: 4 }];
    expect(await resolveTarget(new URL("https://site-client.test/"), { resolver })).toEqual({ address: "93.184.216.34", family: 4 });
  });

  it("refuse adresses IP internes, noms internes, identifiants dans l'URL et autres protocoles", async () => {
    for (const raw of ["http://127.0.0.1/", "http://169.254.169.254/latest", "http://[::1]/", "http://cms.railway.internal/", "http://localhost:3000/", "http://user:pass@93.184.216.34/", "file:///etc/passwd", "ftp://93.184.216.34/"]) {
      expect(await resolveTarget(new URL(raw), { resolver: async () => [{ address: "93.184.216.34", family: 4 }] }), raw).toBeNull();
    }
  });
});

describe("pinnedRequest", () => {
  it("se connecte à l'adresse vérifiée même si le DNS change ensuite (rebinding simulé)", async () => {
    let calls = 0;
    // Premier appel : l'adresse « vérifiée » ; tout appel suivant renverrait une adresse interne différente.
    const resolver: Resolver = async () => (calls++ === 0 ? [{ address: "127.0.0.1", family: 4 }] : [{ address: "10.255.255.1", family: 4 }]);
    const response = await pinnedRequest(new URL(`http://rebind.test:${port}/page`), { allowPrivate: true, resolver, timeoutMs: 3000 });
    expect(calls).toBe(1);
    expect(response?.status).toBe(200);
    expect(response?.address).toBe("127.0.0.1");
    expect(new TextDecoder().decode(response!.bytes)).toContain("page du site");
    // Le nom d'hôte de l'URL est conservé (en-tête Host), seule l'adresse de connexion est figée.
    expect(seen.at(-1)).toMatchObject({ host: `rebind.test:${port}`, url: "/page" });
  });

  it("refuse sans se connecter si l'adresse résolue est interne", async () => {
    const before = seen.length;
    const response = await pinnedRequest(new URL(`http://rebind.test:${port}/page`), { resolver: async () => [{ address: "127.0.0.1", family: 4 }] });
    expect(response).toBeNull();
    expect(seen.length).toBe(before);
  });

  it("ne suit pas les redirections (l'appelant revalide chaque saut)", async () => {
    const response = await pinnedRequest(new URL(`http://127.0.0.1:${port}/redirige`), { allowPrivate: true });
    expect(response?.status).toBe(302);
    expect(response?.headers.location).toBe("http://ailleurs.test/");
  });

  it("abandonne une réponse plus grosse que la limite", async () => {
    expect(await pinnedRequest(new URL(`http://127.0.0.1:${port}/gros`), { allowPrivate: true, maxBytes: 1000 })).toBeNull();
  });
});
