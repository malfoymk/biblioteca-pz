// Testes de integração: sobem o servidor local e falam com o Postgres de DATABASE_URL (.env).
// Só mexem em itens "Teste.*" e apagam tudo no fim. Uso: npm test
const test = require("node:test");
const assert = require("node:assert/strict");
const { carregarEnv, criarServidor } = require("../servidor-dev");
carregarEnv();
process.env.COLECAO_CODIGO = "codigo-de-teste";
const { consulta, encerrar } = require("../lib/db");

let servidor, base;
const chamar = (metodo, corpo, cabecalhos) => fetch(base + "/api/colecao", {
  method: metodo,
  headers: { "content-type": "application/json", ...(cabecalhos || {}) },
  body: corpo === undefined ? undefined : JSON.stringify(corpo),
});
const ok = { "x-codigo": "codigo-de-teste" };
const limpar = async () => {
  await consulta("delete from colecao where item_id like 'Teste.%'");
  await consulta("delete from colecao_historico where item_id like 'Teste.%'");
};

test.before(async () => {
  await limpar();
  servidor = criarServidor();
  await new Promise((r) => servidor.listen(0, "127.0.0.1", r));
  base = "http://127.0.0.1:" + servidor.address().port;
});
test.after(async () => {
  await limpar();
  await new Promise((r) => servidor.close(r));
  await encerrar();
});

test("GET devolve itens e diz que a escrita está ligada", async () => {
  const r = await chamar("GET");
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "no-store");
  const d = await r.json();
  assert.equal(typeof d.itens, "object");
  assert.equal(d.escrita, true);
});

test("escrever sem código ou com código errado é recusado (401)", async () => {
  assert.equal((await chamar("POST", { acao: "marcar", ids: ["Teste.A"] })).status, 401);
  assert.equal((await chamar("POST", { acao: "marcar", ids: ["Teste.A"] }, { "x-codigo": "errado" })).status, 401);
  const d = await (await chamar("GET")).json();
  assert.equal("Teste.A" in d.itens, false);
});

test("marcar grava com nome e é idempotente", async () => {
  const r1 = await chamar("POST", { acao: "marcar", ids: ["Teste.A", "Teste.B", "Teste.A"], nome: "  Patrick\n " }, ok);
  assert.equal(r1.status, 200);
  assert.equal((await r1.json()).alterados, 2);
  const r2 = await chamar("POST", { acao: "marcar", ids: ["Teste.A"], nome: "Outra pessoa" }, ok);
  assert.equal((await r2.json()).alterados, 0); // já estava marcado: não troca o autor
  const d = await (await chamar("GET")).json();
  assert.equal(d.itens["Teste.A"].por, "Patrick");
  assert.ok(d.itens["Teste.B"].em > 1.7e12);
});

test("desmarcar remove e o histórico guarda as duas ações", async () => {
  const r = await chamar("POST", { acao: "desmarcar", ids: ["Teste.A", "Teste.NaoExiste"], nome: "Patrick" }, ok);
  assert.equal((await r.json()).alterados, 1);
  const d = await (await chamar("GET")).json();
  assert.equal("Teste.A" in d.itens, false);
  assert.equal("Teste.B" in d.itens, true);
  const h = await consulta("select acao, count(*)::int n from colecao_historico where item_id like 'Teste.%' group by acao order by acao");
  assert.deepEqual(h.rows, [{ acao: "desmarcar", n: 1 }, { acao: "marcar", n: 2 }]);
});

test("pedidos inválidos viram 400 e não gravam nada", async () => {
  for (const corpo of [
    { acao: "marcar", ids: ["../x"] }, { acao: "marcar", ids: ["com espaço"] }, { acao: "marcar", ids: [] },
    { acao: "marcar", ids: "Teste.C" }, { acao: "apagar", ids: ["Teste.C"] }, { acao: "marcar", ids: [123] },
    { acao: "marcar", ids: Array.from({ length: 401 }, (_, i) => "Teste.X" + i) },
  ]) assert.equal((await chamar("POST", corpo, ok)).status, 400, JSON.stringify(corpo).slice(0, 60));
  const n = await consulta("select count(*)::int n from colecao where item_id like 'Teste.%'");
  assert.equal(n.rows[0].n, 1); // só a Teste.B do teste anterior
});

test("método não previsto vira 405", async () => {
  assert.equal((await chamar("PUT", {}, ok)).status, 405);
});

test("sem COLECAO_CODIGO a escrita fica desligada (503) e a leitura continua", async () => {
  const guardado = process.env.COLECAO_CODIGO;
  delete process.env.COLECAO_CODIGO;
  try {
    assert.equal((await chamar("POST", { acao: "marcar", ids: ["Teste.C"] }, ok)).status, 503);
    const d = await (await chamar("GET")).json();
    assert.equal(d.escrita, false);
  } finally { process.env.COLECAO_CODIGO = guardado; }
});

test("sem URL do banco a API diz o motivo (sem expor nada) em vez de só falhar", async () => {
  const guardadas = { DATABASE_URL: process.env.DATABASE_URL, POSTGRES_URL: process.env.POSTGRES_URL };
  await encerrar();
  delete process.env.DATABASE_URL; delete process.env.POSTGRES_URL;
  try {
    const r = await chamar("GET");
    assert.equal(r.status, 500);
    assert.deepEqual(await r.json(), { erro: "falha", motivo: "sem_url" });
  } finally {
    for (const [k, v] of Object.entries(guardadas)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
});

test("variável do Neon com prefixo personalizado também é encontrada", async () => {
  const guardada = process.env.DATABASE_URL;
  await encerrar();
  delete process.env.DATABASE_URL;
  process.env.STORAGE_DATABASE_URL = guardada;
  process.env.STORAGE_DATABASE_URL_UNPOOLED = "postgresql://nao:usar@exemplo.invalid/x";
  try {
    const r = await chamar("GET");
    assert.equal(r.status, 200);
  } finally {
    process.env.DATABASE_URL = guardada;
    delete process.env.STORAGE_DATABASE_URL; delete process.env.STORAGE_DATABASE_URL_UNPOOLED;
    await encerrar();
  }
});
