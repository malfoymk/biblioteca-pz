// Conexão com o Postgres. Fica em lib/ (fora de api/) para não virar uma rota no Vercel.
// Local: DATABASE_URL do .env. No Vercel: DATABASE_URL (ou POSTGRES_URL) injetada pela integração com o Neon.
const fs = require("fs");
const path = require("path");
const { Pool } = require("pg");

let pool = null;
let esquemaPronto = null;

/** DATABASE_URL (padrão da integração com o Neon) ou POSTGRES_URL; se a integração usou um prefixo
 * personalizado (ex.: STORAGE_DATABASE_URL), pega a primeira URL postgres que não seja "sem pool". */
function urlDoBanco() {
  const e = process.env;
  if (e.DATABASE_URL) return e.DATABASE_URL;
  if (e.POSTGRES_URL) return e.POSTGRES_URL;
  const candidatas = Object.entries(e).filter(([k, v]) => /^postgres(ql)?:\/\//.test(v || "") && !/UNPOOLED|NON_POOLING/i.test(k));
  const escolhida = candidatas.find(([k]) => /(DATABASE|POSTGRES)_URL$/.test(k)) || candidatas[0];
  return escolhida ? escolhida[1] : "";
}

/** Categoria do erro, segura para devolver ao cliente (sem host, usuário ou senha). */
function motivoDoErro(e) {
  const m = String((e && e.message) || "");
  const c = String((e && e.code) || "");
  if (/DATABASE_URL não definida/.test(m)) return "sem_url";
  if (c === "28P01" || c === "28000") return "autenticacao";
  if (c === "3D000") return "banco_inexistente";
  if (/SSL|certificate|self.signed/i.test(m)) return "ssl";
  if (["ENOTFOUND", "ECONNREFUSED", "ETIMEDOUT", "ECONNRESET", "EAI_AGAIN"].includes(c) || /timeout|Connection terminated/i.test(m)) return "conexao";
  if (/^(42|23)/.test(c)) return "esquema";
  return "outro";
}

function obterPool() {
  if (pool) return pool;
  const url = urlDoBanco();
  if (!url) throw new Error("DATABASE_URL não definida");
  const local = /@(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/.test(url) || /[?&]host=/.test(url);
  pool = new Pool({
    connectionString: url,
    ssl: local ? false : { rejectUnauthorized: true },
    max: 1, // função serverless: uma conexão por instância
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 8_000,
  });
  pool.on("error", (e) => console.error("pool:", e.message));
  return pool;
}

/** Cria as tabelas se ainda não existirem (uma vez por instância). */
function garantirEsquema() {
  if (!esquemaPronto) {
    const sql = fs.readFileSync(path.join(__dirname, "..", "db", "schema.sql"), "utf8");
    esquemaPronto = obterPool().query(sql).catch((e) => { esquemaPronto = null; throw e; });
  }
  return esquemaPronto;
}

async function consulta(texto, valores) {
  await garantirEsquema();
  return obterPool().query(texto, valores);
}

/** Roda várias consultas numa transação. `q(texto, valores)` usa a mesma conexão (não chame consulta() lá dentro). */
async function transacao(fn) {
  await garantirEsquema();
  const cliente = await obterPool().connect();
  try {
    await cliente.query("begin");
    const r = await fn((texto, valores) => cliente.query(texto, valores));
    await cliente.query("commit");
    return r;
  } catch (e) {
    try { await cliente.query("rollback"); } catch (e2) { /* conexão já caiu */ }
    throw e;
  } finally {
    cliente.release();
  }
}

async function encerrar() {
  if (pool) { const p = pool; pool = null; esquemaPronto = null; await p.end(); }
}

module.exports = { consulta, transacao, garantirEsquema, encerrar, motivoDoErro };
