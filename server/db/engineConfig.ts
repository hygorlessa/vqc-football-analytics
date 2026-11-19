import type { EngineConfig } from '../types/football';
import { VQC_FLAGSHIP_MODEL } from '../config/flagshipModelPricing';

/** Defaults of the "fast" (low-risk, background) and "video" (file vision pipeline) models; changed 2026-11-17 at the operator's request. */
export const VQC_FAST_MODEL = 'gemini-3.8-flash';
export const VQC_VIDEO_MODEL = 'gemini-4-hydrogen';
/** Earlier defaults of the fast and video fields (Claude was one for a day, 2026-11-18); stored configs still holding one of them are migrated once. */
export const LEGACY_FAST_AND_VIDEO_MODELS = ['gemini-2.5-flash', 'claude-sonnet-5'];

export const DEFAULT_ENGINE_CONFIG: EngineConfig = {
  minComparableSample: 3,
  strongTendencySample: 6,
  candidateMinRate: 0.50,
  strongMinRate: 0.65,
  candidateMinLift: 1.20,
  strongMinLift: 1.35,
  topGamePlanPatterns: 15,
  geminiFastModel: process.env.GEMINI_FAST_MODEL || VQC_FAST_MODEL,
  // The paid Vertex admission gates and budget policies accept only the flagship model below.
  geminiDeepModel: process.env.GEMINI_DEEP_MODEL || VQC_FLAGSHIP_MODEL,
  geminiVideoModel: process.env.GEMINI_VIDEO_MODEL || VQC_VIDEO_MODEL
};
