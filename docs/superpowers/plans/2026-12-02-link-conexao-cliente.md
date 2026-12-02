# Link de conexão do cliente: plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** link assinado por instância, válido por 24 h, que abre `/connect` sem senha e mostra "conectado" ou gera QR/código; botão "Link do cliente" no Manager; senha padrão removida.

**Architecture:** funções puras de token e de decisão de acesso em `src/utils/connect-link.ts` (testadas com `node:test` via `tsx`), usadas pelo `connect.router.ts`. A página `public/connect.html` passa a ler `t` da URL. O botão entra no Manager compilado pela camada MKT51 (substituição de texto no bundle + `branding/mkt51/mkt51.js`).

**Tech Stack:** Node 24, TypeScript (tsc + tsup), Express, `crypto` (HMAC-SHA256), `node:test`, HTML/JS puro na página, bundle React minificado do Manager.

**Spec:** `docs/superpowers/specs/2026-12-02-link-conexao-cliente-design.md`

## Global Constraints

- Validade do link: **24 horas** (`24 * 60 * 60 * 1000` ms).
- Textos fixos, exatamente assim: botão `Link do cliente`; aviso `Link copiado, vale 24 h`; link vencido `Este link expirou. Peça um novo à MKT51.`
- Sem travessão (— ou –) em nenhum texto visível ao usuário.
- Nenhuma variável de ambiente nova obrigatória. `CONNECT_LINK_SECRET` é opcional.
- Senha padrão `Scale@2026` sai do código. Senha só vale se `CONNECT_PAGE_PASSWORD` estiver definida.
- Nunca recompilar o Manager do submódulo oficial: só a camada `scripts/apply-mkt51-branding.js` mexe em `manager/dist`.
- Nunca imprimir chave, token ou link completo em log, commit ou resposta.
- Nada de `git push` nem deploy sem confirmação explícita do usuário.

## Review Focus

1. **Chave da API pública.** O Dockerfile copia `.env.example` para `.env`, e ele traz `AUTHENTICATION_API_KEY=429683C4C977415CAAFCCE10F7D57E11`. O `env.config.ts` usa `BQYHJGJHJ` quando a variável falta. Com qualquer uma dessas chaves, o link precisa ficar desligado, porque o segredo derivado seria público. Teste fica na Task 1.
2. **Link vence com a página aberta.** A página consulta a cada 3 s. Se continuar consultando depois do 401, bloqueia o IP por 10 min, e isso pega o escritório inteiro. A página tem que parar no 401 e no 429. Conferido na Task 3.
3. **Limite de QR.** O servidor desiste depois de alguns QR (o estado volta para `close`) e a página fica mostrando um QR morto. Ela tem que mostrar "Gerar de novo". Conferido na Task 3.
4. **Nomes com espaço, acento ou espaço no fim** (existe `"Agente IA "`). O link tem que funcionar: codificar na URL, não aparar o nome e procurar a chave exata antes da aparada. Teste na Task 1, código na Task 2.
5. **Script da marca rodado duas vezes.** Não pode duplicar o botão. Se o bundle mudar e o trecho-âncora sumir, o script tem que falhar com erro, nunca seguir em silêncio. Conferido na Task 4.

---

### Task 1: Token e decisão de acesso (funções puras)

**Files:**
- Create: `src/utils/connect-link.ts`
- Test: `test/connect-link.test.ts` (a pasta `test/` já está fora do `tsc`, pelo `exclude` do tsconfig)

**Interfaces:**
- Produces:
  - `CONNECT_LINK_TTL_MS: number` = 86_400_000
  - `getConnectLinkSecret(env: NodeJS.ProcessEnv): string | null`: devolve `CONNECT_LINK_SECRET` se não vazio. Senão, se `AUTHENTICATION_API_KEY` não estiver vazia nem em `['BQYHJGJHJ', '429683C4C977415CAAFCCE10F7D57E11']`, devolve o hex de HMAC-SHA256(chave = API key, mensagem = `'mkt51-connect-link-v1'`). Senão `null`.
  - `createConnectToken(instance: string, secret: string, now?: number): { token: string; expiresAt: number }`: `exp = Math.floor((now + TTL) / 1000)`, `token = \`${exp}.${sig}\``, sig = HMAC-SHA256(secret, `${instance}.${exp}`) em base64url, cortada em 22 caracteres. `expiresAt = exp * 1000`.
  - `verifyConnectToken(instance: string, token: unknown, secret: string, now?: number): 'ok' | 'invalid' | 'expired'`: formato `/^(\d{1,12})\.([A-Za-z0-9_-]{22})$/`; confere a assinatura com `timingSafeEqual` **antes** da validade (exp alterado dá `invalid`); só então `exp * 1000 <= now` dá `expired`. Nunca lança erro.
  - `decideAccess(input: { instance: string; token?: unknown; password?: unknown }, env: NodeJS.ProcessEnv, now?: number): { ok: true } | { ok: false; error: string }`:
    - token não vazio: secret `null` ou `invalid` dá `'Link inválido. Peça um novo à MKT51.'`; `expired` dá `'Este link expirou. Peça um novo à MKT51.'`; `ok` dá ok.
    - sem token e sem `CONNECT_PAGE_PASSWORD`: `'Acesso só pelo link enviado pela MKT51.'`
    - sem token, com `CONNECT_PAGE_PASSWORD`: compara por sha256 + `timingSafeEqual` (como hoje). Errada dá `'Senha incorreta.'`
  - `connectLinkBase(serverUrl: string | undefined, requestBase: string): string`: usa `serverUrl` sem a barra do fim, a não ser que esteja vazio ou contenha `localhost`/`127.0.0.1` (o `.env.example` traz `http://localhost:8080`). Nesse caso usa `requestBase`.

- [ ] **Step 1: Escrever os testes que falham** (`node:test` + `node:assert/strict`, `const S = 'segredo-teste'`, `const NOW = 1_800_000_000_000`)
  - `aceita link válido`: `verifyConnectToken('Loja', createConnectToken('Loja', S, NOW).token, S, NOW) === 'ok'`
  - `vale 24 horas`: `expiresAt - NOW` entre `CONNECT_LINK_TTL_MS - 1000` e `CONNECT_LINK_TTL_MS`
  - `recusa assinatura alterada`: troca o último caractere, dá `'invalid'`
  - `recusa outra instância`: token de `'Loja'` verificado como `'Loja2'` dá `'invalid'`
  - `recusa exp alterado`: `${exp + 3600}.${sig}` dá `'invalid'`
  - `recusa link vencido`: verificar em `expiresAt + 1` dá `'expired'`
  - `recusa formato quebrado`: `''`, `'abc'`, `undefined`, `123` dão `'invalid'` sem lançar
  - `nome com espaço no fim`: token de `'Agente IA '` é `'ok'` para `'Agente IA '` e `'invalid'` para `'Agente IA'`; `'Clínica São José'` também dá `'ok'`
  - `segredo`: `CONNECT_LINK_SECRET` ganha da API key; key `'abc'` dá string de 64 hex diferente de `'abc'`; keys `'BQYHJGJHJ'`, `'429683C4C977415CAAFCCE10F7D57E11'`, `''` e ausente dão `null`
  - `acesso`: com env `{ AUTHENTICATION_API_KEY: 'k' }`: token válido dá ok; vencido dá a mensagem exata de vencido; sem token, senha `'Scale@2026'` dá `{ ok:false, error:'Acesso só pelo link enviado pela MKT51.' }`; env `{ CONNECT_PAGE_PASSWORD:'x' }` com senha `'x'` dá ok e com `'y'` dá `'Senha incorreta.'`; token com env `{}` dá `'Link inválido. Peça um novo à MKT51.'`
  - `base do link`: `('https://api2.x.com/', 'http://h')` dá `'https://api2.x.com'`; `('http://localhost:8080', 'https://h')` dá `'https://h'`; `(undefined, 'https://h')` dá `'https://h'`

- [ ] **Step 2: Rodar e ver falhar**
  Run: `npx tsx --test test/connect-link.test.ts`
  Expected: FAIL (módulo `../src/utils/connect-link` não existe)

- [ ] **Step 3: Implementar `src/utils/connect-link.ts`** com as assinaturas acima. Só importa de `crypto`.

- [ ] **Step 4: Rodar e ver passar**
  Run: `npx tsx --test test/connect-link.test.ts`
  Expected: todos os testes `ok`, `# fail 0`

- [ ] **Step 5: Commit**
  `git add src/utils/connect-link.ts test/connect-link.test.ts && git commit -m "feat(connect): token assinado de 24 h para o link do cliente"`

---

### Task 2: Rotas do `/connect`

**Files:**
- Modify: `src/api/routes/connect.router.ts` (arquivo inteiro, 105 linhas)

**Interfaces:**
- Consumes: `getConnectLinkSecret`, `createConnectToken`, `decideAccess`, `connectLinkBase` de `@utils/connect-link`
- Produces (HTTP, usado pelas Tasks 3 e 4):
  - `POST /connect/api/link`, header `apikey`, body `{ instance }`. Respostas: `200 { url, expiresAt }`, `401 { error:'Chave inválida.' }`, `404 { error:'Instância não encontrada.' }`, `429`, `503 { error:'Links de conexão desativados neste servidor.' }`. `url` = `${base}/connect?instance=${encodeURIComponent(nome)}&t=${token}`, com `base = connectLinkBase(process.env.SERVER_URL, \`${req.get('x-forwarded-proto') || req.protocol}://${req.get('host')}\`)`.
  - `POST /connect/api/status` e `/api/start` aceitam body `{ instance, t?, password?, number? }`; erro de acesso dá `401 { error }`.

- [ ] **Step 1: Trocar `checkPassword` por `checkAccess`.** Apagar `DEFAULT_PASSWORD`. Separar o controle de tentativas que já existe em `isBlocked(ip)` e `registerFail(ip)` (mesmos `MAX_FAILS = 8` e `BLOCK_MS = 10 min`). `checkAccess` resolve o nome, chama `decideAccess({ instance, token: req.body?.t, password: req.body?.password }, process.env)`; em falha chama `registerFail` e responde 401 com `error`; em sucesso limpa o IP e segue.
- [ ] **Step 2: `resolveInstanceName(raw: string): string`.** Tenta `waMonitor.waInstances[raw]`, depois `waInstances[raw.trim()]`. Devolve a chave encontrada, ou `raw` se nenhuma existir. `getInstance` e `checkAccess` usam essa função, assim o token é conferido contra o mesmo nome que a rota usa.
- [ ] **Step 3: Rota `POST /api/link`.** Ordem: bloqueado dá 429; `apikey` comparada por sha256 + `timingSafeEqual` com `process.env.AUTHENTICATION_API_KEY` (vazia ou errada dá `registerFail` + 401); secret `null` dá 503; instância inexistente dá 404; senão `200 { url, expiresAt }`. Sem log do token.
- [ ] **Step 4: Compilar**
  Run: `npm run build`
  Expected: termina sem erro de `tsc` e o tsup gera `dist/`
- [ ] **Step 5: Testes da Task 1 continuam passando**
  Run: `npx tsx --test test/connect-link.test.ts`
  Expected: `# fail 0`
- [ ] **Step 6: Commit**
  `git add src/api/routes/connect.router.ts && git commit -m "feat(connect): rota do link do cliente e fim da senha padrao"`

---

### Task 3: Página `connect.html` com o link

**Files:**
- Modify: `public/connect.html` (script, linhas 71-158)

**Interfaces:**
- Consumes: rotas da Task 2 (`t` vai no body de `status` e `start`; status 401 e 429 têm `error`)

- [ ] **Step 1: Ler o link.** `const token = params.get('t') || ''`. `instance = params.get('instance') || ''`, sem `trim` (o `trim` fica só no que a pessoa digita). `api()` manda `t: token` no body.
- [ ] **Step 2: Modo inicial pelo aparelho.** `/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)` dá `'code'`, senão `'qr'`. Aplicar com `setMode` depois de saber `hasNumber`. As abas continuam trocando o modo.
- [ ] **Step 3: Fluxo com token** (função `openWithToken()`, chamada no carregamento quando há `token`): esconder `#login`, chamar `status`, guardar `hasNumber`, mostrar `#connect`.
  - `open`: `render`.
  - `connecting`: `render` + `poll`.
  - `close` em modo QR, ou com número salvo: disparar `$('start').click()`.
  - `close` em modo código sem número: mostrar a caixa de número e esperar o clique.
  - Erro: mostrar `e.message` em `#msg` e não mostrar formulário de senha.
  - Sem token, o fluxo de senha fica como está.
- [ ] **Step 4: Parar de consultar no erro de acesso.** Em `poll`, erro com `status` 401 ou 429 dá `clearInterval(timer)` e mostra a mensagem.
- [ ] **Step 5: QR esgotado.** Em `render`, estado `close` com `#connect` visível: `clearInterval`, esconder resultado e passos, mostrar `#start` com o texto `Gerar de novo` e a mensagem `O código expirou. Toque em Gerar de novo.`
- [ ] **Step 6: Conferir com servidor falso.** Em vez da API real, criar no scratchpad um `stub-connect.mjs` (`node:http`) que entrega `public/connect.html` em `/connect` e responde `/connect/api/status|start` pelo nome da instância:
  - `aberta`: `{state:'open', number:'5522999999999'}`
  - `fechada`: primeiro `close`, depois do start `connecting` com QR fixo (data URL de PNG pequeno) e `pairingCode`
  - `vencida`: 401 com a mensagem de vencido
  - `esgota`: `connecting` e, na terceira consulta, `close`

  Abrir cada uma com `&t=x` no computador e com UA de celular (DevTools).
  Expected:
  - `aberta` mostra "WhatsApp conectado".
  - `fechada` gera QR sozinho no computador e mostra código no celular.
  - `vencida` mostra a mensagem e faz uma única chamada (aba Rede).
  - `esgota` mostra "Gerar de novo".
  - Sem `t`, a tela de senha aparece como antes.
- [ ] **Step 7: Commit**
  `git add public/connect.html && git commit -m "feat(connect): pagina abre direto pelo link do cliente"`

---

### Task 4: Botão "Link do cliente" no Manager

**Files:**
- Create: `branding/mkt51/mkt51.js`
- Modify: `branding/mkt51/mkt51.css` (estilo do aviso), `scripts/apply-mkt51-branding.js`, `manager/dist/index.html` e o bundle `manager/dist/assets/index-mkt51-*.js` (gerados pelo script)

**Interfaces:**
- Consumes: `POST /connect/api/link` (Task 2)
- Produces: `window.mkt51ClientLink(name: string): Promise<void>`

- [ ] **Step 1: `branding/mkt51/mkt51.js`** (script puro, sem módulo): define `window.mkt51ClientLink`.
  - Faz `POST` em `${(localStorage.getItem('apiUrl') || location.origin).replace(/\/+$/, '')}/connect/api/link` com header `apikey: localStorage.getItem('token')` e body `{ instance: name }`.
  - Sucesso: `navigator.clipboard.writeText(url)` e aviso `Link copiado, vale 24 h` por 6 s.
  - Se a cópia falhar: o aviso mostra `Copie o link:` + o link selecionável, por 20 s, fecha ao clicar.
  - Erro: o aviso mostra `data.error` (ou `Não foi possível gerar o link.`).
  - Aviso = um `div.mkt51-toast` fixo no canto inferior direito, com `role="status"`. Nada de `alert`.
- [ ] **Step 2: Estilo do aviso** em `mkt51.css`: `.mkt51-toast` com fundo `var(--card)`, borda `var(--border)`, borda esquerda 3px `var(--mkt51-green)`, texto `var(--foreground)`, `z-index: 9999`, `max-width: min(90vw, 420px)`, `word-break: break-all` para o link.
- [ ] **Step 3: Script de marca.**
  - `BRAND_FILES` ganha `'mkt51.js'`.
  - Toda substituição é pulada se o texto novo já estiver no bundle, o que deixa o script idempotente com âncora que continua dentro do resultado.
  - Nova substituição **obrigatória**: se nem a âncora nem o texto novo existirem, `throw new Error('Ancora do botao Reiniciar nao encontrada no bundle do Manager')`.
    - âncora (exata): `{label:e("instance.dashboard.button.restart",{defaultValue:"Reiniciar"}),icon:a.jsx(jB,{className:"h-4 w-4"}),onClick:()=>T(N.name)}`
    - texto novo: a âncora + `,{label:"Link do cliente",icon:a.jsxs("svg",{xmlns:"http://www.w3.org/2000/svg",viewBox:"0 0 24 24",fill:"none",stroke:"currentColor",strokeWidth:2,strokeLinecap:"round",strokeLinejoin:"round",className:"h-4 w-4",children:[a.jsx("path",{d:"M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"}),a.jsx("path",{d:"M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"})]}),onClick:()=>window.mkt51ClientLink?.(N.name)}`
  - `index.html`: remove qualquer `<script ...src="/assets/mkt51/mkt51.js...">` e injeta antes de `</head>` um `<script defer src="/assets/mkt51/mkt51.js?v=<sha256 8 do arquivo>"></script>`.
- [ ] **Step 4: Rodar duas vezes e conferir**
  Run: `node scripts/apply-mkt51-branding.js && node scripts/apply-mkt51-branding.js && grep -c 'label:"Link do cliente"' manager/dist/assets/index-mkt51-*.js && grep -c 'mkt51.js' manager/dist/index.html && node --check manager/dist/assets/index-mkt51-*.js && node --check branding/mkt51/mkt51.js`
  Expected: a segunda rodada diz `bundle ja estava com a marca`; contagens `1` e `1`; os dois `--check` sem erro; só um arquivo `index-mkt51-*.js` em `manager/dist/assets`.
- [ ] **Step 5: Commit**
  `git add branding scripts/apply-mkt51-branding.js manager/dist && git commit -m "feat(manager): botao Link do cliente na tela da instancia"`

---

### Task 5: Documentação, push e deploy

**Files:**
- Modify: `README.md` (item novo na lista do Manager, depois do item 12)

- [ ] **Step 1: README.** Item 13 "Link do cliente": o que faz, validade de 24 h, `CONNECT_LINK_SECRET` opcional, `CONNECT_PAGE_PASSWORD` só para quem quiser senha, e que trocar a chave da API cancela todos os links. Commit: `docs: link do cliente no README`.
- [ ] **Step 2: Conferência final local**
  Run: `npx tsx --test test/connect-link.test.ts && npm run build`
  Expected: `# fail 0` e build sem erro
- [ ] **Step 3: Pedir confirmação ao usuário** mostrando a lista de commits (`git log --oneline origin/main..HEAD`) e o aviso de que a senha antiga para de valer. **Só seguir com um sim.**
- [ ] **Step 4: Push e imagem.** `git push origin main` e esperar o workflow `publish_ghcr_mkt51.yml` ficar verde (`gh run watch`).
- [ ] **Step 5: Deploy.** No Portainer `painel2.agente51.com.br`, navegador do Matheus, serviço `evo-2_evolution_v2_lid`: Update the service com Re-pull ligado. Esperar 1/1 e as instâncias conectadas voltarem (`fetchInstances`).
- [ ] **Step 6: Verificar em produção** (Manager logado no Chrome do Matheus)
  - Clicar "Link do cliente" numa instância **conectada**: aviso `Link copiado, vale 24 h`; abrir o link numa aba anônima mostra "WhatsApp conectado".
  - O mesmo link com um caractere trocado mostra `Link inválido. Peça um novo à MKT51.`
  - `/connect?instance=<conectada>` com a senha antiga mostra `Acesso só pelo link enviado pela MKT51.`
  - Se `/api/link` responder 503, a chave de produção é a pública: parar e avisar o usuário.
  - **Não** abrir link de instância desconectada de cliente sem o usuário pedir: isso começa a conexão de verdade.
- [ ] **Step 7: Atualizar a memória** `evolution-api-fork.md` com o link do cliente e o fim da senha padrão.
