"use client";

import * as React from "react";
import { toast } from "sonner";
import { compressImage } from "@/lib/image/compress";
import { uploadMediaAction } from "@/server/actions/media";
import { formatBytes } from "@/lib/utils";

export type UploadTask = { id: string; name: string; status: "optimizing" | "uploading" | "done" | "error"; detail?: string };

/**
 * File d'envoi : compression dans le navigateur, puis envoi groupé (un seul commit).
 * Renvoie les chemins publics des médias ajoutés.
 */
export function useMediaUpload(siteSlug: string, { maxSizeMb, accept }: { maxSizeMb: number; accept: string[] }) {
  const [tasks, setTasks] = React.useState<UploadTask[]>([]);
  const busy = tasks.some((t) => t.status === "optimizing" || t.status === "uploading");

  const upload = React.useCallback(
    async (files: File[]): Promise<Array<{ path: string; name: string; publicPath: string }>> => {
      if (files.length === 0) return [];
      const batch = files.map((file) => ({ id: crypto.randomUUID(), name: file.name, status: "optimizing" as const }));
      setTasks((prev) => [...batch, ...prev].slice(0, 20));
      const update = (id: string, patch: Partial<UploadTask>) => setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, ...patch } : t)));

      const form = new FormData();
      let saved = 0;
      for (const [i, file] of files.entries()) {
        const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
        const task = batch[i]!;
        if (!accept.includes(ext) && !file.type.startsWith("image/")) {
          update(task.id, { status: "error", detail: "Format non accepté." });
          continue;
        }
        const result = await compressImage(file);
        if (result.file.size > maxSizeMb * 1024 * 1024) {
          update(task.id, { status: "error", detail: `Plus de ${maxSizeMb} Mo après optimisation.` });
          continue;
        }
        saved += result.originalSize - result.file.size;
        update(task.id, {
          status: "uploading",
          name: result.file.name,
          detail: result.converted ? `${formatBytes(result.originalSize)} → ${formatBytes(result.file.size)}` : formatBytes(result.file.size),
        });
        form.append("files", result.file);
      }
      if (!form.has("files")) return [];

      const response = await uploadMediaAction(siteSlug, form);
      if (!response.ok) {
        setTasks((prev) => prev.map((t) => (batch.some((b) => b.id === t.id) && t.status === "uploading" ? { ...t, status: "error", detail: response.error } : t)));
        toast.error("Envoi impossible", { description: response.error });
        return [];
      }
      const { uploaded, rejected } = response.data;
      setTasks((prev) =>
        prev.map((t) => {
          if (!batch.some((b) => b.id === t.id) || t.status !== "uploading") return t;
          const refused = rejected.find((r) => r.name === t.name);
          return refused ? { ...t, status: "error", detail: refused.reason } : { ...t, status: "done" };
        }),
      );
      if (uploaded.length) {
        toast.success(uploaded.length === 1 ? "Média ajouté" : `${uploaded.length} médias ajoutés`, {
          description: saved > 50_000 ? `${formatBytes(saved)} économisés grâce à l'optimisation.` : "Publication en cours.",
        });
      }
      for (const r of rejected) toast.error(r.name, { description: r.reason });
      return uploaded;
    },
    [siteSlug, maxSizeMb, accept],
  );

  const clearDone = React.useCallback(() => setTasks((prev) => prev.filter((t) => t.status !== "done")), []);
  return { upload, tasks, busy, clearDone };
}
