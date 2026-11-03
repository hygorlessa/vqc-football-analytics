import assert from 'node:assert/strict';
import {describe,it} from 'node:test';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const root=fileURLToPath(new URL('..',import.meta.url));

describe('P8.4 actual React FilmRoom desktop interactions — synthetic media only',()=>{
  it('runs Chromium with wheel/pan/reset, three modes, one video and no private API',async t=>{
    if(process.env.VQC_RUN_DESKTOP_BROWSER_TESTS!=='1'){
      t.skip('Opt-in real Chromium desktop interaction test runs in branch CI');
      return;
    }
    const tempDir=mkdtempSync(path.join(tmpdir(),'vqc-p84-desktop-'));
    let server:Awaited<ReturnType<typeof createServer>>|undefined;
    let browser:Awaited<ReturnType<typeof import('playwright-core')['chromium']['launch']>>|undefined;
    try{
      const mp4Path=path.join(tempDir,'synthetic-solid-color.mp4');
      execFileSync('ffmpeg',[
        '-hide_banner','-loglevel','error','-y',
        '-f','lavfi','-i','color=c=black:s=320x180:r=12',
        '-t','3','-an','-c:v','libx264','-pix_fmt','yuv420p',
        '-movflags','+faststart',mp4Path
      ],{timeout:30000});
      const mp4='data:video/mp4;base64,'+readFileSync(mp4Path).toString('base64');
      server=await createServer({
        configFile:false,
        root,
        publicDir:false,
        plugins:[react(),tailwindcss()],
        logLevel:'error',
        server:{host:'127.0.0.1',port:0,strictPort:false}
      });
      await server.listen();
      const address=server.httpServer?.address();
      assert.ok(address&&typeof address!=='string','Vite local test server unavailable');
      const origin='http://127.0.0.1:'+address.port;
      const {chromium}=await import('playwright-core');
      browser=await chromium.launch({headless:true});
      const page=await browser.newPage({viewport:{width:1440,height:900}});
      const pageErrors:string[]=[];
      const blockedAPI:string[]=[];
      page.on('pageerror',error=>pageErrors.push(error.message));
      await page.addInitScript(({video})=>{
        Object.defineProperty(window,'__VQC_SYNTHETIC_VIDEO',{value:video});
      },{video:mp4});
      // No backend/GCP/Firebase request is allowed; the real React components use
      // only explicit in-memory fixtures from tools/p8-desktop-test/main.tsx.
      // Vite serves the client source at /src/api/client.ts; the URL glob
      // also matches that *module*, which is not a backend request.
      // Block only server API endpoints rooted at /api/, never JS imports.
      await page.route('**/api/**',route=>{
        const requestedUrl=new URL(route.request().url());
        if(!requestedUrl.pathname.startsWith('/api/'))return route.continue();
        blockedAPI.push(route.request().url());
        return route.abort();
      });
      const failedRequests:string[]=[];
      page.on('requestfailed',request=>failedRequests.push(request.url()+': '+request.failure()?.errorText));
      const response=await page.goto(origin+'/tools/p8-desktop-test/index.html');
      const viewport=page.getByTestId('vqc-zoom-viewport');
      const video=page.locator('video');
      try{
        await viewport.waitFor({timeout:8000});
      }catch{
        const body=await page.locator('body').innerText().catch(()=>'(body unavailable)');
        throw new Error('Film Room did not mount. URL='+page.url()+
          ' HTTP='+response?.status()+' body='+body.slice(0,700)+
          ' pageErrors='+pageErrors.join(' | ')+' failedRequests='+failedRequests.join(' | '));
      }
      await page.waitForFunction(()=>{
        const element=document.querySelector('video');
        const button=document.querySelector('button[aria-label="Aumentar zoom do vídeo"]');
        return Boolean(element&&element.readyState>=2&&element.videoWidth>0&&button&&!button.hasAttribute('disabled'));
      },null,{timeout:15000});
      const initialTime=await video.evaluate(el=>{
        const v=el as HTMLVideoElement;
        v.pause();
        (window as any).__VQC_P84_VIDEO_IDENTITY=v;
        return v.currentTime;
      });
      const normalRect=await viewport.boundingBox();
      assert.ok(normalRect,'Normal viewport is visible');

      // An actual wheel event passes through the React FilmPlayer listener.
      await page.mouse.move(normalRect.x+normalRect.width/2,normalRect.y+normalRect.height/2);
      await page.mouse.wheel(0,-250);
      await page.waitForFunction(()=>!/Zoom 100%/.test(
        document.querySelector('[aria-live="polite"]')?.textContent||'Zoom 100%'));
      const scaled=await video.evaluate(el=>(el as HTMLVideoElement).style.transform);
      assert.match(scaled,/scale\((?!1\))/,'Wheel should zoom the real video element');

      const dragX=normalRect.x+normalRect.width/2;
      const dragY=normalRect.y+normalRect.height/2;
      await page.mouse.move(dragX,dragY);
      await page.mouse.down();
      await page.mouse.move(dragX+65,dragY+30,{steps:5});
      await page.mouse.up();
      const panned=await video.evaluate(el=>(el as HTMLVideoElement).style.transform);
      assert.notEqual(panned,scaled,'Drag should move enlarged pixels');
      assert.match(panned,/translate3d\((?!0px,0px)/);

      await page.getByRole('button',{name:'Restaurar zoom e posição do vídeo'}).click();
      assert.match(await video.evaluate(el=>(el as HTMLVideoElement).style.transform),/scale\(1\)/);
      await page.getByRole('button',{name:'Aumentar zoom do vídeo'}).click();
      await viewport.dblclick();
      assert.match(await video.evaluate(el=>(el as HTMLVideoElement).style.transform),/scale\(1\)/);

      await page.getByRole('button',{name:'1.5x',exact:true}).click();
      const expectedRate=await video.evaluate(el=>(el as HTMLVideoElement).playbackRate);
      assert.equal(expectedRate,1.5);

      await page.getByRole('button',{name:'Teatro',exact:true}).click();
      assert.equal(await page.getByTestId('vqc-film-room-view').getAttribute('data-view-mode'),'theater');
      const theaterRect=await viewport.boundingBox();
      assert.ok(theaterRect&&theaterRect.width>normalRect.width*1.35,'Teatro should enlarge film viewport');
      assert.ok(await page.evaluate(()=>document.querySelector('video')===(window as any).__VQC_P84_VIDEO_IDENTITY),
        'Switching to Teatro must not remount video');

      await page.getByRole('button',{name:'Foco ampliado',exact:true}).click();
      assert.equal(await page.getByTestId('vqc-film-room-view').getAttribute('data-view-mode'),'focus');
      assert.ok(await page.evaluate(()=>document.querySelector('video')===(window as any).__VQC_P84_VIDEO_IDENTITY));
      await page.keyboard.press('Escape');
      assert.equal(await page.getByTestId('vqc-film-room-view').getAttribute('data-view-mode'),'normal');
      assert.ok(await page.evaluate(()=>document.querySelector('video')===(window as any).__VQC_P84_VIDEO_IDENTITY));

      const finalState=await video.evaluate(el=>({
        time:(el as HTMLVideoElement).currentTime,
        rate:(el as HTMLVideoElement).playbackRate
      }));
      assert.ok(Math.abs(finalState.time-initialTime)<0.15,'Mode changes must preserve paused playhead');
      assert.equal(finalState.rate,1.5,'Mode changes must preserve playback speed');
      assert.deepEqual(blockedAPI,[],'No private API call may occur');
      assert.deepEqual(pageErrors,[],'Browser page errors: '+pageErrors.join('; '));
      await page.close();
    }finally{
      if(browser)await browser.close();
      if(server)await server.close();
      rmSync(tempDir,{recursive:true,force:true});
    }
  });
});
