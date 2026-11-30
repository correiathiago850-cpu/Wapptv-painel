# Sistema de assinaturas — painel e área do cliente

Backend próprio + painel do administrador + área do cliente, integrados à API do fornecedor
(`https://mcapi.knewcms.com:2087`). Antes de usar, leia **ANALISE.md**: lá está o que foi
confirmado e o que precisa ser conferido no primeiro teste.

Use somente com serviços e conteúdos para os quais você tenha autorização e direito de distribuição.

## O que tem aqui

```
server/          backend (Node.js, sem dependências externas)
  index.js       servidor HTTP, telas e rotas
  supplier.js    cliente da API do fornecedor (autenticação, limites, erros)
  routes-admin.js / routes-portal.js
  lines.js       leitura e cache dos clientes (GET /lines)
  db.js          banco próprio (SQLite embutido no Node)
public/          telas
  index.html     área do cliente  →  https://seu-endereco/
  admin/         painel           →  https://seu-endereco/admin/
scripts/testar-api.js   teste real da API (só leituras)
.env.example     modelo de configuração
```

## 1. Instalar e rodar no computador

1. Instale o **Node.js 22.13 ou mais novo** (nodejs.org, versão LTS).
2. Na pasta do projeto, copie `.env.example` para `.env` e preencha:
   - `ADMIN_PASSWORD`: senha do primeiro administrador (mínimo 10 caracteres).
   - `API_KEY`: **gere uma chave nova** no painel do fornecedor (a antiga foi exposta).
   - `API_USERNAME` e `API_PASSWORD`, se for usar o modo JWT.
3. Teste a API (não altera nada e não gasta créditos):
   ```
   npm run testar-api
   ```
   O resultado diz qual `API_AUTH_MODE` usar e mostra os nomes dos campos que a API devolve,
   sem senhas. Se algum passo falhar, envie esse resultado para ajuste.
4. Inicie:
   ```
   npm start
   ```
5. Abra `http://localhost:3000/admin/`, entre com `ADMIN_USERNAME` / `ADMIN_PASSWORD`.
   Troque a senha em **Configurações** e apague `ADMIN_PASSWORD` do `.env`.
6. Em **Configurações**:
   - **Conexão com a API**: confira a URL base e clique em **Testar conexão**.
   - **Servidor de acesso (HTTP)**: cole o link do servidor
     (`http://endereco:porta/get.php?username=USUARIO&password=SENHA&type=m3u_plus&output=ts`).
     Ele é usado para mostrar o link de cada cliente e para conferir a senha no login.
7. A área do cliente fica em `http://localhost:3000/`. O cliente entra com o mesmo usuário e
   senha dos aplicativos.

Não precisa de `npm install`: o projeto não usa pacotes externos.

## 2. Roteiro do primeiro teste real (faça nesta ordem)

1. `npm run testar-api` — autenticação e leitura.
2. Painel → **Clientes**: a lista deve mostrar as linhas da sua conta.
3. Abra um cliente de teste → **Bloquear** e **Desbloquear** (corpo documentado).
4. **Contas de teste** → gerar um teste comum (pode usar créditos, conforme sua conta).
5. No teste criado: **+48h**, **Nova senha**, **Converter em cliente**.
6. **Renovar** um cliente de teste por 1 dia.
7. **Ativar em aplicativo** e acompanhar até o status final.
8. Área do cliente: entrar com a conta de teste e conferir o link do servidor.

Anote qualquer erro mostrado na tela (o texto vem da API, sem senhas). Nada deve ser
considerado concluído antes de passar por esse roteiro.

## 3. Hospedar (produção)

Precisa de um servidor com endereço próprio e **HTTPS** (também é exigência para o APK).

**Opção recomendada: VPS (Ubuntu) + Caddy**

```bash
# no servidor
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt install -y nodejs
sudo apt install -y caddy
# envie a pasta do projeto para /opt/assinaturas e crie o .env lá (TRUST_PROXY=1)
```

`/etc/caddy/Caddyfile`:
```
assinatura.seudominio.com {
    reverse_proxy 127.0.0.1:3000
}
```
Com `HOST=127.0.0.1` no `.env`, o Node só aceita conexões vindas do Caddy.

Serviço para manter no ar (`/etc/systemd/system/assinaturas.service`):
```
[Unit]
Description=Sistema de assinaturas
After=network.target
[Service]
WorkingDirectory=/opt/assinaturas
ExecStart=/usr/bin/npm start
Restart=always
User=www-data
[Install]
WantedBy=multi-user.target
```
```bash
sudo chown -R www-data /opt/assinaturas/data
sudo systemctl enable --now assinaturas caddy
```

**Backup**: copie a pasta `data/` (banco e chave de criptografia) todo dia.

## 4. Preparar o APK (Android)

A área do cliente já é um **PWA** (manifesto, ícone e service worker que nunca guarda dados
da conta). Com o sistema no ar em HTTPS:

- **Mais simples — PWABuilder**: acesse pwabuilder.com, cole o endereço da área do cliente e
  gere o pacote Android. Ele cria o APK/AAB que abre seu site como app.
- **Bubblewrap (Google)**: `npx @bubblewrap/cli init --manifest https://seu-endereco/manifest.webmanifest`.
- Troque `public/icon.svg` pelo seu logotipo antes de gerar.

O app só abre o seu site: nenhuma chave ou senha da API vai dentro do APK. Só a área do
cliente vira app; o painel continua no navegador.

## Observações

- A lista de clientes é relida da API a cada `LINES_SYNC_MINUTES` (padrão 5) e após cada
  operação. O botão **Atualizar** relê na hora.
- Pagamentos, chamados e nome/e-mail do cliente ficam no banco próprio; vencimento, plano e
  status vêm sempre da API.
