# Análise da integração com a API

Base desta análise: os textos da documentação enviados pelo fornecedor (autenticação,
endpoints, campos e parâmetros) e o catálogo de planos/pacotes copiado da documentação.
Os nomes dos campos abaixo foram **confirmados pela documentação**. O que a documentação
marca como contraditório ou não detalha continua como "a confirmar" e é verificado pelo
script `npm run testar-api`.

Confirmado pela documentação e já aplicado no código:
- `GET /lines`: parâmetros `page`, `quantityPerPage`, `generalSearch`, `status`, `is_trial`,
  `trash`, `expired`, `closeToExpire`, `closeToExpire48h`, `plan`, `addons`, `orderBy`;
  resposta paginada com `items`, `total`, `actualPage`, `pagesQuantity`.
- `POST /lines/v2`: `isTrial`, `whatsapp`, `country`, `days`/`months`, `planId`,
  `package_p2p`, `package_iptv`, `access_iptv`, `access_nexus`. Resposta com
  `id, username, password, owner, expDate, status, isTrial, country, createdAt, updatedAt`.
- `PATCH /lines/manage-plan/{id}`: `planId, access, access_nexus, serviceId, package_p2p,
  package_iptv, krator_package, addons` (array de números).
- `PATCH /lines/v2/active/{id}`: obrigatórios `planId, country, package_iptv, package_p2p,
  access_iptv, access_nexus`; tabela de créditos (0,5=15d · 1=1mês · 2=2m · 3=3m · 5=180d · 10=360d).
- `POST /lines/active/app/xstream`: `nameApp, mac, namePlaylist, id_user, deviceKey`;
  resposta assíncrona `{success, status:"pending", activation_id}`, estados
  pending/processing/success/failed.

Legenda: ✅ confirmado no material · 🟡 implementado, conferir no primeiro teste real ·
🔒 depende de permissão da conta · ❓ precisa de confirmação do fornecedor · ⛔ não documentado

---

## 1. Funcionalidades confirmadas pela documentação

| Funcionalidade | Endpoint | Situação |
|---|---|---|
| Bloquear / desbloquear cliente | `PATCH /lines/{id}` com `{"status":0}` / `{"status":1}` | ✅ corpo documentado |
| Token JWT | `POST /auth/static-token` `{username,password}` → `{status, token}` | ✅ |
| Limite de requisições | 500/min por conta | ✅ o sistema usa 450/min |
| Lote de migração | máximo 50 itens | ✅ validado antes de enviar |
| Catálogo (planos, adicionais, pacotes) | enums da documentação | ✅ IDs e tipos mantidos sem alteração |
| `addons` | array simples de números | ✅ validado contra o catálogo |
| Ativação em app é assíncrona | `POST /lines/active/app/xstream` + consulta | ✅ o sistema só confirma pelo status final |

## 2. Implementadas e prontas para o primeiro teste real 🟡

Os endpoints são os do prompt; o que falta é conferir nomes de campos e formato da resposta.

| Tela | Endpoint | O que conferir |
|---|---|---|
| Lista de clientes | `GET /lines` | formato da resposta e paginação (o sistema aceita lista direta ou `data`/`lines`/`items`) e nomes dos campos (`exp_date`, `is_trial` etc.) |
| Novo cliente | `POST /lines/v2` | se os campos `isTrial, planId, package_iptv, package_p2p, access_iptv, access_nexus, country, days/months, whatsapp` são exatamente esses e onde vêm usuário e senha na resposta |
| Editar cliente | `PATCH /lines/{id}` | campos `whatsapp`, `country`, `notes` |
| Renovar | `PATCH /lines/v2/extend/{id}` | corpo `{days}` ou `{months}` |
| +48 horas | `PATCH /lines/48-add/{id}` | sem corpo |
| Converter teste | `PATCH /lines/v2/active/{id}` | mesmos campos da criação |
| Nova senha | `PATCH /lines/recreate/{id}` | corpo `{password}` |
| Excluir | `DELETE /lines/{id}` | se é exclusão definitiva ou lixeira (ver item 4) |
| Bloquear/desbloquear | `PATCH /lines/{id}` `{status:0/1}` | a doc pede confirmar o formato aceito pelo servidor |
| Teste comum / Nexus | `POST /lines/test`, `POST /lines/nexus/test` | campo `testDuration` e pacotes |
| Apps disponíveis | `GET /app-activations/apps` | campos `code`/`name` |
| Ativar app | `POST /lines/active/app/xstream` | nome do campo que identifica a linha (o sistema envia `id_user`) e campo do ID da ativação |
| Status da ativação | `GET /lines/app-activations/{id_user}` | valores de `status` (o sistema considera final: success, failed, error, done, completed) |
| Mudar plano | `PATCH /lines/manage-plan/{id}` | **rota da documentação original, não está na lista do prompt** — confirmar |

## 3. Dependem de permissão da conta 🔒

- Revendedores: `POST /users`, `PATCH /users/{id}`, `PATCH /users/credits/{id}`, `DELETE /users/{id}`.
  Campos usados: `username`, `password`, `credits`, `status` — **a confirmar**.
- Recarga de créditos (`PATCH /users/credits/{id}`).
- Migração: `POST /migrations/v2/validate`, `POST /migrations/v2`, `GET /migrations/v2/batches/{id}`,
  `/batches/latest`, `/history`. O formato de cada item é colado como JSON na tela.
- Testes Nexus e criação de linhas (usam créditos).

Quando a conta não tiver permissão, a API responde 403 e o painel mostra
"Sua conta no fornecedor não tem permissão para esta operação".

A documentação completa foi recebida e resolveu quase tudo. Confirmado por ela:
- **Autenticação**: todo endpoint (menos `/auth/static-token`) aceita a API Key, por
  `x-api-key` **ou** `Authorization: Bearer`. O JWT é opcional. Padrão do sistema:
  `x-api-key`. Resolve a antiga dúvida de "API Key × JWT".
- **Consulta de ativações**: `GET /lines/app-activations/{id_user}` (com `/lines`). O sistema
  tenta esse primeiro.
- **Bloquear/desbloquear**: `PATCH /lines/{id}` com `{status:0}` / `{status:1}`. Confirmado.
- **Teste Krator**: agora documentado e **habilitado**; exige `serviceId` e `krator_package`,
  pedidos na tela.
- **Migração**: `idempotency_key` vai no **corpo** (8–100 caracteres), `items[].package_id`
  obrigatório, limite de 50. Tudo aplicado.
- **Criar/editar revendedor**: campos obrigatórios (`is_master`, `credits`, `country` na
  criação; `username, password, country, whatsapp` na edição) aplicados.
- **Listar clientes**: paginação `items/total/actualPage/pagesQuantity` e filtros aplicados.

## 4. Ainda bom confirmar no primeiro teste real ❓

1. **Editar cliente**: a doc marca `password`, `whatsapp` e `country` como obrigatórios em
   `PATCH /lines/{id}`. O sistema envia `whatsapp` e `country` sempre (valores atuais quando
   não mudam) e só manda `password` quando o admin troca. Se a API recusar sem `password`,
   é um ajuste de uma linha — confirmar no teste.
2. **Quais endpoints dependem de permissão** e **quais estão habilitados** para a conta
   (revendedores e migração podem exigir conta master).
3. **Pacote P2P "5. Brasil + Portugal"**: a documentação lista o ID `69d5f7fdfd4fa0024094975`,
   que tem 23 caracteres (ObjectId válido tem 24). Fica marcado como indisponível para evitar
   erro; se o fornecedor confirmar o ID correto, é só atualizar o catálogo.
4. **Exclusão definitiva × lixeira**: o painel exige digitar o usuário e avisa que pode não ter
   volta. Se a conta usar lixeira (`trash`), a lista "Lixeira" passa a mostrar.

## 5. Não documentadas (não implementadas) ⛔

- **Listagem de revendedores**: a documentação traz criar, editar, recarregar e excluir
  (`/users`), mas não uma rota para listar todos. A tela mostra os criados por este painel.
- **Saldo de créditos da conta**: aparece em `POST /migrations/v2/validate`
  (`balance.current`), mas não há endpoint dedicado de saldo.
- **Cadastro do cliente pelo próprio cliente**: criar linha gasta créditos e exige permissão de
  revendedor, então o cadastro é feito pelo administrador.
- **Senha da linha em `GET /lines`**: se a API não devolver, o login da área do cliente é
  conferido no próprio servidor de acesso (`player_api.php`), usando o "Link do servidor".

---

## O que vem da API e o que é do banco próprio

| Da API (fonte da verdade) | Do banco próprio (SQLite) |
|---|---|
| Linhas: usuário, status, vencimento, plano, pacotes, conexões, WhatsApp, país | Administradores e sessões |
| Teste, ativações em apps, revendedores, lotes de migração | Nome, e-mail e observações internas do cliente |
| | Pagamentos recebidos e estornos |
| | Chamados de suporte |
| | Histórico de operações (sem senhas/tokens) |
| | Configurações (empresa, WhatsApp, FAQ, link do servidor) |
| | Cópia em cache da lista de linhas (relida a cada 5 min; senha nunca é guardada) |

## Segurança aplicada

- API Key, senha e JWT ficam só no servidor (`.env` ou tela de Configurações, gravados no banco
  do servidor e nunca devolvidos ao navegador).
- Logs e histórico passam por um filtro que remove senhas, tokens e chaves `wz_`.
- Erros 400/401/403/404/409/429/5xx viram mensagens em português.
- 429 respeita `Retry-After`. 5xx tem backoff exponencial **só em leituras**: escritas não são
  repetidas sozinhas, para não cobrar créditos duas vezes.
- Operações que gastam créditos com os mesmos dados em até 2 minutos não são enviadas de novo.
- Sessões com cookie HttpOnly + SameSite=Strict, proteção CSRF, senhas de administrador com
  scrypt, limite de tentativas de login por IP e por usuário.
