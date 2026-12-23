// Testes de integração da lista de pedidos e dos prints. Usam o Postgres do .env e apagam o que criam.
const test = require("node:test");
const assert = require("node:assert/strict");
const { carregarEnv, criarServidor } = require("../servidor-dev");
carregarEnv();
process.env.COLECAO_CODIGO = "codigo-de-teste";
const { consulta, encerrar } = require("../lib/db");

const JPEG = "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAoHBwgHBgoICAgLCgoLDhgQDg0NDh0VFhEYIx8lJCIfIiEmKzcvJik0KSEiMEExNDk7Pj4+JS5ESUM8SDc9Pjv/2wBDAQoLCw4NDhwQEBw7KCIoOzs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozv/wAARCAAIAAgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDmaKKK8g/RD//Z";
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
const ok = { "x-codigo": "codigo-de-teste" };
let servidor, base;

const pedidos = (metodo, corpo, cab) => fetch(base + "/api/pedidos", {
  method: metodo, headers: { "content-type": "application/json", ...(cab === undefined ? ok : cab) }, body: corpo === undefined ? undefined : JSON.stringify(corpo),
});
const acao = async (a, dados, esperado = 200) => {
  const r = await pedidos("POST", { acao: a, por: "Tester", ...dados });
  assert.equal(r.status, esperado, a + " " + JSON.stringify(dados).slice(0, 80) + " -> " + r.status);
  return r.json();
};
const lista = async () => (await (await pedidos("GET")).json()).pedidos.filter((p) => p.nome.startsWith("Teste "));
const limpar = () => consulta("delete from pedidos where nome like 'Teste %'");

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

test("ler e escrever exigem o código do grupo (401), também a leitura", async () => {
  assert.equal((await pedidos("GET", undefined, {})).status, 401);
  assert.equal((await pedidos("GET", undefined, { "x-codigo": "errado" })).status, 401);
  assert.equal((await pedidos("POST", { acao: "criar_pedido", nome: "Teste x" }, {})).status, 401);
  assert.equal((await fetch(base + "/api/anexo?id=1")).status, 401);
  const r = await pedidos("GET");
  assert.equal(r.status, 200);
  assert.ok(Array.isArray((await r.json()).pedidos));
});

test("criar pedido com itens do catálogo e avulsos; validações", async () => {
  const { id } = await acao("criar_pedido", { nome: "  Teste   Carpintaria  ", itens: [
    { item_id: "Base.BookCarpentry1", nome: 'Carpintaria I: "Guia para Pregar"' },
    { nome: "Pregos", quantidade: 20 },
  ] });
  const [p] = await lista();
  assert.equal(p.id, id);
  assert.equal(p.nome, "Teste Carpintaria"); // espaços juntados
  assert.equal(p.criado_por, "Tester");
  assert.deepEqual(p.itens.map((i) => [i.item_id, i.nome, i.quantidade, i.pego, i.anexo]),
    [["Base.BookCarpentry1", 'Carpintaria I: "Guia para Pregar"', 1, false, null], [null, "Pregos", 20, false, null]]);
  for (const dados of [
    { nome: "" }, { nome: "   " }, { nome: "Teste v", itens: "x" },
    { nome: "Teste v", itens: [{ nome: "" }] }, { nome: "Teste v", itens: [{ nome: "ok", item_id: "com espaço" }] },
    { nome: "Teste v", itens: [{ nome: "ok", quantidade: 0 }] }, { nome: "Teste v", itens: [{ nome: "ok", quantidade: 1000 }] },
    { nome: "Teste v", itens: Array.from({ length: 51 }, () => ({ nome: "x" })) },
  ]) await acao("criar_pedido", dados, 400);
  assert.equal((await lista()).length, 1);
  // nome longo demais é cortado em 80 caracteres (o site já limita; a API não quebra)
  await acao("criar_pedido", { nome: "Teste " + "a".repeat(100) });
  const longo = (await lista()).find((x) => x.nome.length > 20);
  assert.equal(longo.nome.length, 80);
  await acao("apagar_pedido", { id: longo.id });
});

test("adicionar, remover e renomear", async () => {
  const [p] = await lista();
  await acao("adicionar_itens", { pedido_id: p.id, itens: [{ nome: "Serra", quantidade: 2 }, { item_id: "Base.BookCarpentry2", nome: "Carpintaria II" }] });
  let [q] = await lista();
  assert.equal(q.itens.length, 4);
  await acao("remover_item", { id: q.itens[3].id });
  await acao("renomear_pedido", { id: p.id, nome: "Teste Marcenaria" });
  [q] = await lista();
  assert.equal(q.nome, "Teste Marcenaria");
  assert.equal(q.itens.length, 3);
  await acao("adicionar_itens", { pedido_id: 999999999, itens: [{ nome: "x" }] }, 404);
  await acao("remover_item", { id: 999999999 }, 404);
  await acao("adicionar_itens", { pedido_id: p.id, itens: [] }, 400);
});

test("item só vira 'pego' com um print válido; o print é servido e some ao desfazer", async () => {
  const [p] = await lista();
  const item = p.itens[0];
  await acao("marcar_pego", { id: item.id }, 400); // sem print
  await acao("marcar_pego", { id: item.id, imagem: { dados: "" } }, 400);
  await acao("marcar_pego", { id: item.id, imagem: { dados: Buffer.from("isto não é uma imagem, é texto").toString("base64") } }, 400);
  await acao("marcar_pego", { id: item.id, imagem: { dados: "%%%não-é-base64%%%" } }, 400);
  await acao("marcar_pego", { id: item.id, imagem: { dados: Buffer.alloc(1_600_000, 0xff).toString("base64") } }, 413);
  await acao("marcar_pego", { id: 999999999, imagem: { dados: JPEG } }, 404);
  assert.equal((await lista())[0].itens[0].pego, false);

  await acao("marcar_pego", { id: item.id, imagem: { dados: JPEG }, nota: " Baú da cozinha,\n casa azul " });
  let [q] = await lista();
  const pego = q.itens[0];
  assert.equal(pego.pego, true);
  assert.equal(pego.pego_por, "Tester");
  assert.equal(pego.nota, "Baú da cozinha, casa azul");
  assert.ok(pego.pego_em > 1.7e12);
  assert.ok(pego.anexo > 0);

  const img = await fetch(base + "/api/anexo?id=" + pego.anexo, { headers: ok });
  assert.equal(img.status, 200);
  assert.equal(img.headers.get("content-type"), "image/jpeg");
  assert.equal(img.headers.get("cache-control"), "private, max-age=3600");
  assert.equal(Buffer.from(await img.arrayBuffer()).toString("base64"), JPEG);
  assert.equal((await fetch(base + "/api/anexo?id=" + pego.anexo)).status, 401);
  assert.equal((await fetch(base + "/api/anexo?id=abc", { headers: ok })).status, 400);
  assert.equal((await fetch(base + "/api/anexo?id=999999999", { headers: ok })).status, 404);

  // trocar o print (PNG) mantém um único anexo por item
  await acao("marcar_pego", { id: item.id, imagem: { dados: PNG } });
  [q] = await lista();
  assert.equal(q.itens[0].anexo > 0, true);
  const n = await consulta("select count(*)::int n, min(tipo) tipo from anexos where item_id = $1", [item.id]);
  assert.deepEqual(n.rows[0], { n: 1, tipo: "image/png" });

  await acao("desmarcar_pego", { id: item.id });
  [q] = await lista();
  assert.deepEqual([q.itens[0].pego, q.itens[0].pego_por, q.itens[0].nota, q.itens[0].anexo], [false, null, null, null]);
  assert.equal((await consulta("select count(*)::int n from anexos where item_id = $1", [item.id])).rows[0].n, 0);
});

test("apagar o pedido apaga itens e prints (cascade)", async () => {
  const [p] = await lista();
  await acao("marcar_pego", { id: p.itens[1].id, imagem: { dados: JPEG } });
  const antes = await consulta("select count(*)::int n from anexos a join pedido_itens i on i.id = a.item_id where i.pedido_id = $1", [p.id]);
  assert.equal(antes.rows[0].n, 1);
  await acao("apagar_pedido", { id: p.id });
  assert.equal((await lista()).length, 0);
  const depois = await consulta("select (select count(*)::int from pedido_itens where pedido_id = $1) itens, (select count(*)::int from anexos where item_id = $2) anexos", [p.id, p.itens[1].id]);
  assert.deepEqual(depois.rows[0], { itens: 0, anexos: 0 });
  await acao("apagar_pedido", { id: p.id }, 404);
});

test("ações desconhecidas e métodos inválidos", async () => {
  await acao("nao_existe", {}, 400);
  await acao("constructor", {}, 400);
  assert.equal((await pedidos("PUT", {})).status, 405);
  assert.equal((await pedidos("POST", [1, 2])).status, 400);
});
