# Sync com o revolution-api: plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** trazer Baileys 7.1.1, telemetria desligada e o fonte do Manager do `arTiwnl/revolution-api`, sem a marca Revolution, com a marca MKT51 e o botão "Link do cliente" no código do Manager.

**Architecture:** merge do `upstream` (renomeado) num branch; commit que mantém textos Evolution/MKT51 no servidor; Manager compilado de `evolution-manager-v2/` e copiado para `manager/dist`; camada antiga removida.

**Tech Stack:** Node 24, TypeScript, Express, Baileys 7.1.1; Manager em React + Vite 7 + Tailwind 4; Docker local para o teste de ponta a ponta.

**Spec:** `docs/superpowers/specs/2026-12-08-sync-revolution-api-design.md`

## Global Constraints

- Nada de "Revolution" em texto visível (servidor, Manager, `.env.example`, imagens Docker de exemplo).
- `GET /` responde exatamente `Welcome to the Evolution API, it is working!`.
- `CONFIG_SESSION_PHONE_CLIENT` padrão: `Evolution API`.
- URLs `/assets/mkt51/logo-escuro.png`, `logo-verde.png`, `icone-192.png`, `icone-64.png` continuam servidas.
- Textos do botão: `Link do cliente`, `Link copiado, vale 24 h`, `Não foi possível gerar o link.`
- Sem travessão em texto visível ao usuário.
- Push e deploy só com confirmação explícita do usuário.

## Review Focus

1. **Baileys 7.1.1 no CommonJS do servidor.** O app compilado (CJS) precisa carregar o `baileys` 7.1.1 sem `ERR_PACKAGE_PATH_NOT_EXPORTED`/`ERR_REQUIRE_ESM`. Conferido na imagem local (Task 5) e no workflow (Task 3).
2. **Página `/connect` sem logo depois do build do Manager.** O `vite build` apaga `dist`; os PNGs têm de sair do `public/` do Manager nos mesmos caminhos. Conferido na Task 4.
3. **Clipboard bloqueado** (navegador sem permissão ou HTTP): o botão tem de mostrar o link para copiar à mão. Conferido na Task 5.
4. **Conflito do merge resolvido pelo lado errado** (ex.: `package-lock.json` fora de sincronia com `package.json`). `npm ci` falha se estiver errado (Task 1).
5. **Textos "Revolution" escondidos em traduções** (es, fr, en, pt). Grep na Task 2 e na Task 4.

---

### Task 1: Merge do upstream

**Files:** conflitos esperados em `README.md`, `manager/dist/index.html`, `manager/dist/assets/index-mkt51-b0d94bc2.js`, `package.json`, `package-lock.json`.

- [ ] `git remote set-url upstream https://github.com/arTiwnl/revolution-api.git`, `git fetch upstream`, branch `feat/sync-revolution` a partir da `main`, `git merge upstream/main`.
- [ ] Resolver: `README.md` = nosso; `manager/dist/*` = do Arthur (será trocado na Task 4); `package.json` e `package-lock.json` = do Arthur, com `name` `evolution-api` e URLs `equipemkt51/evolution-api-fix-arth` de volta.
- [ ] Run: `npm ci` → sem erro; `node -e "require('baileys')"` → sem erro; `npm run build` → sem erro; `npx tsx --test test/connect-link.test.ts` → `# fail 0`.
- [ ] Commit do merge.

### Task 2: Identidade MKT51/Evolution no servidor

**Files:** `src/config/logger.config.ts`, `src/config/env.config.ts`, `src/api/routes/index.router.ts`, `src/api/docs/openapi.ts`, `src/api/integrations/chatbot/chatwoot/services/chatwoot.service.ts`, `.env.example`, `docker-compose.yaml`, `docker-compose.dev.yaml`, `Docker/swarm/evolution_api_v2.yaml`, `Dockerfile.metrics`.

- [ ] Textos: `[Revolution API]` → `[Evolution API]`; `CONFIG_SESSION_PHONE_CLIENT` padrão `Evolution API`; `GET /` volta ao texto original; realm `Evolution API Metrics`; título do `/docs` e do OpenAPI `Evolution API · MKT51`; Chatwoot org `EvolutionAPI`, logo `https://raw.githubusercontent.com/equipemkt51/evolution-api-fix-arth/main/evolution-manager-v2/public/assets/mkt51/icone-192.png`.
- [ ] Imagens de exemplo (`artiwnl/revolution-api…`) → `ghcr.io/equipemkt51/evolution-api:mkt51`.
- [ ] Run: `git grep -n "Revolution" -- src .env.example Dockerfile* Docker docker-compose*.yaml` → nada; `npm run build` ok; testes `# fail 0`.
- [ ] Commit `fix: mantem a identidade Evolution/MKT51 depois do sync com o revolution-api`.

### Task 3: Checagem do workflow

**Files:** `.github/workflows/publish_ghcr_mkt51.yml`

- [ ] Trocar a checagem do `whatsapp-rust-bridge` por `docker run --rm --entrypoint node "$TAG" -e "require('baileys'); console.log('baileys ok')"`, mantendo a linha da versão do Baileys.
- [ ] Commit `ci: confere que o baileys carrega dentro da imagem`.

### Task 4: Marca MKT51 e botão no fonte do Manager

**Files:**
- Create: `evolution-manager-v2/public/assets/mkt51/{logo-escuro,logo-verde,icone-192,icone-64}.png` (de `branding/mkt51/`), `evolution-manager-v2/src/lib/queries/instance/clientLink.ts`
- Modify: `evolution-manager-v2/index.html`, `src/index.css`, `src/components/sidebar.tsx`, `src/components/header.tsx`, `src/pages/Home.tsx`, `src/pages/Login/index.tsx`, `src/components/BaileysVersionAlert.tsx`, `src/pages/instance/EvolutionBot/index.tsx`, `src/translate/languages/*.json`, `src/pages/instance/DashboardInstance/index.tsx`
- Delete: `branding/`, `scripts/apply-mkt51-branding.js`; `manager/dist` inteiro trocado pelo build.

**Interfaces:**
- Consumes: `POST /connect/api/link` (header `apikey` global, body `{ instance }`, resposta `{ url, expiresAt }` ou `{ error }`).
- Produces: `createClientLink(instanceName: string): Promise<{ url: string; expiresAt: number }>` em `clientLink.ts`, usando `apiGlobal`.

- [ ] Cores: no `index.css`, trocar o override `#023e8a` pela paleta de `branding/mkt51/mkt51.css` (claro e escuro, seleção e barra de rolagem).
- [ ] Logos: escuro `/assets/mkt51/logo-escuro.png`, claro `/assets/mkt51/logo-verde.png`, avatar padrão `/assets/mkt51/icone-192.png`; alturas: barra lateral `h-11`, login `h-[4.5rem]` com `mb-5`.
- [ ] Textos: `Revolution Manager` → `Evolution · MKT51`; demais `Revolution` → `Evolution`; rodapé do login `© <ano> MKT51 · Baseado na Evolution API`; alerta do Baileys "Atualize a imagem da Evolution API".
- [ ] `index.html`: favicon `/assets/mkt51/icone-64.png` (png), título `Evolution · MKT51`.
- [ ] Botão: depois de Reiniciar, `{ label: "Link do cliente", icon: <Link />, onClick: () => handleClientLink(instance.name) }`. Sucesso: copia e `toast.success("Link copiado, vale 24 h")`. Cópia falhou: `toast.info` com o link selecionável, sem fechar sozinho. Erro: `toast.error(error.response?.data?.error || "Não foi possível gerar o link.")`.
- [ ] Run: `npm ci && npm run build` em `evolution-manager-v2` → ok; copiar `evolution-manager-v2/dist` para `manager/dist`; `grep -c "Link do cliente"` no bundle ≥ 1; `ls manager/dist/assets/mkt51` mostra os 4 PNGs; `git grep -n "Revolution" -- evolution-manager-v2/src evolution-manager-v2/index.html manager/dist` → nada.
- [ ] Commit `feat(manager): marca MKT51 e botao Link do cliente no codigo do Manager`.

### Task 5: README, teste local de ponta a ponta

- [ ] README: imagem/Baileys 7.1.1, item 12 (marca agora no fonte, sem script), item novo sobre sync com o revolution-api, `/docs` e telemetria.
- [ ] Docker local: `docker build`, Postgres + imagem com chave de teste. Esperado: sobe sem erro de Baileys; `GET /` com o texto original; `/docs` 200; `/manager` com título `Evolution · MKT51` e logo MKT51; criar instância de teste; botão gera link e o link abre `/connect` sem senha; com clipboard bloqueado o link aparece no toast.
- [ ] Commit do README.

### Task 6: Revisão, push e deploy

- [ ] Revisor separado no branch inteiro; corrigir Critical/Important.
- [ ] Confirmação do usuário → ff da `main`, push, workflow verde (Baileys 7.1.1 + `require` ok).
- [ ] Portainer: update da stack `evo-2` com Re-pull; conferir instâncias, alerta do Baileys, botão, link, `/docs`; memória.
