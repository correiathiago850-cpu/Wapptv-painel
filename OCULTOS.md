# Itens ocultos (temporariamente)

Coisas escondidas a pedido do dono. **Nada foi apagado**: o código continua no
projeto, desligado por uma chave. Para voltar a mostrar, troque `false` por `true`
na linha indicada e atualize o servidor.

## Portal do colaborador (`/colaborador`)

| # | O que está oculto | Ocultado em | Chave (arquivo) |
|---|---|---|---|
| 1 | Botão **"Trocar por acesso"** (trocar saldo por acesso), em "Usar meu saldo". O servidor também recusa a troca enquanto estiver oculto. Os textos que citavam a troca também somem. | 19/12/2026 | `ACCESS_SWAP_ENABLED = false` — `server/routes-affiliate.js` |
| 2 | **Banner da tela inicial** (desenho do celular com as etiquetas dos streamings e o 💰) | 19/12/2026 | `SHOW_BANNER = false` — `public/colaborador/js/app.js` |
| 3 | Botões de **compartilhar pelo WhatsApp**: "Compartilhar" (card do código e aba Divulgação) e "Enviar" (mensagens prontas e textos). Os botões de copiar continuam. | 19/12/2026 | `SHOW_WA_SHARE = false` — `public/colaborador/js/app.js` |
| 4 | Aba **"Divulgação"** inteira (link/código, mensagens prontas, banners e vídeos). Sem ela, a barra de abas também some. | 19/12/2026 | `SHOW_DIVULGACAO = false` — `public/colaborador/js/app.js` |

Observação: ao reativar a aba Divulgação (4), os botões de WhatsApp dentro dela só
voltam se o item 3 também for reativado.
