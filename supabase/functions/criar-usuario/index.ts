// Cria usuário da plataforma (só para aprovador da Lógos). Usa a chave de serviço, que fica só no servidor.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const resp = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const PAPEIS = ["logos_admin", "logos_analista", "cliente_gestor", "cliente_leitor"];

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return resp(405, { erro: "Método não permitido." });
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  const { data: u, error: eu } = await admin.auth.getUser(token);
  if (eu || !u?.user) return resp(401, { erro: "Sessão inválida. Entre novamente." });
  const { data: quem } = await admin.from("perfis").select("papel").eq("user_id", u.user.id).maybeSingle();
  if (quem?.papel !== "logos_admin") return resp(403, { erro: "Somente o aprovador da Lógos cria usuários." });

  let b: { email?: string; senha?: string; nome?: string; papel?: string; cliente_id?: string | null };
  try { b = await req.json(); } catch { return resp(400, { erro: "Dados inválidos." }); }
  const email = String(b.email || "").trim().toLowerCase();
  const senha = String(b.senha || "");
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return resp(400, { erro: "E-mail inválido." });
  if (senha.length < 8) return resp(400, { erro: "A senha inicial precisa ter pelo menos 8 caracteres." });
  if (!b.papel || !PAPEIS.includes(b.papel)) return resp(400, { erro: "Escolha o perfil." });
  if (b.papel.startsWith("cliente") && !b.cliente_id) return resp(400, { erro: "Perfis de cliente precisam de um cliente." });

  const { data: novo, error: ec } = await admin.auth.admin.createUser({ email, password: senha, email_confirm: true });
  if (ec || !novo?.user) {
    const msg = /already|registered|exists/i.test(ec?.message || "") ? "Já existe um usuário com este e-mail." : "Não foi possível criar o usuário.";
    return resp(400, { erro: msg });
  }
  const { error: ep } = await admin.from("perfis").upsert({
    user_id: novo.user.id, email, nome: b.nome?.trim() || null, papel: b.papel,
    cliente_id: b.papel.startsWith("cliente") ? b.cliente_id : null,
  }, { onConflict: "user_id" });
  if (ep) return resp(500, { erro: "Usuário criado, mas o perfil não foi salvo. Ajuste na lista." });
  return resp(200, { ok: true, user_id: novo.user.id, email });
});
