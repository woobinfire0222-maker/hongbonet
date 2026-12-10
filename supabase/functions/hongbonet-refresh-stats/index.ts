import { createClient } from "npm:@supabase/supabase-js@2.57.0";
const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
const botToken = Deno.env.get("DISCORD_BOT_TOKEN") || Deno.env.get("DISCORD_TOKEN") || Deno.env.get("BOT_TOKEN") || "";
const allowedOrigins = new Set(["https://hongbonet.tendsite.shop","https://woobinfire0222-maker.github.io","http://localhost:5500","http://127.0.0.1:5500"]);
function reply(body: unknown, status: number, origin: string) {
  const headers = new Headers({"Content-Type":"application/json; charset=utf-8","Access-Control-Allow-Headers":"authorization, apikey, x-client-info, content-type","Access-Control-Allow-Methods":"POST, OPTIONS","Vary":"Origin"});
  if (origin && allowedOrigins.has(origin)) headers.set("Access-Control-Allow-Origin", origin);
  return new Response(JSON.stringify(body), {status, headers});
}
function cdnAsset(kind:string, guildId:string, hash:string|null, size:number) {
  if (!hash) return null;
  const ext = hash.startsWith("a_") ? "gif" : "png";
  return "https://cdn.discordapp.com/" + kind + "/" + encodeURIComponent(guildId) + "/" + encodeURIComponent(hash) + "." + ext + "?size=" + size;
}
Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin") || "";
  if (req.method === "OPTIONS") return reply({ok:true}, 200, origin);
  if (req.method !== "POST") return reply({error:"Method not allowed"}, 405, origin);
  if (origin && !allowedOrigins.has(origin)) return reply({error:"Origin not allowed"}, 403, origin);
  if (!botToken) return reply({error:"홍보넷 봇 연결 정보를 확인할 수 없습니다."}, 503, origin);
  try {
    const body = await req.json();
    const ids = Array.isArray(body.guild_ids) ? [...new Set(body.guild_ids.map((v:unknown)=>String(v)))].filter((v:string)=>/^\d{17,20}$/.test(v)).slice(0,80) : [];
    const candidateIds = Array.isArray(body.candidate_guild_ids) ? [...new Set(body.candidate_guild_ids.map((v:unknown)=>String(v)))].filter((v:string)=>/^\d{17,20}$/.test(v)).slice(0,100) : [];
    const meResponse = await fetch("https://discord.com/api/v10/users/@me", {headers:{Authorization:"Bot "+botToken}});
    if (!meResponse.ok) {
      console.error("hongbonet-refresh-stats bot identity check", meResponse.status);
      return reply({error:"홍보넷 봇 인증을 확인하지 못했습니다."}, 503, origin);
    }
    const botUser = await meResponse.json();
    const botInviteUrl = "https://discord.com/oauth2/authorize?client_id=" + encodeURIComponent(botUser.id) + "&scope=bot%20applications.commands&permissions=84992";
    if (candidateIds.length) {
      const accessToken = (req.headers.get("authorization") || "").replace(/^Bearer\\s+/i, "");
      if (!accessToken) return reply({error:"Discord 로그인이 필요합니다."}, 401, origin);
      const authClient = createClient(supabaseUrl, anonKey, {auth:{persistSession:false,autoRefreshToken:false}});
      const {data:authData,error:authError} = await authClient.auth.getUser(accessToken);
      if (authError || !authData.user) return reply({error:"로그인 세션을 확인할 수 없습니다."}, 401, origin);
    }
    const botGuildIds: string[] = [];
    for (let i=0;i<candidateIds.length;i+=4) {
      const batch = await Promise.all(candidateIds.slice(i,i+4).map(async (guildId:string) => {
        const check = await fetch("https://discord.com/api/v10/guilds/"+encodeURIComponent(guildId), {headers:{Authorization:"Bot "+botToken}});
        if (check.status === 404) return null;
        if (!check.ok) {
          console.error("hongbonet-refresh-stats candidate check", guildId, check.status);
          throw new Error("Discord guild membership check failed");
        }
        return guildId;
      }));
      botGuildIds.push(...batch.filter((value): value is string => !!value));
    }
    if (!ids.length) return reply({servers:[],bot_guild_ids:botGuildIds,bot_invite_url:botInviteUrl}, 200, origin);
    const admin = createClient(supabaseUrl, serviceKey, {auth:{persistSession:false,autoRefreshToken:false}});
    const {data:rows,error} = await admin.from("hongbonet_servers").select("id,discord_guild_id,guild_name,guild_icon,banner_url,member_count").in("discord_guild_id", ids).eq("status","approved").eq("is_public",true);
    if (error) throw error;
    const results: any[] = [];
    for (let i=0;i<(rows || []).length;i+=4) {
      const batch = await Promise.all((rows || []).slice(i,i+4).map(async (row:any) => {
        const response = await fetch("https://discord.com/api/v10/guilds/"+encodeURIComponent(row.discord_guild_id)+"?with_counts=true",{headers:{Authorization:"Bot "+botToken}});
        if (response.status === 404) {
          await admin.from("hongbonet_servers").update({bot_in_server:false}).eq("id",row.id);
          return {...row,bot_in_server:false};
        }
        if (!response.ok) {
          console.error("hongbonet-refresh-stats Discord API", row.discord_guild_id, response.status);
          return {...row,bot_in_server:null};
        }
        const guild = await response.json();
        const banner = cdnAsset("banners",row.discord_guild_id,guild.banner || guild.splash || guild.discovery_splash,1024);
        const patch = {
          guild_name:String(guild.name || row.guild_name).slice(0,100),
          guild_icon:guild.icon ?? null,
          member_count:Number.isFinite(guild.approximate_member_count) ? guild.approximate_member_count : null,
          banner_url:row.banner_url || banner,
          bot_in_server:true
        };
        const {error:updateError} = await admin.from("hongbonet_servers").update(patch).eq("id",row.id);
        if (updateError) console.error("hongbonet-refresh-stats database update", row.discord_guild_id, updateError.message);
        return {...row,...patch};
      }));
      results.push(...batch);
    }
    return reply({servers:results,bot_guild_ids:botGuildIds,bot_invite_url:botInviteUrl}, 200, origin);
  } catch (error) {
    console.error("hongbonet-refresh-stats", error instanceof Error ? error.message : "unknown");
    return reply({error:"서버 정보를 갱신하지 못했습니다."}, 500, origin);
  }
});