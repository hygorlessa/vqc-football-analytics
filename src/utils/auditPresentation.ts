import type { QCReview } from '../../server/types/football';

/** Separate the current run from historical QC results; display each group newest first. */
export function partitionQCReviews(
  reviews: readonly QCReview[],
  currentRunId: string | null | undefined,
  evidenceVersion: number
): { current: QCReview[]; historical: QCReview[] } {
  const current: QCReview[] = [];
  const historical: QCReview[] = [];
  for (const qc of reviews) {
    const target = currentRunId && qc.analysisRunId === currentRunId && qc.evidenceVersion === evidenceVersion
      ? current : historical;
    target.push(qc);
  }
  const descending = (a: QCReview, b: QCReview) =>
    (b.createdAt || '').localeCompare(a.createdAt || '') || b.reviewId.localeCompare(a.reviewId);
  return { current: current.sort(descending), historical: historical.sort(descending) };
}
