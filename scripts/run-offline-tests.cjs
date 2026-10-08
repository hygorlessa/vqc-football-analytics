/** Runs TS tests through compiler-only CJS hook when tsx is not installed. */
require('./register-ts.cjs');
const fs=require('node:fs');
const path=require('node:path');
for (const file of fs.readdirSync(path.join(process.cwd(),'tests')).filter((name)=>name.endsWith('.test.ts'))) {
  try { require(path.resolve('tests',file)); }
  catch (e) {
    if (e.code === 'MODULE_NOT_FOUND' && /Cannot find module '(?:zod|xlsx|@google\/genai|@google-cloud\/storage)'/.test(e.message)) {
      console.warn('OFFLINE_SUITE_SKIPPED_MISSING_DEPENDENCY:',file,e.message.split('\n')[0]);
    } else { console.error('OFFLINE_TEST_LOAD_FAILED:',file,e.message); process.exitCode=1; }
  }
}
