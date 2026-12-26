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
  const p = await browser.newPage({viewport:{width:1280,height:800},reducedMotion:"reduce"});
  p.setDefaultTimeout(12000);
  const errors = [];
  p.on("pageerror", e => errors.push(String(e)));
  await p.route("**/*", r=>r.request().url().startsWith(origin)?r.continue():r.abort());
  await p.addInitScript(installMockIpc);
  await p.goto(origin+"?app=1");
  const btn = name => p.getByRole("button",{name,exact:true});
  const input = p.getByRole("textbox",{name:"Mensagem",exact:true});
  await input.waitFor();
  await btn("Dispensar aviso").click();
  await p.evaluate(()=>{
    const ipc=window.__TAURI_INTERNALS__, invoke=ipc.invoke.bind(ipc);
    ipc.invoke=async (cmd,args)=>{
      if(cmd==="toggle_fullscreen") window.toggles=(window.toggles||0)+1;
      if(cmd!=="send_message") return invoke(cmd,args);
      if(args.text.startsWith("Falha local")) throw new Error("Serviço indisponível no teste");
      window.turnId=args.conversationId;
      return {id:args.conversationId,messages:[{id:crypto.randomUUID(),text:args.text,role:"user",tool_events:[]}]};
    };
  });
  const shot=async name=>{
    await p.waitForTimeout(300);
    if(process.env.JARVIS_SCREENSHOTS) await p.screenshot({path:process.env.JARVIS_SCREENSHOTS+"/"+name+"-IPC.png"});
    console.log("OK",name);
  };
  const send=async text=>{await input.fill(text);await input.press("Enter");await btn("Interromper").waitFor()};
  const emit=data=>p.evaluate(ev=>window.__QA_CONTEXT__.emit("jarvis:chat-event",{conversationId:window.turnId,...ev}),data);
  const done=(text,tool_events=[])=>emit({type:"done",message:{id:crypto.randomUUID(),role:"assistant",text,tool_events}});
  await input.fill("Manter este rascunho");
  await input.press("Alt+Enter");
  assert.equal(await input.inputValue(),"Manter este rascunho");
  assert.equal(await p.evaluate(()=>window.toggles),1);
  assert.equal(await p.evaluate(()=>!!window.turnId),false);
  await input.fill("");
  await input.focus();
  await p.keyboard.press("Control+k");
  const search=p.getByLabel("Buscar comando rápido");
  await search.waitFor();
  await search.press("Alt+Enter");
  assert.equal(await p.evaluate(()=>window.toggles),2);
  assert.equal(await p.evaluate(()=>!!window.turnId),false);
  assert.ok(await search.isVisible());
  console.log("PASS Alt+Enter toggles only fullscreen in editor and palette");
  await search.press("ArrowUp");
  await shot("01-comandos");
  const option=p.locator(".cmd-palette-item.active");
  assert.ok(await option.evaluate(el=>{
    const a=el.getBoundingClientRect(), b=el.parentElement.getBoundingClientRect();
    return a.top>=b.top && a.bottom<=b.bottom;
  }));
  assert.equal(await option.getAttribute("id"),await search.getAttribute("aria-activedescendant"));
  await search.fill("audio");
  assert.match(await option.innerText(),/áudio/i);
  await search.press("Escape");
  await p.waitForFunction(()=>document.activeElement?.getAttribute("aria-label")==="Mensagem");
  await send("Confira os dados do percurso e prepare o resumo.");
  const actions=[
    {id:"a",name:"read_file",title:"Ler percurso.txt",summary:"Dois trechos encontrados.",status:"done"},
    {id:"b",name:"web_search",title:"Consultar a previsão",summary:"Fonte indisponível.",status:"error"},
    {id:"c",name:"calculator",title:"Somar distâncias",summary:"12 + 8 = 20 km",status:"ok"},
  ];
  for (const action of actions) {
    await emit({...action,type:"tool_start",summary:""});
    if (action.id!=="c") await emit({...action,type:"tool_end"});
  }
  await p.getByText("Em execução",{exact:true}).waitFor();
  await p.getByText("Fonte indisponível.",{exact:true}).waitFor();
  await shot("02-execucao");
  await emit({...actions[2],type:"tool_end"});
  await done("O percurso soma **20 km**. Não consegui consultar a previsão.",actions);
  await p.locator(".response-hud .turn-activity").waitFor();
  assert.equal(await p.locator(".turn-activity[open]").count(),0);
  await p.locator(".turn-activity summary").press("Enter");
  await p.getByText("12 + 8 = 20 km",{exact:true}).waitFor();
  await shot("03-resultado");
  await send("Verifique o arquivo");
  assert.equal(await p.locator(".turn-activity").count(),0);
  await emit({...actions[0],type:"tool_end",status:"denied",summary:"Sem permissão."});
  await p.getByText("Negada",{exact:true}).waitFor();
  await btn("Interromper").click();
  await p.locator(".turn-activity").waitFor({state:"detached"});
  await p.locator('#nucleus[data-signal="idle"] .notice-pill.stopped[role="status"]').waitFor();
  await btn("Editar pedido").click();
  assert.equal(await input.inputValue(),"Verifique o arquivo");
  await send("Compare as distâncias e mostre o comando completo.");
  const line='const roteiro = planejarTravessia({ origem: "Mirante", destino: "Vale", distancia: 20, paradas: ["Rio", "Abrigo"] });';
  const answer=["## Travessia em dois dias","| Trecho | km | Tempo |","| --- | ---: | ---: |","| Mirante → Rio | 12 | 4 h 30 |","| Rio → Vale | 8 | 3 h |","","### Gerar roteiro","```ts",line,"```"].join("\n");
  await done(answer);
  const pre=p.locator(".read-code pre");
  assert.ok(await pre.evaluate(el=>el.scrollWidth>el.clientWidth));
  await btn("Quebrar linhas do código").press("Enter");
  assert.ok(await pre.evaluate(el=>el.scrollWidth===el.clientWidth));
  assert.equal(await pre.textContent(),line);
  assert.equal(await pre.locator('[data-token="keyword"]').first().textContent(),"const");
  await shot("04-leitura");
  await p.evaluate(()=>Object.defineProperty(navigator,"clipboard",{configurable:true,value:{
    writeText:async text=>{window.lastCopy=text}
  }}));
  await btn("Copiar tabela").click();
  assert.equal(await p.evaluate(()=>window.lastCopy),"Trecho\tkm\tTempo\nMirante → Rio\t12\t4 h 30\nRio → Vale\t8\t3 h");
  await btn("Copiar código").click();
  assert.equal(await p.evaluate(()=>window.lastCopy),line);
  const file={name:"percurso.txt",mimeType:"text/plain",buffer:Buffer.from(Array.from({length:40},(_,i)=>"Ponto "+(i+1)+" · parada de reconhecimento").join("\n"))};
  await p.locator("input[type=file]").first().setInputFiles(file);
  await p.locator(".attachment-tray").waitFor();
  await send("Qual o melhor ponto para uma pausa?");
  await done("Eu faria uma pausa no **ponto 20**, na metade da sequência.");
  await shot("05-arquivo");
  const fileSummary=p.locator(".thread-user details summary");
  assert.match(await fileSummary.innerText(),/40 linhas/);
  await fileSummary.press("Enter");
  const fileContent=p.getByLabel("Conteúdo enviado");
  assert.equal(await fileContent.textContent(),"--- Anexo: percurso.txt ---\n"+file.buffer.toString());
  await fileSummary.press("Enter");
  assert.equal(await fileContent.isVisible(),false);
  await p.locator("input[type=file]").first().setInputFiles({...file,buffer:Buffer.from("x".repeat(24001))});
  await p.getByText("Texto parcial",{exact:true}).waitFor();
  await btn("Remover percurso.txt").click();
  await input.fill("Falha local ao enviar meu rascunho de viagem.");
  await input.press("Enter");
  await p.getByText("Serviço indisponível no teste").waitFor();
  await shot("06-rascunho");
  const recover=btn("Recuperar rascunho");
  await input.fill("Preservar este texto");
  assert.ok(await recover.isDisabled());
  await input.fill("");
  await recover.press("Enter");
  assert.equal(await input.inputValue(),"Falha local ao enviar meu rascunho de viagem.");
  await p.locator("input[type=file]").first().setInputFiles(file);
  await p.locator(".attachment-tray").waitFor();
  await input.press("Enter");
  await recover.click();
  await btn("Remover percurso.txt").waitFor();
  assert.equal(await input.inputValue(),"Falha local ao enviar meu rascunho de viagem.");
  await btn("Remover percurso.txt").click();
  assert.ok(await input.isEditable());
  console.log("PASS rejected draft and attachment recovered without overwriting newer input");
  assert.deepEqual(errors,[]);
} finally {
  await browser.close();
  server.httpServer.close();
}
