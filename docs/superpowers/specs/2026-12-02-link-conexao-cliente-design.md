# Link de conexão do WhatsApp para o cliente

## Por que

A equipe MKT51 precisa mandar para o cliente um link que ele abre e conecta o WhatsApp da instância dele (QR code ou código de pareamento), sem depender de alguém da equipe com o Manager aberto. Se a instância já estiver conectada, o link mostra isso.

## Situação atual

- `public/connect.html` + `src/api/routes/connect.router.ts` já fazem a parte de conectar: `/connect?instance=<nome>` mostra QR ou código e "WhatsApp conectado".
- O acesso é por uma senha única para todas as instâncias (`CONNECT_PAGE_PASSWORD`). Em produção a variável não está definida, então vale a senha padrão escrita no código, que é público no GitHub. Qualquer pessoa pode conectar o WhatsApp dela numa instância desconectada. Isso precisa ser corrigido.
- Não existe forma de gerar ou copiar o link pelo Manager.

## Objetivos

1. Link individual por instância, assinado, sem senha, válido por **24 horas** (decisão do usuário).
2. Botão **"Link do cliente"** na tela da instância do Manager (ao lado de Refresh/Restart), que copia o link.
3. Ao abrir o link: se conectada, mostra "WhatsApp conectado"; se não, já começa a gerar a conexão. No computador abre em QR; no celular, em código de pareamento (não dá para escanear o QR na mesma tela).
4. Remover a senha padrão do código.

## Fora do escopo

- Mudar o Manager compilado (o código-fonte das correções do fork não está publicado).
- Notificar o cliente, encurtar link, multi-idioma.

## Desenho

**Token** (`src/utils/connect-link.ts`): `t = <exp>.<assinatura>`, onde `exp` é o horário de expiração em segundos e a assinatura é HMAC-SHA256 de `<instância>.<exp>` (base64url, 22 caracteres). Segredo: `CONNECT_LINK_SECRET` se existir; senão, derivado da `AUTHENTICATION_API_KEY` (HMAC com um rótulo fixo). Sem variável nova obrigatória. Comparação em tempo constante.

**Servidor** (`connect.router.ts`):
- `POST /connect/api/link` com header `apikey` = chave global: confere a instância e devolve `{ url, expiresAt }`. URL montada com `SERVER_URL`.
- `/api/status` e `/api/start` aceitam o token do link (válido e da mesma instância) ou, só se `CONNECT_PAGE_PASSWORD` estiver definida, a senha. Sem senha padrão. Erros contam no mesmo limite de tentativas por IP que já existe.
- Link vencido: 401 com "Este link expirou. Peça um novo à MKT51."

**Página** (`connect.html`): com `t` na URL, pula a senha, consulta o status e renderiza: conectado, ou gera QR/código automaticamente (código precisa do número; se a instância não tiver número salvo, pede o número antes). Sem `t`, mostra o formulário de senha como hoje.

**Manager** (camada `branding/mkt51/mkt51.js`, injetada pelo `scripts/apply-mkt51-branding.js`): na rota `/manager/instance/<id>/...`, adiciona o botão copiando o estilo do botão "Restart"; ao clicar chama `/connect/api/link` com a chave global que o Manager já guarda no `localStorage`, copia o link e mostra "Link copiado, vale 24 h". Reinsere o botão se o React redesenhar a tela.

## Testes

- Teste unitário do token: gera e valida, recusa assinatura alterada, instância trocada e link vencido.
- `npm run build` (tsc).
- Depois do deploy: link de uma instância conectada mostra "conectado"; link vencido ou alterado é recusado; `/connect` sem link não aceita mais a senha padrão.
