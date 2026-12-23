#!/usr/bin/env python3
"""Converte os tutoriais em PDF (A-Life, EHR, LiveWire) em dados para a aplicacao web (data/tutoriais.js).

O conteudo vem do mesmo HTML que gerou cada PDF:
  - EHR e LiveWire: _build/*.html (salvos pelos geradores)
  - A-Life: gerar_tutorial_alife.montar() (o gerador so grava o PDF, entao o HTML e remontado)
As imagens embutidas (data URI) viram arquivos em img/tut/.
Uso: python3 extrair_tutoriais.py
"""
import base64
import hashlib
import json
import re
import sys
from pathlib import Path

from bs4 import BeautifulSoup

RAIZ = Path(__file__).resolve().parent.parent
SERVIDOR = RAIZ.parent
PUBLICO = RAIZ / "public"  # o que o Vercel serve
IMG = PUBLICO / "img/tut"
IMG.mkdir(parents=True, exist_ok=True)

FONTES = {
    "alife": dict(titulo="Project A-Life", pdf="/home/malfoy/Documentos/tutorial-alife.pdf", cor="#3b82c4", cor2="#1e5a96"),
    "ehr": dict(titulo="Extensive Health Rework Evolved", html=SERVIDOR / "ehr-tutorial/_build/ehr.html",
                pdf="/home/malfoy/Documentos/tutorial-ehr.pdf", cor="#e0314b", cor2="#a30f27"),
    "livewire": dict(titulo="LiveWire", html=SERVIDOR / "_build/lw.html",
                     pdf="/home/malfoy/Documentos/tutorial-livewire.pdf", cor="#f59e0b", cor2="#b45309"),
}


def slug(t):
    t = re.sub(r"<[^>]+>", "", t).lower()
    for a, b in zip("áàâãäéèêëíìîïóòôõöúùûüç", "aaaaaeeeeiiiiooooouuuuc"):
        t = t.replace(a, b)
    return re.sub(r"[^a-z0-9]+", "-", t).strip("-")[:60] or "x"


def salvar_imagens(soup, prefixo):
    """Troca src='data:...' por arquivo em img/tut/ (deduplicado por hash). Retorna lista de arquivos usados."""
    usados = []
    for im in soup.find_all("img"):
        src = im.get("src", "")
        m = re.match(r"data:image/(\w+);base64,(.*)", src, re.S)
        if not m:
            continue
        ext = {"jpeg": "jpg"}.get(m.group(1), m.group(1))
        dados = base64.b64decode(m.group(2))
        h = hashlib.sha1(dados).hexdigest()[:10]
        nome = f"{prefixo}-{h}.{ext}"
        if not (IMG / nome).exists():
            (IMG / nome).write_bytes(dados)
        im["src"] = f"img/tut/{nome}"
        im["loading"] = "lazy"
        im["decoding"] = "async"
        if not im.get("alt"):
            im["alt"] = ""
        # largura vem do PDF (px); no site so limitamos pelo container
        st = im.get("style", "")
        mw = re.search(r"width:(\d+)px", st)
        if mw:
            im["data-w"] = mw.group(1)
        if im.get("width"):
            im["data-w"] = im["width"]
            del im["width"]
        if "style" in im.attrs:
            del im["style"]
        usados.append(nome)
    return usados


def texto_de(el):
    return re.sub(r"\s+", " ", el.get_text(" ", strip=True))


def estruturar_capitulo(num, titulo, elementos, prefixo):
    """elementos: lista de Tags do capitulo. Gera ids nos h2/h3 e retorna dict."""
    secoes = []
    usados = set()
    for el in elementos:
        for h in ([el] if el.name in ("h2", "h3") else []) + el.find_all(["h2", "h3"]):
            base = slug(h.get_text())
            sid, n = base, 2
            while sid in usados:
                sid, n = f"{base}-{n}", n + 1
            usados.add(sid)
            h["id"] = f"{prefixo}-{num}-{sid}"
            if h.name == "h2":
                secoes.append(dict(id=h["id"], titulo=texto_de(h)))
    html = "".join(str(e) for e in elementos)
    texto = " ".join(texto_de(e) for e in elementos)
    return dict(id=f"{prefixo}-{num}", n=num, titulo=titulo, secoes=secoes, html=html, texto=texto)


# --------------------------------------------------------------------------- EHR / LiveWire
def do_html_tema(tid, cfg):
    soup = BeautifulSoup(Path(cfg["html"]).read_text(encoding="utf-8"), "lxml")
    body = soup.body
    salvar_imagens(body, tid)
    filhos = [c for c in body.find_all(recursive=False)]

    capa = next(c for c in filhos if "capa" in (c.get("class") or []))
    sobre = next(c for c in filhos if "sobre" in (c.get("class") or []))
    poster = capa.select_one(".poster img")
    chips = [dict(k=c.small.get_text(strip=True), v=c.span.get_text(strip=True)) for c in capa.select(".chip")]
    info = [dict(k=r.select_one(".ik").get_text(" ", strip=True), v=r.select_one(".iv").decode_contents())
            for r in sobre.select(".info .ir")]
    nota = sobre.select_one(".box")
    rodape = body.select_one("p.peq")

    capitulos = []
    atual = None
    for el in filhos:
        cls = el.get("class") or []
        if el.name == "section" and "cap" in cls:
            if atual:
                capitulos.append(atual)
            n = el.select_one(".cn b").get_text(strip=True)
            atual = dict(n=n, titulo=el.h1.get_text(" ", strip=True), els=[])
        elif atual is not None and "quebra" not in cls:
            atual["els"].append(el)
    if atual:
        capitulos.append(atual)

    caps = []
    for c in capitulos:
        # remove a nota de rodape do documento (aparece no ultimo capitulo)
        els = [e for e in c["els"] if not (e.name == "p" and "peq" in (e.get("class") or []))]
        # paragrafos vazios do gerador
        els = [e for e in els if not (e.name == "p" and not e.get_text(strip=True) and not e.find("img"))]
        caps.append(estruturar_capitulo(c["n"], c["titulo"], els, tid))
    return dict(
        id=tid, titulo=capa.select_one("h1").get_text(strip=True), subtitulo=capa.select_one(".sub").get_text(strip=True),
        selo=capa.select_one(".selo").get_text(strip=True), capa=poster["src"] if poster else None,
        chips=chips, info=info, nota=nota.decode_contents() if nota else "",
        rodape=rodape.get_text(strip=True) if rodape else "", capitulos=caps)


# --------------------------------------------------------------------------- A-Life
def do_alife(tid, cfg):
    sys.path.insert(0, str(SERVIDOR))
    import gerar_tutorial_alife as g  # noqa: E402
    soup = BeautifulSoup("<body>" + g.montar() + "</body>", "lxml")
    body = soup.body
    salvar_imagens(body, tid)

    # caixas (tabelas de uma celula com borda colorida) -> div.box
    rotulos = {"c0392b": ("aviso", "ATENÇÃO"), "1e8449": ("dica", "DICA"), "b7950b": ("nota", "NOTA")}
    for t in body.find_all("table"):
        st = (t.get("style") or "").lower()
        m = re.search(r"border:1px solid #([0-9a-f]{6})", st)
        if m and m.group(1) in rotulos:
            tipo, rot = rotulos[m.group(1)]
            td = t.find("td")
            novo = soup.new_tag("div", attrs={"class": f"box {tipo}"})
            pill = soup.new_tag("span", attrs={"class": "pill"})
            pill.string = rot
            corpo = soup.new_tag("div", attrs={"class": "bbody"})
            corpo.append(BeautifulSoup(td.decode_contents(), "lxml").body or "")
            corpo.body.unwrap() if corpo.body else None
            novo.append(pill)
            novo.append(corpo)
            t.replace_with(novo)
    for t in body.find_all("table"):
        t["class"] = ["t"]
        for a in ("width", "cellpadding", "style", "border"):
            t.attrs.pop(a, None)
        for th in t.find_all("th"):
            th.attrs.pop("width", None)
        # primeira linha de <th> vira thead
        tr0 = t.find("tr")
        if tr0 and tr0.find("th"):
            thead = soup.new_tag("thead")
            tr0.extract()
            thead.append(tr0)
            t.insert(0, thead)

    filhos = [c for c in body.find_all(recursive=False)]
    capa_i = next(i for i, c in enumerate(filhos) if c.name == "h1" and "capa" in (c.get("class") or []))
    h1s = [i for i, c in enumerate(filhos) if c.name == "h1" and "capa" not in (c.get("class") or [])]

    poster = filhos[0].find("img") if filhos[0].find("img") else None
    subtitulo = texto_de(filhos[capa_i + 1])
    info_tab = filhos[capa_i + 2]
    info = [dict(k=tr.find_all("td")[0].get_text(" ", strip=True), v=tr.find_all("td")[1].decode_contents())
            for tr in info_tab.find_all("tr") if len(tr.find_all("td")) == 2]
    nota = filhos[capa_i + 3]

    caps = []
    for k, i in enumerate(h1s):
        fim = h1s[k + 1] if k + 1 < len(h1s) else len(filhos)
        titulo = filhos[i].get_text(" ", strip=True)
        m = re.match(r"(\d+)\.\s*(.*)", titulo)
        n = m.group(1).zfill(2) if m else str(k + 1).zfill(2)
        caps.append(estruturar_capitulo(n, m.group(2) if m else titulo, filhos[i + 1:fim], tid))
    return dict(
        id=tid, titulo="Project A-Life", subtitulo=subtitulo, selo="NPCs E MUNDO VIVO",
        capa=poster["src"] if poster else None,
        chips=[dict(k="Workshop", v="3803984183"), dict(k="Versão", v="1.5.6"), dict(k="Requer", v="Build 42.23+"),
               dict(k="Capítulos", v=str(len(caps)))],
        info=info, nota=nota.decode_contents() if nota else "", rodape="", capitulos=caps)


def main():
    saida = []
    for tid, cfg in FONTES.items():
        d = do_alife(tid, cfg) if tid == "alife" else do_html_tema(tid, cfg)
        d["cor"], d["cor2"], d["pdf"] = cfg["cor"], cfg["cor2"], cfg["pdf"]
        d["paginas"] = int(re.search(r"Pages:\s+(\d+)", __import__("subprocess").run(
            ["pdfinfo", cfg["pdf"]], capture_output=True, text=True).stdout).group(1))
        saida.append(d)
        print(f'{tid}: {len(d["capitulos"])} capitulos, {sum(len(c["html"]) for c in d["capitulos"])//1024} KB de html')
    (PUBLICO / "data/tutoriais.js").write_text(
        "window.TUTORIAIS = " + json.dumps(saida, ensure_ascii=False) + ";\n", encoding="utf-8")
    tot = sum(f.stat().st_size for f in IMG.iterdir())
    print("imagens:", len(list(IMG.iterdir())), f"{tot/1e6:.1f} MB")


if __name__ == "__main__":
    main()
