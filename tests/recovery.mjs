// Production UI, simulated Tauri transport. No network or desktop actions.
import {installMockIpc} from "./desktop-fixture.mjs";
import {chromium} from "playwright-core";
import {preview} from "vite";
import assert from "node:assert/strict";

const server=await preview({build:{outDir:process.env.DIST||"dist"},preview:{host:"127.0.0.1",port:0}});
const origin=server.resolvedUrls.local[0];
const browser=await chromium.launch({executablePath:process.env.JARVIS_TEST_CHROMIUM,
  args:["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--no-sandbox","--disable-dev-shm-usage","--single-process"]});
const p=await browser.newPage({viewport:{width:1140,height:700},reducedMotion:"reduce"});
try {
  p.setDefaultTimeout(12000);
  const errors=[];
  p.on("pageerror",e=>errors.push(String(e)));
  await p.route("**/*",r=>r.request().url().startsWith(origin)?r.continue():r.abort());
  await p.addInitScript(installMockIpc);
  await p.goto(origin+"?app=1");
  const input=p.getByRole("textbox",{name:"Mensagem",exact:true});
  const btn=name=>p.getByRole("button",{name,exact:true});
  const nav=async name=>{await btn("Abrir navegação").click();await btn(name).click()};
  await input.waitFor();
  await btn("Dispensar aviso").click();
  await p.evaluate(()=>{
    const ipc=window.__TAURI_INTERNALS__,invoke=ipc.invoke.bind(ipc);
    const messages=[];
    window.turns=[];
    window.launches=[];
    let rejectDecision=true, rejectCancel=true;
    ipc.invoke=async(cmd,args)=>{
      if(cmd==="send_message"){
        window.turns.push(args);
        messages.push({id:crypto.randomUUID(),role:"user",text:args.text,tool_events:[]});
        const snapshot={id:args.conversationId,messages:[...messages]};
        if(window.turns.length===2) return new Promise(resolve=>window.ack=()=>resolve(snapshot));
        return snapshot;
      }
      if(cmd==="start_agent_task"){window.launches.push(args);return "agent:"+window.launches.length}
      if(cmd==="cancel_agent_task" && rejectCancel){rejectCancel=false;throw Error("Falha ao pedir a parada")}
      if(cmd==="resolve_tool_approval" && rejectDecision){rejectDecision=false;throw Error("A conexão caiu")}
      if(cmd==="add_memory") throw Error("Memória indisponível");
      return invoke(cmd,args);
    };
  });
  const chat=(payload,i=-1)=>p.evaluate(([data,index])=>{
    const {turnId,conversationId}=window.turns.at(index);
    window.__QA_CONTEXT__.emit("jarvis:chat-event",{turnId,conversationId,...data});
  },[payload,i]);
  const emit=(event,payload)=>p.evaluate(([e,d])=>window.__QA_CONTEXT__.emit("jarvis:"+e,d),[event,payload]);
  const pause=async ms=>{if(process.env.JARVIS_DEMO) await p.waitForTimeout(ms)};
  const request="Monte uma pauta de 20 minutos para a reunião de lançamento.";
  await input.fill(request);
  await pause(1200);
  await input.press("Enter");
  await btn("Interromper").waitFor();
  await pause(700);
  await chat({type:"delta",text:"Vamos começar pelas decisões pendentes"});
  await pause(1200);
  await chat({type:"error",error:"Conexão interrompida pelo provedor."});
  await btn("Editar pedido").waitFor();
  await pause(1900);
  await input.fill("texto mais recente");
  assert.ok(await btn("Editar pedido").isDisabled());
  await input.fill("");
  await btn("Editar pedido").press("Enter");
  assert.equal(await input.inputValue(),request);
  assert.equal(await p.evaluate(()=>window.turns.length),1);
  await input.fill(request+" Reserve 5 minutos para dúvidas.");
  await pause(1500);
  await input.press("Enter");
  await p.waitForFunction(()=>window.turns.length===2);
  await chat({type:"cancelled"},0);
  await btn("Interromper").waitFor();
  const intro="## Reunião de lançamento\n\n";
  const body="1. **5 min** · O que falta para lançar?\n2. **10 min** · Decisões, responsáveis e prazos\n3. **5 min** · Dúvidas da equipe";
  await chat({type:"delta",text:intro});
  await pause(650);
  await chat({type:"delta",text:body});
  await pause(650);
  await chat({type:"done",message:{role:"assistant",id:"plan",text:intro+body,tool_events:[]}});
  await p.evaluate(()=>window.ack());
  await btn("Enviar").waitFor();
  await p.getByRole("heading",{name:"Reunião de lançamento"}).waitFor();
  await pause(2300);
  console.log("PASS retry, stale cancellation, fast completion before ACK");
  await nav("Agentes");
  const task=p.getByLabel("Missão do agente",{exact:true});
  const mission="Confira se a pauta inclui responsáveis e prazos.";
  await task.fill(mission);
  await pause(1100);
  await btn("Lançar missão").click();
  await btn("Parar").waitFor();
  await pause(850);
  await emit("tool-approval-request",{approvalId:"review",title:"Ler a pauta da reunião",toolName:"read_file",argsSummary:"pauta.txt",description:"A missão pediu acesso a este arquivo. Permitir a leitura?"});
  const dialog=p.getByRole("alertdialog");
  await dialog.waitFor();
  assert.ok(await dialog.evaluate(el=>el.contains(document.activeElement)));
  await pause(1800);
  await btn("Recusar").click();
  await dialog.getByRole("alert").waitFor();
  await pause(1100);
  await p.keyboard.press("Escape");
  await dialog.waitFor({state:"hidden"});
  assert.deepEqual(await p.evaluate(()=>window.__QA_CONTEXT__.sent.filter(c=>c.command==="resolve_tool_approval").map(c=>c.approved)),[false]);
  await btn("Parar").click();
  await p.getByText(/Falha ao pedir a parada/).waitFor();
  await pause(1000);
  await btn("Parar").click();
  await btn("Parando…").waitFor();
  await pause(550);
  await emit("chat-event",{type:"cancelled",conversationId:"agent:1"});
  await emit("chat-event",{type:"delta",conversationId:"agent:1",text:"EVENTO TARDIO"});
  await btn("Editar missão").waitFor();
  assert.equal(await p.getByText("EVENTO TARDIO").count(),0);
  await pause(1350);
  await btn("Editar missão").click();
  assert.equal(await task.inputValue(),mission);
  assert.ok(await task.evaluate(el=>el===document.activeElement));
  assert.equal(await p.evaluate(()=>window.launches.length),1);
  await pause(1100);
  await task.fill("Revise só este trecho, sem abrir arquivos: decisões, responsáveis e prazos.");
  await pause(1250);
  await btn("Lançar missão").click();
  await p.waitForFunction(()=>window.launches.length===2);
  await p.locator(".ag-rail-item[aria-current=true]").filter({hasText:"Revise só este trecho"}).waitFor();
  await pause(600);
  await emit("chat-event",{type:"done",conversationId:"agent:2",message:{text:"Inclua o nome de quem vai registrar as decisões e a data de revisão de cada prazo.",tool_events:[]}});
  await p.getByText(/Inclua o nome de quem/).first().waitFor();
  await pause(2100);
  console.log("PASS decision retained on IPC failure, denial, mission stop and manual recovery");
  await nav("Histórico da conversa");
  await p.getByRole("tab",{name:/Memória/}).click();
  const memory=p.getByLabel("Nova memória");
  await memory.fill("🙂".repeat(401));
  assert.ok(await btn("Salvar").isDisabled());
  const note="Sempre reserve cinco minutos para dúvidas.";
  await memory.fill(note);
  await btn("Salvar").click();
  await p.getByText(/Memória indisponível/).waitFor();
  assert.equal(await memory.inputValue(),note);
  assert.deepEqual(errors,[]);
  console.log("PASS Unicode limit and failed memory save");
} catch (error) {
  console.log((await p.locator("body").innerText()).slice(-700));
  throw error;
} finally {await browser.close();server.httpServer.close()}
