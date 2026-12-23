// Conexão com o Postgres. Fica em lib/ (fora de api/) para não virar uma rota no Vercel.
// Local: DATABASE_URL do .env. No Vercel: DATABASE_URL (ou POSTGRES_URL) injetada pela integração com o Neon.
const fs = require("fs");
const path = require("path");
const { Pool } = require("pg");

let pool = null;
let esquemaPronto = null;

function urlDoBanco() {
  return process.env.DATABASE_URL || process.env.POSTGRES_URL || "";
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

async function encerrar() {
  if (pool) { const p = pool; pool = null; esquemaPronto = null; await p.end(); }
}

module.exports = { consulta, garantirEsquema, encerrar };
