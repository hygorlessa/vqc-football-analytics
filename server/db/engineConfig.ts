import type { EngineConfig } from '../types/football';
import { VQC_FLAGSHIP_MODEL } from '../config/flagshipModelPricing';

export const DEFAULT_ENGINE_CONFIG: EngineConfig = {
  minComparableSample: 3,
  strongTendencySample: 6,
  candidateMinRate: 0.50,
  strongMinRate: 0.65,
  candidateMinLift: 1.20,
  strongMinLift: 1.35,
  topGamePlanPatterns: 15,
  geminiFastModel: process.env.GEMINI_FAST_MODEL || 'gemini-2.5-flash',
  // The paid Vertex admission gates and budget policies accept only the flagship model below.
  geminiDeepModel: process.env.GEMINI_DEEP_MODEL || VQC_FLAGSHIP_MODEL,
  geminiVideoModel: process.env.GEMINI_VIDEO_MODEL || 'gemini-2.5-flash'
};
