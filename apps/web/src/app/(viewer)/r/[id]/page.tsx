import { notFound } from "next/navigation";
import { Replay } from "@/components/viewer/Replay";
import { getContext } from "@/lib/server/context";
import { fixtureMode } from "@/lib/server/env";
import { fixtureRecording } from "@/lib/server/fixture";

export const dynamic = "force-dynamic";

export default async function RecordingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const recording = fixtureMode() ? fixtureRecording(id) : await (await getContext()).service.getRecording(id);
  if (!recording) notFound();
  return <Replay initial={recording} />;
}
