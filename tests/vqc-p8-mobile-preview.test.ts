import assert from 'node:assert/strict';
import {describe,it} from 'node:test';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
const root=path.resolve(fileURLToPath(new URL('..',import.meta.url)));
const get=(p:string)=>readFileSync(path.join(root,p),'utf8');
describe('P8 mobile preview contains NO live API or real film',()=>{
 it('keeps preview a single portable HTML file with viewport and synthetic label',()=>{
  const src=get('preview/mobile/index.html');
  assert.match(src,/name="viewport"/);
  assert.match(src,/Demo sintética/);
  assert.match(src,/Nenhuma evidência real|Sem vídeo ou atletas reais/);
  assert.match(src,/id="drawerBg"/);
  assert.match(src,/class="bottom"/);
  assert.match(src,/data-page="film"/);
  assert.match(src,/data-page="scout"/);
  assert.match(src,/data-page="qc"/);
  assert.doesNotMatch(src,/https?:\/\/|gs:\/\/|fetch\(|XMLHttpRequest|WebSocket|firebase\/|idToken|Bearer |BEGIN PRIVATE KEY/);
 });
 it('mobile shell includes quick navigation, menu with accessible close and safe scrolling',()=>{
  const app=get('src/App.tsx'),nav=get('src/components/Navigation.tsx');
  assert.match(app,/flex-col.*lg:flex-row/);
  assert.match(app,/safe-area-inset-bottom/);
  assert.match(nav,/aria-label=\{t\("Mobile quick navigation"\)\}/);
  assert.match(nav,/<LanguageSelector \/>/);
  assert.match(nav,/aria-modal="true"/);
  assert.match(nav,/onClick=\{\(\)=>setMenuOpen\(false\)\}/);
  assert.match(nav,/min-h-11/);
  assert.match(nav,/hidden h-full w-64/);
  assert.doesNotMatch(nav,/Firestore \+ Vertex AI Active/);
 });
 it('Film Room, dashboard and login use narrow-screen breakpoints',()=>{
  const film=get('src/pages/FilmRoom.tsx');
  const dash=get('src/pages/Dashboard.tsx');
  const login=get('src/components/LoginView.tsx');
  assert.match(film,/lg:flex-row/);
  assert.match(film,/data-testid="vqc-film-player-shell"/);
  assert.match(film,/max-w-\[860px\]/);
  assert.match(film,/overflow-x-auto/);
  assert.match(dash,/sm:grid-cols-2 xl:grid-cols-4/);
  assert.match(login,/100dvh/);
 });
});
describe('P8 mobile preview real Chromium viewport smoke (offline, opt-in)',()=>{
 it('supports 360px, 390px, 768px and desktop without horizontal overflow',async(t)=>{
  if(process.env.VQC_RUN_MOBILE_BROWSER_TESTS!=='1'){
    t.skip('Chromium smoke runs separately in GitHub CI');return;
  }
  const {chromium}=await import('playwright-core');
  const browser=await chromium.launch({headless:true});
  try{
    const fileUrl=new URL('../preview/mobile/index.html',import.meta.url).toString();
    for(const width of [360,390,768,1280]){
      const page=await browser.newPage({viewport:{width,height:800},isMobile:width<=768,hasTouch:width<=768,locale:'en-US'});
      await page.goto(fileUrl);
      assert.equal(await page.locator('h1').textContent(),'Command Center');
      await page.locator('#previewLanguage').selectOption('es-MX');
      assert.equal(await page.locator('h1').textContent(),'Centro de mando');
      await page.locator('#previewLanguage').selectOption('pt-BR');
      assert.equal(await page.locator('h1').textContent(),'Central de comando');
      await page.locator('#previewLanguage').selectOption('en-US');
      assert.equal(await page.locator('h1').textContent(),'Command Center');
      const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth+1);
      assert.equal(overflow,false,'horizontal overflow at '+width+'px');
      await page.locator('[data-nav="games"]').click();
      assert.equal(await page.locator('h1').textContent(),'Games & Film');
      await page.locator('[data-nav="film"]').click();
      assert.equal(await page.locator('h1').textContent(),'Film Room');
      await page.locator('#nextSnap').click();
      assert.match(await page.locator('#filmEvidence').innerText(),/DOUBLES/);
      await page.locator('[data-nav="scout"]').click();
      assert.equal(await page.locator('h1').textContent(),'Advance Scout');
      await page.locator('#openMenu').click();
      assert.equal(await page.locator('#drawerBg').getAttribute('class'),'drawer-bg open');
      await page.locator('#closeMenu').click();
      assert.equal(await page.locator('#drawerBg').getAttribute('class'),'drawer-bg');
      await page.close();
    }
  }finally{await browser.close();}
 });
});
