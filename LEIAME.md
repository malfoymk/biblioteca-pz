# Biblioteca do Servidor PZ

Site em português com (1) os tutoriais dos mods do servidor (Project A-Life, Extensive Health Rework Evolved, LiveWire),
(2) a coleção compartilhada dos 313 livros e revistas do modpack (clique no **+** dos que o grupo já tem) e
(3) a **lista de pedidos**: cards com o que o grupo precisa, itens com busca e check com print de onde foi guardado.

```
public/        o site (HTML/CSS/JS puro). É só isso que o Vercel serve.
api/colecao.js função serverless: GET lê a coleção, POST marca/desmarca (exige o código do grupo)
api/pedidos.js função serverless da lista de pedidos (tudo exige o código do grupo, inclusive ler)
api/anexo.js   serve o print de um item pego (exige o código)
lib/db.js      conexão com o Postgres (cria as tabelas sozinha na primeira requisição)
lib/http.js    código do grupo, leitura do corpo, respostas JSON
db/schema.sql  tabelas: colecao, colecao_historico (log), pedidos, pedido_itens e anexos (os prints)
servidor-dev.js  servidor local: site + a mesma função da API
teste/         testes de integração da API (rodam contra o Postgres do .env)
_ferramentas/  scripts Python que geram os dados do site (livros e tutoriais)
```

## Rodar na sua máquina

```bash
npm install                      # uma vez
cp .env.example .env             # já existe um .env configurado para o Postgres local
npm run dev                      # http://localhost:8765
npm test                         # 15 testes da API contra o Postgres local
```

O `.env` local aponta para o banco `biblioteca_pz` do Postgres da máquina (papel `biblioteca_pz`, sem superusuário).
Conectar no banco: `set -a; . ./.env; set +a; psql "$DATABASE_URL"`. As tabelas são criadas sozinhas (ou `npm run db:init`).

Sem a API (abrindo `public/index.html` como arquivo, ou numa hospedagem só estática) o site continua funcionando em
**modo local**: a coleção fica só no navegador de cada pessoa, e a página avisa isso.

## Como a coleção compartilhada funciona

- Todo mundo **lê** a coleção; a página atualiza sozinha a cada ~10 s.
- Para **marcar/desmarcar**, a pessoa digita uma vez o **código do grupo** (e, se quiser, o nome, que aparece em "marcado por").
  O código fica salvo no navegador. Quem não souber o código só vê.
- O código é a variável `COLECAO_CODIGO`. **Sem ela, a escrita fica desligada** (o site vira só leitura).
- Cada marcação/desmarcação também é registrada em `colecao_historico`.

Recuperar uma "Limpar coleção" feita por engano (ajuste o intervalo):

```sql
insert into colecao (item_id, marcado_por)
select h.item_id,
       (select m.por from colecao_historico m where m.item_id = h.item_id and m.acao = 'marcar' order by m.em desc limit 1)
from colecao_historico h
where h.acao = 'desmarcar' and h.em > now() - interval '1 hour'
group by h.item_id
on conflict (item_id) do nothing;
```

## Lista de pedidos

- Aba **Lista de pedidos**: **Novo pedido** cria um card com um nome (ex.: "Construção da base"). Em cada card, a busca encontra os
  livros e revistas do catálogo (com ícone e "já temos" se já estiver na coleção) ou aceita um item **avulso** digitado
  (ex.: "Pregos ×20"), com quantidade.
- O **check** de um item abre uma janela que **exige um print** de onde a pessoa guardou (cole com Ctrl+V, arraste ou escolha o
  arquivo), o nome de quem pegou e, opcionalmente, onde guardou em texto. Sem print não dá para marcar. Se for um livro/revista
  do catálogo, dá para marcá-lo também na coleção com um clique.
- Clicar de novo no check desfaz (e apaga o print). O pedido vira **concluído** quando todos os itens foram pegos.
- A lista é **restrita ao grupo**: ler também exige o código, porque os prints podem mostrar onde ficam as bases.
- O site reduz o print (maior lado 1600 px, JPEG) antes de enviar; o servidor aceita até ~1,5 MB por print e confere o tipo
  pelo conteúdo (PNG, JPG ou WebP). Os prints ficam no Postgres (tabela `anexos`); com ~200 a 400 KB cada, o plano gratuito do
  Neon (1 GB) comporta milhares.
- Limites: 200 pedidos, 100 itens por pedido, 4,5 MB por requisição (limite do Vercel).
- Apagar um pedido (ou um item) apaga também os prints. A página atualiza sozinha a cada ~12 s.

## Subir no Vercel

O Vercel não tem mais Postgres próprio: o banco vem pelo **Marketplace** (Neon), que cria a variável `DATABASE_URL` no projeto.

1. Coloque esta pasta (`biblioteca-pz/`) num repositório do GitHub (o `.gitignore` já deixa o `.env` de fora).
   Se o repositório for a pasta `zomboid-server` inteira, escolha `biblioteca-pz` como **Root Directory** no Vercel.
2. Vercel → **Add New → Project** → importe o repositório. Framework Preset: **Other** (o `vercel.json` já define a pasta `public`).
3. No projeto: **Storage → Create Database → Neon (Postgres)** e conecte ao projeto (cria `DATABASE_URL`).
4. **Settings → Environment Variables**: crie `COLECAO_CODIGO` com um código longo que o grupo vai usar (Production e Preview).
5. **Redeploy** (variáveis novas só valem em deploys novos). A primeira requisição cria as tabelas
   (inclusive as da lista de pedidos, ao publicar uma versão nova).

Pela linha de comando, em vez do GitHub: `npm i -g vercel`, `vercel login`, `vercel` na pasta, e depois `vercel --prod`.

Notas:
- O site é **público** e sai com `noindex` (buscadores não listam), mas quem tem o endereço lê os tutoriais e baixa os PDFs.
  Só a escrita na coleção exige o código.
- O Neon gratuito suspende o banco quando fica parado; a primeira marcação depois de um tempo pode demorar uns segundos.
- Se a string do Neon trouxer `channel_binding=require` e a conexão falhar, remova esse parâmetro da `DATABASE_URL`.
- Erro de código: a API espera 0,6 s a cada tentativa errada. Escolha um código longo; não há limite de tentativas por IP.

## Atualizar o conteúdo

```bash
python3 _ferramentas/extrair_livros.py      # lê servertest.ini + Workshop + jogo -> public/data/livros.js e public/img/itens/
python3 _ferramentas/extrair_tutoriais.py   # lê os HTMLs dos geradores dos PDFs -> public/data/tutoriais.js e public/img/tut/
```

Se refizer os PDFs, copie-os para `public/pdf/` como `tutorial-alife.pdf`, `tutorial-ehr.pdf` e `tutorial-livewire.pdf`.
Os dados vêm do Workshop **desta máquina**; se o servidor usar outras versões de mod, a lista pode divergir.
