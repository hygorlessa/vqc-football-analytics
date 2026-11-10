/**
 * "Apply to all" for the pre-upload film context (camera angle, offense and defense colour) of the upload queue.
 * Same rule as the per-clip selects: only clips that are still READY or FAILED and have not started uploading are changed.
 */
export interface BulkTask {
  uploader?: unknown;
  state: { phase: string };
  preUpload: object;
}

export function applyPreUploadToAll<T extends BulkTask>(tasks: T[], field: keyof T['preUpload'], value: string): T[] {
  if (!value) return tasks;
  return tasks.map((task) =>
    (task.state.phase === 'READY' || task.state.phase === 'FAILED') && !task.uploader
      ? { ...task, preUpload: { ...task.preUpload, [field]: value } }
      : task
  );
}
