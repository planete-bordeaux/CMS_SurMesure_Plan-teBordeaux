"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, CalendarPlus, ExternalLink, History, Lock, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import type { Data } from "@/lib/content/document";
import { computeOperations, type Values } from "@/lib/content/values";
import { formatIso, valuesToCalendar, type CalendarValues } from "@/lib/seasons/calendar-values";
import { calendarFields } from "@/lib/seasons/fields";
import { activeSeason, isIsoDate, nextSwitches, seasonOn, todayIn, validateCalendar, type ActiveSeason } from "@/lib/seasons/resolve";
import type { SeasonsView } from "@/server/services/seasons";
import { createCalendarAction, saveCalendarAction } from "@/server/actions/seasons";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState } from "@/components/app/empty-state";
import { SaveBar, type SaveState } from "@/components/app/save-bar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { ConflictDialog, type ConflictState } from "@/features/editor/conflict-dialog";
import { useSaveShortcut, useUnsavedGuard } from "@/features/editor/use-editor-guards";
import { useDeployStatus } from "@/features/shell/deploy-status";
import { cn } from "@/lib/utils";
import { t, tn } from "@/lib/i18n";
import { SeasonTimeline } from "./season-timeline";

const MONTH_NAMES = Array.from({ length: 12 }, (_, m) => new Intl.DateTimeFormat("fr-FR", { month: "long", timeZone: "UTC" }).format(new Date(Date.UTC(2000, m, 1))));
const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

type Period = CalendarValues["periods"][number];

function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled,
}: {
  label: string;
  value: T;
  options: Array<{ value: T; label: string; color?: string }>;
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex flex-wrap gap-1 rounded-lg bg-surface-2 p-0.5 ring-1 ring-border ring-inset">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={value === option.value}
          disabled={disabled}
          onClick={() => onChange(option.value)}
          data-focus-ring
          className="flex h-8 items-center gap-2 rounded-md px-3 text-sm font-medium text-muted transition-all hover:text-foreground focus-ring disabled:opacity-60 aria-checked:bg-surface aria-checked:text-foreground aria-checked:shadow-sm"
        >
          {option.color && <span className="size-2.5 rounded-full" style={{ backgroundColor: option.color }} aria-hidden />}
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** Jour + mois (période annuelle, sans année). */
function MonthDayInput({ value, onChange, label, disabled, invalid }: { value: string; onChange: (value: string) => void; label: string; disabled?: boolean; invalid?: boolean }) {
  const month = Number(value.slice(0, 2)) || 1;
  const day = Number(value.slice(3, 5)) || 1;
  const set = (m: number, d: number) => onChange(`${String(m).padStart(2, "0")}-${String(Math.min(d, DAYS_IN_MONTH[m - 1]!)).padStart(2, "0")}`);
  return (
    <div className="flex gap-1.5" role="group" aria-label={label}>
      <Select value={String(day)} onValueChange={(v) => set(month, Number(v))} disabled={disabled}>
        <SelectTrigger aria-label={`${label} — ${t("seasons.periods.day")}`} aria-invalid={invalid || undefined} className="w-[4.5rem]">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {Array.from({ length: DAYS_IN_MONTH[month - 1]! }, (_, i) => (
            <SelectItem key={i + 1} value={String(i + 1)}>
              {i + 1}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Select value={String(month)} onValueChange={(v) => set(Number(v), day)} disabled={disabled}>
        <SelectTrigger aria-label={`${label} — ${t("seasons.periods.month")}`} aria-invalid={invalid || undefined} className="w-32 capitalize">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {MONTH_NAMES.map((name, i) => (
            <SelectItem key={name} value={String(i + 1)} className="capitalize">
              {name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

function reasonText(active: ActiveSeason, forcedUntil?: string): string {
  switch (active.reason) {
    case "forced":
      return forcedUntil ? t("seasons.today.reasonForcedUntil", { date: formatIso(forcedUntil) }) : t("seasons.today.reasonForced");
    case "dated":
      return t("seasons.today.reasonDated");
    case "recurring":
      return t("seasons.today.reasonRecurring");
    default:
      return t("seasons.today.reasonDefault");
  }
}

export function SeasonsScreen({ view }: { view: SeasonsView }) {
  const router = useRouter();
  const { seasons, site, canWrite } = view;
  const ids = React.useMemo(() => seasons.list.map((s) => s.id), [seasons]);
  const fields = React.useMemo(() => calendarFields(seasons), [seasons]);
  const seasonOf = (id: string) => seasons.list.find((s) => s.id === id);
  const label = (id: string) => seasonOf(id)?.label ?? id;

  const [exists, setExists] = React.useState(view.exists);
  const [base, setBase] = React.useState<CalendarValues>(view.values);
  const [baseSha, setBaseSha] = React.useState<string | null>(view.sha);
  const [values, setValues] = React.useState<CalendarValues>(view.values);
  const [saveState, setSaveState] = React.useState<SaveState>("clean");
  const [commitSha, setCommitSha] = React.useState<string | null>(null);
  const [confirming, setConfirming] = React.useState(false);
  const [conflict, setConflict] = React.useState<ConflictState | null>(null);
  const [pendingHref, setPendingHref] = React.useState<string | null>(null);
  const [creating, setCreating] = React.useState(false);
  const deploy = useDeployStatus(site.slug, commitSha);
  const readOnly = !canWrite;

  // Le serveur donne l'instant ; « aujourd'hui » se lit dans le fuseau de l'établissement.
  const now = React.useMemo(() => new Date(view.now), [view.now]);
  const calendar = React.useMemo(() => valuesToCalendar(values), [values]);
  const today = todayIn(calendar.timezone, now);
  const report = React.useMemo(() => validateCalendar(calendar, ids, now), [calendar, ids, now]);
  const active = activeSeason(calendar, now);
  const switches = nextSwitches(calendar, now, 3);

  const changes = React.useMemo(() => computeOperations(base as unknown as Data, values as unknown as Values, fields).length, [base, values, fields]);
  const dirty = changes > 0;
  React.useEffect(() => {
    setSaveState((s) => (s === "clean" || s === "saved" ? (dirty ? "dirty" : s) : s === "dirty" && !dirty ? "clean" : s));
  }, [dirty]);
  useUnsavedGuard(dirty, setPendingHref);

  const update = (patch: Partial<CalendarValues>) => setValues((v) => ({ ...v, ...patch }));
  const setPeriod = (index: number, patch: Partial<Period>) => update({ periods: values.periods.map((p, i) => (i === index ? { ...p, ...patch } : p)) });
  const errorAt = (path: string) => report.errors.find((e) => e.path === path || e.path.startsWith(`${path}.`))?.message;

  const forcingChanged = values.mode !== base.mode || (values.mode === "forced" && (values.forced.season !== base.forced.season || values.forced.until !== base.forced.until));

  const persist = async (next: CalendarValues, sha: string | null) => {
    setSaveState("saving");
    const result = await saveCalendarAction(site.slug, { baseSha: sha, calendar: next });
    if (!result.ok) {
      setSaveState("error");
      toast.error(t("save.error"), { description: result.error });
      return;
    }
    const data = result.data;
    if (data.status === "saved") {
      setBase(next);
      setValues(next);
      setBaseSha(data.sha);
      setCommitSha(data.commitSha);
      setSaveState("saved");
      toast.success(t("seasons.saved"), { description: t("seasons.savedText") });
      setTimeout(() => setSaveState((s) => (s === "saved" ? "clean" : s)), 2500);
      router.refresh();
    } else if (data.status === "unchanged") {
      setSaveState("clean");
      toast(t("editor.unchangedToast"));
    } else if (data.status === "invalid") {
      setSaveState("error");
      toast.error(t("seasons.invalidToast"), { description: data.errors[0] });
    } else {
      setSaveState("dirty");
      setConflict({ base, mine: next as unknown as Values, theirs: data.theirs.values as unknown as Values, theirsSha: data.theirs.sha, author: data.author });
    }
  };

  const save = () => {
    if (readOnly || !dirty || saveState === "saving") return;
    if (report.errors.length) {
      setSaveState("error");
      toast.error(t("seasons.invalidToast"), { description: report.errors[0]!.message });
      return;
    }
    if (forcingChanged) setConfirming(true);
    else void persist(values, baseSha);
  };
  useSaveShortcut(save);

  const resolveConflict = (mode: "mine" | "theirs" | "merged", resolved: Values) => {
    if (!conflict) return;
    const theirs = conflict.theirs as unknown as CalendarValues;
    const sha = conflict.theirsSha;
    setConflict(null);
    setBase(theirs);
    setBaseSha(sha);
    if (mode === "theirs") {
      setValues(theirs);
      setSaveState("clean");
      toast(t("conflict.resolved"), { description: t("seasons.conflictResolved") });
      return;
    }
    const next = resolved as unknown as CalendarValues;
    setValues(next);
    void persist(next, sha);
  };

  const discard = () => {
    setValues(base);
    setSaveState("clean");
  };

  const create = async () => {
    setCreating(true);
    const result = await createCalendarAction(site.slug);
    setCreating(false);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    setExists(true);
    setBaseSha(result.data.sha);
    toast.success(t("seasons.created"));
    router.refresh();
  };

  // Simulation : la saison à une date choisie.
  const [simulated, setSimulated] = React.useState(today);
  const simulatedSeason = isIsoDate(simulated) ? seasonOn(calendar, simulated) : null;
  const previewLink = (() => {
    if (!simulatedSeason || !seasons.preview) return null;
    const origin = (site.previewUrl ?? site.url ?? "").replace(/\/+$/, "");
    const url = seasons.preview
      .replaceAll("{url}", origin ? `${origin}/` : "/")
      .replaceAll("{season}", simulatedSeason.season)
      .replaceAll("{locale}", site.defaultLocale ?? "");
    return { url, external: /^https?:\/\//.test(url) };
  })();

  const seasonOptions = seasons.list.map((s) => ({ value: s.id, label: s.label, color: s.color }));
  const activeDef = seasonOf(active.season);
  const historyHref = `/sites/${site.slug}/historique?fichier=${encodeURIComponent(seasons.file)}`;

  if (!exists) {
    return (
      <div className="mx-auto max-w-3xl pb-16">
        <PageHeader crumbs={[{ label: site.name, href: `/sites/${site.slug}` }, { label: t("seasons.title") }]} title={t("seasons.title")} description={t("seasons.description")} />
        <div className="px-4 sm:px-8">
          <div className="rounded-2xl border border-dashed border-border-strong bg-surface">
            <EmptyState
              illustration="sites"
              title={t("seasons.missing.title")}
              description={t("seasons.missing.text", { file: seasons.file, season: label(seasons.list[0]!.id) })}
              action={
                canWrite && (
                  <Button variant="primary" onClick={create} loading={creating}>
                    <CalendarPlus /> {t("seasons.missing.create")}
                  </Button>
                )
              }
            />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl pb-32">
      <PageHeader
        crumbs={[{ label: site.name, href: `/sites/${site.slug}` }, { label: t("seasons.title") }]}
        title={t("seasons.title")}
        description={t("seasons.description")}
        actions={
          <Button asChild variant="ghost">
            <Link href={historyHref}>
              <History /> {t("seasons.history")}
            </Link>
          </Button>
        }
      />
      <div className="space-y-6 px-4 sm:px-8">
        {readOnly && (
          <p className="flex items-center gap-2 rounded-xl bg-surface-2 px-4 py-3 text-sm text-muted">
            <Lock className="size-4" /> {t("seasons.readOnly")}
          </p>
        )}

        {/* Aujourd'hui */}
        <section aria-labelledby="s-today" className="rounded-xl border border-border bg-surface p-5 shadow-xs">
          <h2 id="s-today" className="text-sm font-medium text-muted">
            {t("seasons.today.title")}
          </h2>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <span className="size-3.5 rounded-full" style={{ backgroundColor: activeDef?.color }} aria-hidden />
            <p className="font-display text-2xl">{t("seasons.today.shown", { season: label(active.season) })}</p>
            <span className="text-sm text-muted">· {reasonText(active, calendar.forced?.until)}</span>
          </div>
          {dirty && <p className="mt-1 text-xs text-subtle">{t("seasons.today.unsaved")}</p>}
          <div className="mt-4 border-t border-border pt-4">
            <h3 className="text-xs font-medium text-muted">{t("seasons.today.nextTitle")}</h3>
            {switches.length === 0 ? (
              <p className="mt-1.5 text-sm text-muted">{t("seasons.today.noNext")}</p>
            ) : (
              <ul className="mt-2 space-y-1.5">
                {switches.map((s) => (
                  <li key={s.date} className="flex items-center gap-2 text-sm">
                    <span className="size-2.5 rounded-full" style={{ backgroundColor: seasonOf(s.to)?.color }} aria-hidden />
                    {t("seasons.today.next", { season: label(s.to), date: new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${s.date}T00:00:00Z`)) })}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        {/* Mode */}
        <section aria-labelledby="s-mode" className="rounded-xl border border-border bg-surface p-5 shadow-xs">
          <h2 id="s-mode" className="text-sm font-medium text-muted">
            {t("seasons.mode.title")}
          </h2>
          <div className="mt-3 space-y-4">
            <Segmented
              label={t("seasons.mode.title")}
              value={values.mode}
              disabled={readOnly}
              options={[
                { value: "auto", label: t("seasons.calendar.modeAuto") },
                { value: "forced", label: t("seasons.mode.force") },
              ]}
              onChange={(mode) => update({ mode, forced: mode === "forced" && !values.forced.season ? { ...values.forced, season: active.season } : values.forced })}
            />
            {values.mode === "forced" && (
              <div className="space-y-4 rounded-lg bg-surface-2 p-4">
                <p className="text-sm text-muted">{t("seasons.mode.forceHelp")}</p>
                <div className="space-y-1.5">
                  <p className="text-sm font-medium">{t("seasons.mode.season")}</p>
                  <Segmented label={t("seasons.mode.season")} value={values.forced.season} disabled={readOnly} options={seasonOptions} onChange={(season) => update({ forced: { ...values.forced, season } })} />
                  {errorAt("forced.season") && <p className="text-xs text-danger">{errorAt("forced.season")}</p>}
                </div>
                <div className="max-w-56 space-y-1.5">
                  <label htmlFor="forced-until" className="text-sm font-medium">
                    {t("seasons.mode.until")}
                  </label>
                  <Input id="forced-until" type="date" value={values.forced.until} disabled={readOnly} min={today} onChange={(e) => update({ forced: { ...values.forced, until: e.target.value } })} aria-invalid={errorAt("forced.until") ? true : undefined} />
                  <p className="text-xs text-muted">{errorAt("forced.until") ?? t("seasons.mode.untilHelp")}</p>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Calendrier */}
        <section aria-labelledby="s-cal" className="rounded-xl border border-border bg-surface p-5 shadow-xs">
          <h2 id="s-cal" className="text-base font-semibold">
            {t("seasons.timeline.title")}
          </h2>
          <p className="mt-1 mb-4 text-sm text-muted">{t("seasons.timeline.description")}</p>
          <SeasonTimeline calendar={calendar} seasons={seasons.list} today={today} />

          <div className="mt-6 grid gap-4 border-t border-border pt-5 sm:grid-cols-2">
            <div className="space-y-1.5">
              <p id="default-label" className="text-sm font-medium">
                {t("seasons.calendar.default")}
              </p>
              <Select value={values.default} onValueChange={(v) => update({ default: v })} disabled={readOnly}>
                <SelectTrigger aria-labelledby="default-label" aria-invalid={errorAt("default") ? true : undefined}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {seasons.list.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {errorAt("default") && <p className="text-xs text-danger">{errorAt("default")}</p>}
            </div>
            <div className="space-y-1.5">
              <label htmlFor="tz" className="text-sm font-medium">
                {t("seasons.calendar.timezone")}
              </label>
              <Input id="tz" value={values.timezone} disabled={readOnly} onChange={(e) => update({ timezone: e.target.value })} aria-invalid={errorAt("timezone") ? true : undefined} className="font-mono" />
              {errorAt("timezone") && <p className="text-xs text-danger">{errorAt("timezone")}</p>}
            </div>
          </div>

          <div className="mt-6 border-t border-border pt-5">
            <div className="mb-3 flex items-center justify-between gap-3">
              <h3 className="text-sm font-medium">
                {t("seasons.periods.title")} <span className="ml-1 text-xs text-subtle tabular-nums">{tn("list.count", values.periods.length)}</span>
              </h3>
              {!readOnly && (
                <Button size="sm" variant="secondary" onClick={() => update({ periods: [...values.periods, { season: values.default || seasons.list[0]!.id, from: "01-01", to: "12-31" }] })}>
                  <Plus /> {t("seasons.periods.add")}
                </Button>
              )}
            </div>
            {values.periods.length === 0 ? (
              <p className="rounded-lg border border-dashed border-border px-4 py-5 text-center text-sm text-subtle">{t("seasons.periods.empty")}</p>
            ) : (
              <ol className="space-y-2">
                {values.periods.map((p, i) => {
                  const dated = p.from.length === 10 || p.to.length === 10;
                  const problem = report.errors.find((e) => e.path === `periods.${i}` || e.path.startsWith(`periods.${i}.`));
                  const year = today.slice(0, 4);
                  return (
                    <li key={i} className={cn("rounded-lg border bg-surface-2/40 p-3", problem ? "border-danger" : "border-border")}>
                      <div className="flex flex-wrap items-end gap-3">
                        <div className="w-40 space-y-1">
                          <p className="text-xs font-medium text-muted" id={`p${i}-season`}>
                            {t("seasons.calendar.season")}
                          </p>
                          <Select value={p.season} onValueChange={(v) => setPeriod(i, { season: v })} disabled={readOnly}>
                            <SelectTrigger aria-labelledby={`p${i}-season`}>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {seasons.list.map((s) => (
                                <SelectItem key={s.id} value={s.id}>
                                  <span className="mr-2 inline-block size-2 rounded-full" style={{ backgroundColor: s.color }} aria-hidden />
                                  {s.label}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="space-y-1">
                          <p className="text-xs font-medium text-muted">{t("seasons.periods.recurrence")}</p>
                          <Segmented
                            label={`${t("seasons.periods.recurrence")} — ${t("seasons.calendar.period", { index: i + 1 })}`}
                            value={dated ? "dated" : "recurring"}
                            disabled={readOnly}
                            options={[
                              { value: "recurring", label: t("seasons.periods.recurring") },
                              { value: "dated", label: t("seasons.periods.dated") },
                            ]}
                            onChange={(kind) =>
                              setPeriod(
                                i,
                                kind === "dated"
                                  ? { from: p.from.length === 5 ? `${year}-${p.from}` : p.from, to: p.to.length === 5 ? `${year}-${p.to}` : p.to }
                                  : { from: p.from.slice(-5), to: p.to.slice(-5) },
                              )
                            }
                          />
                        </div>
                        <div className="space-y-1">
                          <p className="text-xs font-medium text-muted">{t("seasons.calendar.from")}</p>
                          {dated ? (
                            <Input type="date" aria-label={`${t("seasons.calendar.from")} — ${t("seasons.calendar.period", { index: i + 1 })}`} value={p.from} disabled={readOnly} onChange={(e) => setPeriod(i, { from: e.target.value })} className="w-40" aria-invalid={errorAt(`periods.${i}.from`) ? true : undefined} />
                          ) : (
                            <MonthDayInput label={`${t("seasons.calendar.from")} — ${t("seasons.calendar.period", { index: i + 1 })}`} value={p.from} disabled={readOnly} onChange={(v) => setPeriod(i, { from: v })} invalid={Boolean(errorAt(`periods.${i}.from`))} />
                          )}
                        </div>
                        <div className="space-y-1">
                          <p className="text-xs font-medium text-muted">{t("seasons.calendar.to")}</p>
                          {dated ? (
                            <Input type="date" aria-label={`${t("seasons.calendar.to")} — ${t("seasons.calendar.period", { index: i + 1 })}`} value={p.to} disabled={readOnly} onChange={(e) => setPeriod(i, { to: e.target.value })} className="w-40" aria-invalid={errorAt(`periods.${i}.to`) ? true : undefined} />
                          ) : (
                            <MonthDayInput label={`${t("seasons.calendar.to")} — ${t("seasons.calendar.period", { index: i + 1 })}`} value={p.to} disabled={readOnly} onChange={(v) => setPeriod(i, { to: v })} invalid={Boolean(errorAt(`periods.${i}.to`))} />
                          )}
                        </div>
                        {!readOnly && (
                          <div className="ml-auto flex gap-0.5">
                            <Button size="icon-sm" variant="ghost" aria-label={t("seasons.periods.up")} disabled={i === 0} onClick={() => update({ periods: move(values.periods, i, i - 1) })}>
                              <ArrowUp />
                            </Button>
                            <Button size="icon-sm" variant="ghost" aria-label={t("seasons.periods.down")} disabled={i === values.periods.length - 1} onClick={() => update({ periods: move(values.periods, i, i + 1) })}>
                              <ArrowDown />
                            </Button>
                            <Button size="icon-sm" variant="destructive-ghost" aria-label={t("seasons.periods.remove")} onClick={() => update({ periods: values.periods.filter((_, k) => k !== i) })}>
                              <Trash2 />
                            </Button>
                          </div>
                        )}
                      </div>
                      {problem && (
                        <p role="alert" className="mt-2 text-xs text-danger">
                          {problem.message}
                        </p>
                      )}
                    </li>
                  );
                })}
              </ol>
            )}
          </div>

          {(report.errors.length > 0 || report.warnings.length > 0) && (
            <div className="mt-5 space-y-3">
              {report.errors.length > 0 && (
                <div role="alert" className="rounded-lg border border-danger/30 bg-danger-soft px-4 py-3">
                  <p className="text-sm font-medium text-danger">{t("seasons.problems.errors")}</p>
                  <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm">
                    {report.errors.map((e, k) => (
                      <li key={k}>{e.message}</li>
                    ))}
                  </ul>
                </div>
              )}
              {report.warnings.length > 0 && (
                <div className="rounded-lg border border-warning/30 bg-warning-soft px-4 py-3">
                  <p className="text-sm font-medium text-warning">{t("seasons.problems.warnings")}</p>
                  <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm">
                    {report.warnings.map((w, k) => (
                      <li key={k}>{w.message}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </section>

        {/* Simulation */}
        <section aria-labelledby="s-sim" className="rounded-xl border border-border bg-surface p-5 shadow-xs">
          <h2 id="s-sim" className="text-sm font-medium text-muted">
            {t("seasons.simulate.title")}
          </h2>
          <div className="mt-3 flex flex-wrap items-end gap-4">
            <Input type="date" aria-labelledby="s-sim" value={simulated} onChange={(e) => setSimulated(e.target.value)} className="w-44" />
            {simulatedSeason && (
              <p className="text-sm" aria-live="polite">
                <span className="mr-2 inline-block size-2.5 rounded-full align-middle" style={{ backgroundColor: seasonOf(simulatedSeason.season)?.color }} aria-hidden />
                {t("seasons.simulate.result", { date: formatIso(simulated), season: label(simulatedSeason.season), reason: reasonText(simulatedSeason, calendar.forced?.until) })}
              </p>
            )}
          </div>
          {previewLink && simulatedSeason && (
            <p className="mt-3 text-sm">
              {previewLink.external ? (
                <a href={previewLink.url} target="_blank" rel="noreferrer" data-allow-leave className="inline-flex items-center gap-1.5 text-accent-text hover:underline">
                  <ExternalLink className="size-3.5" /> {t("seasons.simulate.open", { season: label(simulatedSeason.season) })}
                </a>
              ) : (
                <span className="text-muted">{t("seasons.simulate.noBase", { url: previewLink.url })}</span>
              )}
              <code className="ml-2 font-mono text-xs text-subtle">{previewLink.url}</code>
            </p>
          )}
        </section>
      </div>

      <div className="sticky bottom-0 z-20 sm:bottom-4 sm:mx-auto sm:w-full sm:max-w-3xl sm:px-8">
        <SaveBar
          state={saveState}
          changes={changes}
          readOnly={readOnly}
          deployState={commitSha ? (deploy?.state ?? "pending") : undefined}
          deployUrl={deploy?.url}
          onSave={save}
          onDiscard={discard}
        />
      </div>

      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogTitle>{t("seasons.confirm.title")}</AlertDialogTitle>
          <AlertDialogDescription>
            {values.mode === "forced"
              ? values.forced.until
                ? t("seasons.confirm.forced", { season: label(values.forced.season), date: formatIso(values.forced.until) })
                : t("seasons.confirm.forcedNoEnd", { season: label(values.forced.season) })
              : t("seasons.confirm.auto", { season: label(seasonOn({ ...calendar, mode: "auto" }, today).season) })}
          </AlertDialogDescription>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setConfirming(false);
                void persist(values, baseSha);
              }}
            >
              {t("seasons.confirm.action")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <ConflictDialog state={conflict} fields={fields} onClose={() => setConflict(null)} onResolve={resolveConflict} />

      <AlertDialog open={pendingHref !== null} onOpenChange={(open) => !open && setPendingHref(null)}>
        <AlertDialogContent>
          <AlertDialogTitle>{t("editor.unsavedTitle")}</AlertDialogTitle>
          <AlertDialogDescription>{t("seasons.unsavedText")}</AlertDialogDescription>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("editor.unsavedStay")}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                const href = pendingHref;
                setPendingHref(null);
                if (href) router.push(href);
              }}
            >
              {t("editor.unsavedLeave")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function move<T>(list: T[], from: number, to: number): T[] {
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item!);
  return next;
}
