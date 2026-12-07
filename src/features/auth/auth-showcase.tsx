"use client";

import { motion } from "motion/react";
import { Check, FileText, Image as ImageIcon, LayoutGrid } from "lucide-react";

/**
 * Panneau de droite des écrans de connexion : un aperçu stylisé du produit.
 * Purement décoratif (aria-hidden), masqué sur téléphone.
 */
export function AuthShowcase() {
  return (
    <aside
      aria-hidden
      data-scheme="dark"
      className="relative hidden overflow-hidden bg-[#1c0d11] lg:block"
    >
      <div className="absolute inset-0 bg-[radial-gradient(120%_80%_at_85%_10%,#bf1818_0%,transparent_55%),radial-gradient(90%_70%_at_10%_100%,#6d1924_0%,transparent_60%)] opacity-80" />
      <div className="absolute inset-0 opacity-[0.04] [background-image:url(&quot;data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.65' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E&quot;)]" />
      <div className="absolute inset-0 opacity-[0.15] [background-image:linear-gradient(rgba(255,255,255,.12)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,.12)_1px,transparent_1px)] [background-size:48px_48px] [mask-image:radial-gradient(70%_60%_at_60%_40%,black,transparent)]" />

      <div className="relative flex h-full flex-col justify-between p-12 text-white">
        <div className="max-w-md">
          <p className="font-display text-5xl leading-[1.05]">Votre site,<br />
            <span className="text-[#ef8b94]">simplement.</span>
          </p>
          <p className="mt-4 max-w-sm text-base text-white/65">
            Modifiez les textes, les photos, l’agenda et les lettres de www.planete-bordeaux.fr. Chaque enregistrement est publié automatiquement.
          </p>
        </div>

        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, delay: 0.15, ease: [0.22, 1, 0.36, 1] }}
          className="relative mx-auto w-full max-w-lg"
        >
          <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#11151d]/90 shadow-[0_40px_120px_-30px_rgba(0,0,0,.7)] backdrop-blur">
            <div className="flex items-center gap-2 border-b border-white/[.07] px-4 py-3">
              <span className="size-2.5 rounded-full bg-white/15" />
              <span className="size-2.5 rounded-full bg-white/15" />
              <span className="size-2.5 rounded-full bg-white/15" />
              <span className="ml-3 text-xs text-white/40">Planète Bordeaux · Pages · La Cave</span>
            </div>
            <div className="grid grid-cols-[140px_1fr]">
              <div className="space-y-1 border-r border-white/[.07] p-3 text-[12px] text-white/55">
                {[
                  [LayoutGrid, "Tableau de bord"],
                  [FileText, "Pages"],
                  [FileText, "Articles"],
                  [ImageIcon, "Médias"],
                ].map(([Icon, label], i) => {
                  const I = Icon as typeof LayoutGrid;
                  return (
                    <div key={label as string} className={`flex items-center gap-2 rounded-md px-2 py-1.5 ${i === 1 ? "bg-white/[.07] text-white" : ""}`}>
                      <I className="size-3.5" />
                      {label as string}
                    </div>
                  );
                })}
              </div>
              <div className="space-y-4 p-5">
                <div>
                  <div className="mb-1.5 flex justify-between text-[11px] text-white/50">
                    <span>Balise title</span>
                    <span className="text-[#4ade80]">● 39 / 60</span>
                  </div>
                  <div className="rounded-md border border-white/10 bg-white/[.04] px-3 py-2 text-[13px] text-white/85">
                    La Cave des Bordeaux – Planète Bordeaux
                  </div>
                </div>
                <div className="rounded-lg border border-white/10 bg-white/[.03] p-3">
                  <div className="text-[11px] text-white/45">planete-bordeaux.fr › la-cave-des-bordeaux</div>
                  <div className="text-[15px] text-[#8ab4ff]">La Cave des Bordeaux – Planète Bordeaux</div>
                  <div className="mt-0.5 text-[11px] leading-relaxed text-white/50">
                    Vins au prix producteur et dégustation gratuite, du lundi au vendredi…
                  </div>
                </div>
              </div>
            </div>
          </div>
          <motion.div
            initial={{ opacity: 0, y: 10, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.5, delay: 0.7, ease: [0.22, 1, 0.36, 1] }}
            className="absolute -bottom-5 left-8 flex items-center gap-2.5 rounded-xl border border-white/10 bg-[#171c25] px-3.5 py-2.5 text-[13px] shadow-2xl"
          >
            <span className="grid size-5 place-items-center rounded-full bg-[#4ade80]/15 text-[#4ade80]">
              <Check className="size-3" strokeWidth={3} />
            </span>
            Enregistré · <span className="text-[#4ade80]">En ligne</span>
          </motion.div>
        </motion.div>

        <p className="font-mono text-[11px] tracking-[0.3em] text-white/45 uppercase">Planète Bordeaux × Triaina</p>
      </div>
    </aside>
  );
}
