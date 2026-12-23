-- Biblioteca do Servidor PZ: coleção compartilhada de livros e revistas.
-- Idempotente: a API roda este arquivo na primeira requisição de cada instância.

-- O que o grupo já tem. Uma linha por item (item_id = ID do item no jogo, ex.: Base.SmithingMag1).
create table if not exists colecao (
  item_id      text primary key check (item_id ~ '^[A-Za-z0-9_.~:@+-]{1,100}$'),
  marcado_em   timestamptz not null default now(),
  marcado_por  text check (char_length(marcado_por) <= 40)
);

-- Registro de cada marcação/desmarcação (permite recuperar uma "Limpar coleção" por engano).
create table if not exists colecao_historico (
  id      bigserial primary key,
  item_id text        not null,
  acao    text        not null check (acao in ('marcar', 'desmarcar')),
  por     text,
  em      timestamptz not null default now()
);
create index if not exists colecao_historico_em_idx on colecao_historico (em desc);
