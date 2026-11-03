import { validateCvCandidate, type CvCandidateRecord } from '../../../server/analytics/cvCandidateContract';
import { MAX_CV_CANDIDATES, MAX_CV_PAYLOAD_CHARS } from '../../../server/analytics/cvCandidateLimits';

/**
 * Reads a candidate file exported by the offline lab, in the browser, before anything is sent.
 * Accepts a JSON array or an object with a `candidates` array. Nothing is stored: the records live only in component state for the session.
 * The server validates again and does not authenticate the declared provenance; this pre-check only saves a round trip and tells the coach what will be dropped.
 */
export const MAX_CV_FILE_CHARS = 512_000;

export interface CvFileReadResult {
  records: CvCandidateRecord[];
  rejected: { index: number; codes: string[] }[];
  truncated: number;
  error: string | null;
}

export function parseCvCandidateFile(text: string): CvFileReadResult {
  // Error texts are Portuguese catalog keys: the drawer translates them with tr() when it renders.
  const empty = (error: string): CvFileReadResult => ({ records: [], rejected: [], truncated: 0, error });
  if (text.length > MAX_CV_FILE_CHARS) return empty('Arquivo grande demais para candidatos CV.');
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return empty('O arquivo não é um JSON válido.');
  }
  const list = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { candidates?: unknown }).candidates)
      ? (parsed as { candidates: unknown[] }).candidates
      : null;
  if (!list) return empty('Esperado uma lista de candidatos ou um objeto com "candidates".');

  const records: CvCandidateRecord[] = [];
  const rejected: CvFileReadResult['rejected'] = [];
  let size = 2;
  let truncated = 0;
  list.forEach((item, index) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      rejected.push({ index, codes: ['NOT_AN_OBJECT'] });
      return;
    }
    const issues = validateCvCandidate(item as CvCandidateRecord);
    if (issues.length > 0) {
      rejected.push({ index, codes: issues.map((i) => i.code) });
      return;
    }
    const itemSize = JSON.stringify(item).length + 1;
    if (records.length >= MAX_CV_CANDIDATES || size + itemSize > MAX_CV_PAYLOAD_CHARS) {
      truncated += 1;
      return;
    }
    size += itemSize;
    records.push(item as CvCandidateRecord);
  });
  return { records, rejected, truncated, error: null };
}
