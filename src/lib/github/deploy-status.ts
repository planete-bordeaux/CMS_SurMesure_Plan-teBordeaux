import type { DeployStatus } from "@/lib/store/types";

/**
 * Statut de publication d'un commit à partir des signaux GitHub :
 * - « check runs » et « commit statuses » (Cloudflare Pages, Vercel, Netlify) ;
 * - « deployments » (Railway, Render, et tout hébergeur qui utilise l'API Deployments).
 */

export type CheckRun = {
  name: string;
  status: "queued" | "in_progress" | "completed" | string;
  conclusion: "success" | "failure" | "neutral" | "cancelled" | "skipped" | "timed_out" | "action_required" | "stale" | null | string;
  details_url?: string | null;
  html_url?: string | null;
  app?: { name?: string; slug?: string } | null;
};

export type CommitStatus = {
  state: "pending" | "success" | "failure" | "error" | string;
  context: string;
  target_url?: string | null;
  updated_at?: string;
};

/** Dernier état d'un déploiement GitHub pour le commit. */
export type DeploymentSignal = {
  environment: string;
  /** Sans état : déploiement créé, pas encore commencé. */
  state: "queued" | "in_progress" | "pending" | "success" | "failure" | "error" | "inactive" | null | string;
  /** Adresse du site publié (environment_url), sinon journal de déploiement. */
  url?: string | null;
  provider?: string | null;
  updatedAt?: string;
};

const HOSTING = /cloudflare|pages|vercel|netlify|deploy|render|railway/i;

export function deployStatusFrom(checks: CheckRun[], statuses: CommitStatus[], deployments: DeploymentSignal[] = []): DeployStatus {
  // Un hébergeur qui passe par l'API Deployments (Railway…) : c'est le signal le plus direct.
  const active = deployments.filter((d) => d.state !== "inactive");
  if (active.length) {
    const failed = active.some((d) => d.state === "failure" || d.state === "error");
    const pending = active.some((d) => !d.state || ["queued", "in_progress", "pending"].includes(d.state));
    const withUrl = active.find((d) => d.url) ?? active[0]!;
    return {
      state: failed ? "failure" : pending ? "pending" : "success",
      url: withUrl.url ?? null,
      provider: withUrl.provider ?? withUrl.environment,
      updatedAt: withUrl.updatedAt,
    };
  }

  // On privilégie les signaux venant d'un hébergeur ; à défaut, tous les signaux.
  const hostingChecks = checks.filter((c) => HOSTING.test(`${c.name} ${c.app?.name ?? ""} ${c.app?.slug ?? ""}`));
  const hostingStatuses = statuses.filter((s) => HOSTING.test(s.context));
  const useChecks = hostingChecks.length || hostingStatuses.length ? hostingChecks : checks;
  const useStatuses = hostingChecks.length || hostingStatuses.length ? hostingStatuses : statuses;

  if (useChecks.length === 0 && useStatuses.length === 0) return { state: "unknown" };

  const pending =
    useChecks.some((c) => c.status !== "completed") || useStatuses.some((s) => s.state === "pending");
  const failed =
    useChecks.some((c) => c.status === "completed" && ["failure", "timed_out", "cancelled", "action_required"].includes(String(c.conclusion))) ||
    useStatuses.some((s) => s.state === "failure" || s.state === "error");

  const status = useStatuses.find((s) => s.target_url) ?? null;
  const check = useChecks.find((c) => c.details_url) ?? null;
  const url = status?.target_url ?? check?.details_url ?? check?.html_url ?? null;
  const provider = status?.context ?? check?.app?.name ?? check?.name;

  return { state: failed ? "failure" : pending ? "pending" : "success", url, provider, updatedAt: status?.updated_at };
}
