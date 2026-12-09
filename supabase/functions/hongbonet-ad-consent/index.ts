import { createClient } from "npm:@supabase/supabase-js@2.57.0";

const url = Deno.env.get("SUPABASE_URL")!;
const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const VERSION = "2026-12-09";
const origins = new Set(["https://hongbonet.tendsite.shop","https://woobinfire0222-maker.github.io","http://localhost:5500","http://127.0.0.1:5500"]);

function reply(body: unknown, status = 200, origin = "") {
  const headers = new Headers({
    "Content-Type":"application/json; charset=utf-8",
    "Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info, x-discord-provider-token",
    "Access-Control-Allow-Methods":"POST, OPTIONS",
    "Vary":"Origin"
  });
  if (origin && origins.has(origin)) headers.set("Access-Control-Allow-Origin", origin);
  return new Response(JSON.stringify(body), {status, headers});
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin") || "";
  if (req.method === "OPTIONS") {
    if (origin && !origins.has(origin)) return new Response("Origin not allowed", {status:403});
    return reply({ok:true}, 200, origin);
  }
  if (req.method !== "POST") return reply({error:"Method not allowed"},405,origin);
  if (origin && !origins.has(origin)) return reply({error:"Origin not allowed"},403,origin);
  try {
    const access = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i,"");
    const providerToken = req.headers.get("x-discord-provider-token") || "";
    if (!access || !providerToken) return reply({error:"Discord 로그인 정보가 필요합니다."},401,origin);
    const authClient = createClient(url,anon,{auth:{persistSession:false,autoRefreshToken:false}});
    const {data:auth,error:authError} = await authClient.auth.getUser(access);
    if (authError || !auth.user) return reply({error:"로그인 세션을 확인할 수 없습니다."},401,origin);
    const identity = (auth.user.identities || []).find((item:any)=>item.provider==="discord");
    if (!identity) return reply({error:"연결된 Discord 계정을 확인할 수 없습니다."},403,origin);
    const discordResponse = await fetch("https://discord.com/api/v10/users/@me",{headers:{Authorization:"Bearer "+providerToken}});
    if (!discordResponse.ok) return reply({error:"Discord 계정 인증이 만료되었습니다. 다시 로그인해 주세요."},401,origin);
    const discordUser = await discordResponse.json();
    const identityId = String(identity.identity_data?.sub || identity.identity_data?.provider_id || identity.id || "");
    if (!identityId || String(discordUser.id) !== identityId) return reply({error:"로그인한 Discord 계정과 인증 정보가 일치하지 않습니다."},403,origin);
    const body = await req.json();
    const action = String(body.action || "");
    const termsVersion = String(body.terms_version || "");
    if (!["consented","withdrawn"].includes(action)) return reply({error:"요청이 올바르지 않습니다."},400,origin);
    if (action === "consented" && termsVersion !== VERSION) return reply({error:"최신 약관을 확인한 뒤 다시 동의해 주세요."},409,origin);
    const admin = createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
    const now = new Date().toISOString();
    if (action === "consented") {
      const {error} = await admin.from("hongbonet_ad_subscriptions").upsert({
        user_id:auth.user.id, discord_user_id:String(discordUser.id), is_subscribed:true,
        consented_at:now, withdrawn_at:null, terms_version:VERSION, updated_at:now
      },{onConflict:"user_id"});
      if (error) throw error;
    } else {
      const {error} = await admin.from("hongbonet_ad_subscriptions").upsert({
        user_id:auth.user.id, discord_user_id:String(discordUser.id), is_subscribed:false,
        withdrawn_at:now, terms_version:VERSION, updated_at:now
      },{onConflict:"user_id"});
      if (error) throw error;
    }
    const {error:logError} = await admin.from("hongbonet_ad_consent_logs").insert({
      user_id:auth.user.id, discord_user_id:String(discordUser.id), action, terms_version:VERSION
    });
    if (logError) console.error("hongbonet-ad-consent log:",logError.message);
    return reply({ok:true,action,updated_at:now},200,origin);
  } catch (error) {
    console.error("hongbonet-ad-consent:",error instanceof Error?error.message:"unknown error");
    return reply({error:"수신 설정을 저장하지 못했습니다. 잠시 후 다시 시도해 주세요."},500,origin);
  }
});