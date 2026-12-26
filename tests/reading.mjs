import {installMockIpc} from "./desktop-fixture.mjs";
import {chromium} from "playwright-core";
import {preview} from "vite";
import assert from "node:assert/strict";

const baseline = process.env.BASELINE === "1";
const out = process.env.JARVIS_SCREENSHOTS || "output";
const server=await preview({build:{outDir:process.env.DIST||"dist"},preview:{host:"127.0.0.1",port:0}});
const origin=server.resolvedUrls.local[0];
const browser=await chromium.launch({executablePath:process.env.JARVIS_TEST_CHROMIUM,args:["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--no-sandbox","--disable-dev-shm-usage","--single-process"]});
try {
const p=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:"reduce"});
p.setDefaultTimeout(15000);
const errors=[];
p.on("pageerror",err=>errors.push(String(err)));
await p.route("**/*",r=>r.request().url().startsWith(origin)?r.continue():r.abort());
await p.addInitScript(installMockIpc);
await p.goto(origin+"?app=1");
const input=p.getByRole("textbox",{name:"Mensagem",exact:true});
const btn=name=>p.getByRole("button",{name,exact:true});
const nav=async name=>{await btn("Abrir navegação").click();await btn(name).click()};
const contrast = async (selector,background,pseudo=null) => {
  if (baseline) return;
  const color = await p.locator(selector).first().evaluate((el,ps)=>getComputedStyle(el,ps).color,pseudo);
  const lum = rgb=>rgb.map(n=>n/255).map(c=>c<=0.04045?c/12.92:((c+.055)/1.055)**2.4)
    .reduce((v,c,i)=>v+c*[.2126,.7152,.0722][i],0);
  const ratio=(lum(color.match(/\d+/g).slice(0,3).map(Number))+.05)/(lum(background)+.05);
  console.log("contrast",selector,pseudo||"",color,"vs",background,ratio.toFixed(2));
  assert.ok(ratio>=4.5);
};
const shot=async name=>{
  await p.waitForTimeout(350);
  await p.screenshot({path:out+"/"+name+"-IPC.png",animations:"disabled"});
  console.log("capture",name);
};
await input.waitFor();
await p.locator(".core-viewport canvas").waitFor();
await p.evaluate(()=>{
  const ipc=window.__TAURI_INTERNALS__;
  const invoke=ipc.invoke.bind(ipc);
  const titles=["Travessia na Serra","Guia de fotografia noturna","Roteiro de fim de semana","Equipamentos de campo"];
  const messages=[];
  window.reviewMessages=messages;
  ipc.invoke=async(command,args)=>{
    if(command==="list_conversations")return titles.map((title,i)=>({id:i?"preview"+i:window.reviewId,title,updated_at:"2026-01-15T12:20:00Z",preview:"",message_count:i?0:messages.length}));
    const result=await invoke(command,args);
    if(command==="send_message"){
      window.reviewId=args.conversationId;
      messages.push({id:crypto.randomUUID(),timestamp:new Date().toISOString(),role:"user",text:args.text,tool_events:[]});
      return {...result,messages:[...messages]};
    }
    return result;
  };
});
await btn("Dispensar aviso").click();
const question="Como organizar uma travessia de dois dias na serra?";
const first=["## Uma noite entre os picos","Comece pela **crista oeste** e durma junto ao rio. O segundo dia fica mais curto e você ganha tempo para a volta.","","| Etapa | Distância | Caminhada |","| :--- | ---: | ---: |","| Mirante → Rio | 12 km | 4 h 30 |","| Rio → Vale | 8 km | 3 h |","","### Antes de sair","1. Confira o acesso e o horário de retorno.","2. Separe água e uma camada impermeável."].join("\n");
const code=["","### Ritmo de caminhada","Use a distância em quilômetros e o tempo em horas.","```ts","const percurso = [12, 8];","const total = percurso.reduce((soma, km) => soma + km, 0);","console.log(total);"].join("\n");
const last="\n```\n\n### Na mochila\n- Lanterna de cabeça\n- Mapa offline\n- Kit de primeiros socorros\n\n> Se a visibilidade cair, volte pelo caminho conhecido.";
const send=async t=>{await input.fill(t);await input.press("Enter");await btn("Interromper").waitFor()};
const emit=async data=>p.evaluate(ev=>window.__QA_CONTEXT__.emit("jarvis:chat-event",{conversationId:window.reviewId,...ev}),data);
const delta=text=>emit({type:"delta",text});
const finish=async text=>{
  const message={id:crypto.randomUUID(),timestamp:new Date().toISOString(),role:"assistant",text,mode:"responding",tool_events:[]};
  await p.evaluate(m=>window.reviewMessages.push(m),message);
  await emit({type:"done",message});
  await btn("Enviar").waitFor();
};
await send(question);
await delta(first);
await p.locator(".response-body").waitFor();
await shot("01-leitura");
await contrast(".response-body p",[21,49,62]);
await contrast(".read-table th",[11,32,43]);
await contrast(".response-actions .read-action",[0,0,0]);
await delta(code);
await shot("02-stream");
if(!baseline) {
  assert.equal(await p.locator(".read-code pre").textContent(),code.split("```ts\n")[1]);
  assert.equal(await p.locator(".read-code").getByText(/recebendo/).count(),1);
}
await delta(last);
await finish(first+code+last);
await shot("03-codigo");
await input.fill("Recalcule o percurso com uma pausa para almoço.\nInclua uma rota alternativa em caso de chuva.");
await p.locator('input[type=file]').first().setInputFiles({name:"roteiro.txt",mimeType:"text/plain",buffer:Buffer.from("Mirante, Rio, Vale")});
await p.locator(".attachment-tray").waitFor();
await shot("04-comando");
await contrast(".draft-guide",[9,21,30]);
await nav("Histórico da conversa");
await p.getByRole("log").waitFor();
await shot("05-historico");
await contrast(".history-filter input",[6,17,27],"::placeholder");
await contrast(".conv-row.active small",[21,56,71]);
await btn("Fechar histórico").click();
await nav("Agentes");
await p.locator(".ag-empty-inner").waitFor();
await shot("06-agentes");
await contrast(".ag-empty-inner p",[17,50,69]);
await nav("Ajustes");
await p.getByRole("tab",{name:"IA",exact:true}).waitFor();
await shot("07-ajustes");
await contrast('.drawer input[type=url]',[7,17,27],"::placeholder");
await btn("Fechar ajustes").click();
await nav("Conversa");
await input.waitFor();
if (!baseline) {
  await btn("Remover roteiro.txt").click();
  await input.fill("");
  const view = p.locator(".conversation-scroll");
  const select = p.getByRole("combobox",{name:"Ir para seção da última resposta"});
  await select.focus();
  await select.press("Home");
  await p.waitForFunction(() => document.activeElement?.textContent === "Uma noite entre os picos");
  await btn("Ir ao fim").press("Enter");
  assert.equal(await input.evaluate(el=>document.activeElement===el),true);
  assert.equal(await p.locator(".response-body table tbody tr").count(),2);
  assert.equal(await p.locator(".response-body ol li").count(),2);
  assert.equal(await p.locator(".response-body ul li").count(),3);
  assert.equal(await p.locator(".response-body blockquote").count(),1);
  await p.evaluate(()=>Object.defineProperty(navigator,"clipboard",{configurable:true,value:{
    writeText:async text=>{window.copied=text}
  }}));
  await btn("Copiar código").press("Enter");
  assert.equal(await p.evaluate(()=>window.copied),code.split("```ts\n")[1]);
  await btn("Copiar resposta").click();
  assert.equal(await p.evaluate(()=>window.copied),first+code+last);
  await p.evaluate(()=>{navigator.clipboard.writeText=async()=>{throw Error("fixture")}});
  await btn("Copiar resposta").click();
  await p.getByText("Falha ao copiar",{exact:true}).waitFor();
  console.log("PASS structure, keyboard navigation, copy exact code/answer and denied clipboard");

  await p.setViewportSize({width:800,height:660});
  await send("Mostre um trecho longo");
  await delta("## Amostra\n"+("Leia com atenção.\n".repeat(32)));
  await p.locator(".response-body").last().getByText("Amostra",{exact:true}).waitFor();
  await view.evaluate(el=>{el.scrollTop=110});
  await btn("Ir ao fim").waitFor();
  const position=await view.evaluate(el=>el.scrollTop);
  await delta("Trecho final\n<img src=x onerror=alert(1)> [inválido](javascript:alert) [privado](http://localhost/path)\n```js\n"+"x".repeat(500));
  await p.waitForTimeout(260);
  assert.ok(Math.abs(position-await view.evaluate(el=>el.scrollTop))<2,"reader moved while unpinned");
  await btn("Ir ao fim").click();
  await btn("Interromper").click();
  await p.getByText(/Resposta interrompida/).waitFor();
  await delta("ignorar evento atrasado");
  assert.equal(await p.getByText("ignorar evento atrasado").count(),0);
  assert.equal(await p.locator(".response-body img,.response-body a").count(),0);
  assert.equal(await view.evaluate(el=>el.scrollWidth-el.clientWidth),0);
  assert.ok(await p.locator("pre").last().evaluate(el=>el.scrollWidth>el.clientWidth));
  await shot("08-cancelado");
  await send("Tente outro percurso");
  await delta("## Percurso alternativo\nTrecho recebido antes da falha.");
  await emit({type:"error",error:"Conexão interrompida no teste."});
  await p.getByText(/Resposta incompleta/).waitFor();
  assert.equal(await p.getByText(/Resposta interrompida/).count(),0);
  await shot("09-falha");
  await input.fill("Primeira linha");
  await input.press("Shift+Enter");
  await input.pressSequentially("Segunda");
  assert.equal(await input.inputValue(),"Primeira linha\nSegunda");
  await input.fill("a".repeat(4000));
  await p.getByText("4000 / 4000").waitFor();
  await input.fill("");
  await nav("Histórico da conversa");
  await p.getByRole("searchbox").fill("sem resultado");
  await p.getByText("0 de 4").waitFor();
  await p.getByText("Nenhuma conversa recente corresponde à busca.").waitFor();
  await p.getByRole("searchbox").fill("serra");
  await p.getByText("1 de 4").waitFor();
  await p.getByRole("log").locator("table").waitFor();
  await p.keyboard.press("Escape");
  await p.getByRole("log").waitFor({state:"hidden"});
  console.log("PASS 800×660, literal HTML, unsafe URLs, scroll pinning, interruption, error, draft limit, history filter, Escape");
}
assert.deepEqual(errors,[]);
console.log("PASS fixture conversation, file, history and navigation");
} finally {await browser.close();server.httpServer.close()}
