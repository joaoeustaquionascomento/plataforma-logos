# Plataforma Lógos

Portal do cliente e mesa do analista da Lógos BPO. Primeiro módulo: **conciliação bancária e orçamento**.

## Como funciona

- **Banco de dados:** Supabase (projeto `plataforma-logos`). Esquema em `supabase/migrations/`.
- **Telas:** site estático em `public/` (HTML + JavaScript + supabase-js), publicado na Vercel.
- **Login:** e-mail e senha (Supabase Auth).

## Perfis

| Perfil | Pode |
|---|---|
| Lógos – aprovador | Tudo: conciliar, aprovar, editar premissas, gerenciar usuários |
| Lógos – analista | Conciliar alertas (até "Conciliado") e editar premissas |
| Cliente – gestor | Ver painéis, justificar alertas (até "Justificado"), simular orçamento |
| Cliente – leitor | Ver painéis, alertas e orçamento |

As regras ficam no banco (RLS e gatilhos), não só nas telas: o lado importado de cada alerta nunca muda, o cliente não concilia nem aprova, e todo salvamento grava histórico.

## Publicar na Vercel

1. Em vercel.com, **Add New › Project** e importe este repositório.
2. Não há build: a Vercel usa a pasta `public` (definida em `vercel.json`).
3. Depois do primeiro deploy, em **Settings › Domains**, adicione `app.logosbpo.com.br` e crie o registro CNAME indicado no DNS do domínio.
4. No Supabase, em **Authentication › URL Configuration**, coloque o endereço do site em *Site URL* e em *Redirect URLs* (para o link de troca de senha).

## Criar usuários

1. Supabase › **Authentication › Users › Add user** (e-mail e senha, marcar *Auto confirm*).
2. Entrar no sistema como aprovador › aba **Usuários** › definir perfil e cliente.
3. Recomendado: em **Authentication › Sign In / Providers**, desligar *Allow new users to sign up*.

## Dados

Os dados dos clientes ficam só no banco. Nada de extratos, relatórios ou valores neste repositório.
