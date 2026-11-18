/**
 * Claude on Vertex AI, behind the same call shape the four paid agents already use for Gemini.
 *
 * The agents build `contents: [{ role: 'user', parts: [...] }]` with Gemini parts (gs:// images, a caption text after each
 * frame, a video, the prompt). Claude does not read video and cannot read gs:// URIs, so this adapter keeps the still
 * frames (downloaded from our own bucket and sent as base64), drops the video and says so in the prompt, and returns an
 * object shaped like Gemini's response (`text`, `usageMetadata`, `candidates[0].finishReason`) so nothing downstream changes.
 *
 * Effort is fixed at medium by the operator's choice. Claude Sonnet 5 runs adaptive thinking by default; `temperature`,
 * `top_p`, `top_k` and assistant prefill are rejected by the API, so none is sent. Output is plain JSON text that the
 * agents already validate with their own schemas; there is no provider-side schema.
 */
import { AnthropicVertex } from '@anthropic-ai/vertex-sdk';
import { gateCeilingsFor } from '../config/flagshipModelPricing';

export const isClaudeModel = (model: string): boolean => /^claude-/.test(model);

/** Effort level sent as output_config.effort. */
export const CLAUDE_EFFORT = 'medium' as const;

/** Output ceilings per agent (thinking and answer share max_tokens). Ceilings only: billing follows tokens generated. */
export const CLAUDE_MAX_TOKENS: Record<string, number> = {
  FILM_TAGGER: 20000,
  FORMATION_VERIFIER: 12000,
  TACTICAL_ANALYST: 12000,
  QC_VALIDATOR: 12000,
  DEFAULT: 8000
};

/** Rough size of one still: Claude downsizes large images, so about this many input tokens each at most. */
export const CLAUDE_TOKENS_PER_IMAGE_UPPER = 1_700;

/**
 * The spend gate reserves against gateCeilingsFor(model).input. That ceiling is only honest if a request can never exceed
 * it, so the adapter estimates the input (generously: one token per three characters plus an upper bound per image) and
 * refuses to send anything larger.
 */
export function estimateClaudeInputTokens(content: Array<Record<string, unknown>>): number {
  let tokens = 0;
  for (const block of content) {
    if (block.type === 'image') tokens += CLAUDE_TOKENS_PER_IMAGE_UPPER;
    else if (typeof block.text === 'string') tokens += Math.ceil(block.text.length / 3);
  }
  return tokens;
}

export interface GeminiLikePart {
  text?: string;
  fileData?: { fileUri?: string; mimeType?: string };
  videoMetadata?: unknown;
}

export interface GeminiLikeRequest {
  model: string;
  contents: Array<{ role?: string; parts: GeminiLikePart[] }>;
}

export interface GeminiLikeResponse {
  text: string;
  usageMetadata: { promptTokenCount: number; candidatesTokenCount: number; thoughtsTokenCount: number; totalTokenCount: number; cachedContentTokenCount: number };
  candidates: Array<{ finishReason: 'STOP' | 'MAX_TOKENS' | 'OTHER' }>;
}

export type ImageLoader = (gcsUri: string) => Promise<{ data: Buffer; mediaType: string }>;

const SUPPORTED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp']);

/** Keeps stills and captions in order, turns frames into image blocks, and drops (and reports) video. */
export async function partsToClaudeContent(
  parts: GeminiLikePart[],
  loadImage: ImageLoader
): Promise<{ content: Array<Record<string, unknown>>; droppedVideo: number; imageCount: number }> {
  const content: Array<Record<string, unknown>> = [];
  let droppedVideo = 0;
  let imageCount = 0;
  const texts: Array<Record<string, unknown>> = [];
  for (const part of parts) {
    if (part.fileData?.fileUri) {
      const mime = String(part.fileData.mimeType || '');
      if (mime.startsWith('video/')) { droppedVideo++; continue; }
      if (!SUPPORTED_IMAGE_TYPES.has(mime)) throw new Error(`CLAUDE_UNSUPPORTED_MEDIA_TYPE:${mime || 'unknown'}`);
      const img = await loadImage(part.fileData.fileUri);
      content.push({ type: 'image', source: { type: 'base64', media_type: SUPPORTED_IMAGE_TYPES.has(img.mediaType) ? img.mediaType : mime, data: img.data.toString('base64') } });
      imageCount++;
    } else if (typeof part.text === 'string') {
      // Captions describe the frame just before them; the final long prompt stays last.
      content.push({ type: 'text', text: part.text });
    }
  }
  void texts;
  if (droppedVideo > 0) {
    content.unshift({ type: 'text', text: 'NOTE: no video is attached for this request. You only see the still frames below, in time order, each followed by its time label. Count and place players from the stills; say UNKNOWN where the stills do not show it.' });
  }
  return { content, droppedVideo, imageCount };
}

/** First complete top-level JSON object in a text that may carry prose or code fences around it. */
export function extractJsonObject(text: string): string {
  const start = text.indexOf('{');
  if (start < 0) return text.trim();
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (c === '\\') escaped = true;
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') inString = true;
    else if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) return text.slice(start, i + 1); }
  }
  return text.slice(start).trim(); // unterminated: let the caller's JSON.parse report it
}

export function claudeResponseToGeminiShape(message: any): GeminiLikeResponse {
  const raw = (Array.isArray(message?.content) ? message.content : [])
    .filter((b: any) => b?.type === 'text' && typeof b.text === 'string')
    .map((b: any) => b.text)
    .join('\n');
  const input = Number(message?.usage?.input_tokens ?? 0) + Number(message?.usage?.cache_read_input_tokens ?? 0) + Number(message?.usage?.cache_creation_input_tokens ?? 0);
  const output = Number(message?.usage?.output_tokens ?? 0);
  return {
    text: raw ? extractJsonObject(raw) : '',
    usageMetadata: {
      promptTokenCount: input,
      candidatesTokenCount: output,
      thoughtsTokenCount: 0, // Claude reports thinking inside output_tokens
      totalTokenCount: input + output,
      cachedContentTokenCount: Number(message?.usage?.cache_read_input_tokens ?? 0)
    },
    candidates: [{ finishReason: message?.stop_reason === 'max_tokens' ? 'MAX_TOKENS' : message?.stop_reason === 'end_turn' ? 'STOP' : 'OTHER' }]
  };
}

let cached: AnthropicVertex | null = null;
export function getClaudeVertexClient(projectId: string, region: string): AnthropicVertex {
  // Our own retry (429/529 with backoff, inside the reserved call) does the waiting; the SDK retries once on top.
  if (!cached) cached = new AnthropicVertex({ projectId, region, maxRetries: 1 });
  return cached;
}

export async function generateWithClaude(
  request: GeminiLikeRequest,
  agent: string,
  deps: { client: Pick<AnthropicVertex, 'messages'>; loadImage: ImageLoader }
): Promise<GeminiLikeResponse> {
  const parts = request.contents.flatMap((c) => c.parts);
  const { content } = await partsToClaudeContent(parts, deps.loadImage);
  const ceilings = gateCeilingsFor(request.model);
  const estimate = estimateClaudeInputTokens(content);
  if (estimate > ceilings.input) throw new Error(`CLAUDE_INPUT_ENVELOPE_EXCEEDED: about ${estimate} input tokens against a ceiling of ${ceilings.input}`);
  const maxTokens = CLAUDE_MAX_TOKENS[agent] ?? CLAUDE_MAX_TOKENS.DEFAULT;
  if (maxTokens > ceilings.output) throw new Error(`CLAUDE_OUTPUT_ENVELOPE_EXCEEDED: max_tokens ${maxTokens} against a ceiling of ${ceilings.output}`);
  const message = await (deps.client.messages as any).create({
    model: request.model,
    max_tokens: maxTokens,
    output_config: { effort: CLAUDE_EFFORT },
    messages: [{ role: 'user', content }]
  });
  return claudeResponseToGeminiShape(message);
}
