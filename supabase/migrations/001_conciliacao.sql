-- Plataforma Lógos BPO – módulo de conciliação (v1)
create extension if not exists pgcrypto;

create table public.clientes (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  cnpj text,
  criado_em timestamptz not null default now()
);

create table public.perfis (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text,
  nome text,
  papel text check (papel in ('logos_admin','logos_analista','cliente_gestor','cliente_leitor')),
  cliente_id uuid references public.clientes(id),
  criado_em timestamptz not null default now()
);

create table public.admins_iniciais (email text primary key);

create table public.meses (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references public.clientes(id) on delete cascade,
  competencia date not null,
  nome text not null,
  curto text not null,
  titulo text,
  resumo text,
  indicadores jsonb not null default '{}'::jsonb,
  unique (cliente_id, competencia)
);

create table public.alertas (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references public.clientes(id) on delete cascade,
  mes_id uuid not null references public.meses(id) on delete cascade,
  ref text not null,
  conciliacao text not null,
  codigo text not null,
  severidade text not null check (severidade in ('Alta','Média','Baixa')),
  titulo text not null,
  -- lado esquerdo: importado (somente leitura para todos)
  e_fonte text, e_data text, e_desc text, e_valor numeric(14,2),
  -- sugestão do motor
  s_fonte text, s_data text, s_desc text, s_valor numeric(14,2),
  motivo text, acao text, campo text,
  -- lado direito: conciliado (editável)
  c_fonte text, c_data text, c_desc text, c_valor numeric(14,2),
  classificacao text, justificativa text,
  status text not null default 'Pendente' check (status in ('Pendente','Em análise','Justificado','Conciliado','Aprovado (Logos)')),
  atualizado_por uuid references auth.users(id),
  atualizado_em timestamptz,
  unique (mes_id, ref)
);
create index on public.alertas (cliente_id, mes_id);

create table public.alerta_historico (
  id bigint generated always as identity primary key,
  alerta_id uuid not null references public.alertas(id) on delete cascade,
  user_id uuid references auth.users(id),
  em timestamptz not null default now(),
  status text, c_valor numeric(14,2), classificacao text, justificativa text
);
create index on public.alerta_historico (alerta_id);

create table public.orcamentos (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references public.clientes(id) on delete cascade,
  referencia text not null,
  base jsonb not null,
  premissas jsonb,
  atualizado_por uuid references auth.users(id),
  atualizado_em timestamptz,
  unique (cliente_id, referencia)
);

-- ---------- funções de acesso ----------
create or replace function public.fn_papel() returns text
language sql stable security definer set search_path = public as
$$ select papel from public.perfis where user_id = auth.uid() $$;

create or replace function public.fn_cliente() returns uuid
language sql stable security definer set search_path = public as
$$ select cliente_id from public.perfis where user_id = auth.uid() $$;

create or replace function public.fn_is_logos() returns boolean
language sql stable security definer set search_path = public as
$$ select coalesce((select papel in ('logos_admin','logos_analista') from public.perfis where user_id = auth.uid()), false) $$;

create or replace function public.fn_pode_ver(c uuid) returns boolean
language sql stable security definer set search_path = public as
$$ select public.fn_is_logos() or (c is not null and c = public.fn_cliente()) $$;

-- novo usuário: cria perfil sem acesso (a Lógos define o papel); e-mails da lista inicial viram admin
create or replace function public.fn_novo_usuario() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.perfis (user_id, email, papel)
  values (new.id, new.email,
          case when exists (select 1 from public.admins_iniciais a where lower(a.email) = lower(new.email)) then 'logos_admin' end)
  on conflict (user_id) do nothing;
  return new;
end $$;
create trigger trg_novo_usuario after insert on auth.users
for each row execute function public.fn_novo_usuario();

-- regras de edição dos alertas
create or replace function public.fn_alerta_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare p text := public.fn_papel();
begin
  -- ninguém altera o lado importado nem a sugestão
  new.cliente_id := old.cliente_id; new.mes_id := old.mes_id; new.ref := old.ref;
  new.conciliacao := old.conciliacao; new.codigo := old.codigo; new.severidade := old.severidade; new.titulo := old.titulo;
  new.e_fonte := old.e_fonte; new.e_data := old.e_data; new.e_desc := old.e_desc; new.e_valor := old.e_valor;
  new.s_fonte := old.s_fonte; new.s_data := old.s_data; new.s_desc := old.s_desc; new.s_valor := old.s_valor;
  new.motivo := old.motivo; new.acao := old.acao; new.campo := old.campo;
  if p = 'cliente_gestor' and new.status in ('Conciliado','Aprovado (Logos)') and new.status is distinct from old.status then
    raise exception 'O cliente pode justificar; conciliar e aprovar é com a Lógos.';
  end if;
  if p = 'cliente_gestor' and old.status in ('Conciliado','Aprovado (Logos)') then
    raise exception 'Alerta já conciliado pela Lógos.';
  end if;
  if new.status = 'Aprovado (Logos)' and new.status is distinct from old.status and p is distinct from 'logos_admin' then
    raise exception 'Somente o aprovador da Lógos aprova.';
  end if;
  if new.status in ('Justificado','Conciliado','Aprovado (Logos)') and coalesce(new.classificacao,'') = '' then
    raise exception 'Escolha a classificação antes de resolver o alerta.';
  end if;
  new.atualizado_por := auth.uid(); new.atualizado_em := now();
  return new;
end $$;
create trigger trg_alerta_guard before update on public.alertas
for each row execute function public.fn_alerta_guard();

create or replace function public.fn_alerta_hist() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.alerta_historico (alerta_id, user_id, status, c_valor, classificacao, justificativa)
  values (new.id, auth.uid(), new.status, new.c_valor, new.classificacao, new.justificativa);
  return new;
end $$;
create trigger trg_alerta_hist after update on public.alertas
for each row execute function public.fn_alerta_hist();

-- ---------- RLS ----------
alter table public.clientes enable row level security;
alter table public.perfis enable row level security;
alter table public.admins_iniciais enable row level security;
alter table public.meses enable row level security;
alter table public.alertas enable row level security;
alter table public.alerta_historico enable row level security;
alter table public.orcamentos enable row level security;

create policy clientes_ler on public.clientes for select to authenticated using (public.fn_pode_ver(id));
create policy clientes_admin on public.clientes for all to authenticated using (public.fn_papel()='logos_admin') with check (public.fn_papel()='logos_admin');

create policy perfis_ler on public.perfis for select to authenticated using (user_id = auth.uid() or public.fn_is_logos());
create policy perfis_admin on public.perfis for update to authenticated using (public.fn_papel()='logos_admin') with check (public.fn_papel()='logos_admin');

create policy meses_ler on public.meses for select to authenticated using (public.fn_pode_ver(cliente_id));
create policy meses_logos on public.meses for all to authenticated using (public.fn_is_logos()) with check (public.fn_is_logos());

create policy alertas_ler on public.alertas for select to authenticated using (public.fn_pode_ver(cliente_id));
create policy alertas_editar on public.alertas for update to authenticated
  using (public.fn_is_logos() or (public.fn_papel()='cliente_gestor' and cliente_id = public.fn_cliente()))
  with check (public.fn_is_logos() or (public.fn_papel()='cliente_gestor' and cliente_id = public.fn_cliente()));
create policy alertas_logos_ins on public.alertas for insert to authenticated with check (public.fn_is_logos());
create policy alertas_logos_del on public.alertas for delete to authenticated using (public.fn_is_logos());

create policy hist_ler on public.alerta_historico for select to authenticated
  using (exists (select 1 from public.alertas a where a.id = alerta_id and public.fn_pode_ver(a.cliente_id)));

create policy orc_ler on public.orcamentos for select to authenticated using (public.fn_pode_ver(cliente_id));
create policy orc_logos on public.orcamentos for all to authenticated using (public.fn_is_logos()) with check (public.fn_is_logos());

-- nomes visíveis no histórico (só nome/e-mail de quem o usuário pode ver)
create or replace function public.fn_nomes(ids uuid[]) returns table(user_id uuid, nome text)
language sql stable security definer set search_path = public as $$
  select p.user_id, coalesce(p.nome, p.email)
  from public.perfis p
  where p.user_id = any(ids) and auth.uid() is not null
    and (public.fn_is_logos() or p.papel in ('logos_admin','logos_analista') or p.cliente_id = public.fn_cliente())
$$;

revoke all on public.admins_iniciais from anon, authenticated;
revoke execute on function public.fn_novo_usuario() from public, anon, authenticated;
revoke execute on function public.fn_alerta_guard() from public, anon, authenticated;
revoke execute on function public.fn_alerta_hist() from public, anon, authenticated;
revoke execute on function public.fn_nomes(uuid[]) from anon;
