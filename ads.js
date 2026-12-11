(() => {
const cfg=window.HONGBONET_CONFIG,createClient=window.supabase?.createClient,$=s=>document.querySelector(s);
if(!cfg||!createClient){const message=$("#adsMessage");if(message)message.textContent="서비스 연결을 불러오지 못했습니다.";return;}
const db=createClient(cfg.supabaseUrl,cfg.supabaseKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
let user=null,discord=null;
const discordId=u=>{
  const identity=(u?.identities||[]).find(x=>x.provider==="discord");
  const value=u?.user_metadata?.provider_id||u?.user_metadata?.sub||identity?.identity_data?.sub||identity?.identity_data?.provider_id||identity?.identity_data?.id||identity?.id;
  return value?String(value):null;
};
const name=u=>u?.user_metadata?.global_name||u?.user_metadata?.full_name||u?.user_metadata?.name||u?.user_metadata?.preferred_username||"Discord 사용자";
const avatar=u=>{
  const meta=u?.user_metadata||{},identity=(u?.identities||[]).find(x=>x.provider==="discord")?.identity_data||{};
  if(meta.avatar_url||meta.picture)return meta.avatar_url||meta.picture;
  const id=meta.provider_id||identity.sub||identity.provider_id||identity.id;
  const hash=meta.avatar||identity.avatar;
  if(id&&hash)return "https://cdn.discordapp.com/avatars/"+encodeURIComponent(id)+"/"+encodeURIComponent(hash)+"."+(String(hash).startsWith("a_")?"gif":"png")+"?size=96";
  return "";
};
const say=(message,bad=false)=>{const el=$("#adsMessage");if(el){el.textContent=message;el.style.color=bad?"#c45161":"#6269e8";}};
function signedOut(){
  user=null;discord=null;
  $("#adsAuthState")?.classList.remove("hidden");
  $("#adsLogin")?.classList.remove("hidden");
  $("#adsSignedIn")?.classList.add("hidden");
}
function status(active,title,detail){
  const el=$("#subscriptionStatus");
  el.classList.toggle("active",active);el.classList.toggle("inactive",!active);
  el.querySelector("strong").textContent=title;el.querySelector("small").textContent=detail;
  $("#optoutActive").classList.toggle("hidden",!active);
  $("#adsWithdraw").classList.toggle("hidden",!active);
  $("#optoutDone").classList.toggle("hidden",active);
  $("#adsConsent").classList.toggle("hidden",active);
  $("#adsConsentNote").classList.toggle("hidden",active);
}
async function load(){
  status(false,"상태 확인 중","저장된 수신 설정을 확인하고 있습니다.");
  try{
    const {data,error}=await db.functions.invoke("hongbonet-ad-consent",{body:{action:"status"}});
    if(error||data?.error){
      status(false,"상태를 확인할 수 없습니다","잠시 후 새로고침해 주세요.");
      $("#adsWithdraw").classList.add("hidden");$("#adsConsent").classList.add("hidden");
      say(data?.error||error?.message||"수신 상태를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.",true);return;
    }
    const active=!!data?.is_subscribed;
    status(active,active?"광고 수신 중":"광고 수신 차단 상태",active?"현재 광고 DM 수신이 활성화되어 있습니다.":"이 계정은 광고 발송 대상이 아닙니다.");
  }catch(error){
    status(false,"상태를 확인할 수 없습니다","잠시 후 새로고침해 주세요.");
    $("#adsWithdraw").classList.add("hidden");$("#adsConsent").classList.add("hidden");
    say(error?.message||"수신 상태를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.",true);
  }
}
async function signedIn(session){
  user=session.user;discord=discordId(user);
  $("#adsAuthState").classList.add("hidden");$("#adsLogin").classList.add("hidden");$("#adsSignedIn").classList.remove("hidden");
  $("#adsName").textContent=name(user);$("#adsDiscordId").textContent=discord?"Discord ID · "+discord:"Discord 계정 식별자를 확인할 수 없습니다.";
  const image=$("#adsAvatar"),fallback="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 40 40'%3E%3Crect width='40' height='40' rx='20' fill='%236269e8'/%3E%3Ctext x='50%25' y='57%25' text-anchor='middle' font-size='20' fill='white'%3EH%3C/text%3E%3C/svg%3E";
  image.onerror=()=>{image.onerror=null;image.src=fallback;};image.src=avatar(user)||fallback;
  say("");
  if(!discord){
    status(false,"Discord 계정 확인 실패","다시 Discord 로그인해 주세요.");
    $("#adsWithdraw").classList.add("hidden");$("#adsConsent").classList.add("hidden");
    say("연결된 Discord 계정 식별자를 확인할 수 없습니다. 다시 로그인해 주세요.",true);return;
  }
  await load();
}
async function login(){
  const {error}=await db.auth.signInWithOAuth({provider:"discord",options:{scopes:"identify",redirectTo:location.origin+location.pathname}});
  if(error)say("Discord 로그인에 실패했습니다: "+error.message,true);
}
async function consent(){
  if(!user||!discord){say("먼저 Discord 로그인을 완료해 주세요.",true);return;}
  const button=$("#adsConsent");button.disabled=true;button.textContent="동의 저장 중…";
  try{
    const {data,error}=await db.functions.invoke("hongbonet-ad-consent",{body:{action:"consented",terms_version:"2026-12-09"}});
    if(error||data?.error){say(data?.error||error?.message||"동의를 저장하지 못했습니다. 다시 시도해 주세요.",true);return;}
    say("광고 수신 동의가 저장되었습니다.");await load();
  }catch(error){say(error?.message||"동의를 저장하지 못했습니다. 다시 시도해 주세요.",true);}
  finally{button.disabled=false;button.innerHTML='광고 다시 받기 <span>↗</span>';}
}
async function performWithdraw(){
  if(!user||!discord){say("로그인 정보를 확인할 수 없습니다. 다시 Discord 로그인해 주세요.",true);return;}
  const button=$("#adsWithdraw");button.disabled=true;button.textContent="차단 처리 중…";
  try{
    const {data,error}=await db.functions.invoke("hongbonet-ad-consent",{body:{action:"withdrawn",terms_version:"2026-12-09"}});
    if(error||data?.error){say(data?.error||error?.message||"차단을 저장하지 못했습니다. 다시 시도해 주세요.",true);return;}
    say("광고 DM 수신이 차단되었습니다.");await load();
  }catch(error){say(error?.message||"차단을 저장하지 못했습니다. 다시 시도해 주세요.",true);}
  finally{button.disabled=false;button.innerHTML='광고 DM 수신 차단 <span>↗</span>';}
}
const bind=(selector,event,handler)=>{const element=$(selector);if(element)element.addEventListener(event,handler);};
bind("#adsLogin","click",login);
bind("#adsWithdraw","click",performWithdraw);
bind("#adsConsent","click",consent);
bind("#adsLogout","click",async()=>{const {error}=await db.auth.signOut();if(error)say("로그아웃에 실패했습니다.",true);else signedOut();});
if(!$("#adsLogin")||!$("#adsWithdraw")||!$("#adsConsent")||!$("#adsLogout"))say("페이지 구성 요소를 불러오지 못했습니다. 새로고침해 주세요.",true);
db.auth.onAuthStateChange((_event,session)=>setTimeout(()=>session?.user?signedIn(session):signedOut(),0));
(async()=>{const {data,error}=await db.auth.getSession();if(error){say("로그인 상태를 확인하지 못했습니다.",true);return;}if(data.session?.user)await signedIn(data.session);else signedOut();})();
})();