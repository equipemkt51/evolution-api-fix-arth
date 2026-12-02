// Aplica a identidade visual MKT51 no Evolution Manager ja compilado (manager/dist).
// Uso: node scripts/apply-mkt51-branding.js
//
// So mexe em aparencia: copia branding/mkt51/* para manager/dist/assets/mkt51/,
// troca os logos externos (evolution-api.com, hoje em 404) pelos da MKT51,
// renomeia textos "Evolution Manager", poe o botao "Link do cliente" na tela da instancia
// e injeta mkt51.css e mkt51.js no index.html.
// Idempotente: rodar de novo nao duplica nada. Rodar de novo depois de recompilar o Manager.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const brandDir = path.join(root, 'branding', 'mkt51');
const distDir = path.join(root, 'manager', 'dist');
const assetsDir = path.join(distDir, 'assets');
const outDir = path.join(assetsDir, 'mkt51');
const indexPath = path.join(distDir, 'index.html');

const BRAND_FILES = ['mkt51.css', 'mkt51.js', 'logo-escuro.png', 'logo-verde.png', 'icone-192.png', 'icone-64.png'];
const APP_NAME = 'Evolution · MKT51';

// Botao "Link do cliente" ao lado de Reiniciar, na barra de acoes da instancia.
// A ancora usa os nomes minificados deste bundle (o Manager nunca e recompilado):
// se ela sumir, o script para com erro em vez de seguir sem o botao.
const RESTART_ACTION =
  '{label:e("instance.dashboard.button.restart",{defaultValue:"Reiniciar"}),icon:a.jsx(jB,{className:"h-4 w-4"}),onClick:()=>T(N.name)}';
const LINK_ICON =
  'a.jsxs("svg",{xmlns:"http://www.w3.org/2000/svg",viewBox:"0 0 24 24",fill:"none",stroke:"currentColor",strokeWidth:2,strokeLinecap:"round",strokeLinejoin:"round",className:"h-4 w-4",children:[a.jsx("path",{d:"M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"}),a.jsx("path",{d:"M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"})]})';
const CLIENT_LINK_ACTION = `${RESTART_ACTION},{label:"Link do cliente",icon:${LINK_ICON},onClick:()=>window.mkt51ClientLink?.(N.name)}`;

// [de, para, obrigatoria]. Pula quando o "para" ja esta no bundle (idempotente
// mesmo quando o "de" continua dentro do "para").
const JS_REPLACEMENTS = [
  ['https://evolution-api.com/files/evo/evolution-logo-white.svg', '/assets/mkt51/logo-escuro.png', false],
  ['https://evolution-api.com/files/evo/evolution-logo.svg', '/assets/mkt51/logo-verde.png', false],
  ['"/assets/images/evolution-logo.png"', '"/assets/mkt51/icone-192.png"', false],
  ['"Evolution Manager"', JSON.stringify(APP_NAME), false],
  [RESTART_ACTION, CLIENT_LINK_ACTION, true],
];

function replaceAll(text, from, to) {
  return text.split(from).join(to);
}

fs.mkdirSync(outDir, { recursive: true });
for (const file of BRAND_FILES) {
  fs.copyFileSync(path.join(brandDir, file), path.join(outDir, file));
}

let html = fs.readFileSync(indexPath, 'utf8');

const jsMatch = html.match(/src="\/assets\/(index-[^"]+\.js)"/);
if (!jsMatch) throw new Error('Bundle JS nao encontrado no index.html');
const oldJsName = jsMatch[1];
const oldJsPath = path.join(assetsDir, oldJsName);

let js = fs.readFileSync(oldJsPath, 'utf8');
let jsChanged = false;
for (const [from, to, required] of JS_REPLACEMENTS) {
  if (js.includes(to)) continue;
  if (js.includes(from)) {
    js = replaceAll(js, from, to);
    jsChanged = true;
  } else if (required) {
    throw new Error('Ancora do botao Reiniciar nao encontrada no bundle do Manager');
  }
}

if (jsChanged) {
  // Nome novo pelo conteudo: navegador nunca reaproveita o bundle antigo do cache.
  const hash = crypto.createHash('sha256').update(js).digest('hex').slice(0, 8);
  const newJsName = `index-mkt51-${hash}.js`;
  fs.writeFileSync(path.join(assetsDir, newJsName), js);
  if (newJsName !== oldJsName) fs.unlinkSync(oldJsPath);
  html = html.replace(`/assets/${oldJsName}`, `/assets/${newJsName}`);
  console.log(`[mkt51] bundle: ${oldJsName} -> ${newJsName}`);
} else {
  console.log(`[mkt51] bundle ja estava com a marca: ${oldJsName}`);
}

html = html.replace(/<link rel="icon"[^>]*>/, '<link rel="icon" type="image/png" href="/assets/mkt51/icone-64.png" />');
html = html.replace(/<title>[^<]*<\/title>/, `<title>${APP_NAME}</title>`);
if (!html.includes('/assets/mkt51/mkt51.css')) {
  // Depois do CSS principal, para as variaveis da marca prevalecerem.
  html = html.replace(/\n(\s*)<\/head>/, '\n$1  <link rel="stylesheet" href="/assets/mkt51/mkt51.css">\n$1</head>');
}
// Script do botao, com versao pelo conteudo para o navegador nao usar copia velha.
const scriptHash = crypto
  .createHash('sha256')
  .update(fs.readFileSync(path.join(brandDir, 'mkt51.js')))
  .digest('hex')
  .slice(0, 8);
html = html.replace(/\n\s*<script[^>]*src="\/assets\/mkt51\/mkt51\.js[^"]*"[^>]*><\/script>/g, '');
html = html.replace(
  /\n(\s*)<\/head>/,
  `\n$1  <script defer src="/assets/mkt51/mkt51.js?v=${scriptHash}"></script>\n$1</head>`,
);
fs.writeFileSync(indexPath, html);
console.log('[mkt51] index.html: titulo, favicon, mkt51.css e mkt51.js ok');
