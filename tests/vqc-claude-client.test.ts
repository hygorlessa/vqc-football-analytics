import test from 'node:test';
import assert from 'node:assert/strict';
import { CLAUDE_EFFORT, claudeResponseToGeminiShape, extractJsonObject, generateWithClaude, isClaudeModel, partsToClaudeContent } from '../server/ai/claudeClient';

const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
const loadImage = async () => ({ data: jpeg, mediaType: 'image/jpeg' });
const parts = [
  { fileData: { fileUri: 'gs://b/clip.mp4', mimeType: 'video/mp4' }, videoMetadata: { fps: 1 } },
  { fileData: { fileUri: 'gs://b/f0.jpg', mimeType: 'image/jpeg' } }, { text: 'Frame 0 | T-1.50s' },
  { fileData: { fileUri: 'gs://b/f1.jpg', mimeType: 'image/jpeg' } }, { text: 'Frame 1 | T=0.00s' },
  { text: 'PROMPT: return JSON' }
];

test('only claude-* models take the Claude path', () => {
  assert.equal(isClaudeModel('claude-sonnet-5'), true);
  for (const m of ['gemini-4-hydrogen', 'gemini-3.1-pro-preview', 'gpt-4', '']) assert.equal(isClaudeModel(m), false, m);
  assert.equal(CLAUDE_EFFORT, 'medium');
});

test('frames become base64 images in order with their captions, video is dropped and the prompt says so', async () => {
  const { content, droppedVideo, imageCount } = await partsToClaudeContent(parts, loadImage);
  assert.equal(droppedVideo, 1);
  assert.equal(imageCount, 2);
  assert.deepEqual(content.map((b) => b.type), ['text', 'image', 'text', 'image', 'text', 'text']);
  assert.match(String(content[0].text), /no video is attached/);
  assert.deepEqual((content[1].source as any), { type: 'base64', media_type: 'image/jpeg', data: jpeg.toString('base64') });
  assert.equal(content[5].text, 'PROMPT: return JSON', 'the prompt stays last');
});

test('an unsupported media type fails closed', async () => {
  await assert.rejects(() => partsToClaudeContent([{ fileData: { fileUri: 'gs://b/x.tiff', mimeType: 'image/tiff' } }], loadImage), /CLAUDE_UNSUPPORTED_MEDIA_TYPE:image\/tiff/);
});

test('the first complete JSON object is taken out of prose, fences and strings with braces', () => {
  assert.equal(extractJsonObject('{"a":1}'), '{"a":1}');
  assert.equal(extractJsonObject('Here it is:\n```json\n{"a":{"b":"}"},"c":[1,2]}\n```\nDone.'), '{"a":{"b":"}"},"c":[1,2]}');
  assert.equal(extractJsonObject('{"s":"quote \\" and { brace"} trailing {"x":1}'), '{"s":"quote \\" and { brace"}');
  assert.equal(extractJsonObject('{"cut":"never closed'), '{"cut":"never closed', 'an unterminated answer is passed on so JSON.parse reports it');
  assert.equal(extractJsonObject('no json at all'), 'no json at all');
});

test('the response is reshaped like Gemini: text, token usage including cache, and a token-limit stop', () => {
  const ok = claudeResponseToGeminiShape({ content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: '{"k":1}' }], usage: { input_tokens: 100, cache_read_input_tokens: 20, output_tokens: 50 }, stop_reason: 'end_turn' });
  assert.equal(ok.text, '{"k":1}');
  assert.deepEqual([ok.usageMetadata.promptTokenCount, ok.usageMetadata.candidatesTokenCount, ok.usageMetadata.totalTokenCount, ok.candidates[0].finishReason], [120, 50, 170, 'STOP']);
  const cut = claudeResponseToGeminiShape({ content: [], usage: { input_tokens: 1, output_tokens: 9 }, stop_reason: 'max_tokens' });
  assert.equal(cut.text, '');
  assert.equal(cut.candidates[0].finishReason, 'MAX_TOKENS');
});

test('the request sends medium effort, no sampling parameters, no prefill and a per-agent ceiling', async () => {
  let sent: any;
  const client = { messages: { create: async (body: unknown) => { sent = body; return { content: [{ type: 'text', text: '{}' }], usage: { input_tokens: 1, output_tokens: 1 }, stop_reason: 'end_turn' }; } } };
  await generateWithClaude({ model: 'claude-sonnet-5', contents: [{ role: 'user', parts }] }, 'FILM_TAGGER', { client: client as never, loadImage });
  assert.equal(sent.model, 'claude-sonnet-5');
  assert.deepEqual(sent.output_config, { effort: 'medium' });
  for (const key of ['temperature', 'top_p', 'top_k', 'thinking']) assert.equal(key in sent, false, key);
  assert.equal(sent.messages.length, 1);
  assert.equal(sent.messages[0].role, 'user', 'the last message is the user turn: no assistant prefill');
  assert.equal(sent.max_tokens, 20000);
});
