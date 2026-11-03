/**
 * S1 compiled standalone artifact smoke, no Firebase API key or cloud traffic.
 * Launches loopback-only server from generated bundle.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn, type ChildProcess} from 'node:child_process';
import {setTimeout as sleep} from 'node:timers/promises';
import {chromium} from 'playwright-core';

const RUN=process.env.VQC_RUN_S1_WEB_BROWSER_TESTS==='1';
async function awaitLocalServer(proc:ChildProcess):Promise<void>{
  for(let i=0;i<80;i++){
    assert.equal(proc.exitCode,null,'S1 server exited before becoming ready');
    try{
      const r=await fetch('http://127.0.0.1:4177/');
      if(r.ok)return;
    }catch{/* expected until server is listening */}
    await sleep(100);
  }
  throw new Error('S1 loopback server did not start');
}
test('S1 downloadable browser bundle runs locally and never auto-calls Firebase',
  {skip:!RUN,timeout:55000},async()=>{
    const executablePath=process.env.E2E_BROWSER_EXECUTABLE;
    assert.ok(executablePath,'Explicit Chromium executable required');
    const proc=spawn(process.execPath,['tools/staging-s1/dist/serve.mjs'],{
      cwd:process.cwd(),stdio:'ignore',env:process.env
    });
    let browser:Awaited<ReturnType<typeof chromium.launch>>|undefined;
    try{
      await awaitLocalServer(proc);
      browser=await chromium.launch({executablePath,headless:true});
      const page=await browser.newPage();
      const errors:string[]=[];
      const network:string[]=[];
      page.on('pageerror',e=>errors.push(e.message));
      page.on('request',req=>{
        if(req.url().includes('googleapis.com'))network.push(req.url());
      });
      const r=await page.goto('http://127.0.0.1:4177/',{waitUntil:'networkidle'});
      assert.equal(r?.status(),200);
      assert.equal(await page.locator('h1').textContent(),'Autenticação e permissões');
      assert.match((await page.locator('.tag').textContent())||'',
        /analise-de-videos-vqc-staging/);
      assert.equal(await page.locator('#loginBtn').isDisabled(),true);
      // Invalid key must fail locally before Firebase SDK ever connects.
      await page.locator('#apiKey').fill('invalid-key-long-enough');
      await page.locator('#connectForm button').click();
      await page.waitForFunction(()=>
        document.querySelector('#connectStatus')?.textContent?.includes('inválido'));
      assert.equal(await page.locator('#loginBtn').isDisabled(),true);
      assert.match(await page.locator('#results').innerText(),/INCONCLUSIVE/);
      assert.deepEqual(network,[],'No Firebase/Google network traffic allowed before a valid web key');
      assert.deepEqual(errors,[],'S1 isolated web client JavaScript must load with no errors');
      await page.close();
    }finally{
      await browser?.close();
      proc.kill('SIGTERM');
    }
  });
