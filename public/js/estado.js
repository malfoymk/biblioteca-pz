/* Helpers gerais e armazenamento da coleção.
 * Dois modos, escolhidos em PZ.store.iniciar():
 *   "grupo": coleção compartilhada no servidor (GET/POST api/colecao, Postgres), atualizada sozinha;
 *   "local": localStorage deste navegador (index.html aberto como arquivo, ou hospedagem sem API).
 * Escrever na coleção do grupo exige o código do grupo (a página pede na primeira vez e guarda no navegador).
 */
(function () {
  const PZ = (window.PZ = {});

  PZ.norm = (s) => String(s == null ? "" : s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  PZ.esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  /** h("div", {class: "x", onclick: fn, "data-id": 1}, "texto", [filhos], null) */
  PZ.h = function (tag, attrs, ...filhos) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
      else if (k === "html") el.innerHTML = v;
      else if (v === true) el.setAttribute(k, "");
      else el.setAttribute(k, v);
    }
    const add = (f) => {
      if (f == null || f === false) return;
      if (Array.isArray(f)) f.forEach(add);
      else el.append(f.nodeType ? f : document.createTextNode(String(f)));
    };
    filhos.forEach(add);
    return el;
  };

  let temporizador;
  PZ.toast = function (msg) {
    const t = document.getElementById("toast");
    t.textContent = msg;
    t.classList.add("on");
    clearTimeout(temporizador);
    temporizador = setTimeout(() => t.classList.remove("on"), 2600);
  };

  PZ.copiar = async function (texto, aviso) {
    try {
      await navigator.clipboard.writeText(texto);
    } catch (e) {
      const ta = PZ.h("textarea", { style: "position:fixed;opacity:0", "aria-hidden": "true" });
      ta.value = texto;
      document.body.append(ta);
      ta.select();
      try { document.execCommand("copy"); } catch (e2) { /* sem clipboard */ }
      ta.remove();
    }
    PZ.toast(aviso || "Copiado!");
  };

  /** Baixa um arquivo gerado na página (texto ou Blob). */
  PZ.salvar = function (filename, data) {
    const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type: "application/json" }));
    const a = PZ.h("a", { href: url, download: filename });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  /** Diálogo de confirmação da própria página. Resolve true/false. */
  PZ.confirmar = function (titulo, texto, opcoes) {
    const o = Object.assign({ ok: "Confirmar", cancelar: "Cancelar", perigo: false }, opcoes || {});
    return new Promise((resolve) => {
      let dlg = document.getElementById("dlg-conf");
      if (!dlg) {
        dlg = PZ.h("dialog", { id: "dlg-conf", "aria-labelledby": "dlg-conf-titulo" });
        document.body.append(dlg);
      }
      const fechar = (v) => { dlg.onclose = null; dlg.close(); resolve(v); };
      dlg.replaceChildren(PZ.h("div", { class: "dlg dlg-conf" },
        PZ.h("h2", { id: "dlg-conf-titulo" }, titulo),
        PZ.h("p", { style: "margin:10px 0 0;color:var(--muted)" }, texto),
        PZ.h("footer", null,
          PZ.h("button", { class: "btn" + (o.perigo ? " perigo" : " primario"), type: "button", onclick: () => fechar(true) }, o.ok),
          PZ.h("button", { class: "btn fantasma", type: "button", autofocus: true, onclick: () => fechar(false) }, o.cancelar))));
      dlg.onclose = () => resolve(false);
      dlg.showModal();
    });
  };

  /* ---------------------------------------------------------------- tema */
  PZ.tema = {
    atual() {
      const d = document.documentElement.dataset.theme;
      if (d) return d;
      return matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
    },
    alternar() {
      const novo = PZ.tema.atual() === "light" ? "dark" : "light";
      document.documentElement.dataset.theme = novo;
      try { localStorage.setItem("pz-tema", novo); } catch (e) { /* ignora */ }
    },
    restaurar() {
      try { const t = localStorage.getItem("pz-tema"); if (t) document.documentElement.dataset.theme = t; } catch (e) { /* ignora */ }
    },
  };

  /* ---------------------------------------------------------------- preferências de tela (por navegador) */
  PZ.prefs = {
    get(chave) { try { return (JSON.parse(localStorage.getItem("pz-prefs") || "{}") || {})[chave]; } catch (e) { return undefined; } },
    set(chave, valor) {
      try { const o = JSON.parse(localStorage.getItem("pz-prefs") || "{}") || {}; o[chave] = valor; localStorage.setItem("pz-prefs", JSON.stringify(o)); } catch (e) { /* ignora */ }
    },
  };

  /* ---------------------------------------------------------------- coleção */
  const API = "api/colecao";
  const CHAVE_LOCAL = "pz-biblioteca-v1";
  const LS_CODIGO = "pz-codigo";
  const LS_NOME = "pz-nome";
  const INTERVALO_MS = 10000;
  const POR_PEDIDO = 400;

  const lerLS = (k) => { try { return localStorage.getItem(k) || ""; } catch (e) { return ""; } };
  const gravarLS = (k, v) => { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch (e) { /* ignora */ } };

  let modo = "local"; // "local" | "grupo"
  let situacao = "ok"; // grupo: "carregando" | "ok" | "erro"
  let escritaAtiva = true; // o servidor aceita escrita (tem COLECAO_CODIGO)
  let persistente = true;
  let tenho = new Map(); // id do item -> { em: ms, por: nome|null }
  let validos = new Set();
  let codigo = lerLS(LS_CODIGO);
  let nome = lerLS(LS_NOME);
  let escrevendo = 0;
  let fila = Promise.resolve();
  let assinaturaAnterior = "";
  const ouvintes = new Set();

  const avisar = () => ouvintes.forEach((fn) => fn());
  const serial = (fn) => (fila = fila.then(fn, fn));
  const assinatura = () => situacao + "|" + escritaAtiva + "|" + [...tenho].map(([k, v]) => k + ":" + v.em + ":" + (v.por || "")).sort().join(",");

  function lerLocal() {
    try {
      const d = JSON.parse(localStorage.getItem(CHAVE_LOCAL) || "{}");
      const o = d.tenho && typeof d.tenho === "object" ? d.tenho : {};
      tenho = new Map(Object.entries(o).map(([id, em]) => [id, { em: Number(em) || 0, por: null }]));
      persistente = true;
    } catch (e) { persistente = false; }
  }
  function lerIdsLocais() {
    try { return Object.keys((JSON.parse(localStorage.getItem(CHAVE_LOCAL) || "{}").tenho) || {}); } catch (e) { return []; }
  }
  function gravarLocal() {
    try {
      const tenhoLocal = Object.fromEntries([...tenho].map(([id, v]) => [id, v.em]));
      localStorage.setItem(CHAVE_LOCAL, JSON.stringify({ tenho: tenhoLocal }));
      persistente = true;
    } catch (e) { persistente = false; }
  }

  /* ----- servidor */
  async function buscar() {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 8000);
    try {
      const r = await fetch(API, { cache: "no-store", signal: ctl.signal, headers: { accept: "application/json" } });
      if (r.status === 404) throw Object.assign(new Error("sem api"), { semApi: true });
      if (!r.ok) throw new Error("http " + r.status);
      let d;
      try { d = await r.json(); } catch (e) { throw Object.assign(new Error("sem api"), { semApi: true }); } // hospedagem estática devolvendo HTML
      if (!d || typeof d.itens !== "object") throw Object.assign(new Error("sem api"), { semApi: true });
      return d;
    } finally { clearTimeout(t); }
  }

  function aplicar(d) {
    escritaAtiva = !!d.escrita;
    if (escrevendo) return; // não sobrescreve marcação otimista com um GET que saiu antes da gravação
    const novo = new Map();
    for (const [id, v] of Object.entries(d.itens)) if (validos.has(id)) novo.set(id, { em: Number(v.em) || 0, por: v.por || null });
    tenho = novo;
  }

  async function atualizar() {
    try { aplicar(await buscar()); situacao = "ok"; } catch (e) { situacao = "erro"; }
    const a = assinatura();
    if (a !== assinaturaAnterior) { assinaturaAnterior = a; avisar(); }
  }

  async function enviar(acao, ids) {
    for (;;) {
      if (!codigo && !(await PZ.pedirCodigo())) throw { code: "cancelado" };
      let r;
      try {
        r = await fetch(API, { method: "POST", headers: { "content-type": "application/json", "x-codigo": codigo }, body: JSON.stringify({ acao, ids, nome }) });
      } catch (e) { throw { code: "rede" }; }
      if (r.status === 401) {
        codigo = ""; gravarLS(LS_CODIGO, "");
        if (!(await PZ.pedirCodigo("Código incorreto. Confira com o grupo e tente de novo."))) throw { code: "cancelado" };
        continue;
      }
      if (r.status === 503) { escritaAtiva = false; throw { code: "desabilitada" }; }
      if (!r.ok) throw { code: "falha" };
      return;
    }
  }

  function avisoDeErro(e) {
    const c = e && e.code;
    if (c === "cancelado") return null;
    if (c === "desabilitada") return "A escrita está desligada neste servidor (falta o código do grupo na configuração).";
    if (c === "rede") return "Sem conexão com o servidor. Tente de novo.";
    return "Não consegui salvar agora. Tente de novo em instantes.";
  }

  const aplicarOtimista = (id, valor) => { if (valor) tenho.set(id, { em: Date.now(), por: nome || null }); else tenho.delete(id); };
  const semPermissao = () => PZ.toast("A escrita está desligada neste servidor.");

  /** Pede o código do grupo (e, se quiser, o nome). Resolve true se o usuário confirmou. */
  PZ.pedirCodigo = function (mensagem) {
    return new Promise((resolve) => {
      let dlg = document.getElementById("dlg-codigo");
      if (!dlg) { dlg = PZ.h("dialog", { id: "dlg-codigo", "aria-labelledby": "dlg-codigo-titulo" }); document.body.append(dlg); }
      const campoCodigo = PZ.h("input", { id: "in-codigo", type: "password", autocomplete: "off", spellcheck: "false", required: true, value: codigo });
      const campoNome = PZ.h("input", { id: "in-nome", type: "text", autocomplete: "nickname", maxlength: "40", placeholder: "ex.: Patrick", value: nome });
      let resolvido = false;
      const fim = (ok) => { if (resolvido) return; resolvido = true; dlg.onclose = null; dlg.close(); resolve(ok); };
      const form = PZ.h("form", { class: "dlg dlg-conf", onsubmit: (ev) => {
        ev.preventDefault();
        const c = campoCodigo.value.trim();
        if (!c) { campoCodigo.focus(); return; }
        codigo = c; nome = campoNome.value.trim().slice(0, 40);
        gravarLS(LS_CODIGO, codigo); gravarLS(LS_NOME, nome);
        fim(true);
      } },
        PZ.h("h2", { id: "dlg-codigo-titulo" }, "Código do grupo"),
        PZ.h("p", { style: "margin:10px 0 14px;color:var(--muted)" }, "Para marcar itens na coleção compartilhada, digite o código que o grupo combinou. Ele fica salvo neste navegador."),
        mensagem ? PZ.h("p", { class: "erro-form", role: "alert" }, mensagem) : null,
        PZ.h("label", { class: "rotulo-form", for: "in-codigo" }, "Código"), campoCodigo,
        PZ.h("label", { class: "rotulo-form", for: "in-nome" }, "Seu nome (opcional, aparece em “marcado por”)"), campoNome,
        PZ.h("footer", null,
          PZ.h("button", { class: "btn primario", type: "submit" }, "Entrar"),
          PZ.h("button", { class: "btn fantasma", type: "button", onclick: () => fim(false) }, "Cancelar")));
      dlg.replaceChildren(form);
      dlg.onclose = () => fim(false);
      dlg.showModal();
      campoCodigo.focus();
    });
  };

  /** Credenciais do grupo, compartilhadas com a Lista de pedidos. */
  PZ.auth = {
    codigo: () => codigo,
    nome: () => nome,
    definirNome(n) { nome = String(n || "").trim().slice(0, 40); gravarLS(LS_NOME, nome); },
    invalidar() { codigo = ""; gravarLS(LS_CODIGO, ""); },
    /** true se já há código salvo ou se o usuário acabou de digitar um. */
    garantir(mensagem) { return codigo ? Promise.resolve(true) : PZ.pedirCodigo(mensagem); },
  };

  PZ.store = {
    modo: () => modo,
    situacao: () => situacao,
    podeEscrever: () => modo === "local" || escritaAtiva,
    persistente: () => persistente,
    temCodigo: () => !!codigo,
    nome: () => nome,
    tem: (id) => tenho.has(id),
    info: (id) => tenho.get(id) || null,
    total: () => tenho.size,
    ids: () => [...tenho.keys()],
    aoMudar(fn) { ouvintes.add(fn); return () => ouvintes.delete(fn); },
    /** Itens marcados antes, só neste navegador, que o grupo ainda não tem. */
    locaisPendentes: () => (modo === "grupo" ? lerIdsLocais().filter((id) => validos.has(id) && !tenho.has(id)) : []),

    /** Escolhe o modo. Chame uma vez, sem aguardar a tela: o que mudar chega por aoMudar. */
    async iniciar(idsValidos) {
      validos = new Set(idsValidos);
      lerLocal();
      window.addEventListener("storage", (ev) => { if (modo === "local" && ev.key === CHAVE_LOCAL) { lerLocal(); avisar(); } });
      if (location.protocol === "file:") { avisar(); return; } // sem servidor: só local
      modo = "grupo"; situacao = "carregando"; tenho = new Map(); avisar();
      try {
        aplicar(await buscar());
        situacao = "ok";
      } catch (e) {
        if (e.semApi) { modo = "local"; situacao = "ok"; lerLocal(); avisar(); return; } // hospedagem sem API
        situacao = "erro"; // servidor fora do ar agora: segue tentando
      }
      assinaturaAnterior = assinatura();
      avisar();
      setInterval(() => { if (!document.hidden && !escrevendo) atualizar(); }, INTERVALO_MS);
      document.addEventListener("visibilitychange", () => { if (!document.hidden) atualizar(); });
    },

    /** Marca ou desmarca um item. Retorna o estado resultante já (a gravação segue em segundo plano). */
    alternar(id) {
      const atual = tenho.has(id);
      if (!PZ.store.podeEscrever()) { semPermissao(); return atual; }
      if (modo === "grupo" && !codigo) { PZ.pedirCodigo().then((ok) => { if (ok) PZ.store.alternar(id); }); return atual; }
      const novo = !atual;
      aplicarOtimista(id, novo);
      if (modo === "local") { gravarLocal(); avisar(); return novo; }
      escrevendo++;
      avisar();
      serial(() => enviar(novo ? "marcar" : "desmarcar", [id]))
        .catch((e) => { aplicarOtimista(id, atual); const m = avisoDeErro(e); if (m) PZ.toast(m); })
        .finally(() => { escrevendo--; if (!escrevendo) atualizar(); else avisar(); });
      return novo;
    },

    /** Marca/desmarca vários. Resolve com {feitos, falhas}. */
    async definir(ids, valor) {
      if (!PZ.store.podeEscrever()) { semPermissao(); return { feitos: 0, falhas: ids.length }; }
      const alvo = ids.filter((id) => tenho.has(id) !== valor);
      if (!alvo.length) return { feitos: 0, falhas: 0 };
      if (modo === "local") { alvo.forEach((id) => aplicarOtimista(id, valor)); gravarLocal(); avisar(); return { feitos: alvo.length, falhas: 0 }; }
      if (!codigo && !(await PZ.pedirCodigo())) return { feitos: 0, falhas: 0 };
      alvo.forEach((id) => aplicarOtimista(id, valor));
      escrevendo++;
      avisar();
      let feitos = 0, falhas = 0, ultimo = null;
      for (let i = 0; i < alvo.length; i += POR_PEDIDO) {
        const bloco = alvo.slice(i, i + POR_PEDIDO);
        try { await serial(() => enviar(valor ? "marcar" : "desmarcar", bloco)); feitos += bloco.length; }
        catch (e) { falhas += bloco.length; ultimo = e; bloco.forEach((id) => aplicarOtimista(id, !valor)); }
      }
      escrevendo--;
      if (falhas) { const m = avisoDeErro(ultimo); if (m) PZ.toast(m); }
      if (!escrevendo) await atualizar(); else avisar();
      return { feitos, falhas };
    },

    limpar() { return PZ.store.definir(PZ.store.ids(), false); },
    enviarLocais() { return PZ.store.definir(PZ.store.locaisPendentes(), true); },

    exportar() {
      return JSON.stringify({ app: "biblioteca-pz", versao: 1, exportado: new Date().toISOString(), tenho: Object.fromEntries([...tenho].map(([id, v]) => [id, v.em])) }, null, 1);
    },

    /** Soma os itens de um arquivo exportado (ou de uma lista simples de IDs) à coleção. */
    async importar(texto, idsValidos) {
      const obj = JSON.parse(texto);
      let origem = obj && obj.tenho;
      if (Array.isArray(origem)) origem = Object.fromEntries(origem.map((i) => [i, Date.now()]));
      if (!origem || typeof origem !== "object") throw new Error("O arquivo não tem a lista de itens.");
      const ok = new Set(idsValidos);
      const lidos = Object.keys(origem).filter((id) => ok.has(id));
      const novos = lidos.filter((id) => !tenho.has(id));
      const r = await PZ.store.definir(novos, true);
      return { novos: r.feitos, lidos: lidos.length, ignorados: Object.keys(origem).length - lidos.length, falhas: r.falhas };
    },
  };
})();
