// Aplica db/schema.sql no banco de DATABASE_URL (a API também faz isso sozinha; use para preparar antes do primeiro acesso).
// Uso: npm run db:init
const { carregarEnv } = require("../servidor-dev");
carregarEnv();
const { garantirEsquema, encerrar } = require("../lib/db");

garantirEsquema()
  .then(() => console.log("Esquema aplicado (colecao, colecao_historico, pedidos, pedido_itens, anexos)."))
  .catch((e) => { console.error("Falhou:", e.message); process.exitCode = 1; })
  .finally(encerrar);
