"use client";

import { Toaster as Sonner } from "sonner";

/** Toasts discrets, en bas à droite (en haut sur téléphone). */
export function Toaster() {
  return (
    <Sonner
      position="bottom-right"
      gap={8}
      offset={20}
      mobileOffset={12}
      visibleToasts={4}
      toastOptions={{
        unstyled: true,
        classNames: {
          toast:
            "group flex w-full items-start gap-2.5 rounded-lg border border-border bg-surface p-3 pr-8 text-sm text-foreground shadow-lg sm:w-[356px]",
          title: "font-medium leading-5",
          description: "text-muted text-xs leading-4 mt-0.5",
          icon: "mt-0.5 [&_svg]:size-4",
          success: "[&_[data-icon]]:text-success",
          error: "[&_[data-icon]]:text-danger",
          warning: "[&_[data-icon]]:text-warning",
          info: "[&_[data-icon]]:text-info",
          actionButton:
            "ml-auto h-7 shrink-0 rounded-md bg-accent px-2.5 text-xs font-medium text-accent-foreground hover:bg-accent-hover",
          cancelButton: "ml-auto h-7 shrink-0 rounded-md px-2.5 text-xs font-medium text-muted hover:bg-surface-2",
          closeButton:
            "absolute! top-2.5! right-2! left-auto! size-6! rounded-md! border-0! bg-transparent! text-muted! hover:bg-surface-2!",
        },
      }}
      closeButton
    />
  );
}
