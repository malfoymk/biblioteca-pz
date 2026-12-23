// GET  /api/colecao  -> { itens: { <id>: { em, por } }, escrita: boolean }
// POST /api/colecao  -> { acao: "marcar" | "desmarcar", ids: [...], nome?: "..." }  (cabeçalho x-codigo = código do grupo)
// Ler é aberto; escrever exige o código do grupo (variável COLECAO_CODIGO). Sem ela, a escrita fica desligada.
const { consulta, motivoDoErro } = require("../lib/db");
const { responder, exigirCodigo, lerCorpo, limparTexto } = require("../lib/http");

const ID_VALIDO = /^[A-Za-z0-9_.~:@+-]{1,100}$/;
const MAX_IDS_POR_PEDIDO = 400;
const MAX_LINHAS = 2000;

module.exports = async function handler(req, res) {
  try {
    if (req.method === "GET") {
      const { rows } = await consulta("select item_id, (extract(epoch from marcado_em) * 1000)::bigint as em, marcado_por from colecao");
      const itens = {};
      for (const r of rows) itens[r.item_id] = { em: Number(r.em), por: r.marcado_por };
      return responder(res, 200, { itens, escrita: Boolean(process.env.COLECAO_CODIGO) });
    }

    if (req.method === "POST") {
      if (!(await exigirCodigo(req, res))) return;

      let corpo;
      try { corpo = await lerCorpo(req); } catch (e) { return responder(res, e.status || 400, { erro: "corpo_invalido" }); }
      const acao = corpo && corpo.acao;
      const ids = corpo && Array.isArray(corpo.ids) ? [...new Set(corpo.ids)] : null;
      if ((acao !== "marcar" && acao !== "desmarcar") || !ids || !ids.length || ids.length > MAX_IDS_POR_PEDIDO || !ids.every((i) => typeof i === "string" && ID_VALIDO.test(i))) {
        return responder(res, 400, { erro: "pedido_invalido" });
      }
      const nome = limparTexto(corpo.nome, 40);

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
