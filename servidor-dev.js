// Servidor local: serve public/ e roda a mesma função /api/colecao que roda no Vercel.
// Uso: npm run dev   (lê o .env; porta em PORT, padrão 8765; só aceita conexões desta máquina)
const http = require("http");
const fs = require("fs");
const path = require("path");

const RAIZ = __dirname;
const PUBLICO = path.join(RAIZ, "public");
const TIPOS = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".svg": "image/svg+xml",
  ".pdf": "application/pdf", ".ico": "image/x-icon", ".txt": "text/plain; charset=utf-8",
};

function carregarEnv() {
  const arq = path.join(RAIZ, ".env");
  if (!fs.existsSync(arq)) return;
  for (const linha of fs.readFileSync(arq, "utf8").split(/\r?\n/)) {
    const m = linha.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!m || linha.trim().startsWith("#")) continue;
    if (!(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
  }
}

const FUNCOES = { colecao: require("./api/colecao"), pedidos: require("./api/pedidos"), anexo: require("./api/anexo") };

function criarServidor() {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    const m = url.pathname.match(/^\/api\/([a-z]+)$/);
    if (m && Object.prototype.hasOwnProperty.call(FUNCOES, m[1])) return FUNCOES[m[1]](req, res);
    if (req.method !== "GET" && req.method !== "HEAD") { res.statusCode = 405; return res.end(); }
    let rel = decodeURIComponent(url.pathname);
    if (rel.endsWith("/")) rel += "index.html";
    const arquivo = path.normalize(path.join(PUBLICO, rel));
    if (!arquivo.startsWith(PUBLICO + path.sep)) { res.statusCode = 403; return res.end("proibido"); }
    fs.readFile(arquivo, (erro, dados) => {
      if (erro) { res.statusCode = 404; res.setHeader("Content-Type", "text/plain; charset=utf-8"); return res.end("não encontrado"); }
      res.setHeader("Content-Type", TIPOS[path.extname(arquivo).toLowerCase()] || "application/octet-stream");
      res.setHeader("Cache-Control", "no-cache");
      res.end(req.method === "HEAD" ? undefined : dados);
    });
  });
}

module.exports = { carregarEnv, criarServidor };

if (require.main === module) {
  carregarEnv();
  const porta = Number(process.env.PORT) || 8765;
  criarServidor().listen(porta, "127.0.0.1", () => {
    console.log(`Biblioteca do Servidor PZ: http://localhost:${porta}  (Ctrl+C para parar)`);
    console.log(process.env.DATABASE_URL ? "Banco: DATABASE_URL definida." : "ATENÇÃO: DATABASE_URL não definida (copie .env.example para .env).");
    console.log(process.env.COLECAO_CODIGO ? "Escrita: ligada (COLECAO_CODIGO definido)." : "Escrita: desligada (defina COLECAO_CODIGO).");
  });
}
