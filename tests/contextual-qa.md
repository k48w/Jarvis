# Verificação do JARVIS contextual

## Reprodução

Na raiz do projeto, com as dependências instaladas e o Chrome disponível:

```sh
npm run build
node --test tests/context-contract.mjs
JARVIS_TEST_PRODUCTION=1 node tests/contextual.mjs
node tests/cockpit.mjs
JARVIS_TEST_PRODUCTION=1 node tests/scene.mjs
```

`JARVIS_TEST_CHROMIUM` aceita o caminho de um Chrome/Chromium alternativo.
`JARVIS_SCREENSHOTS` indica a pasta das capturas. Se a build tiver sido criada
com `vite build --outDir <pasta>`, aponte `JARVIS_DIST_DIR` para a mesma pasta
ao rodar os testes de produção. O teste contextual também aceita opcionalmente
`JARVIS_CAPTURED_NEWS_JSON`, uma resposta real já capturada e transformada,
que nunca entra no código ou no zip de dados de teste.

## O que cada verificação cobre

- **Contrato:** seis testes de intenções (incluindo negação e frase combinada),
  sanitização, estados malformados, origem da prévia, limites, duplicatas e URLs.
- **Contextual:** frontend real com WebGL, repouso sem navegação fixa, texto
  comum sem pop-up, notícias e notificações com composições e animações
  diferentes, pedido combinado em um único painel, foco, Escape, menu, modo
  imersivo, tela 1024×768 e movimento reduzido. Com os dados fictícios da
  prévia, nenhum endereço externo deve ser requisitado.
- **Mascotes:** Robô 3D, Holograma e Pixel Art (novo padrão), mais Clássico.
  Os três novos atlas são realmente decodificados, com quatro quadrantes
  distintos e não vazios. Pixel Art usa renderização pixelada sem suavização;
  menu por teclado e clique direito, troca, reação, persistência, migração
  das antigas opções rejeitadas, opção de ocultar e renderizador separado.
  Os botões não formam uma barra permanente em repouso. No renderer de
  264×272 px lógicos, o evento IPC simulado percorre repouso, escuta, reflexão,
  fala, alerta, conclusão e movimento reduzido para cada aparência; testa
  também comandos existentes do mascote e sincronização da escolha nos
  dois sentidos entre dois documentos reais no mesmo navegador, além do
  evento de armazenamento controlado. Capturas são do renderer real em Chromium,
  não da janela WebView2 instalada.
- **Caminho desktop em teste controlado:** Chromium com IPC Tauri simulado,
  usado para comprovar roteamento do frontend, carregamento, vazio, falha,
  retorno atrasado, voz simulada, validação e abertura explícita de fonte,
  e ocultação/restauração do WebView filho com restauração de foco.
- **Regressões:** duas mensagens na conversa, ação rápida, navegação compacta,
  agente simulado, histórico e memória, ajustes e persistência pós-reload,
  modos, entrada pela página inicial, navegador integrado apenas no estado
  correspondente e retorno à conversa. Agora as ações de navegação são
  testadas no menu por demanda, não como controles permanentemente visíveis.

Simulação, dados capturados e execução nativa são evidências diferentes.
Este conjunto não instala nem roda o executável Windows, não usa WebView2 real,
não acessa um microfone físico e não comprova, sozinho, que um pedido na build
empacotada atingiu um feed ao vivo. As notificações implementadas são eventos
do JARVIS, não o centro de notificações do Windows.
