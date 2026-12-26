# Itens que podem ser ocultados

Em 26/12/2026, a pedido do dono, **tudo o que estava oculto voltou a aparecer**.
Para esconder de novo, troque `true` por `false` na linha indicada e atualize o servidor.

## Portal do colaborador (`/colaborador`)

| # | O que é | Chave (arquivo) | Agora |
|---|---|---|---|
| 1 | Botão "Trocar por acesso". Escondido, o servidor também recusa a troca. | `ACCESS_SWAP_ENABLED` em `server/routes-affiliate.js` | ligado |
| 2 | Banner da tela de entrada | `SHOW_BANNER` em `public/colaborador/js/app.js` | ligado |
| 3 | Botões de indicar pelo WhatsApp | `SHOW_WA_SHARE` em `public/colaborador/js/app.js` | ligado |
| 4 | Aba "Divulgação" | `SHOW_DIVULGACAO` em `public/colaborador/js/app.js` | ligado |
