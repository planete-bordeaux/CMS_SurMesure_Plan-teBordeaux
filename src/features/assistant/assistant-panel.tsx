"use client";

import * as React from "react";
import { ArrowUp, Check, FileText, Mic, MicOff, MousePointerClick, Paperclip, RotateCcw, Sparkles, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import type { Operation, RejectedOperation } from "@/lib/assistant/proposals";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { t, tn } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { useMediaUpload } from "@/features/media/use-upload";
import { useAssistantRegistry } from "./assistant-context";

type Proposal = { summary: string; operations: Operation[]; rejected: RejectedOperation[]; docPath: string | null; status: "pending" | "applied" | "ignored" };
type Turn = { id: number; role: "user" | "assistant"; text: string; proposals: Proposal[]; notices: string[] };

/** Valeur d'une opération, en clair et en court (texte riche sans balises). */
function preview(value: unknown): string {
  if (value === undefined) return "";
  const text = typeof value === "string" ? value.replace(/<[^>]*>/g, " ") : JSON.stringify(value);
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > 140 ? `${flat.slice(0, 140)}…` : flat;
}

/** Pièces jointes acceptées par la fenêtre Claude : images et PDF (le serveur revérifie le vrai type). */
function isAttachable(file: File) {
  return file.type.startsWith("image/") || file.type === "application/pdf" || /\.pdf$/i.test(file.name);
}

const ACTION_LABEL ={ modifier: "assistant.actionChange", ajouter: "assistant.actionAdd", supprimer: "assistant.actionRemove", deplacer: "assistant.actionMove" } as const;

/** Historique envoyé à Claude : texte des échanges, et résumé des propositions (appliquées ou non). */
function historyOf(turns: Turn[]) {
  return turns
    .filter((turn) => turn.text.trim() || turn.proposals.length)
    .slice(-20)
    .map((turn) => {
      const notes = turn.proposals.map((p) => `[Proposition « ${p.summary} » : ${p.status === "applied" ? "appliquée" : p.status === "ignored" ? "ignorée" : "en attente"}]`);
      return { role: turn.role, text: [turn.text.trim(), ...notes].filter(Boolean).join("\n").slice(0, 8000) || "…" };
    });
}

/** Reconnaissance vocale du navigateur (Chrome, Edge, Safari) : types minimaux, l'API n'est pas dans lib.dom. */
type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start: () => void;
  stop: () => void;
  onresult: ((event: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
};
type RecognitionConstructor = new () => Recognition;

function recognitionConstructor(): RecognitionConstructor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionConstructor; webkitSpeechRecognition?: RecognitionConstructor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/**
 * Dictée : le texte reconnu s'ajoute à la zone de saisie (rien n'est envoyé seul : on relit, puis on envoie).
 * Le navigateur fait la reconnaissance (chez Google pour Chrome, chez Apple ou sur l'appareil pour Safari).
 */
function useDictation(setDraft: (text: string) => void, currentDraft: () => string) {
  const [supported, setSupported] = React.useState(false);
  const [listening, setListening] = React.useState(false);
  const recognition = React.useRef<Recognition | null>(null);
  React.useEffect(() => setSupported(recognitionConstructor() !== null), []);
  React.useEffect(() => () => recognition.current?.stop(), []);

  const start = () => {
    const Constructor = recognitionConstructor();
    if (!Constructor || listening) return;
    const instance = new Constructor();
    instance.lang = document.documentElement.lang === "en" ? "en-US" : "fr-FR";
    instance.continuous = true;
    instance.interimResults = true;
    // Texte déjà tapé : conservé ; la dictée s'ajoute après, la partie provisoire est remplacée au fil de l'eau.
    const typed = currentDraft().trim();
    const base = typed ? `${typed} ` : "";
    let finals = "";
    instance.onresult = (event) => {
      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i]!;
        const text = result[0]?.transcript ?? "";
        if (result.isFinal) finals += text;
        else interim += text;
      }
      setDraft(`${base}${finals}${interim}`.replace(/\s+/g, " ").slice(0, 8000));
    };
    instance.onerror = (event) => {
      if (event.error === "aborted" || event.error === "no-speech") return;
      toast.error(event.error === "not-allowed" || event.error === "service-not-allowed" ? t("assistant.micDenied") : t("assistant.micError"));
    };
    instance.onend = () => {
      setListening(false);
      recognition.current = null;
    };
    recognition.current = instance;
    try {
      instance.start();
      setListening(true);
    } catch {
      toast.error(t("assistant.micError"));
    }
  };
  const stop = () => recognition.current?.stop();
  return { supported, listening, start, stop };
}

/** Fenêtre Claude d'un site : conversation, propositions à appliquer au document ouvert. */
export function AssistantPanel({ siteSlug }: { siteSlug: string }) {
  const registry = useAssistantRegistry();
  const doc = registry?.document ?? null;
  const [open, setOpen] = React.useState(false);
  const [turns, setTurns] = React.useState<Turn[]>([]);
  const [draft, setDraft] = React.useState("");
  const [pending, setPending] = React.useState(false);
  const nextId = React.useRef(1);
  const scroller = React.useRef<HTMLDivElement>(null);
  const draftRef = React.useRef(draft);
  draftRef.current = draft;
  const dictation = useDictation(setDraft, () => draftRef.current);
  // Image ou PDF collé, déposé ou choisi : envoyé dans la médiathèque par le téléversement habituel (formats, taille et
  // vrai type vérifiés par le serveur), son chemin s'ajoute au message (Claude peut placer l'image ou relier le PDF).
  const { upload, busy: uploading } = useMediaUpload(siteSlug, { maxSizeMb: 20, accept: ["pdf"] });
  const fileInput = React.useRef<HTMLInputElement>(null);
  const attach = async (files: File[]) => {
    const accepted = files.filter(isAttachable).slice(0, 5);
    if (!accepted.length) {
      if (files.length) toast.error(t("assistant.attachUnsupported"));
      return;
    }
    if (!doc?.canWrite) return toast.error(t("assistant.imageReadOnly"));
    const uploaded = await upload(accepted);
    if (!uploaded.length) return;
    const lines = uploaded.map((item) => t(/\.pdf$/i.test(item.name) ? "assistant.fileLine" : "assistant.imageLine", { path: item.publicPath }));
    setDraft((current) => [current.trim(), ...lines].filter(Boolean).join("\n").slice(0, 8000));
  };

  React.useEffect(() => {
    const onOpen = () => setOpen(true);
    window.addEventListener("triaina:assistant", onOpen);
    return () => window.removeEventListener("triaina:assistant", onOpen);
  }, []);
  React.useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight });
  }, [turns]);

  const update = (id: number, change: (turn: Turn) => Turn) => setTurns((all) => all.map((turn) => (turn.id === id ? change(turn) : turn)));

  const send = async () => {
    const text = draft.trim();
    if (!text || pending) return;
    dictation.stop();
    const user: Turn = { id: nextId.current++, role: "user", text, proposals: [], notices: [] };
    const answer: Turn = { id: nextId.current++, role: "assistant", text: "", proposals: [], notices: [] };
    const history = historyOf([...turns, user]);
    setTurns((all) => [...all, user, answer]);
    setDraft("");
    setPending(true);
    try {
      const response = await fetch(`/api/sites/${siteSlug}/assistant`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ docPath: doc?.docPath, values: doc ? doc.getValues() : undefined, selection: doc?.selection ?? undefined, selections: doc?.selections?.length ? doc.selections : undefined, messages: history }),
      });
      if (!response.ok || !response.body) {
        const error = await response.json().catch(() => null);
        update(answer.id, (turn) => ({ ...turn, notices: [...turn.notices, (error as { error?: string } | null)?.error ?? t("assistant.error")] }));
        return;
      }
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let newline = buffer.indexOf("\n");
        while (newline >= 0) {
          const line = buffer.slice(0, newline).trim();
          buffer = buffer.slice(newline + 1);
          newline = buffer.indexOf("\n");
          if (!line) continue;
          const event = JSON.parse(line) as
            | { type: "text"; text: string }
            | { type: "proposal"; summary: string; operations: Operation[]; rejected: RejectedOperation[] }
            | { type: "notice"; message: string }
            | { type: "done" };
          if (event.type === "text") update(answer.id, (turn) => ({ ...turn, text: turn.text + event.text }));
          else if (event.type === "proposal")
            update(answer.id, (turn) => ({ ...turn, proposals: [...turn.proposals, { ...event, docPath: doc?.docPath ?? null, status: "pending" }] }));
          else if (event.type === "notice") update(answer.id, (turn) => ({ ...turn, notices: [...turn.notices, event.message] }));
        }
      }
    } catch {
      update(answer.id, (turn) => ({ ...turn, notices: [...turn.notices, t("assistant.error")] }));
    } finally {
      setPending(false);
    }
  };

  const apply = (turnId: number, index: number, proposal: Proposal) => {
    if (!doc || doc.docPath !== proposal.docPath) return;
    const count = doc.apply(proposal.operations);
    update(turnId, (turn) => ({ ...turn, proposals: turn.proposals.map((p, k) => (k === index ? { ...p, status: "applied" } : p)) }));
    toast.success(tn("assistant.appliedToast", count));
  };
  const ignore = (turnId: number, index: number) => update(turnId, (turn) => ({ ...turn, proposals: turn.proposals.map((p, k) => (k === index ? { ...p, status: "ignored" } : p)) }));

  return (
    <Sheet open={open} onOpenChange={setOpen} modal={false}>
      <SheetContent
        side="right"
        overlay={false}
        onInteractOutside={(event) => event.preventDefault()}
        className="w-[min(100vw,420px)]"
        aria-describedby="assistant-description"
      >
        <div className="flex items-center gap-2 border-b border-border px-4 py-3 pr-12">
          <Sparkles className="size-4 text-accent-text" />
          <div className="min-w-0 flex-1">
            <SheetTitle className="text-sm font-semibold">{t("assistant.title")}</SheetTitle>
            <SheetDescription id="assistant-description" className="text-xs text-muted">
              {t("assistant.description")}
            </SheetDescription>
          </div>
          {turns.length > 0 && (
            <Button variant="ghost" size="icon" onClick={() => setTurns([])} aria-label={t("assistant.clear")} disabled={pending}>
              <RotateCcw />
            </Button>
          )}
        </div>
        <p className="flex items-start gap-2 border-b border-border bg-surface-2 px-4 py-2 text-xs text-muted">
          <FileText className="mt-0.5 size-3.5 shrink-0" />
          <span>{doc ? (doc.canWrite ? t("assistant.openedPage", { title: doc.title }) : t("assistant.readOnly")) : t("assistant.noPage")}</span>
        </p>
        {doc?.selections && doc.selections.length > 1 ? (
          <div className="border-b border-border px-4 py-1.5 text-xs text-muted" data-assistant-selection>
            <p className="flex items-start gap-2">
              <MousePointerClick className="mt-0.5 size-3.5 shrink-0 text-accent-text" />
              <span>{tn("assistant.selectionMany", doc.selections.length)}</span>
            </p>
            <ol className="mt-1 space-y-0.5 pl-5.5">
              {doc.selections.map((pick, index) => (
                <li key={pick.path} className="truncate">
                  <span className="font-semibold text-accent-text">{index + 1}.</span> {pick.label}
                </li>
              ))}
            </ol>
          </div>
        ) : (
          doc?.selection && (
            <p className="flex items-start gap-2 border-b border-border px-4 py-1.5 text-xs text-muted" data-assistant-selection>
              <MousePointerClick className="mt-0.5 size-3.5 shrink-0 text-accent-text" />
              <span className="truncate">{t("assistant.selection", { label: doc.selection.label })}</span>
            </p>
          )
        )}

        <div ref={scroller} className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4 scrollbar-thin" aria-live="polite">
          {turns.length === 0 && <p className="text-sm text-muted">{t("assistant.hint")}</p>}
          {turns.map((turn) => (
            <div key={turn.id} className={cn("space-y-2", turn.role === "user" && "flex justify-end")}>
              {turn.role === "user" ? (
                <p className="max-w-[85%] rounded-2xl rounded-br-md bg-accent px-3 py-2 text-sm whitespace-pre-wrap text-accent-foreground">{turn.text}</p>
              ) : (
                <>
                  {turn.text ? (
                    <p className="text-sm leading-relaxed whitespace-pre-wrap">{turn.text}</p>
                  ) : (
                    pending && turn.id === nextId.current - 1 && <p className="animate-pulse text-sm text-muted">{t("assistant.thinking")}</p>
                  )}
                  {turn.notices.map((notice, k) => (
                    <p key={k} className="flex items-start gap-2 rounded-lg bg-warning-soft px-3 py-2 text-xs text-warning">
                      <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
                      {notice}
                    </p>
                  ))}
                  {turn.proposals.map((proposal, index) => {
                    const here = doc?.docPath === proposal.docPath && doc?.canWrite;
                    return (
                      <div key={index} className="rounded-xl border border-border bg-surface shadow-xs">
                        <p className="border-b border-border px-3 py-2 text-sm font-medium">{proposal.summary}</p>
                        <ul className="divide-y divide-border">
                          {proposal.operations.map((op, k) => (
                            <li key={k} className="px-3 py-2 text-xs">
                              <span className="font-medium">{t(ACTION_LABEL[op.action])}</span> · <span className="text-muted">{op.label}</span>
                              {op.action !== "supprimer" && op.action !== "deplacer" && <span className="mt-0.5 block text-foreground">{preview(op.value)}</span>}
                            </li>
                          ))}
                        </ul>
                        {proposal.rejected.length > 0 && (
                          <details className="border-t border-border px-3 py-2 text-xs text-muted">
                            <summary className="cursor-pointer">{tn("assistant.rejected", proposal.rejected.length)}</summary>
                            <ul className="mt-1 space-y-0.5">
                              {proposal.rejected.map((r, k) => (
                                <li key={k}>
                                  {r.path} : {r.reason}
                                </li>
                              ))}
                            </ul>
                          </details>
                        )}
                        <div className="flex items-center justify-end gap-2 border-t border-border px-3 py-2">
                          {proposal.status === "applied" ? (
                            <span className="flex items-center gap-1 text-xs font-medium text-success">
                              <Check className="size-3.5" /> {t("assistant.applied")}
                            </span>
                          ) : proposal.status === "ignored" ? (
                            <span className="text-xs text-muted">{t("assistant.ignore")}</span>
                          ) : here && proposal.operations.length > 0 ? (
                            <>
                              <Button size="sm" variant="ghost" onClick={() => ignore(turn.id, index)}>
                                {t("assistant.ignore")}
                              </Button>
                              <Button size="sm" variant="primary" onClick={() => apply(turn.id, index, proposal)}>
                                {t("assistant.apply")}
                              </Button>
                            </>
                          ) : (
                            proposal.operations.length > 0 && <span className="text-xs text-muted">{t("assistant.otherPage")}</span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </>
              )}
            </div>
          ))}
        </div>

        <form
          className="border-t border-border p-3"
          onSubmit={(event) => {
            event.preventDefault();
            void send();
          }}
        >
          {dictation.listening && (
            <p className="mb-2 flex items-center gap-2 text-xs text-accent-text" role="status">
              <span className="size-2 animate-pulse rounded-full bg-danger" aria-hidden />
              {t("assistant.listening")}
            </p>
          )}
          <div className="flex items-end gap-2">
            <Textarea
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onPaste={(event) => {
                const files = Array.from(event.clipboardData.files);
                if (files.some(isAttachable)) {
                  event.preventDefault();
                  void attach(files);
                }
              }}
              onDragOver={(event) => {
                if (event.dataTransfer.types.includes("Files")) event.preventDefault();
              }}
              onDrop={(event) => {
                if (!event.dataTransfer.files.length) return;
                event.preventDefault();
                void attach(Array.from(event.dataTransfer.files));
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  void send();
                }
              }}
              placeholder={t("assistant.placeholder")}
              aria-label={t("assistant.placeholder")}
              rows={2}
              maxLength={8000}
              className="min-h-[44px] flex-1 resize-none"
            />
            {doc?.canWrite && (
              <>
                <input
                  ref={fileInput}
                  type="file"
                  accept="image/*,application/pdf,.pdf"
                  multiple
                  hidden
                  data-assistant-attach
                  onChange={(event) => {
                    void attach(Array.from(event.target.files ?? []));
                    event.target.value = "";
                  }}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => fileInput.current?.click()}
                  loading={uploading}
                  aria-label={t("assistant.addImage")}
                  title={t("assistant.addImage")}
                  disabled={pending}
                >
                  <Paperclip />
                </Button>
              </>
            )}
            {dictation.supported && (
              <Button
                type="button"
                variant={dictation.listening ? "destructive" : "ghost"}
                size="icon"
                onClick={dictation.listening ? dictation.stop : dictation.start}
                aria-pressed={dictation.listening}
                aria-label={dictation.listening ? t("assistant.stopDictation") : t("assistant.dictate")}
                title={dictation.listening ? t("assistant.stopDictation") : t("assistant.dictate")}
                disabled={pending}
              >
                {dictation.listening ? <MicOff /> : <Mic />}
              </Button>
            )}
            <Button type="submit" variant="primary" size="icon" loading={pending} disabled={!draft.trim()} aria-label={t("assistant.send")}>
              <ArrowUp />
            </Button>
          </div>
        </form>
      </SheetContent>
    </Sheet>
  );
}
