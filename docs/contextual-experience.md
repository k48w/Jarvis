# Experiência contextual do JARVIS

A interface fica em repouso com apenas o núcleo, a entrada de comando e atalhos discretos. A navegação, os detalhes do núcleo e os controles de sistema aparecem sob demanda. Quando há conversa, o espaço se reorganiza para leitura e resposta. O modo imersivo e as áreas existentes continuam acessíveis.

## Comandos

- `Jarvis, me dê as notícias de hoje` abre o briefing editorial.
- `Jarvis, me mostre as notificações` abre a central de avisos do Jarvis.
- `Notícias de hoje e notificações` abre os dois resultados em um único painel alternável.
- Os mesmos pedidos podem ser digitados ou falados; os atalhos do repouso não exigem um provedor de IA configurado.
- Feche pelo botão ou Escape para voltar à atividade anterior.

Os pedidos mistos, perguntas gerais e comandos que exigem outras ações continuam no fluxo de conversa. Os painéis usam dados estruturados, não HTML, código ou instruções vindas do modelo. O formato, a animação e o destaque são escolhidos localmente de acordo com categoria, conteúdo e prioridade. Preferências de movimento reduzido são respeitadas.

## Dados e limites

**Notícias:** consulta sob demanda, respeitando a configuração de busca web. O feed HTTPS oficial da Agência Brasil fornece manchetes e datas de publicação. O painel identifica a fonte e filtra pelo dia local da máquina. Quando a fonte está indisponível, a busca DuckDuckGo pode retornar resultados recentes com ressalva de que a data não foi confirmada. Sem dados, exibe vazio/erro, não manchetes inventadas. Os links só abrem após clique do usuário. Não são baixadas imagens nem abertos artigos automaticamente.

**Notificações:** dados do próprio Jarvis (timers ativos/concluídos da sessão, estado de agentes e últimos disparos de rotinas). Não é uma central de notificações do Windows, e não inclui mensagens de outros aplicativos. Os detalhes privados não são encaminhados ao modelo. Na prévia web, dados ilustrativos são rotulados como simulação e não substituem dados reais em caso de erro no desktop.

**Mascotes:** Pixel Art (padrão), Robô 3D e Holograma são os três personagens aprovados, com quatro poses de arte originais para repouso, escuta, pensamento e reação alegre. O visual Clássico continua disponível. As transições e movimentos respondem aos estados do Jarvis e respeitam movimento reduzido. A escolha é persistida localmente e sincronizada entre janelas quando o armazenamento local é compartilhado; os controles ficam sob demanda. O mascote pode ser ocultado.

## Verificação

- `npm run build`
- `node --test tests/context-contract.mjs`
- `cargo test --manifest-path src-tauri/Cargo.toml` (requer Rust e ambiente compatível com Tauri)
- Testes de interface Chromium: veja `tests/contextual-qa.md`.

Os testes de browser e harness Rust isolado não substituem um build e smoke test instalados no Windows (WebView2, voz, IPC e janelas nativas). O redesign não é uma auditoria completa de segurança nem resolve os riscos de permissões, atualização e armazenamento pré-existentes.
