"use client";

import Image from "next/image";
import { motion } from "motion/react";
import { Check } from "lucide-react";
import { CoBrandLockup } from "@/components/app/logo";

/**
 * Panneau de droite des écrans de connexion, co-marqué Planète Bordeaux × Triaina : le vignoble au crépuscule
 * (photo de la DA du site, Favoreat design · CIVB) sous un voile lie-de-vin, la promesse de l'outil et les deux marques.
 * Purement décoratif (aria-hidden), masqué sur téléphone.
 */
export function AuthShowcase() {
  return (
    <aside aria-hidden data-scheme="dark" className="relative hidden overflow-hidden bg-[#1c0d11] lg:block">
      <Image
        src="/connexion/vignoble-crepuscule.webp"
        alt=""
        fill
        priority
        sizes="55vw"
        className="object-cover object-[50%_45%]"
      />
      {/* Voile : lisibilité du titre en haut, des marques en bas ; la lumière du ciel reste visible au centre. */}
      <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(28,13,17,.82)_0%,rgba(28,13,17,.45)_30%,rgba(28,13,17,0)_52%,rgba(28,13,17,.15)_68%,rgba(21,14,16,.9)_100%)]" />

      <div className="relative flex h-full flex-col justify-between p-12 text-white xl:p-16">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
          className="max-w-lg"
        >
          <p className="font-mono text-[11px] tracking-[0.3em] text-white/60 uppercase">Espace de gestion · planete-bordeaux.fr</p>
          <p className="mt-5 font-display text-5xl leading-[1.05] xl:text-6xl">
            Le site des Bordeaux,
            <br />
            <span className="text-[#ef8b94]">entre vos mains.</span>
          </p>
          <p className="mt-5 max-w-md text-base leading-relaxed text-white/75">
            Textes, photos, agenda, actualités et lettres pro : modifiez www.planete-bordeaux.fr directement dans la page.
            Chaque enregistrement est publié automatiquement.
          </p>
        </motion.div>

        <div className="space-y-8">
          <motion.div
            initial={{ opacity: 0, y: 10, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.5, delay: 0.5, ease: [0.22, 1, 0.36, 1] }}
            className="inline-flex items-center gap-2.5 rounded-xl border border-white/15 bg-[#1c0d11]/70 px-3.5 py-2.5 text-[13px] shadow-2xl backdrop-blur"
          >
            <span className="grid size-5 place-items-center rounded-full bg-[#4ade80]/15 text-[#4ade80]">
              <Check className="size-3" strokeWidth={3} />
            </span>
            Enregistré · <span className="text-[#4ade80]">En ligne</span>
          </motion.div>

          {/* Crédit sous la signature, sur sa propre ligne : à côté, il débordait aux largeurs intermédiaires. */}
          <div className="flex flex-col gap-3 border-t border-white/15 pt-6">
            <CoBrandLockup inverse size="lg" />
            <p className="text-[11px] leading-relaxed text-white/50">Photo Favoreat design · CIVB</p>
          </div>
        </div>
      </div>
    </aside>
  );
}
