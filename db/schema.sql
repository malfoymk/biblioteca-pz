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

-- ---------------------------------------------------------------------------------------------
-- Lista de pedidos: o que o grupo precisa. Cada pedido tem itens; um item só vira "pego" com um print
-- de onde a pessoa guardou (a imagem fica em anexos, uma por item).
create table if not exists pedidos (
  id         bigserial primary key,
  nome       text not null check (char_length(nome) between 1 and 80),
  criado_por text check (char_length(criado_por) <= 40),
  criado_em  timestamptz not null default now()
);

create table if not exists pedido_itens (
  id            bigserial primary key,
  pedido_id     bigint not null references pedidos (id) on delete cascade,
  item_id       text check (item_id ~ '^[A-Za-z0-9_.~:@+-]{1,100}$'),  -- ID do catálogo (livro/revista); nulo = item avulso
  nome          text not null check (char_length(nome) between 1 and 100),
  quantidade    integer not null default 1 check (quantidade between 1 and 999),
  adicionado_em timestamptz not null default now(),
  pego          boolean not null default false,
  pego_por      text check (char_length(pego_por) <= 40),
  pego_em       timestamptz,
  nota          text check (char_length(nota) <= 200),                 -- "onde guardou", em texto (opcional)
  check (not pego or pego_em is not null)
);
create index if not exists pedido_itens_pedido_idx on pedido_itens (pedido_id);

create table if not exists anexos (
  id        bigserial primary key,
  item_id   bigint not null unique references pedido_itens (id) on delete cascade,
  tipo      text not null check (tipo in ('image/jpeg', 'image/png', 'image/webp')),
  dados     bytea not null,
  criado_em timestamptz not null default now()
);
