#!/usr/bin/env python3
"""Extrai os livros e revistas do modpack do servidor de Project Zomboid (Build 42) para data/livros.js.

Fontes (tudo ja esta no PC):
  - servertest.ini do servidor (lista Mods=) -> quais mods estao ativos
  - Workshop do Steam (~/.steam/.../workshop/content/108600) -> scripts, traducoes e icones dos mods
  - jogo base (scripts/generated/items/literature.txt, Translate/PTBR, texturepacks/UI2.pack)
Uso: python3 extrair_livros.py   (gera ../public/data/livros.js e ../public/img/itens/*.png)
"""
import glob
import json
import os
import re
import struct
import io
import sys
from collections import Counter, defaultdict
from pathlib import Path

from PIL import Image

sys.path.insert(0, str(Path(__file__).parent))
from pzscript import parse_blocks  # noqa: E402

RAIZ = Path(__file__).resolve().parent.parent
PUBLICO = RAIZ / "public"  # o que o Vercel serve
INI = RAIZ.parent / "servidor-passo-a-passo/3-estado-atual-do-servidor/servertest.ini"
STEAM = Path.home() / ".steam/steam/steamapps"
WORKSHOP = STEAM / "workshop/content/108600"
JOGO = STEAM / "common/ProjectZomboid/projectzomboid/media"
VERSAO_JOGO = (42, 23, 0)

# --------------------------------------------------------------------------- mods ativos
def mods_ativos():
    txt = INI.read_text(encoding="utf-8")
    return re.search(r"^Mods=(.*)$", txt, re.M).group(1).split(";")


def raiz_do_mod(p):
    while os.path.basename(os.path.dirname(p)) != "mods":
        p = os.path.dirname(p)
    return p


def indexar_workshop():
    idx = {}
    for wid in os.listdir(WORKSHOP):
        padrao = [f"{WORKSHOP}/{wid}/mods/*/mod.info", f"{WORKSHOP}/{wid}/mods/*/*/mod.info"]
        for mi in sum((glob.glob(p) for p in padrao), []):
            info = open(mi, encoding="utf-8", errors="replace").read().lstrip("﻿")
            m = re.search(r"^\s*id\s*=(.*)$", info, re.M)
            nm = re.search(r"^\s*name\s*=(.*)$", info, re.M)
            if m and m.group(1).strip() not in idx:
                idx[m.group(1).strip()] = dict(wid=wid, raiz=raiz_do_mod(os.path.dirname(mi)),
                                               nome=nm.group(1).strip() if nm else m.group(1).strip())
    return idx


def pastas_media(raiz):
    """Pastas media/ que o jogo carrega: common + a maior versao <= 42.23 (+ media/ na raiz, mods antigos)."""
    out = []
    c = os.path.join(raiz, "common", "media")
    if os.path.isdir(c):
        out.append(c)
    melhor = None
    for v in os.listdir(raiz):
        if re.fullmatch(r"42(\.\d+){0,2}", v):
            t = tuple((list(map(int, v.split("."))) + [0, 0, 0])[:3])
            if t <= VERSAO_JOGO and (melhor is None or t > melhor[0]):
                melhor = (t, v)
    if melhor:
        p = os.path.join(raiz, melhor[1], "media")
        if os.path.isdir(p):
            out.append(p)
    p = os.path.join(raiz, "media")
    if os.path.isdir(p):
        out.append(p)
    return out


# --------------------------------------------------------------------------- traducoes
def ler_traducoes(media, lingua):
    """Le Translate/<lingua>/*.json (B42) e *.txt (formato Lua antigo). Retorna dict chave -> texto."""
    out = {}
    pasta = os.path.join(media, "lua/shared/Translate", lingua)
    if not os.path.isdir(pasta):
        return out
    for f in sorted(os.listdir(pasta)):
        caminho = os.path.join(pasta, f)
        try:
            if f.endswith(".json"):
                d = json.loads(open(caminho, encoding="utf-8-sig").read())
                if isinstance(d, dict):
                    out.update({k: v for k, v in d.items() if isinstance(v, str)})
            elif f.endswith(".txt"):
                t = open(caminho, encoding="utf-8", errors="replace").read()
                for k, v in re.findall(r'^\s*([\w.\-]+)\s*=\s*"((?:[^"\\]|\\.)*)"', t, re.M):
                    out[k] = v.replace('\\"', '"').replace("\\n", " ")
        except Exception:
            pass
    return out


class Tradutor:
    def __init__(self):
        self.pt = {}
        self.en = {}

    def adicionar(self, media):
        self.pt.update(ler_traducoes(media, "PTBR"))
        self.en.update(ler_traducoes(media, "EN"))
        self.__dict__.pop("_ipt", None)
        self.__dict__.pop("_ien", None)

    def _buscar(self, d, chaves):
        for k in chaves:
            if k in d:
                return d[k]
        return None

    def item(self, modulo, nome, padrao=None):
        ks = [f"{modulo}.{nome}", f"ItemName_{modulo}.{nome}", f"ItemName_{nome}"]
        return self._buscar(self.pt, ks) or self._buscar(self.en, ks) or padrao

    def _indice(self, d, cache):
        if cache not in self.__dict__:
            self.__dict__[cache] = {k.lower(): v for k, v in d.items()}
        return self.__dict__[cache]

    def receita(self, nome):
        r = nome.strip()
        sem = r.split(":")[-1]
        ks = [r, sem, f"Recipe_{r}", f"Recipe_{sem}", f"RecipeGroup_{sem}"]
        for d, cache in ((self.pt, "_ipt"), (self.en, "_ien")):
            v = self._buscar(d, ks)
            if v:
                return v
            ind = self._indice(d, cache)
            for k in ks:
                if k.lower() in ind:
                    return ind[k.lower()]
        return None

    def perk(self, nome):
        alias = {"FirstAid": "Doctor", "PlantScavenging": "Foraging", "Woodwork": "Carpentry"}
        n = alias.get(nome, nome)
        return self.pt.get(f"IGUI_perks_{n}") or self.en.get(f"IGUI_perks_{n}") or nome


# --------------------------------------------------------------------------- icones
def ler_pack(caminho, filtro):
    d = open(caminho, "rb").read()
    o = 4
    _, paginas = struct.unpack_from("<ii", d, o)
    o += 8
    out = {}
    for _ in range(paginas):
        n = struct.unpack_from("<i", d, o)[0]
        o += 4 + n
        cnt, _f = struct.unpack_from("<ii", d, o)
        o += 8
        ents = []
        for _ in range(cnt):
            n = struct.unpack_from("<i", d, o)[0]
            o += 4
            nome = d[o:o + n].decode()
            o += n
            ents.append((nome,) + struct.unpack_from("<8i", d, o))
            o += 32
        i = d.find(b"\x89PNG", o)
        png = d[i:]
        fim = png.find(b"IEND") + 8
        pagina = Image.open(io.BytesIO(png[:fim])).convert("RGBA")
        for nome, x, y, w, h, ox, oy, ow, oh in ents:
            if not filtro(nome):
                continue
            c = Image.new("RGBA", (ow, oh), (0, 0, 0, 0))
            c.paste(pagina.crop((x, y, x + w, y + h)), (ox, oy))
            out[nome] = c
        o = i + fim
    return out


class Icones:
    """Procura 'Item_<Icon>' em packs do jogo/mods e em PNGs soltos dos mods."""

    def __init__(self):
        self.packs = {}
        self.soltos = {}
        self.queremos = set()

    def pedir(self, nomes):
        self.queremos |= {f"Item_{n}" for n in nomes if n}

    def carregar(self, pastas_mods):
        filtro = lambda n: n in self.queremos
        for pk in ("UI2.pack", "UI.pack"):
            self.packs.update({k: v for k, v in ler_pack(JOGO / "texturepacks" / pk, filtro).items() if k not in self.packs})
        for media in pastas_mods:
            for pk in glob.glob(os.path.join(media, "texturepacks", "*.pack")):
                try:
                    for k, v in ler_pack(pk, filtro).items():
                        self.packs.setdefault(k, v)
                except Exception:
                    pass
            base = os.path.join(media, "textures")
            for png in glob.glob(os.path.join(base, "**", "*.png"), recursive=True):
                rel = os.path.relpath(png, base)[:-4].replace(os.sep, "/")
                if rel.startswith("Item_"):
                    self.soltos.setdefault(rel, png)
                    self.soltos.setdefault(Path(png).stem, png)

    def obter(self, icon):
        for k in (f"Item_{icon}", f"Item_{os.path.basename(icon)}"):
            if k in self.soltos:
                return Image.open(self.soltos[k]).convert("RGBA")
            if k in self.packs:
                return self.packs[k]
        return None


# --------------------------------------------------------------------------- series de revistas
SERIES = {
    "SmithingMag": "Ferraria", "CookingMag": "Culinária", "ElectronicsMag": "Eletrônica", "ArmorMag": "Armaduras",
    "EngineerMagazine": "Engenharia", "FarmingMag": "Agricultura", "GlassmakingMag": "Vidraria", "HuntingMag": "Caça",
    "MechanicMag": "Mecânica", "MetalworkMag": "Soldagem e metal", "TailoringMag": "Costura", "TrickMag": "Truques e espionagem",
    "WeaponMag": "Armas e luta", "MasonryMag": "Alvenaria", "PotteryMag": "Cerâmica", "CarpentryMag": "Carpintaria",
    "FishingMag": "Pesca", "FirstAidMag": "Primeiros socorros", "HerbalistMag": "Ervas e plantas",
    "HempMag": "Cânhamo", "KeyMag": "Chaves", "KnittingMag": "Tricô", "PrimitiveToolMag": "Ferramentas primitivas",
    "RadioMag": "Rádio", "NutritionistMag": "Nutrição",
}


def serie_de(nome, modulo):
    for pref, rot in SERIES.items():
        if nome.startswith(pref):
            return rot
    return None


# --------------------------------------------------------------------------- coleta
def eh_literatura(p):
    return "literature" in (p.get("ItemType") or p.get("Type") or "").lower()


def coletar(pasta_scripts_lista):
    itens = {}
    for f in pasta_scripts_lista:
        try:
            t = open(f, encoding="utf-8", errors="replace").read()
        except Exception:
            continue
        if not re.search(r"literature", t, re.I):
            continue
        for modulo, tipo, nome, p, _ch in parse_blocks(t):
            if tipo == "item" and eh_literatura(p):
                itens[f"{modulo}.{nome}"] = (modulo, nome, p, f)
    return itens


def lista_scripts(media):
    return glob.glob(os.path.join(media, "scripts", "**", "*.txt"), recursive=True)


def classificar(nome, p):
    cat = p.get("DisplayCategory", "")
    if "BagSeed" in nome or cat == "Gardening":
        return None  # sementes nao sao livros
    if p.get("SkillTrained"):
        return "habilidade"
    if p.get("LearnedRecipes") or p.get("TeachedRecipes"):
        return "receitas"
    if cat == "RecipeResource":
        return "esquema"  # plantas/moldes/recortes que dao receita aleatoria (OnCreate)
    if cat == "Literature":
        return "leitura"
    return None  # Junk (documentos, cartoes...), Memento (fotos...), etc.


def main():
    idx = indexar_workshop()
    ativos = mods_ativos()
    trad = Tradutor()
    trad.adicionar(str(JOGO))
    registros = []  # (fonte_id, fonte_nome, wid, modulo, nome, props, script)
    pastas_todas = []

    # jogo base
    base = coletar([str(JOGO / "scripts/generated/items/literature.txt")])
    for k, (modulo, nome, p, f) in base.items():
        registros.append(("base", "Jogo base", None, modulo, nome, p))

    # mods
    nomes_mods = {}
    for mid in ativos:
        if mid not in idx:
            continue
        info = idx[mid]
        nomes_mods[mid] = info["nome"]
        for media in pastas_media(info["raiz"]):
            pastas_todas.append(media)
            trad.adicionar(media)
        achados = {}
        for media in pastas_media(info["raiz"]):
            achados.update(coletar(lista_scripts(media)))
        for k, (modulo, nome, p, f) in achados.items():
            registros.append((mid, info["nome"], info["wid"], modulo, nome, p))

    # classificar
    brutos = []
    for fonte, fonte_nome, wid, modulo, nome, p in registros:
        tipo = classificar(nome, p)
        if tipo is None:
            continue
        brutos.append(dict(fonte=fonte, fonte_nome=fonte_nome, wid=wid, modulo=modulo, nome=nome, p=p, tipo=tipo))
    return brutos, trad, pastas_todas, nomes_mods


# nomes genericos do jogo base: titulo aleatorio no loot, nao da para "ter" um especifico
GENERICOS = {"Livro", "Revista", "Livro de Capa Mole", "Livro Encadernado em Couro", "Jornal", "Jornal Velho",
             "Folha de Papel", "Papel Quadriculado", "Bloco de Notas", "Caderno"}
ROMANOS = {"I": 1, "II": 2, "III": 3, "IV": 4, "V": 5, "VI": 6, "VII": 7, "VIII": 8, "IX": 9, "X": 10}


def humanizar(r):
    r = r.split(":")[-1].strip()
    r = re.sub(r"^[A-Z]{2,}_", "", r)
    r = r.replace("_", " ")
    r = re.sub(r"(?<=[a-z])(?=[A-Z])", " ", r)
    return r.strip()


def num_final(nome):
    m = re.search(r"(\d+)$", nome)
    return int(m.group(1)) if m else 0


def montar():
    brutos, trad, pastas, nomes_mods = main()
    ic = Icones()

    def icone_de(p):
        icon = (p.get("Icon") or (p.get("IconsForTexture") or "").split(";")[0] or "").strip()
        return icon or None

    for b in brutos:
        n = icone_de(b["p"])
        ic.pedir([n, os.path.basename(n) if n else None])
    ic.carregar(pastas)

    itens = {}
    vistos_nome = {}
    genericos = 0  # leitura do jogo base com titulo aleatorio (nao da para "ter" um especifico)
    for b in brutos:
        p, nome, modulo = b["p"], b["nome"], b["modulo"]
        iid = f"{modulo}.{nome}"
        if iid in itens:
            continue
        titulo = trad.item(modulo, nome, p.get("DisplayName")) or humanizar(nome)
        tipo = b["tipo"]
        base = b["fonte"] == "base"
        if tipo == "leitura":
            if base and titulo in GENERICOS:
                genericos += 1
                continue
            if base and not re.search(r"revista|hottiez|quadrinhos|manual|cat[aá]logo|lista|livro|di[aá]rio", titulo, re.I):
                continue
            if base:  # mesmo titulo em ids diferentes: um registro so
                if titulo in vistos_nome:
                    itens[vistos_nome[titulo]]["ids_extras"].append(iid)
                    continue
        if tipo == "leitura" and not base and not p.get("DisplayName") and titulo == humanizar(nome):
            pass
        reg = dict(id=iid, nome=titulo, fonte=b["fonte"], fonte_nome=("Jogo base" if base else b["fonte_nome"]),
                   wid=b["wid"], tipo=tipo, ids_extras=[])
        pag = p.get("NumberOfPages")
        if pag and pag.isdigit():
            reg["paginas"] = int(pag)
        if tipo == "habilidade":
            sk = p["SkillTrained"].strip()
            reg["grupo"] = trad.perk(sk)
            reg["habilidade_id"] = sk
            lv = int(p.get("LvlSkillTrained") or 1)
            nl = int(p.get("NumLevelsTrained") or 1)
            reg["niveis"] = [lv, lv + nl - 1]
            reg["ordem"] = lv
        elif tipo in ("receitas", "esquema"):
            if base:
                reg["grupo"] = serie_de(nome, modulo) or ("Esquemas e moldes" if tipo == "esquema" else "Outras revistas")
            else:
                reg["grupo"] = b["fonte_nome"]
            reg["ordem"] = num_final(nome)
            rs = [r.strip() for r in (p.get("LearnedRecipes") or p.get("TeachedRecipes") or "").split(";") if r.strip()]
            nomes_r = []
            for r in rs:
                n = trad.receita(r) or humanizar(r)
                if n not in nomes_r:
                    nomes_r.append(n)
            if nomes_r:
                reg["ensina"] = nomes_r
        elif tipo == "leitura":
            if "ExtensiveHealth" in b["fonte"]:
                reg["tipo"] = "folheto"
                reg["grupo"] = "Folhetos e guias médicos (EHR)"
            elif base:
                reg["grupo"] = "Leitura avulsa do jogo base"
            else:
                reg["grupo"] = b["fonte_nome"]
            reg["ordem"] = 0
        if tipo == "leitura" and base:
            vistos_nome[titulo] = iid
        nome_icone = icone_de(p)
        reg["_icone"] = nome_icone
        itens[iid] = reg

    # icones -> PNG
    saida = PUBLICO / "img/itens"
    saida.mkdir(parents=True, exist_ok=True)
    faltam = []
    for reg in itens.values():
        nome_icone = reg.pop("_icone")
        reg["icone"] = None
        if not nome_icone:
            faltam.append(reg["id"])
            continue
        im = ic.obter(nome_icone)
        if im is None:
            faltam.append(f'{reg["id"]} ({nome_icone})')
            continue
        arq = re.sub(r"[^\w.\-]", "_", os.path.basename(nome_icone)) + ".png"
        im.save(saida / arq)
        reg["icone"] = f"img/itens/{arq}"
    for reg in itens.values():
        if not reg["ids_extras"]:
            reg.pop("ids_extras")

    lista = sorted(itens.values(), key=lambda r: (r["tipo"], r.get("grupo", ""), r.get("ordem", 0), r["nome"]))
    fontes = Counter(r["fonte"] for r in lista)
    meta = dict(gerado=__import__("datetime").date.today().isoformat(), jogo="42.23", genericos=genericos,
                fontes=[dict(id=f, nome=("Jogo base" if f == "base" else nomes_mods.get(f, f)), n=n,
                             wid=next((r["wid"] for r in lista if r["fonte"] == f), None))
                        for f, n in sorted(fontes.items(), key=lambda x: (x[0] != "base", -x[1]))])
    saida_js = PUBLICO / "data/livros.js"
    saida_js.write_text("window.LIVROS = " + json.dumps(dict(meta=meta, itens=lista), ensure_ascii=False, indent=1) + ";\n",
                        encoding="utf-8")
    print("itens:", len(lista), dict(Counter(r["tipo"] for r in lista)))
    print("por fonte:", {m["nome"]: m["n"] for m in meta["fontes"]})
    print("sem icone:", len(faltam), faltam[:40])
    return lista


if __name__ == "__main__":
    montar()
