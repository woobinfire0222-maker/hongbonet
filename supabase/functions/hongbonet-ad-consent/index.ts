import { createClient } from "npm:@supabase/supabase-js@2.57.0";
const url = Deno.env.get("SUPABASE_URL")!;
const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const VERSION = "2026-12-09";
const origins = new Set(["https://hongbonet.tendsite.shop","https://woobinfire0222-maker.github.io","http://localhost:5500","http://127.0.0.1:5500"]);
function reply(body: unknown, status = 200, origin = "") {
  const headers = new Headers({"Content-Type":"application/json; charset=utf-8","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS","Vary":"Origin"});
  if (origin && origins.has(origin)) headers.set("Access-Control-Allow-Origin", origin);
  return new Response(JSON.stringify(body), {status, headers});
}
Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin") || "";
  if (req.method === "OPTIONS") { if (origin && !origins.has(origin)) return new Response("Origin not allowed", {status:403}); return reply({ok:true}, 200, origin); }
  if (req.method !== "POST") return reply({error:"Method not allowed"},405,origin);
  if (origin && !origins.has(origin)) return reply({error:"Origin not allowed"},403,origin);
  try {
    const access = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i,"");
    if (!access) return reply({error:"로그인 세션이 필요합니다. Discord로 다시 로그인해 주세요."},401,origin);
    const authClient = createClient(url,anon,{auth:{persistSession:false,autoRefreshToken:false}});
    const {data:auth,error:authError} = await authClient.auth.getUser(access);
    if (authError || !auth.user) return reply({error:"로그인 세션을 확인할 수 없습니다. 다시 로그인해 주세요."},401,origin);
    const identity = (auth.user.identities || []).find((item:any)=>item.provider==="discord");
    if (!identity) return reply({error:"연결된 Discord 계정을 확인할 수 없습니다. Discord로 다시 로그인해 주세요."},403,origin);
    const discordId = String(auth.user.user_metadata?.provider_id || auth.user.user_metadata?.sub || identity.identity_data?.sub || identity.identity_data?.provider_id || identity.identity_data?.id || identity.id || "");
    if (!/^\d{17,20}$/.test(discordId)) return reply({error:"Discord 계정 식별자를 확인할 수 없습니다. 다시 로그인해 주세요."},403,origin);
    const body = await req.json();
    const action = String(body.action || "");
    const admin = createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
    if (action === "status") {
      const {data,error} = await admin.from("hongbonet_ad_subscriptions").select("is_subscribed,withdrawn_at,consented_at,terms_version").eq("discord_user_id",discordId).maybeSingle();
      if (error) throw error;
      return reply({ok:true,is_subscribed:!!data?.is_subscribed,withdrawn_at:data?.withdrawn_at ?? null,consented_at:data?.consented_at ?? null,terms_version:data?.terms_version ?? null},200,origin);
    }
    const termsVersion = String(body.terms_version || "");
    if (!["consented","withdrawn"].includes(action)) return reply({error:"요청이 올바르지 않습니다."},400,origin);
    if (action === "consented" && termsVersion !== VERSION) return reply({error:"최신 약관을 확인한 뒤 다시 동의해 주세요."},409,origin);
    const now = new Date().toISOString();
    const values = action === "consented"
      ? {user_id:auth.user.id,discord_user_id:discordId,is_subscribed:true,consented_at:now,withdrawn_at:null,terms_version:VERSION,updated_at:now}
      : {user_id:auth.user.id,discord_user_id:discordId,is_subscribed:false,withdrawn_at:now,terms_version:VERSION,updated_at:now};
    const {error:saveError} = await admin.from("hongbonet_ad_subscriptions").upsert(values,{onConflict:"discord_user_id"});
    if (saveError) throw saveError;
    const {error:logError} = await admin.from("hongbonet_ad_consent_logs").insert({user_id:auth.user.id,discord_user_id:discordId,action,terms_version:VERSION});
    if (logError) console.error("hongbonet-ad-consent log:",logError.message);
    return reply({ok:true,action,updated_at:now},200,origin);
  } catch (error) {
    console.error("hongbonet-ad-consent:",JSON.stringify(error, Object.getOwnPropertyNames(error as object)));
    return reply({error:"수신 설정을 저장하지 못했습니다. 잠시 후 다시 시도해 주세요."},500,origin);
  }
});