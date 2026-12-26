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
const p=await b.newPage({viewport:{width:1440,height:900},deviceScaleFactor:1,reducedMotion:'reduce'});
const button=(name)=>p.getByRole('button',{name,exact:true});
const navigate=async(name)=>{
  await button('Abrir navegação').click();
  await button(name).click();
};
const errors=[]; p.on('pageerror',e=>{errors.push(String(e));console.log('ERROR',String(e))});
async function ready(){await p.goto(server.resolvedUrls.local[0]+'?app=1');await p.locator('.composer textarea').waitFor({timeout:30000});await p.evaluate(()=>document.fonts.ready);}
await ready();
await p.getByRole('textbox',{name:'Mensagem'}).fill('fechar navegador');
await p.getByRole('textbox',{name:'Mensagem'}).press('Enter');
await p.locator('.console-thread .response-hud').first().waitFor();
await button('Abrir navegação').click();
assert.equal(await button('Navegador').count(),0);
await button('Fechar navegação').click();
await button('Nova conversa').click();
await p.waitForTimeout(800);
const state=await p.evaluate(()=>({canvas:document.querySelectorAll('.core-viewport canvas').length,fallback:!!document.querySelector('.stage-fallback'),innerWidth,innerHeight}));
console.log('STAGE',state);
await p.screenshot({path:path.join(output,'JARVIS-01-conversa.png')});
await button('Notícias de hoje').click();
const context = p.getByRole('dialog', {name:/notícias/i});
await context.getByText('Simulação',{exact:true}).waitFor();
await context.getByRole('button',{name:'Fechar painel'}).click();
await context.waitFor({state:'hidden'});
assert.equal(await p.getByRole('textbox',{name:'Mensagem'}).inputValue(),'');
await p.getByRole('textbox',{name:'Mensagem'}).fill('Oi, Jarvis');
await button('Enviar').click();
await p.locator('.console-thread .thread-user').first().waitFor();
await p.locator('.console-thread .response-hud').first().waitFor();
await p.waitForTimeout(850);
await p.getByRole('textbox',{name:'Mensagem'}).fill('Que horas são?');
await p.getByRole('textbox',{name:'Mensagem'}).press('Enter');
await p.waitForTimeout(900);
assert.equal(await p.locator('.console-thread .thread-user').count(),2);
assert.equal(await p.locator('.console-thread .response-hud').count(),2);
await p.screenshot({path:path.join(output,'JARVIS-02-historico.png')});
await navigate('Agentes');
await p.getByRole('heading',{name:'Central de agentes'}).waitFor();
assert.equal(await p.locator('.ag-empty-inner').count(),1);
await p.screenshot({path:path.join(output,'JARVIS-03-agentes.png')});
await p.getByRole('radio',{name:'Código',exact:true}).click();
await p.getByRole('button',{name:'Exemplo',exact:true}).click();
assert.ok((await p.getByRole('textbox',{name:'Missão do agente'}).inputValue()).includes('PowerShell'));
await p.getByRole('button',{name:'Simular missão'}).click();
await p.getByText('1 concluída',{exact:true}).waitFor({timeout:10000});
await p.screenshot({path:path.join(output,'JARVIS-04-agentes-missao-simulada.png')});
await navigate('Ajustes');
await p.getByRole('tab',{name:'IA',exact:true}).waitFor();
await p.screenshot({path:path.join(output,'JARVIS-05-ajustes.png')});
await p.getByRole('button',{name:'Fechar ajustes'}).click();
await p.getByRole('button',{name:'Nova conversa',exact:true}).click();
await p.locator('.console-welcome').waitFor();
await p.setViewportSize({width:1024,height:768});
await p.waitForTimeout(400);
const small=await p.evaluate(()=>{const comp=document.querySelector('.composer').getBoundingClientRect();return {comp:comp.toJSON(),scroll:document.documentElement.scrollWidth,viewport:innerWidth,height:innerHeight}});
assert.ok(small.comp.x>=0 && small.comp.right<=small.viewport+.5 && small.comp.bottom<=small.height && small.scroll<=small.viewport);
assert.equal(await p.locator('.cockpit-rail').count(), 0, 'No permanently visible navigation panel');
await button('Detalhes do núcleo').click();
const mascot = await p.locator('.core-mascot-dock .mascot-avatar-btn').boundingBox();
const config = await p.locator('.core-configure').boundingBox();
const overlap = (a,b) => a.x < b.x+b.width && a.x+a.width>b.x && a.y<b.y+b.height && a.y+a.height>b.y;
assert.ok(config && (!mascot || !overlap(mascot,config)), 'Mascot, if shown, must not cover provider actions');
await p.keyboard.press('Escape');
await p.locator('.composer textarea').blur();
await p.screenshot({path:path.join(output,'JARVIS-06-1024x768.png')});
await p.keyboard.press('Control+k');
await p.getByRole('dialog').waitFor();
await p.keyboard.press('Escape');
await p.getByRole('button',{name:'Modo imersivo'}).click();
await p.locator('main.immersive .observatory').waitFor();
await p.getByRole('button',{name:'Sair do modo imersivo'}).click();
await p.locator('.console-welcome').waitFor();
assert.equal(errors.length,0,'Page errors: '+errors.join('; '));
console.log('PASS: 2-turn thread, quick context action, compact navigation, simulated agent, settings, 1024x768 layout, Ctrl+K, immersive; errors',errors.length);
} finally {
  await b.close();
  await new Promise((resolve,reject)=>server.httpServer.close(err=>err?reject(err):resolve()));
}
