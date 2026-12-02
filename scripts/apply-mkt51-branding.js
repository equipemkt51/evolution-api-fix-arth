// Aplica a identidade visual MKT51 no Evolution Manager ja compilado (manager/dist).
// Uso: node scripts/apply-mkt51-branding.js
//
// So mexe em aparencia: copia branding/mkt51/* para manager/dist/assets/mkt51/,
// troca os logos externos (evolution-api.com, hoje em 404) pelos da MKT51,
// renomeia textos "Evolution Manager" e injeta mkt51.css no index.html.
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

const BRAND_FILES = ['mkt51.css', 'logo-escuro.png', 'logo-verde.png', 'icone-192.png', 'icone-64.png'];
const APP_NAME = 'Evolution · MKT51';

const JS_REPLACEMENTS = [
  ['https://evolution-api.com/files/evo/evolution-logo-white.svg', '/assets/mkt51/logo-escuro.png'],
  ['https://evolution-api.com/files/evo/evolution-logo.svg', '/assets/mkt51/logo-verde.png'],
  ['"/assets/images/evolution-logo.png"', '"/assets/mkt51/icone-192.png"'],
  ['"Evolution Manager"', JSON.stringify(APP_NAME)],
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
for (const [from, to] of JS_REPLACEMENTS) {
  if (js.includes(from)) {
    js = replaceAll(js, from, to);
    jsChanged = true;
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
fs.writeFileSync(indexPath, html);
console.log('[mkt51] index.html: titulo, favicon e mkt51.css ok');
