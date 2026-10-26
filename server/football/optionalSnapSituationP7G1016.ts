/**
 * P7-G10.16 — optional coach-entered down and distance for each snap.
 * Pure context, not an AI/film quality gate. Missing values stay UNKNOWN.
 */
import {z} from 'zod';

export const OptionalDownDistanceCoachSchema=z.object({
  down:z.number().int().min(1).max(4).nullable(),
  distance:z.number().int().min(0).max(99).nullable(),
  /** Only the situational context revision, not the AI evidence version. */
  expectedSituationRevision:z.number().int().min(0).max(1_000_000_000)
}).strict();

export type OptionalDownDistanceCoachInput=z.infer<typeof OptionalDownDistanceCoachSchema>;

export type DerivedSnapSituation={
  down:number|null;
  distance:number|null;
  downBucket:string;
  distanceBucket:string;
  situationBucket:string;
};

export function deriveOptionalSnapSituation(
  raw:{down:number|null;distance:number|null}
):DerivedSnapSituation{
  const parsed=OptionalDownDistanceCoachSchema.omit({expectedSituationRevision:true}).parse(raw);
  const {down,distance}=parsed;
  const downBucket=down===null?'UNKNOWN':(['1ST','2ND','3RD','4TH'] as const)[down-1];
  const distanceBucket=distance===null?'UNKNOWN':
    distance<=2?'SHORT (1-2)':distance<=6?'MEDIUM (3-6)':
    distance<=10?'LONG (7-10)':'VERY LONG (11+)';
  return {down,distance,downBucket,distanceBucket,
    situationBucket:downBucket!=='UNKNOWN'&&distanceBucket!=='UNKNOWN'
      ?`${downBucket} ${distanceBucket}`:'UNKNOWN'};
}
