"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, CircleAlert } from "lucide-react";
import { toast } from "sonner";
import { parseConfig, type ConfigResult } from "@/lib/config/parse";
import { saveConfigAction } from "@/server/actions/settings";
import { Button } from "@/components/ui/button";
import { ConfigReport } from "./config-report";
import { cn } from "@/lib/utils";

/**
 * Éditeur de triaina.config.yml : numéros de ligne, validation en direct,
 * clic sur une erreur = aller à la ligne. Enregistrement impossible tant qu'il reste des erreurs.
 */
export function ConfigEditor({ siteSlug, initial, sha, readOnly }: { siteSlug: string; initial: string; sha: string | null; readOnly: boolean }) {
  const router = useRouter();
  const [text, setText] = React.useState(initial);
  const [baseSha, setBaseSha] = React.useState(sha);
  const [result, setResult] = React.useState<ConfigResult>(() => parseConfig(initial));
  const [saving, setSaving] = React.useState(false);
  const textarea = React.useRef<HTMLTextAreaElement>(null);
  const gutter = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    const timer = setTimeout(() => setResult(parseConfig(text)), 250);
    return () => clearTimeout(timer);
  }, [text]);

  const lines = text.split("\n").length;
  const errorLines = new Set(result.ok ? [] : result.issues.map((i) => i.line).filter(Boolean));
  const dirty = text !== initial;

  const goToLine = (line?: number) => {
    const el = textarea.current;
    if (!el || !line) return;
    const offset = text.split("\n").slice(0, line - 1).join("\n").length + (line > 1 ? 1 : 0);
    el.focus();
    el.setSelectionRange(offset, offset + (text.split("\n")[line - 1]?.length ?? 0));
    el.scrollTop = Math.max(0, (line - 5) * 20);
  };

  const save = async () => {
    setSaving(true);
    const response = await saveConfigAction(siteSlug, { text, baseSha });
    setSaving(false);
    if (!response.ok) {
      toast.error(response.error);
      return;
    }
    setBaseSha(null);
    toast.success("Configuration enregistrée", { description: "Les écrans du CMS utilisent déjà la nouvelle version." });
    router.refresh();
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 text-sm">
        {result.ok ? (
          <span className="inline-flex items-center gap-1.5 text-success">
            <CheckCircle2 className="size-4" /> Configuration valide
            {result.warnings.length > 0 && <span className="text-warning">· {result.warnings.length} avertissement(s)</span>}
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 text-danger">
            <CircleAlert className="size-4" /> {result.issues.length} erreur(s) à corriger
          </span>
        )}
      </div>
      <div className="flex max-h-[520px] overflow-hidden rounded-lg border border-input bg-surface font-mono text-[12.5px] leading-5 shadow-xs focus-within:shadow-focus">
        <div ref={gutter} aria-hidden className="w-11 shrink-0 overflow-hidden border-r border-border bg-surface-2 py-2 text-right text-subtle select-none">
          {Array.from({ length: lines }, (_, i) => (
            <div key={i} className={cn("pr-2.5", errorLines.has(i + 1) && "bg-danger-soft font-semibold text-danger")}>
              {i + 1}
            </div>
          ))}
        </div>
        <textarea
          ref={textarea}
          value={text}
          readOnly={readOnly}
          onChange={(e) => setText(e.target.value)}
          onScroll={(e) => {
            if (gutter.current) gutter.current.scrollTop = e.currentTarget.scrollTop;
          }}
          onKeyDown={(e) => {
            // Tabulation = deux espaces (le YAML n'accepte pas les tabulations).
            if (e.key === "Tab" && !e.shiftKey) {
              e.preventDefault();
              const el = e.currentTarget;
              const { selectionStart, selectionEnd } = el;
              const next = `${text.slice(0, selectionStart)}  ${text.slice(selectionEnd)}`;
              setText(next);
              requestAnimationFrame(() => el.setSelectionRange(selectionStart + 2, selectionStart + 2));
            }
          }}
          spellCheck={false}
          aria-label="Contenu de triaina.config.yml"
          className="min-h-[360px] flex-1 resize-none overflow-auto bg-transparent px-3 py-2 whitespace-pre outline-none"
        />
      </div>
      {!result.ok || result.warnings.length ? (
        <div onClick={(e) => {
          const line = Number((e.target as HTMLElement).closest("[data-line]")?.getAttribute("data-line"));
          if (line) goToLine(line);
        }}>
          <ConfigReport issues={result.ok ? [] : result.issues} warnings={result.warnings} />
        </div>
      ) : null}
      {!readOnly && (
        <div className="flex justify-end gap-2">
          <Button onClick={() => setText(initial)} disabled={!dirty} variant="ghost">
            Annuler
          </Button>
          <Button variant="primary" onClick={save} disabled={!dirty || !result.ok} loading={saving}>
            Enregistrer la configuration
          </Button>
        </div>
      )}
    </div>
  );
}
