// GET  /api/colecao  -> { itens: { <id>: { em, por } }, escrita: boolean }
// POST /api/colecao  -> { acao: "marcar" | "desmarcar", ids: [...], nome?: "..." }  (cabeçalho x-codigo = código do grupo)
// Ler é aberto; escrever exige o código do grupo (variável COLECAO_CODIGO). Sem ela, a escrita fica desligada.
const crypto = require("crypto");
const { consulta, motivoDoErro } = require("../lib/db");

const ID_VALIDO = /^[A-Za-z0-9_.~:@+-]{1,100}$/;
const MAX_IDS_POR_PEDIDO = 400;
const MAX_LINHAS = 2000;
const MAX_CORPO = 64 * 1024;

const sha = (s) => crypto.createHash("sha256").update(String(s)).digest();
function codigoConfere(enviado) {
  const real = process.env.COLECAO_CODIGO;
  if (!real) return false;
  return crypto.timingSafeEqual(sha(enviado || ""), sha(real));
}

function responder(res, status, corpo) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(corpo));
}

async function lerCorpo(req) {
  if (req.body !== undefined && req.body !== null && req.body !== "") {
    return typeof req.body === "string" ? JSON.parse(req.body) : req.body; // o Vercel já entrega parseado
  }
  let tamanho = 0;
  const partes = [];
  for await (const p of req) {
    tamanho += p.length;
    if (tamanho > MAX_CORPO) throw Object.assign(new Error("corpo grande"), { status: 413 });
    partes.push(p);
  }
  return JSON.parse(Buffer.concat(partes).toString("utf8") || "{}");
}

function limparNome(n) {
  if (typeof n !== "string") return null;
  const t = n.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 40);
  return t || null;
}

const espera = (ms) => new Promise((r) => setTimeout(r, ms));

module.exports = async function handler(req, res) {
  try {
    if (req.method === "GET") {
      const { rows } = await consulta("select item_id, (extract(epoch from marcado_em) * 1000)::bigint as em, marcado_por from colecao");
      const itens = {};
      for (const r of rows) itens[r.item_id] = { em: Number(r.em), por: r.marcado_por };
      return responder(res, 200, { itens, escrita: Boolean(process.env.COLECAO_CODIGO) });
    }

    if (req.method === "POST") {
      if (!process.env.COLECAO_CODIGO) return responder(res, 503, { erro: "escrita_desabilitada" });
      if (!codigoConfere(req.headers["x-codigo"])) {
        await espera(600); // freia tentativa em série
        return responder(res, 401, { erro: "codigo_invalido" });
      }

      let corpo;
      try { corpo = await lerCorpo(req); } catch (e) { return responder(res, e.status || 400, { erro: "corpo_invalido" }); }
      const acao = corpo && corpo.acao;
      const ids = corpo && Array.isArray(corpo.ids) ? [...new Set(corpo.ids)] : null;
      if ((acao !== "marcar" && acao !== "desmarcar") || !ids || !ids.length || ids.length > MAX_IDS_POR_PEDIDO || !ids.every((i) => typeof i === "string" && ID_VALIDO.test(i))) {
        return responder(res, 400, { erro: "pedido_invalido" });
      }
      const nome = limparNome(corpo.nome);

      let resultado;
      if (acao === "marcar") {
        const { rows } = await consulta("select count(*)::int as n from colecao");
        if (rows[0].n + ids.length > MAX_LINHAS) return responder(res, 409, { erro: "limite" });
        resultado = await consulta(
          `with novos as (
             insert into colecao (item_id, marcado_por) select unnest($1::text[]), $2
             on conflict (item_id) do nothing returning item_id)
           insert into colecao_historico (item_id, acao, por) select item_id, 'marcar', $2 from novos returning item_id`,
          [ids, nome]);
      } else {
        resultado = await consulta(
          `with apagados as (delete from colecao where item_id = any($1::text[]) returning item_id)
           insert into colecao_historico (item_id, acao, por) select item_id, 'desmarcar', $2 from apagados returning item_id`,
          [ids, nome]);
      }
      return responder(res, 200, { ok: true, alterados: resultado.rowCount });
    }

    res.setHeader("Allow", "GET, POST");
    return responder(res, 405, { erro: "metodo" });
  } catch (e) {
    console.error("colecao:", e.message);
    return responder(res, 500, { erro: "falha", motivo: motivoDoErro(e) });
  }
};
