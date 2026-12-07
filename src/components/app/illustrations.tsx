import { cn } from "@/lib/utils";

/**
 * Illustrations originales des états vides. Traits fins, surfaces du thème et
 * une touche d'accent : elles suivent automatiquement le thème et la marque blanche.
 */

export type IllustrationName = "sites" | "content" | "media" | "history" | "search" | "members" | "inbox" | "done";

const base = "stroke-border-strong [stroke-width:1.25] [stroke-linecap:round] [stroke-linejoin:round]";

function Frame({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <svg viewBox="0 0 160 120" fill="none" aria-hidden className={cn("h-auto w-40", className)}>
      <ellipse cx="80" cy="108" rx="52" ry="5" className="fill-surface-3 opacity-70" />
      {children}
    </svg>
  );
}

function Sites() {
  return (
    <Frame>
      <g className={base}>
        <rect x="46" y="14" width="84" height="62" rx="8" className="fill-surface-2" />
        <rect x="28" y="30" width="92" height="68" rx="8" className="fill-surface" />
        <path d="M28 44h92" />
      </g>
      <circle cx="37" cy="37" r="2" className="fill-accent" />
      <circle cx="44" cy="37" r="2" className="fill-surface-3" />
      <circle cx="51" cy="37" r="2" className="fill-surface-3" />
      <rect x="38" y="54" width="34" height="22" rx="4" className="fill-accent-soft" />
      <path d="M44 70l7-7 5 5 4-3 6 5" className="stroke-accent [stroke-width:1.25] [stroke-linecap:round] [stroke-linejoin:round]" />
      <rect x="80" y="55" width="30" height="4" rx="2" className="fill-surface-3" />
      <rect x="80" y="63" width="24" height="4" rx="2" className="fill-surface-3" />
      <rect x="80" y="71" width="27" height="4" rx="2" className="fill-surface-3" />
      <rect x="38" y="84" width="72" height="4" rx="2" className="fill-surface-2" />
      <path d="M134 22v8M130 26h8" className="stroke-accent [stroke-width:1.5] [stroke-linecap:round]" />
    </Frame>
  );
}

function Content() {
  return (
    <Frame>
      <g className={base}>
        <path d="M52 18h40l18 18v62a6 6 0 0 1-6 6H52a6 6 0 0 1-6-6V24a6 6 0 0 1 6-6z" className="fill-surface" />
        <path d="M92 18v12a6 6 0 0 0 6 6h12" className="fill-surface-2" />
      </g>
      <rect x="56" y="46" width="34" height="5" rx="2.5" className="fill-accent" />
      <rect x="56" y="58" width="44" height="4" rx="2" className="fill-surface-3" />
      <rect x="56" y="66" width="40" height="4" rx="2" className="fill-surface-3" />
      <rect x="56" y="74" width="44" height="4" rx="2" className="fill-surface-3" />
      <rect x="56" y="82" width="26" height="4" rx="2" className="fill-surface-3" />
      <g className={base}>
        <path d="M112 70l14-14 6 6-14 14-8 2z" className="fill-surface" />
      </g>
      <path d="M122 60l6 6" className="stroke-accent [stroke-width:1.25] [stroke-linecap:round]" />
    </Frame>
  );
}

function Media() {
  return (
    <Frame>
      <g className={base}>
        <rect x="50" y="16" width="68" height="54" rx="7" transform="rotate(8 84 43)" className="fill-surface-2" />
        <rect x="36" y="28" width="76" height="62" rx="8" className="fill-surface" />
      </g>
      <rect x="43" y="35" width="62" height="42" rx="4" className="fill-accent-soft" />
      <circle cx="90" cy="47" r="5" className="fill-accent opacity-80" />
      <path d="M43 72l18-18 14 14 8-7 22 16v1H43z" className="fill-accent opacity-25" />
      <path d="M43 72l18-18 14 14 8-7 22 16" className="stroke-accent [stroke-width:1.25] [stroke-linecap:round] [stroke-linejoin:round]" />
      <rect x="43" y="82" width="30" height="3" rx="1.5" className="fill-surface-3" />
    </Frame>
  );
}

function History() {
  return (
    <Frame>
      <path d="M52 22v76" className="stroke-border-strong [stroke-width:1.25] [stroke-dasharray:2_4] [stroke-linecap:round]" />
      {[30, 58, 86].map((y, i) => (
        <g key={y}>
          <circle cx="52" cy={y} r="6" className={i === 0 ? "fill-accent" : "fill-surface stroke-border-strong [stroke-width:1.25]"} />
          <rect x="66" y={y - 9} width="58" height="18" rx="5" className="fill-surface stroke-border-strong [stroke-width:1.25]" />
          <rect x="72" y={y - 3} width={i === 0 ? 32 : 24} height="6" rx="3" className={i === 0 ? "fill-accent-soft" : "fill-surface-3"} />
        </g>
      ))}
      <path d="M49 30l2 2 4-4" className="stroke-accent-foreground [stroke-width:1.5] [stroke-linecap:round] [stroke-linejoin:round]" />
    </Frame>
  );
}

function SearchEmpty() {
  return (
    <Frame>
      <g className={base}>
        <rect x="30" y="24" width="72" height="56" rx="8" className="fill-surface-2" />
        <circle cx="94" cy="58" r="24" className="fill-surface" />
        <path d="M111 75l17 17" className="[stroke-width:6] stroke-surface-3" />
        <path d="M111 75l17 17" />
      </g>
      <rect x="38" y="34" width="28" height="4" rx="2" className="fill-surface-3" />
      <rect x="38" y="42" width="20" height="4" rx="2" className="fill-surface-3" />
      <path d="M86 58h16" className="stroke-accent [stroke-width:1.5] [stroke-linecap:round]" />
    </Frame>
  );
}

function Members() {
  return (
    <Frame>
      <g className={base}>
        <circle cx="62" cy="44" r="14" className="fill-surface-2" />
        <path d="M36 92c2-16 13-26 26-26s24 10 26 26z" className="fill-surface-2" />
        <circle cx="98" cy="40" r="15" className="fill-surface" />
        <path d="M70 92c2-18 14-29 28-29s26 11 28 29z" className="fill-surface" />
      </g>
      <circle cx="124" cy="30" r="9" className="fill-accent" />
      <path d="M124 26v8M120 30h8" className="stroke-accent-foreground [stroke-width:1.5] [stroke-linecap:round]" />
    </Frame>
  );
}

function Inbox() {
  return (
    <Frame>
      <g className={base}>
        <rect x="34" y="34" width="92" height="62" rx="8" className="fill-surface" />
        <path d="M36 38l44 32 44-32" />
      </g>
      <rect x="58" y="18" width="44" height="32" rx="4" className="fill-accent-soft stroke-accent [stroke-width:1.25]" />
      <path d="M66 28h28M66 35h18" className="stroke-accent [stroke-width:1.25] [stroke-linecap:round]" />
      <path d="M130 20l2 5 5 2-5 2-2 5-2-5-5-2 5-2z" className="fill-accent" />
    </Frame>
  );
}

function Done() {
  return (
    <Frame>
      <circle cx="80" cy="56" r="34" className="fill-accent-soft" />
      <circle cx="80" cy="56" r="24" className="fill-accent" />
      <path d="M70 56l7 7 13-14" className="stroke-accent-foreground [stroke-width:2.5] [stroke-linecap:round] [stroke-linejoin:round]" />
      <path d="M122 26l1.5 4 4 1.5-4 1.5-1.5 4-1.5-4-4-1.5 4-1.5zM38 78l1 3 3 1-3 1-1 3-1-3-3-1 3-1z" className="fill-accent opacity-70" />
    </Frame>
  );
}

const map: Record<IllustrationName, () => React.JSX.Element> = {
  sites: Sites,
  content: Content,
  media: Media,
  history: History,
  search: SearchEmpty,
  members: Members,
  inbox: Inbox,
  done: Done,
};

export function Illustration({ name, className }: { name: IllustrationName; className?: string }) {
  const Component = map[name];
  return (
    <span className={cn("inline-flex", className)}>
      <Component />
    </span>
  );
}
