# Evolution API — Fork com correções de estabilidade e segurança

Este é um fork do [Evolution API](https://github.com/EvolutionAPI/evolution-api) focado em corrigir bugs reais de estabilidade de sessão, webhooks, integração com Chatwoot e a interface de gerenciamento (Manager), encontrados e corrigidos em auditoria de código + testes contra ambiente real.

> Documentação original do projeto: [doc.evolution-api.com](https://doc.evolution-api.com)
> Fork do Manager (frontend): [evolution-manager-v2](./evolution-manager-v2)

> Fork da MKT51 ([equipemkt51](https://github.com/equipemkt51)) sobre o [arTiwnl/revolution-api](https://github.com/arTiwnl/revolution-api) (antigo `arTiwnl/evolution-api-fix`), com Baileys 7.2.2, imagem própria, identidade visual MKT51 e link de conexão para o cliente.

## Imagem Docker

```
ghcr.io/equipemkt51/evolution-api:mkt51
```

Publicada pelo GitHub Actions ([`publish_ghcr_mkt51.yml`](.github/workflows/publish_ghcr_mkt51.yml)) a cada push na `main` (mudanças só em `.md` não geram imagem). Antes de publicar, o workflow monta a imagem e confere lá dentro a versão do Baileys (tem de ser a do `package-lock.json`) e que ele carrega com `require` (o app é CommonJS); se falhar, nenhuma tag sobe. O pacote é público: o pull não precisa de login.

| Tag | Uso |
|---|---|
| `:mkt51` | Uso normal: último build da `main`. |
| `:latest` | Igual à `:mkt51`. |
| `:sha-<commit>` | Versão travada de um commit (ex.: `:sha-5e15841`). |

Já inclui o Manager corrigido embutido em `/manager`, com a identidade visual MKT51, e a documentação da API em `/docs`.

Imagens do fork original, sem as mudanças da MKT51: `artiwnl/evolution-api:fixed`, `artiwnl/evolution-api:2.3.8-fixed` e `artiwnl/evolution-api:s3-fix` (rollback usado pela MKT51).

---

## Bugs corrigidos

### 🔴 Críticos (afetam produção diretamente)

#### 1. Sessão do WhatsApp era apagada a cada reconexão
**Arquivo:** `src/utils/use-multi-file-auth-state-prisma.ts`

O código que lê/grava a sessão (credenciais criptográficas) no Postgres tinha duas camadas de bug que se cancelavam por acidente:
- `getAuthKey()` fazia `JSON.parse()` duas vezes em cima do mesmo dado ao ler, o que sempre falhava e fazia o sistema achar que não existia sessão salva — gerando uma sessão nova (vazia) e **sobrescrevendo a sessão real** a cada reconexão/restart.
- Ao corrigir a leitura, descobrimos uma segunda camada: `saveKey()` fazia `JSON.stringify()` em cima de um valor que **já vinha stringificado**, gravando o dado duplamente serializado no banco.

**Sintoma em produção:** múltiplas instâncias presas em loop de reconexão infinito, com erro `TypeError: Cannot read properties of undefined (reading 'public')` dentro do handshake do Baileys (`noise-handler.js`), porque a sessão carregada era uma string, não um objeto.

**Correção:** ambos os lados foram corrigidos, e a leitura agora **se autocura** — se encontrar uma sessão gravada com a camada dupla (dado legado, de antes do fix), ela decodifica corretamente e regrava no formato certo, sem descartar as credenciais originais (não força novo escaneamento de QR).

#### 2. Webhook do Chatwoot sem autenticação
**Arquivo:** `src/api/integrations/chatbot/chatwoot/routes/chatwoot.router.ts`

A rota que recebe eventos do Chatwoot (`POST /chatwoot/webhook/:instanceName`) não exigia nenhuma autenticação — diferente das outras rotas do mesmo arquivo. Qualquer pessoa que soubesse o nome de uma instância podia forjar uma requisição fingindo ser o Chatwoot, com `message_type: "outgoing"`, e fazer o WhatsApp conectado **enviar mensagens arbitrárias para qualquer contato**.

**Correção:** a rota agora exige uma `apikey` (global ou da instância) como query param na URL — a Evolution API já gera essa URL automaticamente com a chave embutida ao configurar o Chatwoot (`POST /chatwoot/set/:instance`).

> ⚠️ **Ação necessária após atualizar:** se você já tinha o Chatwoot configurado, a URL do webhook antiga (sem `apikey`) vai passar a receber `401`. Reconfigure a inbox no Chatwoot com a URL nova, ou rode `POST /chatwoot/set/:instance` de novo.

### 🟠 Alto impacto

#### 3. Baileys desatualizado (5 versões atrás, incluindo correção de segurança)
Atualizado de `7.0.0-rc.9` para `7.0.0-rc14`, depois para a estável `7.0.0` e, no fork da MKT51, para `7.1.1` e depois **`7.2.2`**. No caminho:
- **rc12** trouxe correção de uma vulnerabilidade de segurança (advisory `GHSA-qvv5-jq5g-4cgg`).
- **rc13** corrigiu um bug em que o campo `fromMe` das mensagens vinha errado.
- As versões 7.0.x dependiam de um pacote nativo (`whatsapp-rust-bridge`) que é ESM-only e quebrava em projetos CommonJS como este; um script de `postinstall` (`scripts/fix-whatsapp-rust-bridge-exports.js`) ajustava o `exports` do pacote.
- A **7.1.1** trocou esse pacote pelo `@whiskeysockets/baileys-core` e carrega com `require` sem ajuste. O script de `postinstall` continua no projeto, mas não faz nada quando o pacote antigo não está instalado.
- A **7.2.2** corrige uma falha de segurança (advisory no repositório do Baileys) e traz 20+ correções de conexão e reenvio. Duas adaptações no fork:
  - **Segredos de mensagem não são gravados no armazenamento de sessão.** O 7.2 guarda o `messageSecret` de cada mensagem no tipo de chave `message-secret`, sem prazo; aqui cada chave vira um arquivo (ou campo no Redis), então cresceria sem limite. O Evolution já guarda as mensagens no banco com o segredo, e o Baileys cai no `getMessage` quando não acha o segredo salvo (`src/utils/without-message-secrets.ts`).
  - **`getMessage` pedido pelo Baileys confere lado e conversa** (`src/utils/baileys-message-key.ts`): no reenvio a pedido do contato, só volta a mensagem com o mesmo `fromMe` e da mesma conversa (forma LID ou número). Antes a busca era só pelo id.
  - Também muda: "conflito" de sessão que não seja substituição (ex.: aparelho removido no celular) agora fecha a instância (401) em vez de reconectar em loop.

#### 4. Reconexão sem backoff podia gerar rate-limit do WhatsApp
**Arquivo:** `src/api/integrations/channel/whatsapp/whatsapp.baileys.service.ts`

Toda queda de conexão disparava uma nova tentativa **imediata**, sem espera. Adicionado backoff exponencial (1s até 30s) entre tentativas, resetado ao conectar com sucesso.

#### 5. `connectionUpdate()` sem tratamento de erro
Chamado de forma assíncrona sem `await` nem `.catch` — um erro interno virava uma rejeição não tratada e podia deixar a instância travada em estado `connecting` para sempre. Adicionado `.catch()` com log.

### 🟡 Webhooks

#### 6. Webhooks duplicados (local + global)
Se o webhook local de uma instância e o global apontavam para a mesma URL, o evento era enviado duas vezes. Agora o envio global é pulado quando a URL já é idêntica à local.

#### 7. Webhooks perdidos silenciosamente
`sendDataWebhook()` é chamado ~37 vezes no código sem `await`. Se a promise rejeitasse (ex: todas as tentativas de retry esgotadas), virava uma rejeição não tratada, sem log, sem rastro. Adicionado `try/catch` centralizado.

#### 8. Sem forma de identificar/deduplicar webhooks do lado do consumidor
Adicionado um `webhookId` estável no payload (baseado em instância + evento + id da mensagem), permitindo que o receptor detecte reentregas.

### 🟢 Chatwoot

#### 9. Conversa resolvida não reabria quando em cache
O ID da conversa fica em cache por 30 minutos. Se a conversa foi resolvida/fechada nesse intervalo, uma nova mensagem do cliente caía silenciosamente na conversa fechada em vez de reabri-la — a lógica de reabertura só rodava em cache miss.

#### 10. Vídeo-nota (círculo) nunca sincronizava
`ptvMessage` não estava na lista de tipos de mídia reconhecidos — a mensagem desaparecia sem erro nem placeholder.

#### 11. "Marcar como lida" podia marcar a mensagem errada
A query que busca a última mensagem não tinha `orderBy` nem filtro pela conversa específica — podia marcar como lida uma mensagem antiga de outra conversa.

#### 12. Contato duplicado no Chatwoot
A checagem de conflito ao criar contato só considerava o `identifier`, não o `phone_number` — o mesmo número podia acabar com dois contatos (ex: participando de dois grupos diferentes ao mesmo tempo).

#### 13. Notificação de erro de envio falhava em silêncio
Quando um envio ao WhatsApp falhava, o aviso disso para o Chatwoot não era `await`-ado nem tinha `.catch` — se essa notificação também falhasse, o operador não ficava sabendo de nada.

#### 14. Crash ao sincronizar mensagem que a instância manda direto pro grupo
Mensagens de grupo enviadas pelo próprio WhatsApp conectado (não pela API) têm `fromMe: true` mas não têm o campo `participant` — o código assumia que sempre existia e quebrava (`Cannot read properties of null/undefined (reading 'split')`). Corrigido com fallback para o JID da própria instância.

#### 15. Mensagens da própria instância disparando os bots (Typebot/OpenAI/Dify/etc)
Mensagens `fromMe: true` (enviadas pela própria instância, inclusive sync de outros dispositivos vinculados) disparavam os chatbots normalmente, podendo causar respostas indevidas ou loops. Agora só mensagens recebidas (`fromMe: false`) disparam os bots — o Chatwoot continua recebendo todas as mensagens normalmente, esse filtro é só para os bots.

#### 16. Checagem de integridade do campo `fromMe`
Para mensagens de grupo, adicionado um log de aviso (não altera comportamento) quando o `participant` da mensagem bate com o próprio número da instância mas o Baileys diz `fromMe: false` (ou vice-versa) — ajuda a diagnosticar inconsistências reportadas na lib.

### 🔵 Baileys

#### 17. Mensagens em branco reenviadas em retry receipts
**Arquivo:** `src/api/integrations/channel/whatsapp/whatsapp.baileys.service.ts`

O Baileys chama `getMessage` quando um contato não consegue descriptografar uma mensagem (retry receipt) e trata qualquer retorno verdadeiro como "mensagem encontrada", reenviando-a. Quando a mensagem não existia no banco (ou a busca falhava), o código devolvia `{ conversation: '' }`, o que fazia o Baileys **reenviar uma mensagem em branco** para contatos com a sessão Signal quebrada.

**Correção:** `getMessage` agora retorna `undefined` quando a mensagem não é encontrada (ou em caso de erro), e o Baileys não reenvia nada. Chamadas internas (`full=true`) mantêm o comportamento anterior.

#### 18. Webhook `MESSAGES_UPSERT` / `SEND_MESSAGE` perdido com S3 ativado
**Arquivo:** `src/api/integrations/channel/whatsapp/whatsapp.baileys.service.ts`

Com `S3_ENABLED=true`, três `return` dentro do bloco de upload abortavam o tratamento inteiro da mensagem, e não só o upload:
- mídia que chegava só como `messageContextInfo` (ou cujo download falhava) era salva no banco, mas o webhook `messages.upsert` nunca era emitido;
- com `S3_SAVE_VIDEO=false`, todo vídeo recebido também ficava sem webhook;
- no envio (`sendMessageWithTyping`), o mesmo `return` fazia a chamada retornar `undefined` e pulava o webhook `send.message`.

**Correção:** esses casos agora pulam apenas o upload ao S3; o webhook e a resposta da API seguem normalmente (ref. issue [#2768](https://github.com/evolution-foundation/evolution-api/issues/2768) do upstream).

---

## Evolution Manager (frontend)

Correções em [`evolution-manager-v2`](./evolution-manager-v2):

1. **Vazamento de configuração entre instâncias** — os formulários de Proxy/Webhook/Settings só resetavam quando a instância nova *tinha* configuração salva; ao trocar para uma instância sem config, continuavam mostrando (e podiam salvar por cima) os dados da instância anterior.
2. **WebSocket nunca era desconectado de verdade** — bug de comparação fazia `disconnectSocket()` nunca encontrar o socket a fechar, vazando conexões a cada visita ao chat.
3. **`socket.off(event)` sem handler apagava listeners de outros componentes** — como o socket é compartilhado entre componentes do chat, isso quebrava a atualização em tempo real da lista de conversas após trocar de conversa uma vez. Corrigido com contagem de referência e remoção seletiva de handler.
4. **Logout não limpava token de instância nem cache do react-query** — podia causar uso de credenciais antigas após novo login.
5. **Excluir instância pelo Dashboard usava token errado** — o passo de logout usava o token de instância (só setado ao visitar a página de detalhe dela), falhando silenciosamente para instâncias nunca abertas; a sessão do WhatsApp podia continuar ativa mesmo com a instância "deletada" no Manager.
6. **Criar instância sem validação de nome nem trava de duplo clique** — aceitava nome só com espaços, e clique duplo podia criar instância repetida.
7. **Diálogo de QR code travava em spinner infinito** se a conexão falhasse — sem erro, sem retry.
8. **Exclusão de bots (Typebot/OpenAI/Dify/N8n/EvolutionBot/Flowise/Evoai) falhava em silêncio** — erro só ia pro console, sem avisar o usuário.
9. **Redirecionamento errado após login** — usuário já autenticado acessando `/manager/login` caía na página de marketing (`/`) em vez do dashboard (`/manager/`).
10. **Aviso de versão do Baileys** — novo componente que avisa (com link pro changelog) quando o Baileys do servidor está desatualizado, ou confirma quando está em dia.
11. **Cor primária** — o arTiwnl trocou o verde padrão do `@evoapi/design-system` por azul (`#023e8a`) via override de `--primary` em `src/index.css`. No fork da MKT51 esse override virou a paleta verde da marca (item 12).
12. **Identidade visual MKT51** — logo, ícone, título "Evolution · MKT51" e verde da marca (`#2E9A36` no tema escuro, `#26852D` no claro) no Manager e na página `/connect`. Fica no próprio código do Manager: logos e ícones em `public/assets/mkt51/`, paleta em `src/index.css`, textos em `src/components/sidebar.tsx`, `src/pages/Login`, `src/pages/Home.tsx` e nas traduções. O overlay antigo (`branding/mkt51/` + `scripts/apply-mkt51-branding.js`) saiu.
13. **Link do cliente** — botão "Link do cliente" na tela da instância, ao lado de Reiniciar. Gera e copia um link `/connect?instance=<nome>&t=<token>` que vale **24 horas** e só serve para aquela instância: o cliente abre, vê "WhatsApp conectado" ou já recebe o QR (computador) ou o código de pareamento (celular), sem senha. O token é um HMAC assinado com `CONNECT_LINK_SECRET` (opcional) ou, sem ela, com um segredo derivado (scrypt) da `AUTHENTICATION_API_KEY`; com a chave de exemplo pública, ou com menos de 16 caracteres, o link fica desligado (503). Trocar a chave (ou o `CONNECT_LINK_SECRET`) cancela todos os links já enviados. A senha padrão do `/connect` saiu do código: o acesso por senha só existe se `CONNECT_PAGE_PASSWORD` estiver definida. Rota: `POST /connect/api/link` com o header `apikey` global. O botão fica no código do Manager (`src/pages/instance/DashboardInstance/index.tsx` e `src/lib/queries/instance/clientLink.ts`); se o navegador bloquear a área de transferência, o link aparece num aviso para copiar à mão. Testes: `npx tsx --test test/connect-link.test.ts`.

### Como recompilar o Manager

O Manager embutido na imagem é a pasta `manager/dist`, que vai para o git já compilada. Depois de mudar algo em `evolution-manager-v2/src`:

```bash
cd evolution-manager-v2
npm ci
npm run build
cd ..
rm -rf manager/dist && cp -r evolution-manager-v2/dist manager/dist
```

Arquivos de `evolution-manager-v2/public/` saem com o mesmo caminho (ex.: `public/assets/mkt51/icone-64.png` vira `/assets/mkt51/icone-64.png`). A página `/connect` e o favicon usam esses arquivos.

---

## Sincronização com o revolution-api

Em dezembro de 2026 o fork recebeu as mudanças do [arTiwnl/revolution-api](https://github.com/arTiwnl/revolution-api) (merge do remote `upstream`), sem a marca "Revolution":

- **Baileys 7.1.1** (item 3), depois 7.2.2.
- **Código-fonte do Manager publicado** em `evolution-manager-v2` (antes era só um ponteiro de submódulo, sem o código; o que ia para a imagem era o compilado em `manager/dist`).
- **Documentação da API em `/docs`** (Swagger, com o JSON em `/docs/openapi.json`). Para desligar: `SERVER_DISABLE_DOCS=true`.
- **Telemetria desligada por padrão** (`TELEMETRY_ENABLED=false`).

Nome do serviço, logs, textos da API, título do `/docs`, imagem Docker e marca do Manager continuam Evolution API · MKT51.
