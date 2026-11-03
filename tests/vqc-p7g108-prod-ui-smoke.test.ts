/**
 * Production-shaped UI feature gate, browser-only. No login, credentials,
 * Firestore Emulator, production network or user media. Intentionally does
 * not bypass assertVqcWebIsolation; API requests are blocked at the browser.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type {AddressInfo} from 'node:net';

const RUN=process.env.VQC_RUN_P7G108_UI_GATE==='1';
test('P7-G10.8 production-shaped parent hides detailed editor even if flagged',
 {skip:!RUN,timeout:60000},async()=>{
  assert.equal(process.env.CI,'true');
  assert.equal(process.env.GCP_PROJECT_ID,'demo-vqc-offline-runner');
  assert.ok(!process.env.GOOGLE_APPLICATION_CREDENTIALS);
  assert.ok(!process.env.GCP_SERVICE_ACCOUNT_KEY);
  assert.ok(process.env.E2E_BROWSER_EXECUTABLE);
  // Vite reads the env at server initialization, never in the real runtime.
  process.env.VITE_VQC_ENVIRONMENT='production';
  process.env.VITE_P7G104_ENABLE_EDITOR='true';
  process.env.VITE_P7G108_OFFLINE_UI='1';
  const [{chromium},{createServer:createViteServer}]=await Promise.all([
    import('playwright-core'),import('vite')
  ]);
  const vite=await createViteServer({
    root:process.cwd(),clearScreen:false,
    server:{host:'127.0.0.1',port:4188,strictPort:true}
  });
  let browser:Awaited<ReturnType<typeof chromium.launch>>|undefined;
  try{
    await vite.listen();
    browser=await chromium.launch({
      executablePath:process.env.E2E_BROWSER_EXECUTABLE,headless:true
    });
    const page=await browser.newPage();
    const failures:string[]=[];
    page.on('pageerror',error=>failures.push(error.message));
    page.on('request',r=>{
      if(!['127.0.0.1','localhost'].includes(new URL(r.url()).hostname))
        failures.push('non-local network: '+new URL(r.url()).hostname);
    });
    // Only the HTTP API namespace is blocked. A broad **/api/** pattern
    // would also block the Vite module /src/api/client.ts and prevent React
    // from ever mounting, yielding a misleading timeout.
    await page.route('http://127.0.0.1:4188/api/**',r=>r.abort());
    const response=await page.goto('http://127.0.0.1:4188/tools/p7g108/index.html');
    assert.equal(response?.status(),200);
    // If the parent cannot render, fail with an actionable synthetic UI
    // diagnostic instead of a bare Playwright locator timeout.
    try{
      await page.getByText('REFERÊNCIA HUMANA — FORMAÇÃO NO T=0')
        .waitFor({state:'visible',timeout:10000});
    }catch(err){
      const rootText=(await page.locator('#root').innerText().catch(()=>'ROOT_UNAVAILABLE')).slice(0,350);
      throw new Error('PROD_UI_PARENT_NOT_RENDERED: '+JSON.stringify({
        rootText,errors:failures.slice(0,5)
      }),{cause:err});
    }
    assert.equal(await page.getByRole('region',{
      name:'Ontologia tática detalhada P7-G10.4'
    }).count(),0);
    assert.equal(await page.getByText(/HOLDOUT deste formulário legado é declarativa/).count(),1);
    assert.deepEqual(failures,[]);
  }finally{
    await browser?.close();
    await vite.close();
  }
});
