// Utilitários das funções da API: código do grupo, leitura do corpo, respostas JSON, limpeza de texto.
const crypto = require("crypto");

const sha = (s) => crypto.createHash("sha256").update(String(s)).digest();
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

/** O código enviado confere com COLECAO_CODIGO? (sem a variável, nunca confere) */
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

/** Exige o código do grupo no cabeçalho x-codigo. Responde 503/401 e devolve false se não passar. */
async function exigirCodigo(req, res) {
  if (!process.env.COLECAO_CODIGO) { responder(res, 503, { erro: "escrita_desabilitada" }); return false; }
  if (!codigoConfere(req.headers["x-codigo"])) {
    await espera(600); // freia tentativa em série
    responder(res, 401, { erro: "codigo_invalido" });
    return false;
  }
  return true;
}

/** Corpo JSON da requisição. No Vercel o req.body já vem parseado; localmente lê o fluxo. */
async function lerCorpo(req, max = 64 * 1024) {
  if (req.body !== undefined && req.body !== null && req.body !== "") {
    return typeof req.body === "string" ? JSON.parse(req.body) : req.body;
  }
  let tamanho = 0;
  const partes = [];
  for await (const p of req) {
    tamanho += p.length;
    if (tamanho > max) throw Object.assign(new Error("corpo grande"), { status: 413 });
    partes.push(p);
  }
  return JSON.parse(Buffer.concat(partes).toString("utf8") || "{}");
}

/** Texto curto e seguro: tira caracteres de controle, junta espaços, corta em `max`. Vazio vira null. */
function limparTexto(t, max) {
  if (typeof t !== "string") return null;
  const s = t.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
  return s || null;
}

/** Erro com status HTTP e código curto para o cliente. */
const erro = (status, codigo) => Object.assign(new Error(codigo), { status, codigo });

module.exports = { codigoConfere, responder, exigirCodigo, lerCorpo, limparTexto, erro, espera };
