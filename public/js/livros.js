/* Aba "Livros e revistas": filtros, grupos, botão + / ✓, detalhes, exportar e importar. */
(function () {
  const { h, esc, norm, store } = PZ;
  const DADOS = window.LIVROS;

  const CATS = [
    { id: "habilidade", nome: "Livros de habilidade", curto: "Habilidade",
      desc: "Cada volume acelera o XP de uma perícia nos níveis indicados. Os cinco volumes de cada perícia cobrem os níveis 1 a 10." },
    { id: "receitas", nome: "Revistas e esquemas de receitas", curto: "Receitas",
      desc: "Ensinam receitas de fabricação quando lidas. As revistas do jogo base são agrupadas por assunto; as dos mods, pelo nome do mod." },
    { id: "folheto", nome: "Folhetos médicos (EHR)", curto: "Folhetos EHR",
      desc: "Do mod Extensive Health Rework. Ler o folheto de uma doença desbloqueia a ficha dela no manual de doenças." },
    { id: "leitura", nome: "Outras leituras", curto: "Outras",
      desc: "Revistas e livros avulsos, sem receita nem perícia, que têm título próprio (os genéricos de loot ficam de fora)." },
  ];
  const CAT_POR_ID = Object.fromEntries(CATS.map((c) => [c.id, c]));
  const ROTULO_TIPO = { habilidade: "Livro de habilidade", receitas: "Revista de receitas", esquema: "Esquema de receita", folheto: "Folheto médico", leitura: "Leitura" };

  const itens = DADOS.itens.map((i) => {
    const cat = i.tipo === "esquema" ? "receitas" : i.tipo;
    return Object.assign({}, i, {
      cat,
      chave: cat + "|" + (i.grupo || ""),
      busca: norm([i.nome, i.grupo, i.fonte_nome, i.habilidade_id, i.id, (i.ensina || []).join(" ")].join(" ")),
    });
  });
  const porId = new Map(itens.map((i) => [i.id, i]));
  const grupos = new Map(); // chave -> itens
  itens.forEach((i) => { if (!grupos.has(i.chave)) grupos.set(i.chave, []); grupos.get(i.chave).push(i); });

  const estado = Object.assign({ cat: "todos", status: "todos", fonte: "todas", fechados: {} }, PZ.prefs.get("livros") || {});
  estado.q = "";
  function guardar() { PZ.prefs.set("livros", { cat: estado.cat, status: estado.status, fonte: estado.fonte, fechados: estado.fechados }); }

  const ICONE_PLUS = '<svg class="plus" viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4v12M4 10h12" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>' +
    '<svg class="check" viewBox="0 0 20 20" aria-hidden="true"><path d="m4.5 10.5 3.5 3.5 7.5-8" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>' +
    '<svg class="tira" viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10h12" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>';
  const ICONE_SETA = '<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><path d="m5 7.5 5 5 5-5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const ICONE_LIVRO = '<svg class="sem" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h10a4 4 0 0 1 4 4v12H9a4 4 0 0 1-4-4z" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>';

  /* ------------------------------------------------------------ utilitários */
  const nivel = (i) => (i.niveis ? (i.niveis[0] === i.niveis[1] ? `Nível ${i.niveis[0]}` : `Níveis ${i.niveis[0]}–${i.niveis[1]}`) : null);
  const ordemGrupo = (a, b) => {
    const peso = (g) => (/^(Outras revistas|Esquemas e moldes)$/.test(g.grupo) ? 1 : 0);
    const base = (g) => (g.fonte === "base" ? 0 : 1);
    return base(a) - base(b) || peso(a) - peso(b) || a.grupo.localeCompare(b.grupo, "pt-BR");
  };
  const fonteOk = (i) => estado.fonte === "todas" || (estado.fonte === "base" ? i.fonte === "base" : estado.fonte === "mods" ? i.fonte !== "base" : i.fonte === estado.fonte);

  function filtrar() {
    const termos = norm(estado.q).trim().split(/\s+/).filter(Boolean);
    return itens.filter((i) =>
      (estado.cat === "todos" || i.cat === estado.cat) && fonteOk(i) &&
      (estado.status === "todos" || (estado.status === "tenho" ? store.tem(i.id) : !store.tem(i.id))) &&
      termos.every((t) => i.busca.includes(t)));
  }
  const contar = (lista) => lista.reduce((n, i) => n + (store.tem(i.id) ? 1 : 0), 0);

  /* ------------------------------------------------------------ cartão do item */
  function criarIcone(i, classe) {
    const caixa = h("div", { class: classe || "ico" });
    if (i.icone) caixa.append(h("img", { src: i.icone, alt: "", loading: "lazy", width: 48, height: 48 }));
    else caixa.innerHTML = ICONE_LIVRO;
    return caixa;
  }

  function cartao(i) {
    const tags = h("div", { class: "tags" });
    const nv = nivel(i);
    if (nv) tags.append(h("span", { class: "tag nivel" }, nv));
    if (i.paginas) tags.append(h("span", { class: "tag" }, `${i.paginas} págs.`));
    if (i.ensina) tags.append(h("span", { class: "tag" }, `${i.ensina.length} ${i.ensina.length === 1 ? "receita" : "receitas"}`));
    if (i.tipo === "esquema") tags.append(h("span", { class: "tag" }, "Esquema"));
    if (i.fonte !== "base" && i.grupo !== i.fonte_nome) tags.append(h("span", { class: "tag mod", title: "Vem do mod " + i.fonte_nome }, i.fonte_nome));
    const el = h("article", { class: "item", "data-id": i.id },
      criarIcone(i),
      h("div", { class: "info" }, h("button", { class: "titulo", type: "button", "data-abrir": "1" }, i.nome), tags),
      h("button", { class: "mais", type: "button", "data-mais": "1", html: ICONE_PLUS }));
    marcarCartao(el, store.tem(i.id), i.nome);
    return el;
  }

  function marcarCartao(el, tem, nome) {
    el.classList.toggle("tenho", tem);
    const b = el.querySelector(".mais");
    b.setAttribute("aria-pressed", String(tem));
    b.setAttribute("aria-label", (tem ? "Remover da coleção: " : "Adicionar à coleção: ") + nome);
    b.title = tem ? "Tenho. Clique para remover" : "Adicionar à coleção";
  }

  /* ------------------------------------------------------------ página */
  let raiz, elResumo, elFiltros, elLista;

  function render(destino) {
    raiz = h("div", { class: "pagina" });
    raiz.append(
      h("div", { class: "cabeca" },
        h("h1", null, "Livros e revistas do modpack"),
        h("p", null, `Tudo o que existe no servidor: jogo base + ${DADOS.meta.fontes.length - 1} dos mods ativos que trazem livros ou revistas (Build ${DADOS.meta.jogo}). Clique no `, h("b", null, "+"), " dos que vocês já têm.")));
    elResumo = h("section", { class: "resumo", "aria-label": "Resumo da coleção" });
    elFiltros = montarFiltros();
    elLista = h("div", { class: "lista", id: "lista-livros" });
    const g = DADOS.meta.genericos;
    raiz.append(elResumo, elFiltros, elLista,
      h("p", { class: "rodape-nota" },
        h("b", null, "O que não entra na lista: "),
        `${g} variantes genéricas de loot do jogo base (“Livro”, “Revista”, “Livro de Capa Mole”, jornais…) que aparecem com título aleatório e não dá para colecionar uma específica; também ficam de fora sementes, cartões, fotos e documentos. `,
        `Dados extraídos dos arquivos do jogo e dos mods do servidor em ${DADOS.meta.gerado.split("-").reverse().join("/")}.`));
    destino.replaceChildren(raiz);
    desenharResumo();
    desenharLista();
    elLista.addEventListener("click", aoClicarLista);
    document.addEventListener("click", fecharMenus);
  }

  function destruir() {
    document.removeEventListener("click", fecharMenus);
  }

  function fecharMenus(ev) {
    document.querySelectorAll("details.menu[open]").forEach((d) => { if (!d.contains(ev.target)) d.open = false; });
  }

  /* ------------------------------------------------------------ resumo */
  function desenharResumo() {
    const total = itens.length;
    const tenho = contar(itens);
    const pct = Math.round((tenho / total) * 100);
    const menu = h("details", { class: "menu" },
      h("summary", { class: "btn", role: "button", "aria-label": "Mais ações da coleção" }, "Mais ações ⋯"),
      h("div", { class: "itens" },
        store.modo() === "grupo" ? menuItem("Código e nome do grupo…", store.temCodigo() ? "Trocar o código salvo ou o nome em “marcado por”" : "Digite o código para poder marcar itens", () => PZ.pedirCodigo()) : null,
        store.locaisPendentes().length ? menuItem(`Enviar marcações deste navegador (${store.locaisPendentes().length})`, "Itens que você marcou antes, só aqui, e o grupo ainda não tem", enviarLocais) : null,
        menuItem("Copiar lista do que falta", "Respeita a categoria e a fonte escolhidas abaixo", copiarFaltantes),
        menuItem("Exportar coleção (arquivo)", "Cópia de segurança em arquivo .json", exportar),
        menuItem("Importar e mesclar…", "Soma ao que já está marcado os itens de um arquivo exportado", pedirArquivo),
        menuItem("Limpar coleção", store.modo() === "grupo" ? "Remove as marcações de todos" : "Remove todas as marcações", limparTudo, "perigo")));
    elResumo.replaceChildren(
      h("div", { class: "anel", style: `--p:${pct}`, role: "img", "aria-label": `${pct}% da coleção` }, h("span", null, pct + "%")),
      h("div", null,
        h("h2", null, String(tenho), h("small", null, ` de ${total} itens na coleção`)),
        estadoColecao(),
        h("div", { class: "cats" }, CATS.map((c) => {
          const lista = itens.filter((i) => i.cat === c.id);
          const n = contar(lista);
          return h("div", null, c.curto + " ", h("b", null, `${n}/${lista.length}`), h("div", { class: "barra" }, h("i", { style: `width:${(n / lista.length) * 100}%` })));
        }))),
      h("div", { class: "acoes" }, menu));
  }
  /** Uma linha dizendo onde a coleção está guardada e se dá para alterar. */
  function estadoColecao() {
    let texto, tipo = "ok";
    if (store.modo() === "grupo") {
      const sit = store.situacao();
      if (sit === "carregando") { texto = "Carregando a coleção compartilhada…"; tipo = "espera"; }
      else if (sit === "erro") { texto = "Sem conexão com a coleção compartilhada. Você vê o último estado conhecido e a página tenta de novo sozinha."; tipo = "aviso"; }
      else if (!store.podeEscrever()) { texto = "Coleção compartilhada, só leitura: a escrita está desligada neste servidor."; tipo = "aviso"; }
      else if (!store.temCodigo()) { texto = "Coleção compartilhada, atualizada sozinha. Para marcar, a página pede o código do grupo."; }
      else { texto = "Coleção compartilhada: o que um marca aparece para todos em poucos segundos."; }
    } else if (!store.persistente()) {
      texto = "Este navegador bloqueou o armazenamento: a coleção só vale enquanto esta aba estiver aberta. Use Exportar no menu."; tipo = "aviso";
    } else {
      texto = "Coleção salva neste navegador.";
    }
    return h("p", { class: "estado-colecao " + tipo, role: tipo === "aviso" ? "status" : null }, h("span", { class: "ponto", "aria-hidden": "true" }), texto);
  }
  function atualizarSelo() {
    const s = document.getElementById("selo-colecao");
    const t = contar(itens);
    if (s) s.textContent = t ? `${t}/${itens.length}` : "";
  }
  function menuItem(titulo, sub, fn, classe) {
    return h("button", { type: "button", class: classe || "", onclick: (ev) => { ev.target.closest("details").open = false; fn(); } }, titulo, h("small", null, sub));
  }

  function copiarFaltantes() {
    const alvo = itens.filter((i) => (estado.cat === "todos" || i.cat === estado.cat) && fonteOk(i) && !store.tem(i.id));
    if (!alvo.length) return PZ.toast("Nada faltando nesse filtro 🎉");
    const linhas = [`FALTAM ${alvo.length} itens — livros e revistas do servidor PZ`, ""];
    for (const c of CATS) {
      const da = alvo.filter((i) => i.cat === c.id);
      if (!da.length) continue;
      linhas.push(`== ${c.nome} (${da.length}) ==`);
      const porGrupo = new Map();
      da.forEach((i) => { if (!porGrupo.has(i.grupo)) porGrupo.set(i.grupo, []); porGrupo.get(i.grupo).push(i); });
      [...porGrupo.entries()].sort((a, b) => a[0].localeCompare(b[0], "pt-BR")).forEach(([g, l]) => {
        linhas.push(`${g}:`);
        l.forEach((i) => linhas.push(`  - ${i.nome}${nivel(i) ? " (" + nivel(i).toLowerCase() + ")" : ""}`));
      });
      linhas.push("");
    }
    PZ.copiar(linhas.join("\n"), `Lista com ${alvo.length} itens copiada`);
  }

  function exportar() {
    const d = new Date();
    const nome = `colecao-pz-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}.json`;
    PZ.salvar(nome, store.exportar());
    PZ.toast("Arquivo da coleção baixado");
  }

  async function enviarLocais() {
    const n = store.locaisPendentes().length;
    const ok = await PZ.confirmar("Enviar marcações deste navegador?", `${n} ${n === 1 ? "item que você marcou" : "itens que você marcou"} só neste navegador serão adicionados à coleção do grupo.`, { ok: "Enviar" });
    if (!ok) return;
    const r = await store.enviarLocais();
    PZ.toast(r.falhas ? "Não consegui enviar tudo. Tente de novo." : `${r.feitos} itens enviados para o grupo`);
  }

  function pedirArquivo() {
    const inp = h("input", { type: "file", accept: "application/json,.json", style: "display:none" });
    inp.addEventListener("change", async () => {
      const f = inp.files && inp.files[0];
      inp.remove();
      if (!f) return;
      try {
        const texto = await f.text();
        const previa = JSON.parse(texto);
        const lista = Array.isArray(previa.tenho) ? previa.tenho : Object.keys(previa.tenho || {});
        const ok = await PZ.confirmar("Importar coleção?",
          `O arquivo tem ${lista.length} itens. Os que ainda não estão marcados serão adicionados` + (store.modo() === "grupo" ? " para todo o grupo." : "."),
          { ok: "Importar" });
        if (!ok) return;
        const r = await store.importar(texto, itens.map((i) => i.id));
        desenharLista();
        PZ.toast(`Importado: ${r.novos} novos` + (r.ignorados ? ` (${r.ignorados} desconhecidos ignorados)` : ""));
      } catch (e) {
        PZ.toast("Não consegui ler esse arquivo: " + (e && e.message ? e.message : "formato inválido"));
      }
    });
    document.body.append(inp);
    inp.click();
  }

  async function limparTudo() {
    if (!store.total()) return PZ.toast("A coleção já está vazia");
    const grupo = store.modo() === "grupo";
    const ok = await PZ.confirmar("Limpar a coleção?",
      `Remove todos os ${store.total()} itens marcados` + (grupo ? " para todo o grupo" : "") + ". Não dá para desfazer, a não ser importando um arquivo exportado antes.",
      { ok: "Limpar tudo", perigo: true });
    if (!ok) return;
    await store.limpar();
    desenharLista();
    PZ.toast("Coleção limpa");
  }

  /* ------------------------------------------------------------ filtros */
  function montarFiltros() {
    const busca = h("input", { type: "search", placeholder: "Filtrar nesta lista (nome, receita, mod)…", "aria-label": "Filtrar livros e revistas", autocomplete: "off", spellcheck: "false" });
    busca.addEventListener("input", () => { estado.q = busca.value; desenharLista(); });
    const selFonte = h("select", { class: "sel", "aria-label": "Fonte" },
      h("option", { value: "todas" }, "Todas as fontes"),
      h("option", { value: "base" }, `Jogo base (${itens.filter((i) => i.fonte === "base").length})`),
      h("option", { value: "mods" }, `Todos os mods (${itens.filter((i) => i.fonte !== "base").length})`),
      DADOS.meta.fontes.filter((f) => f.id !== "base").map((f) => h("option", { value: f.id }, `${f.nome} (${f.n})`)));
    selFonte.value = estado.fonte;
    selFonte.addEventListener("change", () => { estado.fonte = selFonte.value; guardar(); desenharLista(); });

    const segCats = h("div", { class: "seg cats-seg", role: "group", "aria-label": "Categoria" });
    const opcoesCat = [{ id: "todos", curto: "Todos", n: itens.length }, ...CATS.map((c) => ({ id: c.id, curto: c.curto, n: itens.filter((i) => i.cat === c.id).length }))];
    opcoesCat.forEach((c) => segCats.append(h("button", { type: "button", "data-cat": c.id, "aria-pressed": String(estado.cat === c.id) }, c.curto, h("small", null, c.n))));
    segCats.addEventListener("click", (ev) => {
      const b = ev.target.closest("button");
      if (!b) return;
      estado.cat = b.dataset.cat;
      segCats.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
      guardar(); desenharLista();
    });

    const segStatus = h("div", { class: "seg", role: "group", "aria-label": "Situação" });
    [["todos", "Todos"], ["faltam", "Faltam"], ["tenho", "Tenho"]].forEach(([v, rot]) =>
      segStatus.append(h("button", { type: "button", "data-status": v, "aria-pressed": String(estado.status === v) }, rot)));
    segStatus.addEventListener("click", (ev) => {
      const b = ev.target.closest("button");
      if (!b) return;
      estado.status = b.dataset.status;
      segStatus.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
      guardar(); desenharLista();
    });

    const contagem = h("span", { class: "contagem", id: "contagem-livros", "aria-live": "polite" });
    return h("div", { class: "filtros" },
      h("div", { class: "linha" },
        h("div", { class: "campo" }, h("span", { html: '<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="m13 13 4.5 4.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>' }), busca),
        segStatus, selFonte, contagem),
      h("div", { class: "linha" }, segCats));
  }

  /* ------------------------------------------------------------ lista */
  function desenharLista() {
    const visiveis = filtrar();
    const mostrando = visiveis.length;
    document.getElementById("contagem-livros").textContent = `${mostrando} ${mostrando === 1 ? "item" : "itens"}`;
    elLista.replaceChildren();
    if (!mostrando) {
      elLista.append(h("div", { class: "vazio" }, h("h3", null, "Nada por aqui"), h("p", null, "Nenhum item combina com esses filtros."),
        h("button", { class: "btn", type: "button", onclick: limparFiltros }, "Limpar filtros")));
      sincronizar();
      return;
    }
    for (const c of CATS) {
      const dessa = visiveis.filter((i) => i.cat === c.id);
      if (!dessa.length) continue;
      const todosDaCat = itens.filter((i) => i.cat === c.id);
      const sec = h("section", { class: "cat-sec", "data-cat": c.id },
        h("header", null, h("h2", null, c.nome), h("span", { class: "prog", "data-prog-cat": c.id })),
        h("p", { class: "desc" }, c.desc));
      if (c.id === "folheto") {
        sec.querySelector(".desc").append(" ", h("a", { href: "#/tutorial/ehr/ehr-03" }, "Como funciona o conhecimento médico →"));
      }
      const porGrupo = new Map();
      dessa.forEach((i) => { if (!porGrupo.has(i.grupo)) porGrupo.set(i.grupo, []); porGrupo.get(i.grupo).push(i); });
      const ordenados = [...porGrupo.entries()].map(([g, l]) => ({ grupo: g, fonte: l[0].fonte, lista: l })).sort(ordemGrupo);
      for (const g of ordenados) {
        const chave = c.id + "|" + g.grupo;
        const fechado = !!estado.fechados[chave] && !estado.q;
        const grade = h("div", { class: "grade-itens" }, g.lista.sort((a, b) => (a.ordem || 0) - (b.ordem || 0) || a.nome.localeCompare(b.nome, "pt-BR")).map(cartao));
        sec.append(h("div", { class: "grupo" + (fechado ? " fechado" : ""), "data-chave": chave },
          h("header", null,
            h("button", { class: "colapsar", type: "button", "aria-expanded": String(!fechado), html: ICONE_SETA + "<span></span>" }),
            h("span", { class: "prog", "data-prog-grupo": chave }),
            h("div", { class: "barra", "aria-hidden": "true" }, h("i")),
            h("div", { class: "gacoes" },
              h("button", { class: "btn pequeno fantasma", type: "button", "data-grupo-acao": "marcar", title: `Marcar todos de “${g.grupo}”` }, "Marcar todos"),
              h("button", { class: "btn pequeno fantasma", type: "button", "data-grupo-acao": "limpar", title: `Limpar todos de “${g.grupo}”` }, "Limpar"))),
          grade));
        sec.lastChild.querySelector(".colapsar span").textContent = g.grupo;
      }
      elLista.append(sec);
    }
    sincronizar();
  }

  function limparFiltros() {
    estado.cat = "todos"; estado.status = "todos"; estado.fonte = "todas"; estado.q = "";
    guardar();
    const novo = montarFiltros();
    elFiltros.replaceWith(novo);
    elFiltros = novo;
    desenharLista();
  }

  function atualizarMarcas(container) {
    container.querySelectorAll(".item").forEach((el) => {
      const i = porId.get(el.dataset.id);
      const tem = store.tem(i.id);
      if (el.classList.contains("tenho") !== tem) marcarCartao(el, tem, i.nome);
    });
  }

  /** Liga cliques (+ e detalhes) e a sincronização a qualquer container de cartões (ex.: tela de busca). */
  function ligarCartoes(container) {
    container.addEventListener("click", aoClicarLista);
    const parar = store.aoMudar(() => { if (!container.isConnected) parar(); else atualizarMarcas(container); });
  }

  /** Atualiza marcações e contadores sem recriar a lista (mantém foco e rolagem). */
  function sincronizar() {
    atualizarSelo();
    if (!elLista || !elLista.isConnected) return;
    raiz.classList.toggle("somente-leitura", !store.podeEscrever());
    atualizarMarcas(elLista);
    elLista.querySelectorAll("[data-prog-grupo]").forEach((el) => {
      const lista = grupos.get(el.dataset.progGrupo);
      const n = contar(lista);
      el.textContent = `${n}/${lista.length}`;
      el.classList.toggle("completo", n === lista.length);
      const barra = el.parentElement.querySelector(".barra i");
      if (barra) barra.style.width = (n / lista.length) * 100 + "%";
      const g = el.closest(".grupo");
      g.querySelector('[data-grupo-acao="marcar"]').hidden = n === lista.length;
      g.querySelector('[data-grupo-acao="limpar"]').hidden = n === 0;
    });
    elLista.querySelectorAll("[data-prog-cat]").forEach((el) => {
      const lista = itens.filter((i) => i.cat === el.dataset.progCat);
      el.textContent = `${contar(lista)} de ${lista.length}`;
    });
    if (elResumo) desenharResumo();
  }

  function aoClicarLista(ev) {
    const alvo = ev.target;
    const maisBtn = alvo.closest("[data-mais]");
    if (maisBtn) {
      const el = maisBtn.closest(".item");
      const i = porId.get(el.dataset.id);
      const agora = store.alternar(i.id);
      el.classList.add("pulso");
      setTimeout(() => el.classList.remove("pulso"), 400);
      if (agora && store.total() === itens.length) PZ.toast("Coleção completa! 🎉");
      return;
    }
    const grupoBtn = alvo.closest("[data-grupo-acao]");
    if (grupoBtn) {
      const chave = grupoBtn.closest(".grupo").dataset.chave;
      store.definir(grupos.get(chave).map((i) => i.id), grupoBtn.dataset.grupoAcao === "marcar");
      return;
    }
    const col = alvo.closest(".colapsar");
    if (col) {
      const g = col.closest(".grupo");
      const fechado = g.classList.toggle("fechado");
      col.setAttribute("aria-expanded", String(!fechado));
      if (fechado) estado.fechados[g.dataset.chave] = true; else delete estado.fechados[g.dataset.chave];
      guardar();
      return;
    }
    const cartaoEl = alvo.closest(".item");
    if (cartaoEl) abrirDetalhe(cartaoEl.dataset.id);
  }

  /* ------------------------------------------------------------ detalhe */
  function abrirDetalhe(id) {
    const i = porId.get(id);
    if (!i) return;
    const dlg = document.getElementById("dlg-item");
    const tags = h("div", { class: "tags" },
      h("span", { class: "tag" }, ROTULO_TIPO[i.tipo]),
      i.grupo && i.cat !== "leitura" ? h("span", { class: "tag" }, i.grupo) : null,
      nivel(i) ? h("span", { class: "tag nivel" }, nivel(i)) : null,
      i.paginas ? h("span", { class: "tag" }, `${i.paginas} páginas`) : null);
    const fonte = i.fonte === "base" ? h("span", null, "Jogo base") :
      h("span", null, i.fonte_nome, i.wid ? [" · ", h("a", { href: `https://steamcommunity.com/sharedfiles/filedetails/?id=${i.wid}`, target: "_blank", rel: "noopener noreferrer" }, "página no Workshop")] : null);
    const botao = h("button", { class: "btn primario", type: "button" });
    const pintar = () => { botao.textContent = store.tem(i.id) ? "✓ Na coleção — remover" : "+ Adicionar à coleção"; };
    pintar();
    botao.addEventListener("click", () => { store.alternar(i.id); pintar(); });

    const corpo = h("div", { class: "dlg" },
      h("header", null, criarIcone(i, "ico-g"),
        h("div", null, h("h2", { id: "dlg-item-titulo" }, i.nome), tags),
        h("button", { class: "fechar", type: "button", "aria-label": "Fechar", onclick: () => dlg.close() }, "×")),
      h("p", { style: "margin:0;color:var(--muted);font-size:.9rem" }, "Origem: ", fonte));
    if (i.habilidade_id) corpo.append(h("h3", null, "Perícia"), h("p", { style: "margin:0" }, `${i.grupo}, ${nivel(i).toLowerCase()}`));
    if (i.ensina) {
      corpo.append(h("h3", null, `Ensina ${i.ensina.length} ${i.ensina.length === 1 ? "receita" : "receitas"}`),
        h("ul", { class: "rec" }, i.ensina.map((r) => h("li", null, r))));
    } else if (i.tipo === "esquema") {
      corpo.append(h("h3", null, "Receitas"), h("p", { style: "margin:0" }, "O script do jogo não traz uma lista fixa para este esquema; a receita é definida pelo jogo quando o item é gerado."));
    }
    if (i.fonte === "ExtensiveHealthReworkEvolved" && i.tipo === "folheto") {
      corpo.append(h("h3", null, "No tutorial"), h("p", { style: "margin:0" }, h("a", { href: "#/tutorial/ehr/ehr-03", onclick: () => dlg.close() }, "Conhecimento médico e diagnóstico (EHR) →")));
    }
    const marca = store.info(i.id);
    if (marca && store.modo() === "grupo") {
      const quando = marca.em ? new Date(marca.em).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "";
      corpo.append(h("h3", null, "Na coleção"), h("p", { style: "margin:0" }, marca.por ? `Marcado por ${marca.por}` : "Marcado", quando ? ` em ${quando}` : ""));
    }
    const ids = [i.id].concat(i.ids_extras || []);
    corpo.append(h("h3", null, ids.length > 1 ? "IDs no jogo" : "ID no jogo"),
      ...ids.map((x) => h("div", { class: "idbox", style: "margin-bottom:6px" }, h("code", null, x), h("button", { class: "btn pequeno", type: "button", onclick: () => PZ.copiar(x, "ID copiado") }, "Copiar"))),
      h("footer", null, botao, h("button", { class: "btn fantasma", type: "button", onclick: () => dlg.close() }, "Fechar")));
    dlg.replaceChildren(corpo);
    if (!dlg.open) dlg.showModal();
  }

  document.getElementById("dlg-item").addEventListener("click", (ev) => { if (ev.target === ev.currentTarget) ev.currentTarget.close(); });
  store.aoMudar(sincronizar);

  PZ.livros = {
    itens, porId, render, destruir, abrirDetalhe, cartao, sincronizar, ligarCartoes,
    resumo: () => ({ tenho: contar(itens), total: itens.length }),
    meta: DADOS.meta,
  };
  document.addEventListener("DOMContentLoaded", atualizarSelo);
})();
