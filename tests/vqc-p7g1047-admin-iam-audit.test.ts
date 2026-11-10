import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {describe,it} from 'node:test';

const url=new URL(
 '../tools/staging-development-readiness/check-cloud-iam-readonly.sh',
 import.meta.url
);
const script=readFileSync(url,'utf8');
const scriptPath=fileURLToPath(url);
// Windows machines without Git Bash or WSL cannot run this check locally; CI (Linux) must, so it is never skipped there.
const bashAvailable=!spawnSync('bash',['--version'],{encoding:'utf8'}).error;
const skipRealBash=!bashAvailable && !process.env.CI ? 'bash is not installed on this machine' : false;
describe('P7-G10.47 no-mutation Cloud Shell IAM review contract',()=>{
 it('parses with real Bash, is noninteractive and refuses CLI selectors',{skip:skipRealBash},()=>{
  const syntax=spawnSync('bash',['-n',scriptPath],{encoding:'utf8'});
  assert.equal(syntax.status,0,syntax.stderr||String(syntax.error));
  const denied=spawnSync('bash',[scriptPath,'--write'],{
   encoding:'utf8',env:{PATH:process.env.PATH??''}
  });
  assert.equal(denied.status,2);
  assert.match(denied.stderr,/NO_ARGS_ALLOWED/);
 });
 it('pins staging only and a separate named DEVELOPMENT IAM principal',()=>{
  assert.match(script,/PROJECT='analise-de-videos-vqc-staging'/);
  assert.match(script,/NUMBER='86434161634'/);
  assert.match(script,/vqc-development-reader@/);
  assert.match(script,/vqcDevelopmentReadOnly/);
  assert.match(script,/gcloud projects describe/);
  assert.match(script,/iam service-accounts describe/);
 });
 it('checks exact Firestore READ permissions, rejects broad effective claims',()=>{
  assert.match(script,/datastore\.entities\.get/);
  assert.match(script,/datastore\.entities\.list/);
  assert.match(script,/CUSTOM_ROLE_PERMISSIONS_NOT_EXACT/);
  assert.match(script,/VQC_IAM_EFFECTIVE_INHERITED_PERMISSIONS_PROVEN=false/);
  assert.match(script,/VQC_ALLOW_LIVE_DEVELOPMENT_READ=false/);
  assert.doesNotMatch(script,/datastore\.entities\.(create|delete|update)/);
 });
 it('uses only read-only gcloud CLI calls, never changes IAM policies',()=>{
  const calls=script.split('\n').filter(x=>
    /gcloud (?:projects|iam) /.test(x));
  assert.equal(calls.length,8);
  for(const line of calls)
   assert.doesNotMatch(line,
     /\b(create|delete|update|enable|disable|set-iam-policy|add-iam-policy-binding|remove-iam-policy-binding|deploy|write)\b/);
  assert.doesNotMatch(script,/gcloud firestore databases export|gcloud firestore databases import/);
 });
 it('checks GitHub OIDC immutable identifiers and WIF credential scope',()=>{
  for(const item of [
   '1410529518','65521714','refs/heads/main',
   'workflow_dispatch','vqc-development-readonly',
   '.github/workflows/vqc-development-readiness.yml@refs/heads/main',
   'roles/iam.workloadIdentityUser',
   'attribute.repository_id','iam service-accounts get-iam-policy',
   'LONG_LIVED_KEYS_PRESENT','SERVICE_ACCOUNT_IMPERSONATION'
  ])assert.ok(script.includes(item),item);
 });
 it('does not fetch or print coach UIDs, protected video, GOLD/HOLDOUT or raw IAM JSON',()=>{
  assert.doesNotMatch(script,/gcloud firestore documents|firebase deploy|vertexai|generativelanguage/);
  assert.doesNotMatch(script,/echo.*\$(?:sa_json|policy_json|provider_json|sa_policy)/);
  assert.match(script,/printf.*\$policy_json.*\| python3/);
  assert.match(script,/VQC_GITHUB_BRANCH_AND_REVIEWER_GATES_PROVEN=false/);
 });
});
