/** Evidence binding validator for LLM scout conclusions. Every stated tendency cites real VQC ids. */
export type SpecialistClaim = { statement: string; kind: 'OBSERVATION'|'TENDENCY'; evidenceIds: string[]; confidence: 'HIGH'|'MEDIUM'|'LOW' };
export function validateSpecialistResponse(value: unknown, allowedIds: string[], minimumTendencyN = 5): { claims: SpecialistClaim[]; rejected: string[] } {
  if (!value || typeof value !== 'object' || !Array.isArray((value as any).claims)) throw new Error('Specialist must return JSON with claims[]');
  const claims: SpecialistClaim[] = [], rejected: string[] = [];
  const ids = new Set(allowedIds);
  for (const [index, raw] of (value as any).claims.entries()) {
    const claim = raw as SpecialistClaim;
    const err = !claim || typeof claim.statement !== 'string' || claim.statement.length > 400 || !claim.statement.trim() ||
      !['OBSERVATION','TENDENCY'].includes(claim.kind) || !['HIGH','MEDIUM','LOW'].includes(claim.confidence) ||
      !Array.isArray(claim.evidenceIds) || claim.evidenceIds.length < 1 || claim.evidenceIds.length > 50 ||
      claim.evidenceIds.some((id) => typeof id !== 'string' || !ids.has(id)) ||
      (claim.kind === 'TENDENCY' && new Set(claim.evidenceIds).size < minimumTendencyN);
    if (err) rejected.push(`claim #${index+1}: insufficient/invalid VQC evidence or schema`);
    else claims.push({ statement: claim.statement, kind: claim.kind, evidenceIds: [...new Set(claim.evidenceIds)], confidence: claim.confidence });
  }
  return { claims, rejected };
}
