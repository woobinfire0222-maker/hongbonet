import { createClient } from "npm:@supabase/supabase-js@2.57.0";

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const allowedOrigins = new Set([
  "https://woobinfire0222-maker.github.io",
  "https://hongbonet.tendsite.shop",
  "https://tendsite.shop",
  "http://localhost:5500",
  "http://127.0.0.1:5500",
]);
const categories = new Set(["친목", "게임", "개발·기술", "창작", "학습", "음악", "팬덤", "홍보·정보", "기타"]);

function response(body: unknown, status = 200, origin = "") {
  const headers = new Headers({
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-discord-provider-token",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  });
  if (origin && allowedOrigins.has(origin)) headers.set("Access-Control-Allow-Origin", origin);
  return new Response(JSON.stringify(body), { status, headers });
}
function validInvite(value: string) {
  try {
    const url = new URL(value);
    const hostOk = ["discord.gg", "www.discord.gg", "discord.com", "www.discord.com"].includes(url.hostname);
    return hostOk && /^\/(invite\/)?[A-Za-z0-9-]+\/?$/.test(url.pathname);
  } catch { return false; }
}
function validHttpUrl(value: string | null) {
  if (!value) return true;
  try { const url = new URL(value); return url.protocol === "https:" || url.protocol === "http:"; }
  catch { return false; }
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin") || "";
  if (req.method === "OPTIONS") {
    if (origin && !allowedOrigins.has(origin)) return new Response("Origin not allowed", { status:403 });
    return response({ ok:true }, 200, origin);
  }
  if (req.method !== "POST") return response({ error:"Method not allowed" }, 405, origin);
  if (origin && !allowedOrigins.has(origin)) return response({ error:"Origin not allowed" }, 403, origin);
  try {
    const accessToken = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    const discordToken = req.headers.get("x-discord-provider-token") || "";
    if (!accessToken || !discordToken) return response({ error:"Discord 로그인 정보가 필요합니다." }, 401, origin);

    const authClient = createClient(supabaseUrl, anonKey, { auth:{ persistSession:false, autoRefreshToken:false } });
    const { data:authData, error:authError } = await authClient.auth.getUser(accessToken);
    if (authError || !authData.user) return response({ error:"로그인 세션을 확인할 수 없습니다." }, 401, origin);
    const user = authData.user;
    const body = await req.json();
    const guildId = String(body.discord_guild_id || "");
    const shortDescription = String(body.short_description || "").trim();
    const description = String(body.description || "").trim();
    const inviteUrl = String(body.invite_url || "").trim();
    const category = String(body.category || "");
    const bannerUrl = body.banner_url ? String(body.banner_url).trim() : null;
    const tags = Array.isArray(body.tags)
      ? [...new Set(body.tags.map((tag:unknown) => String(tag).trim()).filter(Boolean))].slice(0,8).map((tag:string) => tag.slice(0,20))
      : [];

    if (!/^\d{17,20}$/.test(guildId)) return response({ error:"Discord 서버 ID가 올바르지 않습니다." }, 400, origin);
    if (shortDescription.length < 8 || shortDescription.length > 160) return response({ error:"한 줄 소개는 8~160자로 작성해 주세요." }, 400, origin);
    if (description.length > 5000) return response({ error:"상세 설명은 5,000자를 넘을 수 없습니다." }, 400, origin);
    if (!validInvite(inviteUrl)) return response({ error:"Discord 초대 링크가 올바르지 않습니다." }, 400, origin);
    if (!categories.has(category)) return response({ error:"지원하지 않는 카테고리입니다." }, 400, origin);
    if (!validHttpUrl(bannerUrl)) return response({ error:"배너 주소는 http 또는 https URL이어야 합니다." }, 400, origin);

    const discordResponse = await fetch("https://discord.com/api/v10/users/@me/guilds", {
      headers:{ Authorization:"Bearer " + discordToken },
    });
    if (!discordResponse.ok) return response({ error:discordResponse.status === 401 ? "Discord 인증이 만료되었습니다. 다시 로그인해 주세요." : "Discord 서버 권한을 확인할 수 없습니다." }, 403, origin);
    const guilds = await discordResponse.json();
    const guild = guilds.find((item:any) => String(item.id) === guildId);
    if (!guild) return response({ error:"현재 Discord 계정에서 확인되지 않는 서버입니다." }, 403, origin);
    let hasAdminPermission = guild.owner === true;
    try { hasAdminPermission = hasAdminPermission || ((BigInt(guild.permissions || "0") & 8n) === 8n); }
    catch { /* Invalid permission data never grants access. */ }
    if (!hasAdminPermission) return response({ error:"해당 서버의 소유자 또는 관리자 권한이 필요합니다." }, 403, origin);

    const botToken = Deno.env.get("DISCORD_BOT_TOKEN") || Deno.env.get("DISCORD_TOKEN") || Deno.env.get("BOT_TOKEN") || "";
    if (!botToken) {
      console.error("hongbonet-register: Discord bot token secret is not configured");
      return response({ error:"홍보넷 봇 연결 상태를 확인할 수 없습니다. 관리자에게 문의해 주세요." }, 503, origin);
    }
    const botGuildResponse = await fetch("https://discord.com/api/v10/guilds/" + encodeURIComponent(guildId) + "?with_counts=true", {
      headers:{ Authorization:"Bot " + botToken },
    });
    if (botGuildResponse.status === 404) {
      return response({ error:"홍보넷 봇이 해당 서버에 없습니다. 먼저 홍보넷 봇을 서버에 초대한 뒤 다시 등록해 주세요." }, 403, origin);
    }
    if (!botGuildResponse.ok) {
      console.error("hongbonet-register: bot guild verification failed", botGuildResponse.status);
      return response({ error:"홍보넷 봇의 서버 참여 여부를 확인하지 못했습니다. 잠시 후 다시 시도해 주세요." }, 503, origin);
    }
    const botGuild = await botGuildResponse.json();

    const adminClient = createClient(supabaseUrl, serviceKey, { auth:{ persistSession:false, autoRefreshToken:false } });
    const { data:existing, error:existingError } = await adminClient.from("hongbonet_servers")
      .select("id,owner_user_id").eq("discord_guild_id", guildId).maybeSingle();
    if (existingError) return response({ error:"기존 등록 정보를 확인하지 못했습니다." }, 500, origin);
    if (existing) return response({ error:existing.owner_user_id === user.id ? "이미 등록된 서버입니다. 내 서버 관리에서 수정할 수 있습니다." : "이미 다른 계정에서 등록한 서버입니다." }, 409, origin);

    const { data:inserted, error:insertError } = await adminClient.from("hongbonet_servers").insert({
      discord_guild_id:guildId,
      owner_user_id:user.id,
      guild_name:String(botGuild.name || guild.name || "Discord 서버").slice(0,100),
      guild_icon:botGuild.icon ?? guild.icon ?? null,
      member_count:Number.isFinite(botGuild.approximate_member_count) ? botGuild.approximate_member_count : null,
      bot_in_server:true,
      short_description:shortDescription,
      description,
      invite_url:inviteUrl,
      banner_url:bannerUrl || (botGuild.banner ? "https://cdn.discordapp.com/banners/" + guildId + "/" + botGuild.banner + "." + (botGuild.banner.startsWith("a_") ? "gif" : "png") + "?size=1024" : null),
      category,
      tags,
      status:"approved",
      is_public:true,
    }).select("id,status").single();

    if (insertError) {
      if (insertError.code === "23505") return response({ error:"이미 등록된 서버입니다." }, 409, origin);
      return response({ error:"서버 등록에 실패했습니다." }, 500, origin);
    }
    return response({ ok:true, listing:inserted }, 201, origin);
  } catch (error) {
    console.error("hongbonet-register", error instanceof Error ? error.message : "unknown error");
    return response({ error:"요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요." }, 500, origin);
  }
});
