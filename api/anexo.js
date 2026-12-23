// GET /api/anexo?id=<id do print>  -> a imagem (JPEG/PNG/WebP) que acompanha um item pego. Exige o código do grupo (x-codigo).
const { consulta, motivoDoErro } = require("../lib/db");
const { responder, exigirCodigo } = require("../lib/http");

module.exports = async function handler(req, res) {
  try {
    if (req.method !== "GET") { res.setHeader("Allow", "GET"); return responder(res, 405, { erro: "metodo" }); }
    if (!(await exigirCodigo(req, res))) return;
    const bruto = new URL(req.url, "http://localhost").searchParams.get("id") || "";
    if (!/^\d{1,15}$/.test(bruto)) return responder(res, 400, { erro: "id_invalido" });
    const r = await consulta("select tipo, dados from anexos where id = $1", [Number(bruto)]);
    if (!r.rowCount) return responder(res, 404, { erro: "nao_encontrado" });
    const { tipo, dados } = r.rows[0];
    res.statusCode = 200;
    res.setHeader("Content-Type", tipo);
    res.setHeader("Content-Length", String(dados.length));
    res.setHeader("Cache-Control", "private, max-age=3600");
    res.end(dados);
  } catch (e) {
    console.error("anexo:", e.message);
    return responder(res, 500, { erro: "falha", motivo: motivoDoErro(e) });
  }
};
