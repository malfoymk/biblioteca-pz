/* Aba "Tutoriais": lista dos guias e leitor por capítulos (conteúdo dos PDFs). */
(function () {
  const { h, norm } = PZ;
  const TUTS = window.TUTORIAIS;
  const porId = Object.fromEntries(TUTS.map((t) => [t.id, t]));
  const pdfDe = (t) => `pdf/tutorial-${t.id}.pdf`;

  const botaoPdf = (t, classe, rotulo) => h("a", { class: classe, href: pdfDe(t), download: "" }, rotulo);

  // texto normalizado de cada capítulo (busca sem acento/caixa)
  TUTS.forEach((t) => t.capitulos.forEach((c) => { c.textoN = norm(c.titulo + " " + c.texto); c.tituloN = norm(c.titulo); }));

  /* ------------------------------------------------------------ lista */
  function renderLista(destino) {
    const r = PZ.livros.resumo();
    const pct = Math.round((r.tenho / r.total) * 100);
    const faixa = h("a", { class: "faixa-colecao", href: "#/livros" },
      h("div", { class: "anel", style: `--p:${pct}`, "aria-hidden": "true" }, h("span", null, pct + "%")),
      h("div", { class: "texto" }, h("h2", null, "Livros e revistas do modpack"),
        h("p", null, `${r.tenho} de ${r.total} na coleção. Clique no + dos que vocês já têm.`)),
      h("span", { class: "ir" }, "Abrir coleção →"));
    const cartoes = TUTS.map((t) => {
      const caps = t.capitulos.length;
      return h("article", { class: "cartao-tut", style: `--tc:${t.cor};--tc2:${t.cor2}` },
        h("div", { class: "capa" }, h("span", { class: "selo-tut" }, t.selo), t.capa ? h("img", { src: t.capa, alt: "", loading: "lazy" }) : null),
        h("div", { class: "corpo" },
          h("h2", null, t.titulo),
          h("p", null, t.subtitulo),
          h("div", { class: "chips" }, t.chips.filter((c) => c.k !== "Capítulos").map((c) => h("span", { class: "tag" }, `${c.k}: ${c.v}`)),
            h("span", { class: "tag" }, `${caps} capítulos`), h("span", { class: "tag" }, `${t.paginas} págs. no PDF`)),
          h("div", { class: "acoes" },
            h("a", { class: "btn primario", href: `#/tutorial/${t.id}/sobre` }, "Ler agora"),
            botaoPdf(t, "btn", "Baixar PDF"))));
    });
    destino.replaceChildren(h("div", { class: "pagina" },
      h("div", { class: "cabeca" }, h("h1", null, "Tutoriais dos mods do servidor"),
        h("p", null, "O mesmo conteúdo dos PDFs, em português, com busca e capítulos. Os números e menus vêm dos mods instalados no servidor.")),
      faixa, h("div", { class: "grade-tut" }, cartoes)));
    document.title = "Tutoriais · Biblioteca do Servidor PZ";
  }

  /* ------------------------------------------------------------ leitor */
  let aoFechar = [];
  function destruir() { aoFechar.forEach((f) => f()); aoFechar = []; }

  function renderLeitor(destino, id, capId, q) {
    const t = porId[id];
    if (!t) { PZ.ir("/", true); return; }
    const idx = t.capitulos.findIndex((c) => c.id === capId);
    const cap = idx >= 0 ? t.capitulos[idx] : null;
    if (capId !== "sobre" && !cap) { PZ.ir(`/tutorial/${id}/sobre`, true); return; }

    const link = (c, atual) => h("a", { href: `#/tutorial/${id}/${c.id}`, "aria-current": atual ? "page" : null }, h("b", null, c.n), h("span", null, c.titulo));
    const subs = cap && cap.secoes.length ? h("ul", { class: "subs" }, cap.secoes.map((s) =>
      h("li", null, h("a", { href: `#/tutorial/${id}/${cap.id}`, onclick: (ev) => { ev.preventDefault(); rolarPara(s.id); } }, s.titulo)))) : null;
    const lista = h("ol", null,
      h("li", null, h("a", { href: `#/tutorial/${id}/sobre`, "aria-current": !cap ? "page" : null }, h("b", null, "i"), h("span", null, "Sobre este guia"))),
      t.capitulos.map((c, k) => h("li", null, link(c, k === idx), k === idx ? subs : null)));
    const toc = h("aside", { class: "toc" },
      h("a", { class: "voltar", href: "#/" }, "← Todos os tutoriais"),
      h("div", { class: "nome-tut" }, t.titulo),
      h("div", { class: "meta" }, `${t.capitulos.length} capítulos · ${t.paginas} págs. no PDF`),
      h("button", { class: "btn btn-capitulos", type: "button", "aria-expanded": "false", onclick: (ev) => {
        const aberto = toc.classList.toggle("aberto"); ev.currentTarget.setAttribute("aria-expanded", String(aberto));
      } }, h("span", null, cap ? `${cap.n}. ${cap.titulo}` : "Sobre este guia"), h("span", null, "Capítulos ▾")),
      h("div", { class: "conteudo-toc" }, h("nav", { "aria-label": "Capítulos de " + t.titulo }, lista),
        botaoPdf(t, "btn pdf", `Baixar PDF (${t.paginas} págs.)`)));

    const conteudo = h("article", { class: "conteudo" });
    if (!cap) montarSobre(conteudo, t);
    else montarCapitulo(conteudo, t, cap, idx, q);

    destino.replaceChildren(h("div", { class: "leitor", style: `--tc:${t.cor};--tc2:${t.cor2}` }, toc, conteudo));
    document.title = `${cap ? cap.titulo : "Sobre"} · ${t.titulo} · Biblioteca do Servidor PZ`;
    if (q) {
      const m = destino.querySelector(".corpo-tut mark");
      if (m) setTimeout(() => m.scrollIntoView({ block: "center", behavior: "smooth" }), 60);
    }
  }

  function rolarPara(id) {
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function montarSobre(el, t) {
    const info = h("dl", { class: "info-lista" }, t.info.map((r) => h("div", null, h("dt", null, r.k), h("dd", { html: r.v }))));
    el.append(
      h("header", null, h("div", { class: "olho" }, "GUIA EM PORTUGUÊS"), h("h1", null, t.titulo)),
      h("div", { class: "sobre-tut" },
        t.capa ? h("div", { class: "poster" }, h("img", { src: t.capa, alt: "" })) : null,
        h("div", null, h("p", { class: "sub" }, t.subtitulo),
          h("div", { class: "chips" }, t.chips.map((c) => h("div", { class: "chip" }, h("small", null, c.k), h("span", null, c.v)))))),
      h("div", { class: "corpo-tut" }, info, t.nota ? h("div", { class: "box nota", html: t.nota }) : null),
      h("h2", { style: "font-size:1.15rem;margin:26px 0 0" }, "Capítulos"),
      h("ul", { class: "indice-caps" }, t.capitulos.map((c) => h("li", null, h("a", { href: `#/tutorial/${t.id}/${c.id}` }, h("b", null, c.n), h("span", null, c.titulo))))));
  }

  function montarCapitulo(el, t, cap, idx, q) {
    const corpo = h("div", { class: "corpo-tut", html: cap.html });
    posProcessar(corpo);
    if (q) {
      const termos = norm(q).trim().split(/\s+/).filter(Boolean);
      destacar(corpo, termos);
    }
    const ant = t.capitulos[idx - 1];
    const prox = t.capitulos[idx + 1];
    el.append(
      h("header", null, h("div", { class: "olho" }, `CAPÍTULO ${cap.n}`), h("h1", null, cap.titulo)),
      corpo,
      h("nav", { class: "navcap", "aria-label": "Navegação entre capítulos" },
        ant ? h("a", { href: `#/tutorial/${t.id}/${ant.id}` }, h("small", null, "← Anterior"), `${ant.n}. ${ant.titulo}`)
          : h("a", { href: `#/tutorial/${t.id}/sobre` }, h("small", null, "← Início"), "Sobre este guia"),
        prox ? h("a", { class: "prox", href: `#/tutorial/${t.id}/${prox.id}` }, h("small", null, "Próximo →"), `${prox.n}. ${prox.titulo}`) : null));
  }

  /** Ajustes no HTML vindo dos PDFs: tabelas roláveis, traduções recolhíveis, tamanhos de imagem, zoom. */
  function posProcessar(corpo) {
    corpo.querySelectorAll("table").forEach((tb) => {
      const w = h("div", { class: "rolagem-tabela" });
      tb.replaceWith(w);
      w.append(tb);
    });
    corpo.querySelectorAll("div.trad").forEach((d) => {
      const tt = d.querySelector(".tt");
      const det = h("details", { class: "trad" }, h("summary", null, tt ? tt.textContent : "Tradução"));
      const ul = d.querySelector("ul");
      if (ul) det.append(ul);
      d.replaceWith(det);
    });
    corpo.querySelectorAll("img[data-w]").forEach((im) => {
      const w = Number(im.dataset.w);
      im.style.width = w <= 96 ? w + "px" : `min(100%, ${Math.round(w * 1.35)}px)`;
    });
  }

  function destacar(raiz, termos) {
    if (!termos.length) return;
    const walker = document.createTreeWalker(raiz, NodeFilter.SHOW_TEXT);
    const nos = [];
    while (walker.nextNode()) nos.push(walker.currentNode);
    for (const no of nos) {
      const texto = no.nodeValue;
      if (!texto.trim()) continue;
      let n = "";
      const mapa = [];
      for (let i = 0; i < texto.length; i++) {
        const c = norm(texto[i]);
        n += c;
        for (let k = 0; k < c.length; k++) mapa.push(i);
      }
      const ints = [];
      for (const t of termos) {
        let p = 0;
        while ((p = n.indexOf(t, p)) >= 0) { ints.push([mapa[p], mapa[p + t.length - 1] + 1]); p += t.length; }
      }
      if (!ints.length) continue;
      ints.sort((a, b) => a[0] - b[0]);
      const unidos = [ints[0].slice()];
      for (const [a, b] of ints.slice(1)) {
        const u = unidos[unidos.length - 1];
        if (a <= u[1]) u[1] = Math.max(u[1], b); else unidos.push([a, b]);
      }
      const frag = document.createDocumentFragment();
      let pos = 0;
      for (const [a, b] of unidos) {
        if (a > pos) frag.append(texto.slice(pos, a));
        frag.append(h("mark", null, texto.slice(a, b)));
        pos = b;
      }
      if (pos < texto.length) frag.append(texto.slice(pos));
      no.replaceWith(frag);
    }
  }

  /* zoom das imagens (delegado no documento) */
  document.addEventListener("click", (ev) => {
    const im = ev.target.closest(".corpo-tut .fig img, .sobre-tut .poster img");
    if (!im) return;
    const dlg = document.getElementById("dlg-img");
    dlg.replaceChildren(h("img", { src: im.src, alt: im.alt || "Imagem ampliada" }));
    dlg.showModal();
  });
  document.getElementById("dlg-img").addEventListener("click", (ev) => ev.currentTarget.close());

  PZ.tutoriais = { renderLista, renderLeitor, destruir, destacar, lista: TUTS, porId };
})();
