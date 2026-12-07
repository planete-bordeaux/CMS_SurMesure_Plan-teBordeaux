import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireActor } from "@/server/session";
import { editorData } from "@/server/services/editor-data";
import { EditorScreen } from "@/features/editor/editor-screen";
import { AppError } from "@/server/errors";

type Props = { params: Promise<{ site: string; entry: string; doc: string[] }> };

async function load({ params }: Props) {
  const actor = await requireActor();
  const { site, entry, doc } = await params;
  try {
    return await editorData(actor, site, entry, doc.map(decodeURIComponent));
  } catch (error) {
    if (error instanceof AppError && error.code === "not_found") notFound();
    throw error;
  }
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const data = await load(props);
  return { title: `${data.document.label}${data.document.locale ? ` (${data.document.locale.toUpperCase()})` : ""}` };
}

export default async function DocumentPage(props: Props) {
  return <EditorScreen data={await load(props)} />;
}
