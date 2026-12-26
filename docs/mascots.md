# Mascotes J.A.R.V.I.S.

Os três novos personagens foram produzidos como arte original para o projeto, a partir da prancha de conceitos aprovada. O aplicativo utiliza as imagens dos personagens inteiros, não ícones SVG. O mascote Clássico e a sua animação anterior continuam disponíveis.

## Escolher a aparência

Clique com o botão direito no mascote (ou foque nele e pressione **Shift+F10**). Escolha **Robô 3D**, **Holograma**, **Pixel Art** ou **Clássico**. Pixel Art é o padrão da nova versão. As variantes vetoriais antigas (sentinel, orbital e vesper) migram para Pixel Art; uma seleção válida de Clássico é preservada.

A preferência fica no armazenamento local do aplicativo. Eventos de armazenamento e BroadcastChannel sincronizam janelas ativas da mesma origem; a escolha também é relida ao recuperar foco.

## Formato das imagens

Cada WebP em `src/assets/mascots/` é uma folha RGBA de 512 × 512, dividida em quatro células quadradas sem espaçamento adicional:

| | Esquerda | Direita |
|---|---|---|
| Superior | repouso | escuta/atenção |
| Inferior | pensando | feliz/falando |

Robô 3D e Holograma são redimensionados com alfa pré-multiplicado; Pixel Art é empacotado sem perda a partir de uma grade lógica de 128 × 128 por célula e utiliza escala de vizinho mais próximo (CSS pixelated). Pequenas bordas transparentes isolam as células.

O renderizador escolhe a pose por eventos reais de estado (escuta, processamento, resposta, alerta) e reações. Os movimentos CSS são diferentes para cada tipo de personagem. A preferência de redução de movimento desativa animações contínuas sem impedir a atualização da pose. Os controles continuam disponíveis por foco, hover e menu de contexto.

## Verificação

A compilação do frontend e os testes da interface em navegador local podem verificar atlas, seleção, persistência, pose e layout. O funcionamento do executável Tauri nativo no Windows exige teste separado.
