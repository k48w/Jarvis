import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { preview } from "vite";
import { installMockIpc } from "./desktop-fixture.mjs";

const server = await preview({ build: { outDir: process.env.DIST || "dist" }, preview: {host:"127.0.0.1", port:0} });
const origin = server.resolvedUrls.local[0];
const browser = await chromium.launch({
  executablePath: process.env.JARVIS_TEST_CHROMIUM,
  args:["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--no-sandbox","--disable-dev-shm-usage","--single-process"]
});
try {
  const p = await browser.newPage({viewport:{width:1140,height:700},reducedMotion:"no-preference"});
  p.setDefaultTimeout(12000);
  const errors = [];
  p.on("pageerror", e => errors.push(String(e)));
  await p.route("**/*", r=>r.request().url().startsWith(origin)?r.continue():r.abort());
  await p.addInitScript(installMockIpc);
  await p.addInitScript(()=>{
    window.clears=0;
    const gl=WebGL2RenderingContext.prototype;
    const original=gl.clear;
    gl.clear=function(mask){
      if(this.canvas.closest?.(".core-viewport")) window.clears++;
      return original.call(this,mask);
    };
  });
  await p.goto(origin+"?app=1");
  await p.waitForFunction(()=>window.clears>1);
  const canvas=await p.locator(".core-viewport canvas").elementHandle();
  const sample=async (label,event)=>{
    const result=await p.evaluate(async event=>{
      if(event) window.dispatchEvent(new Event(event));
      const wait=ms=>new Promise(r=>setTimeout(r,ms));
      await wait(600);
      const start=performance.now(), initial=window.clears, dt=[];
      let last=start;
      await new Promise(resolve=>{
        const tick=()=>{
          const now=performance.now();
          dt.push(now-last);
          last=now;
          if(now-start<2000) requestAnimationFrame(tick);
          else resolve();
        };
        requestAnimationFrame(tick);
      });
      dt.sort((a,b)=>a-b);
      return {clears:window.clears-initial,ms:last-start,n:dt.length,median:dt[Math.floor(dt.length/2)],p95:dt[Math.floor(.95*dt.length)]};
    },event);
    console.log(JSON.stringify({build:process.env.VARIANT,label,...result}));
    if (label==="blur" && process.env.VARIANT!=="original") assert.equal(result.clears,0);
    else assert.ok(result.clears>0);
  };
  await sample("idle");
  await sample("blur","blur");
  await sample("focus","focus");
  assert.ok(await canvas.evaluate(el=>el===document.querySelector(".core-viewport canvas")));
  await p.emulateMedia({reducedMotion:"reduce"});
  await p.reload();
  await p.locator("main[data-reduced]").waitFor();
  await p.waitForFunction(()=>window.clears>2);
  await sample("reduced");
  assert.deepEqual(errors,[]);
} finally {
  await browser.close();
  server.httpServer.close();
}
