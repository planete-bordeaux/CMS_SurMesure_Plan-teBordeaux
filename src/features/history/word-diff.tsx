import { diffWords } from "@/lib/content/diff";
import { cn } from "@/lib/utils";

/** Avant / après mot à mot : suppressions barrées en rouge, ajouts surlignés en vert. */
export function WordDiff({ before, after, className }: { before: string; after: string; className?: string }) {
  if (!before) return <p className={cn("rounded-md bg-success-soft px-2.5 py-1.5 text-sm break-words", className)}>{after}</p>;
  if (!after) return <p className={cn("rounded-md bg-danger-soft px-2.5 py-1.5 text-sm break-words text-danger line-through decoration-danger/50", className)}>{before}</p>;
  const segments = diffWords(before, after);
  return (
    <p className={cn("text-sm leading-relaxed break-words", className)}>
      {segments.map((segment, i) =>
        segment.type === "equal" ? (
          <span key={i}>{segment.text}</span>
        ) : segment.type === "insert" ? (
          <ins key={i} className="rounded-sm bg-success-soft text-success no-underline decoration-transparent">
            {segment.text}
          </ins>
        ) : (
          <del key={i} className="rounded-sm bg-danger-soft text-danger line-through decoration-danger/60">
            {segment.text}
          </del>
        ),
      )}
    </p>
  );
}
