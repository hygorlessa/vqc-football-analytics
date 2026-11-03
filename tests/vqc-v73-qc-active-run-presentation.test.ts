import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { QCReview } from '../server/types/football';
import { partitionQCReviews } from '../src/utils/auditPresentation';
const qc = (id: string, run: string | undefined, evidenceVersion: number | undefined, action: QCReview['recommendedAction'], date: string): QCReview =>
  ({ reviewId:id,snapId:'S001',analysisRunId:run,evidenceVersion,recommendedAction:action,createdAt:date } as QCReview);

describe('VQC current-run QC display regression', () => {
  const records = [
    qc('legacy',undefined,undefined,'VALIDATE','2026-01-01'),
    qc('prior','RUN-OLD',1,'VALIDATE','2026-02-01'),
    qc('current-older','RUN-NEW',1,'RECLASSIFY','2026-03-01'),
    qc('current-latest','RUN-NEW',1,'LOWER_CONFIDENCE','2026-03-02'),
    qc('wrong-version','RUN-NEW',0,'VALIDATE','2026-04-01')
  ];
  it('shows current-run QC before historical VALIDATE',()=> {
    const x=partitionQCReviews(records,'RUN-NEW',1);
    assert.deepEqual(x.current.map(q=>q.reviewId),['current-latest','current-older']);
    assert.deepEqual(x.historical.map(q=>q.reviewId),['wrong-version','prior','legacy']);
  });
  it('preserves all history and does not mutate Firestore results',()=> {
    const saved=[...records]; const x=partitionQCReviews(records,'RUN-NEW',1);
    assert.equal(x.current.length+x.historical.length,records.length);assert.deepEqual(records,saved);
  });
  it('never invents active-run QC when the run is missing',()=> {
    const x=partitionQCReviews(records,null,1);
    assert.equal(x.current.length,0);assert.equal(x.historical.length,records.length);
  });
  it('requires both matching run and evidenceVersion',()=> {
    assert.equal(partitionQCReviews(records,'RUN-NEW',2).current.length,0);
  });
});
