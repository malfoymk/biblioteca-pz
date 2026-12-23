/* Aba "Lista de pedidos": o que o grupo precisa. Cada pedido é um card com itens; um item só vira "pego" com um print
 * de onde a pessoa guardou. Tudo passa por api/pedidos (exige o código do grupo, também para ler). */
(function () {
  const { h, norm, store } = PZ;
  const API = "api/pedidos";
  const ANEXO = "api/anexo";
  const INTERVALO_MS = 12000;
  const MAX_LADO = 1600; // o print é reduzido antes de enviar
  const MAX_BYTES = 1300000;

  const SVG = (corpo, extra) => `<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" ${extra || ""}>${corpo}</svg>`;
  const ICONE = {
    check: SVG('<path d="m4.5 10.5 3.5 3.5 7.5-8"/>'),
    lixo: SVG('<path d="M4 6h12M8 6V4h4v2m-6 0 .6 10h6.8L14 6"/>'),
    lapis: SVG('<path d="m4 16 1-4 8-8 3 3-8 8z"/>'),
    camera: SVG('<path d="M3 7h3l1.5-2h5L14 7h3v9H3z"/><circle cx="10" cy="11" r="2.6"/>'),
    x: SVG('<path d="m5 5 10 10M15 5 5 15"/>'),
    mais: SVG('<path d="M10 4v12M4 10h12"/>'),
    imagem: SVG('<rect x="3" y="4" width="14" height="12" rx="2"/><circle cx="7.5" cy="8.5" r="1.3"/><path d="m4 15 4-4 3 3 2-2 3 3"/>', 'width="28" height="28"'),
  };

  const MENSAGENS = {
    print_obrigatorio: "Anexe um print para marcar como pego.",
    imagem_invalida: "Esse arquivo não parece uma imagem (use PNG, JPG ou WebP).",
    imagem_grande: "A imagem ficou grande demais. Tente um print menor.",
    limite: "Limite de pedidos ou de itens atingido.",
    pedido_inexistente: "Esse pedido foi apagado por outra pessoa. Atualizando…",
    item_inexistente: "Esse item foi removido por outra pessoa. Atualizando…",
    nome_invalido: "Dê um nome ao pedido.",
    item_invalido: "Item inválido.",
    quantidade_invalida: "A quantidade deve ficar entre 1 e 999.",
    escrita_desabilitada: "A escrita está desligada neste servidor.",
    rede: "Sem conexão com o servidor. Tente de novo.",
  };

  const fmtData = (ms) => (ms ? new Date(ms).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "");
  const catalogo = () => PZ.livros.itens;
  const porIdCatalogo = () => PZ.livros.porId;

  /* ------------------------------------------------------------ estado da tela */
  let vivo = false;
  let temporizador = null;
  let pagina, elBarra, elLista, elBloqueio, elStatus, elVazio, segFiltro;
  let pedidos = [];
  let carregado = false;
  let filtro = PZ.prefs.get("pedidosFiltro") || "abertos";
  const cartoes = new Map(); // id do pedido -> { el, assinatura, ... }
  const prints = new Map(); // "anexo:pego_em" -> object URL

  /* ------------------------------------------------------------ chamadas à API */
  /** Lê os pedidos. Resolve { estado: "ok" | "codigo" | "sem_api" | "desligado" | "erro", pedidos? }. */
  async function buscar() {
    const cod = PZ.auth.codigo();
    let r;
    try { r = await fetch(API, { cache: "no-store", headers: cod ? { "x-codigo": cod } : {} }); }
    catch (e) { return { estado: location.protocol === "file:" ? "sem_api" : "erro" }; }
    if (r.status === 401) { if (cod) PZ.auth.invalidar(); return { estado: "codigo", incorreto: !!cod }; }
    if (r.status === 503) return { estado: "desligado" };
    if (r.status === 404) return { estado: "sem_api" };
    if (!r.ok) return { estado: "erro" };
    try {
      const d = await r.json();
      if (!d || !Array.isArray(d.pedidos)) return { estado: "sem_api" }; // hospedagem estática devolvendo HTML
      return { estado: "ok", pedidos: d.pedidos };
    } catch (e) { return { estado: "sem_api" }; }
  }

  /** Executa uma ação de escrita. Resolve com a resposta, ou null se falhou (já avisou o usuário). */
  async function chamar(corpo) {
    for (let t = 0; t < 2; t++) {
      if (!(await PZ.auth.garantir())) return null;
      let r;
      try {
        r = await fetch(API, { method: "POST", headers: { "content-type": "application/json", "x-codigo": PZ.auth.codigo() }, body: JSON.stringify(Object.assign({ por: PZ.auth.nome() || null }, corpo)) });
      } catch (e) { PZ.toast(MENSAGENS.rede); return null; }
      if (r.status === 401) {
        PZ.auth.invalidar();
        if (!(await PZ.pedirCodigo("Código incorreto. Confira com o grupo e tente de novo."))) return null;
        continue;
      }
      let d = null;
      try { d = await r.json(); } catch (e) { /* sem corpo */ }
      if (!r.ok) {
        const c = d && d.erro;
        PZ.toast(MENSAGENS[c] || "Não consegui salvar agora. Tente de novo em instantes.");
        if (c === "pedido_inexistente" || c === "item_inexistente") carregar();
        return null;
      }
      return d;
    }
    return null;
  }

  async function executar(corpo, aviso) {
    const d = await chamar(corpo);
    if (!d) return null;
    await carregar();
    if (aviso) PZ.toast(aviso);
    return d;
  }

  /* ------------------------------------------------------------ página */
  function render(destino) {
    vivo = true;
    cartoes.clear();
    pedidos = [];
    carregado = false;
    elStatus = h("span", { class: "pstatus-geral", "aria-live": "polite" });
    segFiltro = h("div", { class: "seg", role: "group", "aria-label": "Filtro de pedidos" },
      [["abertos", "Abertos"], ["concluidos", "Concluídos"], ["todos", "Todos"]].map(([v, rot]) =>
        h("button", { type: "button", "data-filtro": v, "aria-pressed": String(filtro === v) }, rot, h("small", { "data-n": v }))));
    segFiltro.addEventListener("click", (ev) => {
      const b = ev.target.closest("button");
      if (!b) return;
      filtro = b.dataset.filtro;
      PZ.prefs.set("pedidosFiltro", filtro);
      segFiltro.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
      aplicarFiltro();
    });
    elBarra = h("div", { class: "pbarra", hidden: true },
      h("button", { class: "btn primario", type: "button", onclick: novoPedido, html: ICONE.mais + " Novo pedido" }), segFiltro, elStatus);
    elLista = h("div", { class: "plista", hidden: true });
    elVazio = h("div", { class: "vazio", hidden: true });
    elBloqueio = h("div", { class: "pbloqueio" }, h("p", { class: "estado-colecao espera" }, h("span", { class: "ponto", "aria-hidden": "true" }), "Carregando os pedidos…"));
    pagina = h("div", { class: "pagina pedidos" },
      h("div", { class: "cabeca" },
        h("h1", null, "Lista de pedidos"),
        h("p", null, "O que o grupo precisa. Monte um pedido, escolha os itens e, quando alguém pegar um, marque o check e anexe um print de onde guardou.")),
      elBarra, elBloqueio, elLista, elVazio);
    destino.replaceChildren(pagina);
    document.title = "Lista de pedidos · Biblioteca do Servidor PZ";
    carregar();
    temporizador = setInterval(() => { if (!document.hidden && !ocupado()) carregar(); }, INTERVALO_MS);
    document.addEventListener("visibilitychange", aoVoltar);
  }

  function destruir() {
    vivo = false;
    clearInterval(temporizador);
    document.removeEventListener("visibilitychange", aoVoltar);
    prints.forEach((u) => URL.revokeObjectURL(u));
    prints.clear();
    cartoes.clear();
  }

  const aoVoltar = () => { if (vivo && !document.hidden) carregar(); };
  /** Há algo sendo digitado? Evita mexer na tela por baixo do usuário. */
  const ocupado = () => !!document.querySelector("dialog[open]");

  async function carregar() {
    const r = await buscar();
    if (!vivo) return;
    if (r.estado === "ok") {
      pedidos = r.pedidos;
      carregado = true;
      elBloqueio.hidden = true;
      elBarra.hidden = false;
      elLista.hidden = false;
      reconciliar();
      elStatus.textContent = "Atualizado às " + new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
    } else if (r.estado === "erro" && carregado) {
      elStatus.textContent = "Sem conexão com o servidor; tentando de novo…";
    } else {
      mostrarBloqueio(r);
    }
  }

  function mostrarBloqueio(r) {
    elBarra.hidden = true; elLista.hidden = true; elVazio.hidden = true; elBloqueio.hidden = false;
    carregado = false;
    const titulo = h("h2", null);
    const texto = h("p", null);
    const filhos = [titulo, texto];
    if (r.estado === "codigo") {
      titulo.textContent = "Lista restrita ao grupo";
      texto.textContent = r.incorreto
        ? "O código salvo neste navegador não vale mais. Digite o código atual do grupo."
        : "Os pedidos e os prints mostram onde o grupo guarda as coisas, por isso só abrem com o código do grupo (o mesmo usado para marcar livros).";
      filhos.push(h("button", { class: "btn primario", type: "button", onclick: async () => { if (await PZ.pedirCodigo()) carregar(); } }, "Digitar o código do grupo"));
    } else if (r.estado === "sem_api") {
      titulo.textContent = "Precisa do servidor";
      texto.textContent = "A lista de pedidos é compartilhada e só funciona com o site hospedado (ou com `npm run dev`). Abrindo o arquivo direto, ela não está disponível.";
    } else if (r.estado === "desligado") {
      titulo.textContent = "Lista desligada neste servidor";
      texto.textContent = "Falta definir o código do grupo na configuração do servidor (variável COLECAO_CODIGO).";
    } else {
      titulo.textContent = "Sem conexão com o servidor";
      texto.textContent = "Não consegui carregar os pedidos agora.";
      filhos.push(h("button", { class: "btn", type: "button", onclick: () => carregar() }, "Tentar de novo"));
    }
    elBloqueio.replaceChildren(...filhos);
  }

  /* ------------------------------------------------------------ lista de cards */
  const concluido = (p) => p.itens.length > 0 && p.itens.every((i) => i.pego);

  function reconciliar() {
    const ids = new Set(pedidos.map((p) => p.id));
    for (const [id, c] of cartoes) if (!ids.has(id)) { c.el.remove(); cartoes.delete(id); }
    for (const p of pedidos) {
      let c = cartoes.get(p.id);
      if (!c) { c = criarCartao(p); cartoes.set(p.id, c); }
      atualizarCartao(c, p);
    }
    const desejado = pedidos.map((p) => cartoes.get(p.id).el);
    const atuais = [...elLista.children];
    if (desejado.length !== atuais.length || desejado.some((el, i) => atuais[i] !== el)) desejado.forEach((el) => elLista.append(el));
    aplicarFiltro();
  }

  function aplicarFiltro() {
    const abertos = pedidos.filter((p) => !concluido(p)).length;
    const fechados = pedidos.length - abertos;
    const n = { abertos, concluidos: fechados, todos: pedidos.length };
    segFiltro.querySelectorAll("[data-n]").forEach((s) => { s.textContent = n[s.dataset.n]; });
    let visiveis = 0;
    for (const p of pedidos) {
      const c = cartoes.get(p.id);
      const mostrar = filtro === "todos" || (filtro === "abertos") !== concluido(p);
      c.el.hidden = !mostrar;
      if (mostrar) visiveis++;
    }
    elVazio.hidden = visiveis > 0 || !carregado;
    if (!elVazio.hidden) {
      elVazio.replaceChildren(
        h("h3", null, pedidos.length ? (filtro === "abertos" ? "Nenhum pedido aberto" : "Nenhum pedido concluído") : "Nenhum pedido ainda"),
        h("p", null, pedidos.length ? "Troque o filtro acima para ver os outros." : "Crie o primeiro em “Novo pedido”: dê um nome e escolha os itens que o grupo precisa."));
    }
  }

  const assinatura = (p) => JSON.stringify([p.nome, p.criado_por, p.itens.map((i) => [i.id, i.nome, i.quantidade, i.pego, i.pego_por, i.pego_em, i.nota, i.anexo, !!(i.item_id && store.tem(i.item_id))])]);

  function criarCartao(p) {
    const c = { pedido: p, assinatura: "" };
    c.titulo = h("h2", null);
    c.meta = h("p", { class: "pmeta-topo" });
    c.progresso = h("i");
    c.ul = h("ul", { class: "pitens" });
    c.combo = criarCombo(c);
    c.el = h("article", { class: "pedido", "data-id": String(p.id), "aria-labelledby": "ptit-" + p.id },
      h("header", null,
        h("div", { class: "ptopo" }, c.titulo, c.meta),
        h("div", { class: "pacoes" },
          h("button", { class: "btn-icone", type: "button", title: "Renomear o pedido", "aria-label": "Renomear o pedido", html: ICONE.lapis, onclick: () => renomear(c.pedido) }),
          h("button", { class: "btn-icone perigo", type: "button", title: "Apagar o pedido", "aria-label": "Apagar o pedido", html: ICONE.lixo, onclick: () => apagar(c.pedido) }))),
      h("div", { class: "barra", "aria-hidden": "true" }, c.progresso),
      c.ul,
      c.combo.el);
    c.titulo.id = "ptit-" + p.id;
    return c;
  }

  function atualizarCartao(c, p) {
    c.pedido = p;
    const a = assinatura(p);
    if (a === c.assinatura) return;
    c.assinatura = a;
    const pegos = p.itens.filter((i) => i.pego).length;
    c.titulo.textContent = p.nome;
    c.meta.textContent = `Criado${p.criado_por ? " por " + p.criado_por : ""} em ${fmtData(p.criado_em)} · ` +
      (p.itens.length ? `${pegos} de ${p.itens.length} ${p.itens.length === 1 ? "item pego" : "itens pegos"}` : "sem itens ainda");
    c.progresso.style.width = (p.itens.length ? (pegos / p.itens.length) * 100 : 0) + "%";
    c.el.classList.toggle("concluido", concluido(p));
    c.ul.replaceChildren(...p.itens.map((i) => linhaDoItem(c, i)));
    if (!p.itens.length) c.ul.append(h("li", { class: "pvazio" }, "Nenhum item. Use a busca abaixo para adicionar."));
  }

  function linhaDoItem(c, item) {
    const cat = item.item_id ? porIdCatalogo().get(item.item_id) : null;
    const tags = h("span", { class: "ptags" });
    if (!item.item_id) tags.append(h("span", { class: "tag" }, "avulso"));
    if (cat && !item.pego && store.tem(item.item_id)) tags.append(h("span", { class: "tag mod", title: "Esse item já está marcado na coleção de Livros e revistas" }, "já está na coleção"));
    const nome = h("span", { class: "pnome" }, item.nome, item.quantidade > 1 ? h("span", { class: "pqtd" }, "×" + item.quantidade) : null);
    const info = h("div", { class: "ptexto" }, h("div", { class: "plinha1" }, nome, tags));
    if (item.pego) {
      const status = h("div", { class: "pstatus" },
        `Pego${item.pego_por ? " por " + item.pego_por : ""} em ${fmtData(item.pego_em)}`,
        item.nota ? h("span", { class: "pnota" }, " · onde: " + item.nota) : null);
      if (item.anexo) status.append(" ", h("button", { class: "link", type: "button", html: ICONE.camera + "<span>Ver print</span>", onclick: () => verPrint(item) }));
      info.append(status);
    }
    const check = h("button", { class: "check", type: "button", role: "checkbox", "aria-checked": String(item.pego),
      "aria-label": (item.pego ? "Desfazer: " : "Marcar como pego: ") + item.nome, title: item.pego ? "Pego. Clique para desfazer" : "Marcar como pego (pede um print)", html: ICONE.check,
      onclick: () => (item.pego ? desfazerPego(item) : abrirPego(c.pedido, item)) });
    const icone = h("div", { class: "pico" });
    if (cat && cat.icone) icone.append(h("img", { src: cat.icone, alt: "", width: 32, height: 32, loading: "lazy" }));
    return h("li", { class: "pitem" + (item.pego ? " pego" : ""), "data-id": String(item.id) },
      check, icone, info,
      h("button", { class: "btn-icone mini", type: "button", title: "Remover o item do pedido", "aria-label": "Remover " + item.nome, html: ICONE.x, onclick: () => removerItem(item) }));
  }

  /* ------------------------------------------------------------ diálogos simples */
  function dialogo(id) {
    let d = document.getElementById(id);
    if (!d) { d = h("dialog", { id, "aria-labelledby": id + "-t" }); document.body.append(d); }
    d.onclose = null;
    return d;
  }

  /** Pede um texto (nome do pedido). Resolve a string ou null se cancelou. */
  function pedirTexto({ titulo, rotulo, valor, ok, max }) {
    return new Promise((resolve) => {
      const dlg = dialogo("dlg-texto");
      const campo = h("input", { id: "in-texto", type: "text", maxlength: String(max || 80), required: true, value: valor || "", autocomplete: "off" });
      let feito = false;
      const fim = (v) => { if (feito) return; feito = true; dlg.onclose = null; dlg.close(); resolve(v); };
      dlg.replaceChildren(h("form", { class: "dlg dlg-conf", onsubmit: (ev) => { ev.preventDefault(); const t = campo.value.trim(); if (t) fim(t); } },
        h("h2", { id: "dlg-texto-t" }, titulo),
        h("label", { class: "rotulo-form", for: "in-texto" }, rotulo), campo,
        h("footer", null, h("button", { class: "btn primario", type: "submit" }, ok || "Salvar"), h("button", { class: "btn fantasma", type: "button", onclick: () => fim(null) }, "Cancelar"))));
      dlg.onclose = () => fim(null);
      dlg.showModal();
      campo.focus(); campo.select();
    });
  }

  async function novoPedido() {
    const nome = await pedirTexto({ titulo: "Novo pedido", rotulo: "Nome do pedido (ex.: Construção da base, Kit de medicina)", ok: "Criar pedido" });
    if (!nome) return;
    const d = await executar({ acao: "criar_pedido", nome });
    if (!d) return;
    const c = cartoes.get(d.id);
    if (c) { filtro = filtro === "concluidos" ? "abertos" : filtro; aplicarFiltro(); c.el.scrollIntoView({ block: "center", behavior: "smooth" }); c.combo.entrada.focus({ preventScroll: true }); }
  }

  async function renomear(p) {
    const nome = await pedirTexto({ titulo: "Renomear o pedido", rotulo: "Nome do pedido", valor: p.nome });
    if (nome && nome !== p.nome) executar({ acao: "renomear_pedido", id: p.id, nome });
  }

  async function apagar(p) {
    const pegos = p.itens.filter((i) => i.pego).length;
    const ok = await PZ.confirmar(`Apagar “${p.nome}”?`,
      `Remove o pedido e ${p.itens.length === 1 ? "o único item" : `os ${p.itens.length} itens`}` + (pegos ? ` (com ${pegos === 1 ? "o print anexado" : `os ${pegos} prints anexados`})` : "") + ". Não dá para desfazer.", { ok: "Apagar pedido", perigo: true });
    if (ok) executar({ acao: "apagar_pedido", id: p.id }, "Pedido apagado");
  }

  async function removerItem(item) {
    if (item.pego) {
      const ok = await PZ.confirmar(`Remover “${item.nome}”?`, "Esse item já foi pego; remover apaga também o print anexado.", { ok: "Remover", perigo: true });
      if (!ok) return;
    }
    executar({ acao: "remover_item", id: item.id });
  }

  async function desfazerPego(item) {
    const ok = await PZ.confirmar(`Desfazer “${item.nome}”?`, "O item volta para a lista como não pego e o print anexado é apagado.", { ok: "Desfazer", perigo: true });
    if (ok) executar({ acao: "desmarcar_pego", id: item.id }, "Item voltou para a lista");
  }

  /* ------------------------------------------------------------ print */
  async function verPrint(item) {
    const chave = item.anexo + ":" + item.pego_em;
    let url = prints.get(chave);
    if (!url) {
      if (!(await PZ.auth.garantir())) return;
      try {
        const r = await fetch(`${ANEXO}?id=${item.anexo}`, { headers: { "x-codigo": PZ.auth.codigo() } });
        if (r.status === 401) { PZ.auth.invalidar(); PZ.toast("Código incorreto. Abra de novo e digite o código."); return; }
        if (!r.ok) throw new Error("http " + r.status);
        url = URL.createObjectURL(await r.blob());
        prints.set(chave, url);
      } catch (e) { PZ.toast("Não consegui carregar o print agora."); return; }
    }
    const dlg = document.getElementById("dlg-img");
    dlg.replaceChildren(h("img", { src: url, alt: `Print de onde ${item.pego_por || "alguém"} guardou: ${item.nome}` }));
    dlg.showModal();
  }

  /** Reduz o print (maior lado 1600 px, JPEG) para caber no envio. Resolve { blob, url }. */
  async function prepararImagem(arquivo) {
    if (!arquivo || !/^image\//.test(arquivo.type)) throw new Error("tipo");
    const bmp = await createImageBitmap(arquivo);
    let escala = Math.min(1, MAX_LADO / Math.max(bmp.width, bmp.height));
    let qualidade = 0.85;
    for (let tentativa = 0; tentativa < 5; tentativa++) {
      const w = Math.max(1, Math.round(bmp.width * escala)), alt = Math.max(1, Math.round(bmp.height * escala));
      const tela = h("canvas", { width: String(w), height: String(alt) });
      const ctx = tela.getContext("2d");
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, alt); // PNG transparente vira fundo branco
      ctx.drawImage(bmp, 0, 0, w, alt);
      const blob = await new Promise((r) => tela.toBlob(r, "image/jpeg", qualidade));
      if (blob && blob.size <= MAX_BYTES) { bmp.close && bmp.close(); return { blob, url: URL.createObjectURL(blob), largura: w, altura: alt }; }
      escala *= 0.75; qualidade = Math.max(0.6, qualidade - 0.08);
    }
    throw new Error("grande");
  }

  const blobParaBase64 = (blob) => new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result).split(",")[1] || "");
    fr.onerror = () => reject(fr.error);
    fr.readAsDataURL(blob);
  });

  /** Janela "pegou este item?": print obrigatório, nome de quem pegou e (opcional) onde guardou. */
  function abrirPego(pedido, item) {
    const dlg = dialogo("dlg-pego");
    const cat = item.item_id ? porIdCatalogo().get(item.item_id) : null;
    let imagem = null;
    let enviando = false;

    const arquivo = h("input", { type: "file", accept: "image/*", id: "in-print", class: "sr" });
    const previa = h("img", { class: "print-previa", alt: "Prévia do print", hidden: true });
    const dica = h("div", { class: "print-dica" }, h("span", { html: ICONE.imagem }), h("strong", null, "Cole o print aqui (Ctrl+V)"), h("span", null, "ou arraste a imagem, ou escolha um arquivo"));
    const proc = h("div", { class: "print-dica", role: "status", hidden: true }, h("strong", null, "Preparando a imagem…"));
    const zona = h("label", { class: "print-zona", for: "in-print", tabindex: "0" }, dica, proc, previa);
    const aviso = h("p", { class: "erro-form", role: "alert", hidden: true });
    const onde = h("input", { id: "in-onde", type: "text", maxlength: "200", placeholder: "ex.: baú da cozinha, casa azul", autocomplete: "off" });
    const nome = h("input", { id: "in-quem", type: "text", maxlength: "40", required: true, autocomplete: "nickname", value: PZ.auth.nome() });
    const naColecao = cat && !store.tem(item.item_id)
      ? h("label", { class: "marca-form" }, h("input", { type: "checkbox", id: "in-colecao", checked: true }), "Marcar também na coleção de Livros e revistas")
      : null;
    const confirmar = h("button", { class: "btn primario", type: "submit", disabled: true }, "Confirmar que peguei");

    function erroImagem(msg) { aviso.textContent = msg; aviso.hidden = !msg; }
    async function definirImagem(arq) {
      erroImagem("");
      proc.hidden = false; dica.hidden = true; previa.hidden = true; confirmar.disabled = true;
      try {
        const pronta = await prepararImagem(arq);
        if (imagem) URL.revokeObjectURL(imagem.url);
        imagem = pronta;
        previa.src = pronta.url; previa.hidden = false;
        zona.classList.add("com-imagem");
        confirmar.disabled = false;
      } catch (e) {
        dica.hidden = !!imagem; previa.hidden = !imagem; confirmar.disabled = !imagem;
        erroImagem(e.message === "grande" ? "Não consegui reduzir essa imagem. Tente um print menor." : "Não consegui abrir essa imagem. Use PNG, JPG ou WebP.");
      } finally {
        proc.hidden = true;
      }
    }
    arquivo.addEventListener("change", () => { if (arquivo.files[0]) definirImagem(arquivo.files[0]); });
    zona.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); arquivo.click(); } });
    zona.addEventListener("dragover", (ev) => { ev.preventDefault(); zona.classList.add("arrastando"); });
    zona.addEventListener("dragleave", () => zona.classList.remove("arrastando"));
    zona.addEventListener("drop", (ev) => {
      ev.preventDefault(); zona.classList.remove("arrastando");
      const f = [...(ev.dataTransfer.files || [])].find((x) => x.type.startsWith("image/"));
      if (f) definirImagem(f); else erroImagem("Solte uma imagem (PNG, JPG ou WebP).");
    });
    dlg.onpaste = (ev) => { // propriedade (não addEventListener): a janela é reaproveitada a cada item
      const f = [...((ev.clipboardData && ev.clipboardData.files) || [])].find((x) => x.type.startsWith("image/"));
      if (f) { ev.preventDefault(); definirImagem(f); }
    };

    const fechar = () => { if (imagem) URL.revokeObjectURL(imagem.url); dlg.onclose = null; dlg.close(); };
    dlg.replaceChildren(h("form", { class: "dlg dlg-pego", onsubmit: async (ev) => {
      ev.preventDefault();
      if (enviando || !imagem) return;
      const quem = nome.value.trim();
      if (!quem) { nome.focus(); return; }
      enviando = true; confirmar.disabled = true; confirmar.textContent = "Enviando…";
      PZ.auth.definirNome(quem);
      const d = await executar({ acao: "marcar_pego", id: item.id, nota: onde.value.trim() || null, imagem: { dados: await blobParaBase64(imagem.blob) } });
      if (d) {
        if (naColecao && naColecao.querySelector("input").checked) PZ.store.definir([item.item_id], true);
        PZ.toast("Marcado como pego");
        fechar();
      } else { enviando = false; confirmar.disabled = false; confirmar.textContent = "Confirmar que peguei"; }
    } },
      h("h2", { id: "dlg-pego-t" }, "Você pegou este item?"),
      h("p", { class: "pego-item" }, h("b", null, item.nome), item.quantidade > 1 ? ` ×${item.quantidade}` : "", h("span", { class: "meta" }, ` · pedido “${pedido.nome}”`)),
      h("p", { style: "margin:0 0 10px;color:var(--muted);font-size:.9rem" }, "Anexe um print de onde você guardou, para o grupo saber onde achar."),
      arquivo, zona, aviso,
      h("label", { class: "rotulo-form", for: "in-onde" }, "Onde guardou? (opcional, em texto)"), onde,
      h("label", { class: "rotulo-form", for: "in-quem" }, "Seu nome"), nome,
      naColecao,
      h("footer", null, confirmar, h("button", { class: "btn fantasma", type: "button", onclick: fechar }, "Cancelar"))));
    dlg.onclose = () => { if (imagem) URL.revokeObjectURL(imagem.url); };
    dlg.showModal();
  }

  /* ------------------------------------------------------------ seletor com busca */
  function criarCombo(c) {
    const uid = "cb" + c.pedido.id + "-" + Math.random().toString(36).slice(2, 6);
    const entrada = h("input", { type: "text", role: "combobox", class: "combo-entrada", "aria-expanded": "false", "aria-controls": uid + "-l", "aria-autocomplete": "list",
      "aria-label": "Buscar item para este pedido", autocomplete: "off", spellcheck: "false", maxlength: "100", placeholder: "Buscar item ou digitar um avulso…" });
    const caixa = h("ul", { class: "combo-lista", id: uid + "-l", role: "listbox", "aria-label": "Itens encontrados", hidden: true });
    const qtd = h("input", { type: "number", class: "qtd", min: "1", max: "999", value: "1", inputmode: "numeric", "aria-label": "Quantidade" });
    let opcoes = [];
    let ativa = -1;

    const jaNoPedido = (id) => c.pedido.itens.some((i) => i.item_id === id);
    const quantidade = () => Math.min(999, Math.max(1, parseInt(qtd.value, 10) || 1));

    function calcular() {
      const bruto = entrada.value.trim();
      const termos = norm(bruto).split(/\s+/).filter(Boolean);
      const lista = [];
      if (termos.length) {
        const achados = catalogo().filter((i) => termos.every((t) => i.busca.includes(t)));
        const pontos = (i) => { const n = norm(i.nome); return termos.every((t) => n.startsWith(t) || n.includes(": " + t)) ? 0 : termos.every((t) => n.includes(t)) ? 1 : 2; };
        achados.sort((a, b) => pontos(a) - pontos(b) || a.nome.localeCompare(b.nome, "pt-BR"));
        achados.slice(0, 40).forEach((i) => lista.push({ tipo: "catalogo", item: i, desativada: jaNoPedido(i.id) }));
        if (achados.length > 40) lista.push({ tipo: "aviso", texto: `Mais ${achados.length - 40} resultados. Digite mais para filtrar.` });
        lista.push({ tipo: "avulso", texto: bruto });
      }
      return lista;
    }

    function desenhar() {
      opcoes = calcular();
      caixa.replaceChildren();
      ativa = opcoes.findIndex((o) => (o.tipo === "catalogo" && !o.desativada) || o.tipo === "avulso");
      opcoes.forEach((o, i) => {
        const id = `${uid}-o${i}`;
        let li;
        if (o.tipo === "aviso") li = h("li", { class: "combo-aviso", role: "presentation" }, o.texto);
        else if (o.tipo === "avulso") li = h("li", { class: "combo-op avulso", role: "option", id, "aria-selected": "false" }, h("span", { html: ICONE.mais }), h("span", null, "Adicionar “", h("b", null, o.texto), "” como item avulso"));
        else {
          const it = o.item;
          li = h("li", { class: "combo-op" + (o.desativada ? " desativada" : ""), role: "option", id, "aria-selected": "false", "aria-disabled": o.desativada ? "true" : null },
            h("span", { class: "combo-ico" }, it.icone ? h("img", { src: it.icone, alt: "", width: 28, height: 28, loading: "lazy" }) : null),
            h("span", { class: "combo-tx" }, h("b", null, it.nome), h("small", null, `${it.grupo || ""}${it.fonte !== "base" ? " · " + it.fonte_nome : ""}`)),
            o.desativada ? h("span", { class: "tag" }, "já no pedido") : (store.tem(it.id) ? h("span", { class: "tag mod" }, "já temos") : null));
        }
        li.addEventListener("mousedown", (ev) => ev.preventDefault()); // não tira o foco do campo
        if (o.tipo !== "aviso") li.addEventListener("click", () => escolher(i));
        caixa.append(li);
      });
      destacar();
      const aberto = opcoes.length > 0;
      caixa.hidden = !aberto;
      entrada.setAttribute("aria-expanded", String(aberto));
    }

    function destacar() {
      [...caixa.children].forEach((li, i) => { const on = i === ativa; li.classList.toggle("ativa", on); if (li.getAttribute("role") === "option") li.setAttribute("aria-selected", String(on)); if (on) li.scrollIntoView({ block: "nearest" }); });
      if (ativa >= 0 && caixa.children[ativa]) entrada.setAttribute("aria-activedescendant", caixa.children[ativa].id); else entrada.removeAttribute("aria-activedescendant");
    }

    function fechar() { caixa.hidden = true; entrada.setAttribute("aria-expanded", "false"); entrada.removeAttribute("aria-activedescendant"); }

    function mover(passo) {
      if (caixa.hidden) { desenhar(); return; }
      let i = ativa;
      for (let n = 0; n < opcoes.length; n++) {
        i = (i + passo + opcoes.length) % opcoes.length;
        const o = opcoes[i];
        if (o.tipo === "avulso" || (o.tipo === "catalogo" && !o.desativada)) { ativa = i; break; }
      }
      destacar();
    }

    async function escolher(i) {
      const o = opcoes[i];
      if (!o || o.desativada || o.tipo === "aviso") return;
      const item = o.tipo === "avulso" ? { nome: o.texto, quantidade: quantidade() } : { item_id: o.item.id, nome: o.item.nome, quantidade: quantidade() };
      fechar();
      entrada.value = ""; qtd.value = "1";
      const d = await executar({ acao: "adicionar_itens", pedido_id: c.pedido.id, itens: [item] });
      if (!d) { entrada.value = item.nome; }
      entrada.focus();
    }

    entrada.addEventListener("input", desenhar);
    entrada.addEventListener("focus", () => { if (entrada.value.trim()) desenhar(); });
    entrada.addEventListener("blur", () => setTimeout(fechar, 120));
    entrada.addEventListener("keydown", (ev) => {
      if (ev.key === "ArrowDown") { ev.preventDefault(); mover(1); }
      else if (ev.key === "ArrowUp") { ev.preventDefault(); mover(-1); }
      else if (ev.key === "Enter") { ev.preventDefault(); if (!caixa.hidden && ativa >= 0) escolher(ativa); else if (entrada.value.trim()) { desenhar(); if (ativa >= 0) escolher(ativa); } }
      else if (ev.key === "Escape") { if (!caixa.hidden) { ev.preventDefault(); fechar(); } }
    });

    const el = h("div", { class: "combo-form" },
      h("div", { class: "combo" }, entrada, caixa),
      h("label", { class: "qtd-rot" }, h("span", { class: "sr" }, "Quantidade"), h("span", { "aria-hidden": "true" }, "Qtd"), qtd));
    return { el, entrada };
  }

  PZ.pedidos = { render, destruir };
})();
