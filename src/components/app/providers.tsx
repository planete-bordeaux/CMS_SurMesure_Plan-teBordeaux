"use client";

import * as React from "react";
import { MotionConfig } from "motion/react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Toaster } from "@/components/ui/sonner";
import { NavigationProgress } from "./navigation-progress";

/** Fournisseurs globaux côté client. `reducedMotion="user"` respecte prefers-reduced-motion. */
export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <MotionConfig reducedMotion="user" transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}>
      <TooltipProvider delayDuration={400} skipDelayDuration={200}>
        <NavigationProgress />
        {children}
        <Toaster />
      </TooltipProvider>
    </MotionConfig>
  );
}
