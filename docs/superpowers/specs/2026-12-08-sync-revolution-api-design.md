# Sincronizar com o revolution-api e levar a marca MKT51 para o código do Manager

## Por que

O repositório-pai (`arTiwnl/evolution-api-fix`) foi renomeado para `arTiwnl/revolution-api` e ganhou 9 commits em 07/12/2026. Três deles interessam à MKT51: Baileys 7.1.1 (o nosso está na 7.0.0 e o Manager já avisa "nova versão"), telemetria desligada por padrão e o **código-fonte do Manager** com as correções (antes só existia o compilado, por isso a marca MKT51 entrou como camada de substituição de texto sobre o bundle minificado).

Decisão do usuário (08/12, "Faz sua recomendação"): trazer Baileys 7.1.1, telemetria desligada e o fonte do Manager; deixar de fora a marca "Revolution"; passar a marca MKT51 e o botão "Link do cliente" para dentro do código do Manager.

## Abordagens

1. **Merge do repositório do Arthur + commit que mantém a identidade MKT51 (escolhida).** Mantém a ancestralidade: o próximo sync com o Arthur traz só o que for novo. Custo: um commit desfazendo os textos "Revolution".
2. Cherry-pick dos commits úteis: histórico mais limpo, mas cada sync futuro repete os mesmos conflitos.
3. Só o Baileys 7.1.1: rápido, mas a marca continua como camada frágil sobre o bundle (o nome minificado da âncora já mudou no build novo dele: `jB` virou `w3`).

## O que muda

- Baileys `^7.1.1` (troca `whatsapp-rust-bridge` por `@whiskeysockets/baileys-core`; o `postinstall` antigo sai sozinho quando o pacote não existe).
- Telemetria desligada por padrão (`TELEMETRY_ENABLED=true` liga, e só com `TELEMETRY_URL`).
- `/docs` com a documentação OpenAPI (vem com o merge; `SERVER_DISABLE_DOCS=true` desliga). A barra lateral do Manager já aponta para ela.
- Manager compilado a partir de `evolution-manager-v2/` com a marca MKT51 no código: cores (verde `#2E9A36` no escuro, `#26852D` no claro), logos, ícone, título "Evolution · MKT51" e o botão "Link do cliente" (React, ícone de corrente, toast do próprio Manager).
- Sai a camada antiga: `scripts/apply-mkt51-branding.js`, `branding/mkt51/mkt51.js` e `mkt51.css`. Os PNGs da marca passam a morar em `evolution-manager-v2/public/assets/mkt51/`.
- Workflow da imagem: a checagem do `whatsapp-rust-bridge` vira `node -e "require('baileys')"` dentro da imagem, mais a versão do Baileys.

## O que não muda (anti-objetivos)

- Nada da marca "Revolution" aparece para a equipe ou para o cliente.
- Mensagem de `GET /` continua `Welcome to the Evolution API, it is working!` (algum monitor pode conferir o texto).
- Nome do aparelho no WhatsApp do cliente (`CONFIG_SESSION_PHONE_CLIENT`) continua com o padrão `Evolution API`.
- URLs `/assets/mkt51/*` continuam (a página `/connect` e o favicon usam).
- Link do cliente, página `/connect` e fim da senha padrão continuam iguais.
- `package.json`: nome e URLs continuam os do nosso fork.

## Decisões do executor

- Chatwoot: o logo padrão do contato-bot passa a ser o ícone MKT51 (o endereço original em evolution-api.com já dava 404; o do Arthur aponta para o repositório dele). A organização padrão continua `EvolutionAPI`.
- Sem teste automatizado no Manager (o projeto não tem infraestrutura de teste); a verificação é build + teste de ponta a ponta local em Docker (imagem real, Postgres, chave de teste) + conferência em produção.

## Testes

- `npx tsx --test test/connect-link.test.ts` e `npm run build` no servidor; `npm run build` no Manager.
- Local, em Docker: a imagem sobe com Baileys 7.1.1, `GET /` responde a mensagem de sempre, `/docs` abre, `/manager` mostra a marca MKT51, o botão gera link e o link abre a página.
- Produção, depois do deploy: instâncias conectadas voltam, Manager mostra "Baileys atualizado (7.1.1)", botão e link funcionam.
