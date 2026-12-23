// Lista de pedidos do grupo. Tudo exige o código do grupo (x-codigo), inclusive ler: os prints podem mostrar onde ficam as bases.
//
// GET  /api/pedidos -> { pedidos: [ { id, nome, criado_por, criado_em, itens: [ { id, item_id, nome, quantidade,
//                                     pego, pego_por, pego_em, nota, anexo } ] } ] }      (anexo = id do print, ou null)
// POST /api/pedidos -> { acao, ...dados, por? }
//   criar_pedido     { nome, itens?: [ { item_id?, nome, quantidade? } ] }
//   renomear_pedido  { id, nome }
//   apagar_pedido    { id }
//   adicionar_itens  { pedido_id, itens: [ { item_id?, nome, quantidade? } ] }
//   remover_item     { id }
//   marcar_pego      { id, imagem: { dados: <base64 de JPEG/PNG/WebP> }, nota? }   (o print é obrigatório)
//   desmarcar_pego   { id }                                                         (apaga o print)
const { consulta, transacao, motivoDoErro } = require("../lib/db");
const { responder, exigirCodigo, lerCorpo, limparTexto, erro } = require("../lib/http");

const MAX_PEDIDOS = 200;
const MAX_ITENS_POR_PEDIDO = 100;
const MAX_ITENS_POR_PEDIDO_NOVO = 50;
const MAX_IMAGEM = 1_500_000; // bytes depois de decodificar (o site reduz o print antes de enviar)
const MAX_CORPO = 3_000_000; // o limite do Vercel para o corpo é 4,5 MB
const ID_CATALOGO = /^[A-Za-z0-9_.~:@+-]{1,100}$/;

const inteiro = (v) => (Number.isSafeInteger(v) ? v : typeof v === "string" && /^\d{1,15}$/.test(v) ? Number(v) : null);

function itemValido(x) {
  if (!x || typeof x !== "object") throw erro(400, "item_invalido");
  const nome = limparTexto(x.nome, 100);
  if (!nome) throw erro(400, "item_invalido");
  let itemId = null;
  if (x.item_id !== undefined && x.item_id !== null && x.item_id !== "") {
    if (typeof x.item_id !== "string" || !ID_CATALOGO.test(x.item_id)) throw erro(400, "item_invalido");
    itemId = x.item_id;
  }
  const quantidade = x.quantidade === undefined || x.quantidade === null ? 1 : inteiro(x.quantidade);
  if (quantidade === null || quantidade < 1 || quantidade > 999) throw erro(400, "quantidade_invalida");
  return { item_id: itemId, nome, quantidade };
}

function listaDeItens(itens, max) {
  if (!Array.isArray(itens) || itens.length > max) throw erro(400, "itens_invalidos");
  return itens.map(itemValido);
}

/** Tipo da imagem pelos primeiros bytes (não confia no que o cliente diz). */
function tipoDaImagem(b) {
  if (b.length > 12 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length > 12 && b[0] === 0x89 && b.toString("latin1", 1, 4) === "PNG") return "image/png";
  if (b.length > 12 && b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP") return "image/webp";
  return null;
}

async function listar() {
  const [p, i] = await Promise.all([
    consulta("select id, nome, criado_por, (extract(epoch from criado_em) * 1000)::bigint as criado_em from pedidos order by id desc"),
    consulta(`select i.id, i.pedido_id, i.item_id, i.nome, i.quantidade, i.pego, i.pego_por,
                     (extract(epoch from i.pego_em) * 1000)::bigint as pego_em, i.nota, a.id as anexo
                from pedido_itens i left join anexos a on a.item_id = i.id order by i.id`),
  ]);
  const porPedido = new Map(p.rows.map((r) => [r.id, { id: Number(r.id), nome: r.nome, criado_por: r.criado_por, criado_em: Number(r.criado_em), itens: [] }]));
  for (const r of i.rows) {
    const ped = porPedido.get(r.pedido_id);
    if (ped) ped.itens.push({ id: Number(r.id), item_id: r.item_id, nome: r.nome, quantidade: r.quantidade, pego: r.pego, pego_por: r.pego_por, pego_em: r.pego_em ? Number(r.pego_em) : null, nota: r.nota, anexo: r.anexo ? Number(r.anexo) : null });
  }
  return { pedidos: [...porPedido.values()] };
}

const ACOES = {
  async criar_pedido({ corpo, por }) {
    const nome = limparTexto(corpo.nome, 80);
    if (!nome) throw erro(400, "nome_invalido");
    const itens = corpo.itens === undefined ? [] : listaDeItens(corpo.itens, MAX_ITENS_POR_PEDIDO_NOVO);
    return transacao(async (q) => {
      const n = await q("select count(*)::int as n from pedidos");
      if (n.rows[0].n >= MAX_PEDIDOS) throw erro(409, "limite");
      const novo = await q("insert into pedidos (nome, criado_por) values ($1, $2) returning id", [nome, por]);
      const id = Number(novo.rows[0].id);
      for (const it of itens) await q("insert into pedido_itens (pedido_id, item_id, nome, quantidade) values ($1, $2, $3, $4)", [id, it.item_id, it.nome, it.quantidade]);
      return { ok: true, id };
    });
  },

  async renomear_pedido({ corpo }) {
    const id = inteiro(corpo.id);
    const nome = limparTexto(corpo.nome, 80);
    if (id === null || !nome) throw erro(400, "pedido_invalido");
    const r = await consulta("update pedidos set nome = $2 where id = $1", [id, nome]);
    if (!r.rowCount) throw erro(404, "pedido_inexistente");
    return { ok: true };
  },

  async apagar_pedido({ corpo }) {
    const id = inteiro(corpo.id);
    if (id === null) throw erro(400, "pedido_invalido");
    const r = await consulta("delete from pedidos where id = $1", [id]); // itens e prints saem junto (cascade)
    if (!r.rowCount) throw erro(404, "pedido_inexistente");
    return { ok: true };
  },

  async adicionar_itens({ corpo }) {
    const pedidoId = inteiro(corpo.pedido_id);
    if (pedidoId === null) throw erro(400, "pedido_invalido");
    const itens = listaDeItens(corpo.itens, MAX_ITENS_POR_PEDIDO);
    if (!itens.length) throw erro(400, "itens_invalidos");
    return transacao(async (q) => {
      const ped = await q("select id from pedidos where id = $1 for update", [pedidoId]);
      if (!ped.rowCount) throw erro(404, "pedido_inexistente");
      const n = await q("select count(*)::int as n from pedido_itens where pedido_id = $1", [pedidoId]);
      if (n.rows[0].n + itens.length > MAX_ITENS_POR_PEDIDO) throw erro(409, "limite");
      for (const it of itens) await q("insert into pedido_itens (pedido_id, item_id, nome, quantidade) values ($1, $2, $3, $4)", [pedidoId, it.item_id, it.nome, it.quantidade]);
      return { ok: true };
    });
  },

  async remover_item({ corpo }) {
    const id = inteiro(corpo.id);
    if (id === null) throw erro(400, "item_invalido");
    const r = await consulta("delete from pedido_itens where id = $1", [id]);
    if (!r.rowCount) throw erro(404, "item_inexistente");
    return { ok: true };
  },

  async marcar_pego({ corpo, por }) {
    const id = inteiro(corpo.id);
    if (id === null) throw erro(400, "item_invalido");
    const dados = corpo.imagem && corpo.imagem.dados;
    if (typeof dados !== "string" || !dados) throw erro(400, "print_obrigatorio");
    if (dados.length > MAX_IMAGEM * 1.4) throw erro(413, "imagem_grande");
    if (!/^[A-Za-z0-9+/=\s]+$/.test(dados)) throw erro(400, "imagem_invalida");
    const buf = Buffer.from(dados, "base64");
    if (!buf.length || buf.length > MAX_IMAGEM) throw erro(413, "imagem_grande");
    const tipo = tipoDaImagem(buf);
    if (!tipo) throw erro(400, "imagem_invalida");
    const nota = limparTexto(corpo.nota, 200);
    return transacao(async (q) => {
      const r = await q("update pedido_itens set pego = true, pego_por = $2, pego_em = now(), nota = $3 where id = $1", [id, por, nota]);
      if (!r.rowCount) throw erro(404, "item_inexistente");
      await q(`insert into anexos (item_id, tipo, dados) values ($1, $2, $3)
               on conflict (item_id) do update set tipo = excluded.tipo, dados = excluded.dados, criado_em = now()`, [id, tipo, buf]);
      return { ok: true };
    });
  },

  async desmarcar_pego({ corpo }) {
    const id = inteiro(corpo.id);
    if (id === null) throw erro(400, "item_invalido");
    return transacao(async (q) => {
      const r = await q("update pedido_itens set pego = false, pego_por = null, pego_em = null, nota = null where id = $1", [id]);
      if (!r.rowCount) throw erro(404, "item_inexistente");
      await q("delete from anexos where item_id = $1", [id]);
      return { ok: true };
    });
  },
};

module.exports = async function handler(req, res) {
  try {
    if (req.method !== "GET" && req.method !== "POST") {
      res.setHeader("Allow", "GET, POST");
      return responder(res, 405, { erro: "metodo" });
    }
    if (!(await exigirCodigo(req, res))) return;

    if (req.method === "GET") return responder(res, 200, await listar());

    let corpo;
    try { corpo = await lerCorpo(req, MAX_CORPO); } catch (e) { return responder(res, e.status || 400, { erro: "corpo_invalido" }); }
    if (!corpo || typeof corpo !== "object") return responder(res, 400, { erro: "corpo_invalido" });
    const acao = ACOES[corpo.acao];
    if (!Object.prototype.hasOwnProperty.call(ACOES, corpo.acao) || typeof acao !== "function") return responder(res, 400, { erro: "acao_invalida" });
    return responder(res, 200, await acao({ corpo, por: limparTexto(corpo.por, 40) }));
  } catch (e) {
    if (e && e.status && e.codigo) return responder(res, e.status, { erro: e.codigo });
    console.error("pedidos:", e.message);
    return responder(res, 500, { erro: "falha", motivo: motivoDoErro(e) });
  }
};
