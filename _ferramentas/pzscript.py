"""Parser minimo dos scripts do Project Zomboid (module X { item Y { k = v, ... } })."""
import re

def strip_comments(t):
    t = re.sub(r"/\*.*?\*/", "", t, flags=re.S)
    t = re.sub(r"(?m)//.*$", "", t)
    return t

def parse_blocks(text):
    """Retorna lista de (module, kind, name, props, children) de blocos de primeiro nivel dentro de modulos."""
    text = strip_comments(text)
    pos = 0
    n = len(text)
    out = []

    def skip_ws(p):
        while p < n and text[p] in " \t\r\n":
            p += 1
        return p

    def parse_body(p):
        """p logo apos '{'. Retorna (props, children, novo_p)."""
        props = {}
        children = []
        while True:
            p = skip_ws(p)
            if p >= n:
                return props, children, p
            if text[p] == "}":
                return props, children, p + 1
            # le ate '=' ou '{' ou ',' ou '}'
            m = re.compile(r"[^={},]+").match(text, p)
            if not m:
                p += 1
                continue
            head = m.group(0).strip()
            q = m.end()
            if q < n and text[q] == "=":
                # valor ate ',' no nivel 0 ou '}' final
                q += 1
                v0 = q
                depth = 0
                while q < n:
                    c = text[q]
                    if c == "{":
                        depth += 1
                    elif c == "}":
                        if depth == 0:
                            break
                        depth -= 1
                    elif c == "," and depth == 0:
                        break
                    q += 1
                props[head] = text[v0:q].strip()
                if q < n and text[q] == ",":
                    q += 1
                p = q
            elif q < n and text[q] == "{":
                cp, cc, p = parse_body(q + 1)
                children.append((head, cp, cc))
            else:
                p = q + 1 if q < n and text[q] == "," else q
                if q < n and text[q] == "}":
                    p = q
        return props, children, p

    # modulos
    for mm in re.finditer(r"\bmodule\s+([\w.\-]+)\s*\{", text):
        pass
    p = 0
    while True:
        m = re.compile(r"\bmodule\s+([\w.\-]+)\s*\{").search(text, p)
        if not m:
            break
        module = m.group(1)
        p = m.end()
        # corpo do modulo: blocos
        while True:
            p = skip_ws(p)
            if p >= n or text[p] == "}":
                p += 1
                break
            m2 = re.compile(r"(\w+)\s+([^\s{]+)\s*\{").match(text, p)
            if not m2:
                m3 = re.compile(r"imports\s*\{").match(text, p)
                if m3:
                    _, _, p = parse_body(m3.end())
                    continue
                # pular linha
                q = text.find("\n", p)
                p = q + 1 if q >= 0 else n
                continue
            kind, name = m2.group(1), m2.group(2)
            props, children, p = parse_body(m2.end())
            out.append((module, kind, name, props, children))
    return out
