/* Roteador (hash), navegação, tema e atalhos.
 * Rotas: #/ (tutoriais), #/tutorial/<id>/<capitulo>, #/livros, #/pedidos, #/busca?q=...  e atalhos curtos: #livros, #pedidos, #ehr, #livewire, #alife.
 */
(function () {
  const main = document.getElementById("principal");
  const form = document.getElementById("form-busca");
  const campo = document.getElementById("q-global");
  const ATALHOS = { livros: "/livros", pedidos: "/pedidos", tutoriais: "/", alife: "/tutorial/alife/sobre", ehr: "/tutorial/ehr/sobre", livewire: "/tutorial/livewire/sobre" };
  let atual = null;

  function parse(rota) {
    const [caminho, qs] = rota.split("?");
    const params = new URLSearchParams(qs || "");
    return { partes: caminho.split("/").filter(Boolean).map(decodeURIComponent), q: params.get("q") || "", caminho };
  }

  function marcarNav(secao) {
    document.querySelectorAll(".nav a").forEach((a) => {
      if (a.dataset.rota === secao) {
        a.setAttribute("aria-current", "page");
        try { a.scrollIntoView({ inline: "center", block: "nearest" }); } catch (e) { /* navegador antigo */ }
      } else a.removeAttribute("aria-current");
    });
  }

  function desenhar(rota) {
    const { partes, q, caminho } = parse(rota);
    document.querySelectorAll("dialog[open]").forEach((d) => d.close());
    PZ.livros.destruir();
    PZ.tutoriais.destruir();
    PZ.pedidos.destruir();
    const [raiz, a, b] = partes;
    if (raiz === "livros") {
      marcarNav("livros");
      PZ.livros.render(main);
      document.title = "Livros e revistas · Biblioteca do Servidor PZ";
    } else if (raiz === "pedidos") {
      marcarNav("pedidos");
      PZ.pedidos.render(main);
    } else if (raiz === "tutorial" && a) {
      marcarNav("tutoriais");
      PZ.tutoriais.renderLeitor(main, a, b || "sobre", q);
    } else if (raiz === "busca") {
      marcarNav(null);
      campo.value = q;
      PZ.busca.render(main, q);
    } else {
      marcarNav("tutoriais");
      PZ.tutoriais.renderLista(main);
    }
    return caminho;
  }

  /** Vai para uma rota ("/livros", "/tutorial/ehr/ehr-03?q=sirene"). substituir: não cria entrada no histórico. */
  PZ.ir = function (rota, substituir) {
    if (!rota.startsWith("/")) rota = "/" + rota;
    const anterior = atual && parse(atual).caminho;
    const caminho = desenhar(rota);
    atual = rota;
    try { history[substituir ? "replaceState" : "pushState"]({ rota }, "", "#" + rota); } catch (e) { /* sem histórico neste contexto */ }
    if (caminho !== anterior) window.scrollTo(0, 0);
  };

  window.addEventListener("popstate", (ev) => {
    const rota = ev.state && ev.state.rota;
    if (!rota) return;
    atual = rota;
    desenhar(rota);
  });
  // endereço editado à mão (ou colado) com outra rota
  window.addEventListener("hashchange", () => {
    const rota = rotaDoEndereco();
    if (rota !== atual) { atual = rota; desenhar(rota); window.scrollTo(0, 0); }
  });

  // links internos (href="#/...") sem depender do endereço do navegador
  document.addEventListener("click", (ev) => {
    if (ev.defaultPrevented || ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
    const a = ev.target.closest && ev.target.closest('a[href^="#/"]');
    if (!a) return;
    ev.preventDefault();
    PZ.ir(a.getAttribute("href").slice(1));
  });

  form.addEventListener("submit", (ev) => {
    ev.preventDefault();
    const q = campo.value.trim();
    if (q) PZ.ir("/busca?q=" + encodeURIComponent(q));
  });

  // tema: segue o do sistema até o usuário escolher no botão
  PZ.tema.restaurar();
  document.getElementById("btn-tema").addEventListener("click", () => PZ.tema.alternar());

  // "/" foca a busca
  document.addEventListener("keydown", (ev) => {
    const el = document.activeElement;
    const digitando = el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable);
    if (ev.key === "/" && !digitando && !ev.ctrlKey && !ev.metaKey && !ev.altKey) { ev.preventDefault(); campo.focus(); campo.select(); }
  });

  document.querySelector("[data-pular]").addEventListener("click", (ev) => { ev.preventDefault(); main.focus(); });

  // coleção: o modo (grupo/local) é decidido em segundo plano; a tela se atualiza sozinha
  PZ.store.iniciar(PZ.livros.itens.map((i) => i.id));

  function rotaDoEndereco() {
    let h0 = (location.hash || "").replace(/^#/, "");
    try { h0 = decodeURIComponent(h0); } catch (e) { /* mantém como veio */ }
    return h0.startsWith("/") ? h0 : ATALHOS[h0] || "/";
  }

  PZ.ir(rotaDoEndereco(), true);
})();
