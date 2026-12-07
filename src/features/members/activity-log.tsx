import { CalendarRange, FileText, History, Image as ImageIcon, KeyRound, Settings, UserMinus, UserPlus, Users } from "lucide-react";
import type { AuditRow } from "@/server/audit";
import { Avatar } from "@/components/ui/avatar";
import { ROLE_LABELS, type Role } from "@/lib/security/permissions";
import { formatDateTime, formatRelative } from "@/lib/i18n";

/** Phrase lisible pour une ligne du journal d'audit. */
function describe(entry: AuditRow): { icon: typeof FileText; text: string } {
  const target = entry.target ?? "";
  const role = (entry.meta as { role?: Role } | null)?.role;
  switch (entry.action) {
    case "content.update":
      return { icon: FileText, text: `a modifié ${target}` };
    case "content.create":
      return { icon: FileText, text: `a créé ${target}` };
    case "content.delete":
      return { icon: FileText, text: `a supprimé ${target}` };
    case "content.restore":
      return { icon: History, text: `a restauré une version de ${target}` };
    case "conflict.resolve":
      return { icon: History, text: `a résolu un conflit sur ${target}` };
    case "media.upload":
      return { icon: ImageIcon, text: `a ajouté ${target}` };
    case "media.delete":
      return { icon: ImageIcon, text: `a supprimé le média ${target}` };
    case "member.invite":
      return { icon: UserPlus, text: `a invité ${target}${role ? ` (${ROLE_LABELS[role].toLowerCase()})` : ""}` };
    case "member.role":
      return { icon: Users, text: `a changé un rôle${role ? ` en ${ROLE_LABELS[role].toLowerCase()}` : ""}` };
    case "member.remove":
      return { icon: UserMinus, text: `a retiré ${target}` };
    case "member.link":
      return { icon: KeyRound, text: `a créé un lien d'activation pour ${target}` };
    case "member.accept":
      return { icon: KeyRound, text: "a activé son compte" };
    case "site.connect":
      return { icon: Settings, text: "a connecté le site" };
    case "site.update":
      return { icon: Settings, text: "a modifié les réglages du site" };
    case "site.delete":
      return { icon: Settings, text: "a retiré un site du CMS" };
    case "seasons.update":
      return { icon: CalendarRange, text: "a modifié le calendrier des saisons" };
    case "config.update":
      return { icon: Settings, text: "a modifié la configuration" };
    case "auth.sign_in":
      return { icon: KeyRound, text: "s'est connecté" };
    default:
      return { icon: FileText, text: entry.action };
  }
}

export function ActivityLog({ entries }: { entries: AuditRow[] }) {
  if (entries.length === 0) return <p className="px-4 py-6 text-center text-sm text-muted">Aucune activité pour l&apos;instant.</p>;
  return (
    <ul className="divide-y divide-border">
      {entries.map((entry) => {
        const { icon: Icon, text } = describe(entry);
        const who = entry.actorName ?? entry.actorLabel ?? "Quelqu'un";
        return (
          <li key={entry.id} className="flex items-start gap-3 px-4 py-3">
            <Avatar name={who} size={26} />
            <div className="min-w-0 flex-1 text-sm">
              <p className="break-words">
                <span className="font-medium">{who}</span> <span className="text-muted">{text}</span>
              </p>
              <p className="mt-0.5 flex items-center gap-1.5 text-xs text-subtle" title={formatDateTime(entry.createdAt)}>
                <Icon className="size-3" /> {formatRelative(entry.createdAt)}
              </p>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
