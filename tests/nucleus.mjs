import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { preview } from 'vite';
const output = process.env.JARVIS_SCREENSHOTS || 'output';
await mkdir(output, {recursive:true});
const server = await preview({
  build: { outDir: process.env.JARVIS_DIST_DIR || 'dist' },
  preview: { port:0, host:'127.0.0.1' },
});
const browserArgs = ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'];
if (process.env.JARVIS_TEST_CHROMIUM) browserArgs.push('--no-sandbox','--disable-dev-shm-usage','--single-process');
const b=await chromium.launch({
  ...(process.env.JARVIS_TEST_CHROMIUM ? {executablePath:process.env.JARVIS_TEST_CHROMIUM} : {channel:'chrome'}),
  headless:true,args:browserArgs
});
try {
const p=await b.newPage({viewport:{width:1440,height:740},deviceScaleFactor:1,reducedMotion:'no-preference'});
const button=(name)=>p.getByRole('button',{name,exact:true});

const errors=[]; p.on('pageerror',e=>{errors.push(String(e));console.log('ERROR',String(e))});
async function ready(){await p.goto(server.resolvedUrls.local[0]+'?app=1');await p.locator('.composer textarea').waitFor({timeout:30000});await p.evaluate(()=>document.fonts.ready);}
const input=p.getByRole('textbox',{name:'Mensagem'});
const orb=p.locator('.core-viewport');
const shot=async label=>{
  await p.waitForTimeout(850);
  const box=await input.boundingBox();
  assert.ok(box && box.x>=0 && box.y+box.height<=p.viewportSize().height);
  await p.screenshot({path:path.join(output,'JARVIS-Nucleo-'+label+'.png')});
  console.log(label,box,await orb.boundingBox());
};
const send=async text=>{await input.fill(text);await input.press('Enter')};
await p.route('**/*',r=>r.request().url().startsWith(server.resolvedUrls.local[0])?r.continue():r.abort());
await ready();
await orb.locator('canvas').waitFor();
await p.mouse.move(4,4);
await shot('01-Repouso');
assert.equal(await p.locator('dialog[open]').count(),0);
assert.equal(await p.locator('[data-projection]').count(),0);
const height = (await input.boundingBox()).height;
await input.fill('linha de teste\n'.repeat(12));
assert.ok((await input.boundingBox()).height > height);
assert.ok((await input.boundingBox()).height <= 123);
await p.waitForFunction(() =>
  document.querySelector(".core-status-trigger").getBoundingClientRect().bottom <=
    document.querySelector(".console-welcome h1").getBoundingClientRect().top
);
await input.fill('');
const surface=await orb.locator('canvas').elementHandle();
const home=await orb.boundingBox();
const dock=await input.boundingBox();
await send('Olá, Jarvis');
await p.locator('.response-body').first().waitFor();
await shot('02-Resposta');
const moved=await orb.boundingBox();
assert.ok(moved.width < home.width*.8 && moved.x+moved.width/2 < home.width*.31);
assert.ok(Math.abs((await input.boundingBox()).x-dock.x)<2);
assert.ok(Math.abs((await input.boundingBox()).y-dock.y)<2);
await send('Jarvis, me dê as notificações e as notícias de hoje');
const dialog=p.getByRole('dialog');
await dialog.waitFor();
await shot('03-Avisos');
await dialog.getByRole('button',{name:/notícias/i}).first().click();
await shot('04-Noticias');
assert.equal(await p.locator('main').getAttribute('data-projection'), 'news');
const results=dialog.getByRole('region',{name:'Resultados'});
const offset=await results.evaluate(el => { el.scrollTop=120; return el.scrollTop; });
assert.ok(offset>0);
await dialog.getByRole('button',{name:/notificações/i}).first().click();
assert.equal(await results.evaluate(el=>el.scrollTop),0);
await dialog.getByRole('button',{name:/notícias/i}).first().click();
assert.equal(await results.evaluate(el=>el.scrollTop),offset);
await p.keyboard.press('Escape');
await dialog.waitFor({state:'hidden'});
assert.equal(await p.locator('.response-body').count(),1);
assert.ok(await surface.evaluate(el=>el===document.querySelector('.core-viewport canvas')));
await button('Nova conversa').click();
await p.waitForTimeout(850);
assert.ok(Math.abs((await orb.boundingBox()).width-home.width)<2);
for (const width of [1024,390]){
  await p.setViewportSize({width,height:768});
  await p.emulateMedia({reducedMotion:'reduce'});
  await send("Notícias de hoje");
  await dialog.waitFor();
  await shot('05-'+width);
  const canvasBox=await orb.locator("canvas").boundingBox();
  const viewportBox=await orb.boundingBox();
  assert.ok(Math.abs(canvasBox.width-viewportBox.width)<2, 'No double scaling after resizing');
  assert.ok(Math.abs(canvasBox.height-viewportBox.height)<2);
  assert.equal(await orb.evaluate(el=>el.getAnimations().length),0);
  assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  assert.ok(await results.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await p.keyboard.press('Escape');
  await dialog.waitFor({state:'hidden'});
}
assert.deepEqual(errors,[]);
console.log('PASS stable canvas, fixed input, contextual switch, return, compact and reduced motion');
} finally {await b.close();server.httpServer.close()}
