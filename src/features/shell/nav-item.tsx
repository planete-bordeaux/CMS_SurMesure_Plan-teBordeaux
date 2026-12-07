"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

export function NavItem({
  href,
  icon: Icon,
  children,
  exact = false,
  onNavigate,
  title,
}: {
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  children: React.ReactNode;
  exact?: boolean;
  onNavigate?: () => void;
  title?: string;
}) {
  const pathname = usePathname();
  const active = exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
  return (
    <Link
      href={href}
      onClick={onNavigate}
      title={title}
      aria-current={active ? "page" : undefined}
      data-focus-ring
      className={cn(
        "group relative flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-[14px] font-medium text-(--rail-text) transition-colors duration-150 focus-ring max-lg:h-10",
        "hover:bg-(--rail-hover)",
        active && "bg-(--rail-active) font-semibold text-(--rail-active-text) hover:bg-(--rail-active)",
      )}
    >
      {active && <span className="absolute top-2 bottom-2 -left-3 w-[3px] rounded-full bg-[#bf1818]" aria-hidden />}
      <Icon className={cn("size-4 shrink-0", active ? "text-(--rail-active-text)" : "text-(--rail-muted) group-hover:text-(--rail-text)")} />
      <span className="truncate">{children}</span>
    </Link>
  );
}
