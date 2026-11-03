import assert from 'node:assert/strict';
import {describe,it} from 'node:test';
import {readFileSync} from 'node:fs';
import {verifyFlagshipSmokeOutput,MAX_FLAGSHIP_SMOKE_OUTPUT_TOKENS} from '../server/ai/flagshipInferenceSmoke';
const read=(path:string)=>readFileSync(new URL(path,import.meta.url),'utf8');
describe('VQC flagship opt-in paid smoke test — no live calls in tests',()=>{
 it('accepts only verified structured sample (no loose textual claims)',()=>{
  assert.equal(verifyFlagshipSmokeOutput('{"vqc_smoke_test":"OK"}'),true);
  assert.equal(verifyFlagshipSmokeOutput('{"vqc_smoke_test":"WRONG"}'),false);
  assert.equal(verifyFlagshipSmokeOutput('test success'),false);
  assert.equal(verifyFlagshipSmokeOutput(null),false);
 });
 it('hard-bounds generated output and never sends video or evidence',()=>{
  assert.equal(MAX_FLAGSHIP_SMOKE_OUTPUT_TOKENS,512);
  const ai=read('../server/ai/geminiClient.ts');
  const a=ai.indexOf('public static async runFlagshipInferenceSmoke');
  const b=ai.indexOf('public static resolveVertexModel',a);
  const smoke=ai.slice(a,b);
  assert.ok(a>=0&&b>a);
  assert.match(smoke,/maxOutputTokens:MAX_FLAGSHIP_SMOKE_OUTPUT_TOKENS/);
  assert.match(smoke,/meteredVertexCall/);
  assert.doesNotMatch(smoke,/extractedFrames|gs:\/\/|while\(|retry/);
 });
 it('requires explicit cost acknowledgement and model match before paid call',()=>{
  const rt=read('../server/routes/api.ts');
  assert.match(rt,/req\.body\?\.acknowledgeCost!==true/);
  assert.match(rt,/config\.geminiDeepModel!==req\.body\.expectedModel/);
  assert.match(rt,/router\.post\('\/ai\/flagship\/smoke-test'/);
  assert.match(rt,/flagshipSmokeCooldowns\.set\(uid,Date\.now\(\)\+FLAGSHIP_SMOKE_COOLDOWN_MS\)/);
  assert.match(rt,/acquireExpensiveRouteSlot\(uid\)/);
 });
 it('keeps the test manually initiated, never triggered by metadata checks or lifecycle',()=>{
  const ui=read('../src/pages/SettingsView.tsx');
  assert.match(ui,/checked=\{smokeConsent\}/);
  assert.match(ui,/disabled=\{!smokeConsent\|\|smokeBusy\}/);
  assert.match(ui,/onClick=\{\(\)=>void runPaidSmoke\(\)\}/);
  assert.doesNotMatch(ui,/useEffect\(\(\)=>\s*\{?\s*(?:void\s+)?runPaidSmoke/);
 });
 it('records separately from match audits and does not mislabel inference as multimodal proof',()=>{
  const ai=read('../server/ai/geminiClient.ts');
  assert.match(ai,/agent:'MODEL_SMOKE_TEST'/);
  assert.match(ai,/Multimodalidade, quota sustentada e precisão tática ainda não foram verificadas/);
  const cost=read('../server/analytics/costIntelligence.ts');
  assert.match(cost,/\|'MODEL_SMOKE_TEST'/);
 });
});
