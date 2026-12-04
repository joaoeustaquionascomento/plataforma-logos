-- funções auxiliares só para usuários logados (as regras RLS dependem delas)
revoke execute on function public.fn_papel(), public.fn_cliente(), public.fn_is_logos(), public.fn_pode_ver(uuid), public.fn_nomes(uuid[]) from public, anon;
grant execute on function public.fn_papel(), public.fn_cliente(), public.fn_is_logos(), public.fn_pode_ver(uuid), public.fn_nomes(uuid[]) to authenticated;
create policy admins_iniciais_nenhum on public.admins_iniciais for select to authenticated using (false);
