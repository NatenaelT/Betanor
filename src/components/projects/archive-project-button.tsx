"use client";

import { archiveProject, restoreProject } from "@/app/workspace/projects/actions";
import { Button } from "@/components/ui/button";
import { useAppDialog } from "@/components/ui/app-dialog-provider";

export function ArchiveProjectButton({ projectId, archived = false }: { projectId: string; archived?: boolean }) {
  const { confirm } = useAppDialog();

  async function updateArchiveState() {
    const approved = await confirm(archived
      ? { title: "Restore project?", description: "This returns the project to the active portfolio with its links and history intact.", confirmLabel: "Restore project" }
      : { title: "Archive project?", description: "This hides the project from the active portfolio and keeps its tasks, milestones, finance links, and history. You can restore it later.", confirmLabel: "Archive project", destructive: true });
    if (!approved) return;
    const formData = new FormData();
    formData.set("projectId", projectId);
    if (archived) await restoreProject(formData);
    else await archiveProject(formData);
  }

  return <Button type="button" variant="outline" className={archived ? "border-emerald-200 text-emerald-800 hover:bg-emerald-50" : "border-amber-200 text-amber-800 hover:bg-amber-50"} onClick={() => void updateArchiveState()}>{archived ? "Restore project" : "Archive project"}</Button>;
}
