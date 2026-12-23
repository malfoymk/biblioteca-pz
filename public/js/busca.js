/* Busca global: capítulos dos tutoriais + livros e revistas. */
(function () {
  const { h, norm, esc } = PZ;

  function termosDe(q) { return norm(q).trim().split(/\s+/).filter(Boolean); }

  function trecho(c, termos) {
    // índice no texto normalizado serve no original (só tira acentos de letras pré-compostas)
    const n = c.textoN;
    let melhor = -1;
    for (const t of termos) { const p = n.indexOf(t); if (p >= 0 && (melhor < 0 || p < melhor)) melhor = p; }
    const base = c.titulo.length + 1; // textoN = titulo + " " + texto
    const ini = Math.max(0, melhor - base - 60);
    let s = c.texto.slice(ini, ini + 200).trim();
    if (ini > 0) s = "…" + s;
    if (ini + 200 < c.texto.length) s += "…";
    return s;
  }

  function marcar(texto, termos) {
    const norma = norm(texto);
    if (norma.length !== texto.length) return esc(texto); // caso raro: sem destaque, mas sem quebrar o texto
    const ints = [];
    termos.forEach((t) => { let p = 0; while ((p = norma.indexOf(t, p)) >= 0) { ints.push([p, p + t.length]); p += t.length; } });
    if (!ints.length) return esc(texto);
    ints.sort((a, b) => a[0] - b[0]);
    let out = "", pos = 0;
    for (const [a, b] of ints) { if (a < pos) continue; out += esc(texto.slice(pos, a)) + "<mark>" + esc(texto.slice(a, b)) + "</mark>"; pos = b; }
    return out + esc(texto.slice(pos));
  }

  function render(destino, q) {
    const termos = termosDe(q);
    const pagina = h("div", { class: "pagina" }, h("div", { class: "cabeca" }, h("h1", null, termos.length ? `Resultados para “${q.trim()}”` : "Buscar")));
    destino.replaceChildren(pagina);
    document.title = `Busca${termos.length ? ": " + q.trim() : ""} · Biblioteca do Servidor PZ`;
    if (!termos.length) { pagina.append(h("p", { style: "color:var(--muted)" }, "Digite um termo na caixa de busca do topo.")); return; }

    // tutoriais
    const achados = [];
    PZ.tutoriais.lista.forEach((t) => t.capitulos.forEach((c) => {
      if (!termos.every((x) => c.textoN.includes(x))) return;
      let pontos = 0;
      termos.forEach((x) => { pontos += c.tituloN.includes(x) ? 20 : 0; pontos += Math.min(10, c.textoN.split(x).length - 1); });
      achados.push({ t, c, pontos });
    }));
    achados.sort((a, b) => b.pontos - a.pontos);
    const secT = h("section", { class: "busca-sec" }, h("h2", null, `Nos tutoriais (${achados.length})`));
    if (!achados.length) secT.append(h("p", { style: "color:var(--muted)" }, "Nenhum capítulo menciona isso."));
    achados.slice(0, 20).forEach(({ t, c }) => secT.append(h("a", { class: "resultado", href: `#/tutorial/${t.id}/${c.id}?q=${encodeURIComponent(q.trim())}` },
      h("div", { class: "onde" }, `${t.titulo} · capítulo ${c.n}`), h("h3", { html: marcar(c.titulo, termos) }), h("p", { html: marcar(trecho(c, termos), termos) }))));
    if (achados.length > 20) secT.append(h("p", { style: "color:var(--muted);font-size:.88rem" }, `Mostrando os 20 mais relevantes de ${achados.length}.`));

    // livros
    const livros = PZ.livros.itens.filter((i) => termos.every((x) => i.busca.includes(x)));
    const secL = h("section", { class: "busca-sec" }, h("h2", null, `Nos livros e revistas (${livros.length})`));
    if (!livros.length) secL.append(h("p", { style: "color:var(--muted)" }, "Nenhum livro ou revista combina."));
    else {
      const grade = h("div", { class: "grade-itens" }, livros.slice(0, 60).map(PZ.livros.cartao));
      PZ.livros.ligarCartoes(grade);
      secL.append(grade);
      if (livros.length > 60) secL.append(h("p", { style: "color:var(--muted);font-size:.88rem;margin-top:10px" }, `Mostrando 60 de ${livros.length}. `, h("a", { href: "#/livros" }, "Abrir a coleção completa")));
    }
    pagina.append(secT, secL);
  }

  PZ.busca = { render };
})();
