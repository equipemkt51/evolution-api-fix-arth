/*
 * Botao "Link do cliente" do Evolution Manager (camada MKT51).
 * O botao em si entra no bundle pelo scripts/apply-mkt51-branding.js e chama
 * window.mkt51ClientLink(nomeDaInstancia). Fonte: branding/mkt51/mkt51.js.
 */
(function () {
  var hideTimer = null;

  function toast(text, opts) {
    opts = opts || {};
    var el = document.getElementById('mkt51-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'mkt51-toast';
      el.className = 'mkt51-toast';
      el.setAttribute('role', 'status');
      el.addEventListener('click', function () {
        el.hidden = true;
      });
      document.body.appendChild(el);
    }

    el.textContent = '';
    var line = document.createElement('div');
    line.textContent = text;
    el.appendChild(line);

    if (opts.link) {
      var link = document.createElement('div');
      link.className = 'mkt51-toast-link';
      link.textContent = opts.link;
      // Clicar no link seleciona para copiar; nao fecha o aviso.
      link.addEventListener('click', function (event) {
        event.stopPropagation();
      });
      el.appendChild(link);
    }

    el.classList.toggle('mkt51-toast-error', !!opts.error);
    el.hidden = false;
    clearTimeout(hideTimer);
    hideTimer = setTimeout(function () {
      el.hidden = true;
    }, opts.ms || 6000);
  }

  window.mkt51ClientLink = async function (name) {
    var base = (localStorage.getItem('apiUrl') || location.origin).replace(/\/+$/, '');
    var data = {};
    try {
      var response = await fetch(base + '/connect/api/link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: localStorage.getItem('token') || '' },
        body: JSON.stringify({ instance: name }),
      });
      data = await response.json().catch(function () {
        return {};
      });
      if (!response.ok || !data.url) {
        toast(data.error || 'Não foi possível gerar o link.', { error: true });
        return;
      }
    } catch (error) {
      toast('Não foi possível gerar o link.', { error: true });
      return;
    }

    try {
      await navigator.clipboard.writeText(data.url);
      toast('Link copiado, vale 24 h');
    } catch (error) {
      toast('Copie o link:', { link: data.url, ms: 20000 });
    }
  };
})();
