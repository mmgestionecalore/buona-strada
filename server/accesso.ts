// Buona Strada: attivazione dell'accesso con codice monouso (nessuna registrazione libera)
import { createClient } from "npm:@supabase/supabase-js@2";
const CORS = { "Access-Control-Allow-Origin": "https://mmgestionecalore.github.io", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS", "content-type": "application/json" };
const DOMINIO = "@mmgestionecalore.github.io";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const no = (m: string, s = 400) => new Response(JSON.stringify({ errore: m }), { status: s, headers: CORS });
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return no("Richiesta non valida", 405);
  let b; try { b = await req.json(); } catch { return no("Richiesta non valida"); }
  const codice = String(b?.codice || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 40);
  const username = String(b?.username || "").trim().toLowerCase(), password = String(b?.password || "");
  if (codice.length < 10) return no("Il codice non è valido");
  if (password.length < 8 || password.length > 72) return no("La password deve avere almeno 8 caratteri");
  const h = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(codice)))].map((x) => x.toString(16).padStart(2, "0")).join("");
  const { data: c, error: e0 } = await db.from("codici").update({ usato_il: new Date().toISOString() }).eq("hash", h).is("usato_il", null).gt("scade_il", new Date().toISOString()).select().maybeSingle();
  if (e0) { console.error(e0); return no("Servizio non disponibile, riprova tra poco", 500); }
  if (!c) return no("Il codice non è valido o è già stato usato");
  const libera = () => db.from("codici").update({ usato_il: null }).eq("hash", h);
  if (c.reset_user) {
    const { error } = await db.auth.admin.updateUserById(c.reset_user, { password });
    if (error) { await libera(); console.error(error); return no("Password non accettata: scegline una diversa"); }
    const { data: p } = await db.from("profili").select("username").eq("user_id", c.reset_user).single();
    return new Response(JSON.stringify({ ok: true, username: p?.username }), { headers: CORS });
  }
  if (!/^[a-z0-9._-]{3,30}$/.test(username)) { await libera(); return no("Il nome utente può avere lettere senza accenti, numeri e punti (almeno 3)"); }
  const { data: u, error } = await db.auth.admin.createUser({ email: username + DOMINIO, password, email_confirm: true });
  if (error) { await libera(); console.error(error); return no(/already|exists/i.test(error.message) ? "Questo nome utente esiste già" : "Password non accettata: scegline una diversa"); }
  const { error: e2 } = await db.from("profili").insert({ user_id: u.user.id, username, nome: c.nome, ruolo: c.ruolo });
  if (e2) { console.error(e2); await db.auth.admin.deleteUser(u.user.id); await libera(); return no("Attivazione non riuscita, riprova", 500); }
  return new Response(JSON.stringify({ ok: true, username }), { headers: CORS });
});
