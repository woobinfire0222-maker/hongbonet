(() => {
const cfg=window.HONGBONET_CONFIG,createClient=window.supabase?.createClient,$=s=>document.querySelector(s);
if(!cfg||!createClient){$("#adsMessage").textContent="서비스 연결을 불러오지 못했습니다.";return;}
const db=createClient(cfg.supabaseUrl,cfg.supabaseKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
let user=null,discord=null,providerToken=null;
const discordId=u=>{const i=(u?.identities||[]).find(x=>x.provider==="discord");const v=i?.identity_data?.sub||i?.identity_data?.provider_id||i?.id;return v?String(v):null;};
const name=u=>u?.user_metadata?.global_name||u?.user_metadata?.full_name||u?.user_metadata?.name||u?.user_metadata?.preferred_username||"Discord 사용자";
const avatar=u=>u?.user_metadata?.avatar_url||(u?.user_metadata?.avatar&&u?.user_metadata?.provider_id?"https://cdn.discordapp.com/avatars/"+encodeURIComponent(u.user_metadata.provider_id)+"/"+encodeURIComponent(u.user_metadata.avatar)+".png?size=96":"");
const say=(t,bad=false)=>{const e=$("#adsMessage");e.textContent=t;e.style.color=bad?"#c45161":"#6269e8";};
function signedOut(){user=null;discord=null;providerToken=null;$("#adsAuthState").classList.remove("hidden");$("#adsLogin").classList.remove("hidden");$("#adsSignedIn").classList.add("hidden");}
function status(active,title,detail){const e=$("#subscriptionStatus");e.classList.toggle("active",active);e.classList.toggle("inactive",!active);e.querySelector("strong").textContent=title;e.querySelector("small").textContent=detail;$("#optoutActive").classList.toggle("hidden",!active);$("#adsWithdraw").classList.toggle("hidden",!active);$("#optoutDone").classList.toggle("hidden",active);$("#adsConsent").classList.toggle("hidden",active);$("#adsConsentNote").classList.toggle("hidden",active);}
async function load(){status(false,"상태 확인 중","저장된 수신 설정을 확인하고 있습니다.");const {data,error}=await db.from("hongbonet_ad_subscriptions").select("is_subscribed,withdrawn_at").eq("user_id",user.id).maybeSingle();if(error){status(false,"상태를 확인할 수 없습니다","잠시 후 새로고침해 주세요.");say("수신 상태를 불러오지 못했습니다.",true);return;}const active=!!data?.is_subscribed;status(active,active?"광고 수신 중":"광고 수신 차단 상태",active?"현재 광고 DM 수신이 활성화되어 있습니다.":"이 계정은 광고 발송 대상이 아닙니다.");}
async function signedIn(session){user=session.user;providerToken=session.provider_token||null;discord=discordId(user);$("#adsAuthState").classList.add("hidden");$("#adsLogin").classList.add("hidden");$("#adsSignedIn").classList.remove("hidden");$("#adsName").textContent=name(user);$("#adsDiscordId").textContent=discord?"Discord ID · "+discord:"Discord 계정 식별자를 확인할 수 없습니다.";$("#adsAvatar").src=avatar(user)||"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 40 40'%3E%3Crect width='40' height='40' rx='20' fill='%236269e8'/%3E%3Ctext x='50%25' y='57%25' text-anchor='middle' font-size='20' fill='white'%3EH%3C/text%3E%3C/svg%3E";say("");if(!discord||!providerToken){status(false,"Discord 계정 확인 실패","다시 Discord 로그인해 주세요.");say("Discord 계정 인증 정보를 확인할 수 없습니다. 다시 로그인해 주세요.",true);return;}await load();}
async function login(){const {error}=await db.auth.signInWithOAuth({provider:"discord",options:{scopes:"identify",redirectTo:location.origin+location.pathname}});if(error)say("Discord 로그인에 실패했습니다: "+error.message,true);}
async function consent(){if(!user||!discord||!providerToken)return;const button=$("#adsConsent");button.disabled=true;button.textContent="동의 저장 중…";const {data,error}=await db.functions.invoke("hongbonet-ad-consent",{body:{action:"consented",terms_version:"2026-12-09"},headers:{"x-discord-provider-token":providerToken}});button.disabled=false;button.innerHTML='광고 다시 받기 <span>↗</span>';if(error||data?.error){say(data?.error||"동의를 저장하지 못했습니다. 다시 로그인한 뒤 시도해 주세요.",true);return;}say("광고 수신 동의가 저장되었습니다.");await load();}
async function performWithdraw(){if(!user||!discord||!providerToken)return;const button=$("#adsWithdraw");button.disabled=true;button.textContent="차단 처리 중…";const {data,error}=await db.functions.invoke("hongbonet-ad-consent",{body:{action:"withdrawn",terms_version:"2026-12-09"},headers:{"x-discord-provider-token":providerToken}});button.disabled=false;button.innerHTML='광고 DM 수신 차단 <span>↗</span>';if(error||data?.error){say(data?.error||"차단을 저장하지 못했습니다. 다시 로그인한 뒤 시도해 주세요.",true);return;}say("광고 DM 수신이 차단되었습니다.");await load();}
const bind=(selector,event,handler)=>{const element=$(selector);if(element)element.addEventListener(event,handler);};
bind("#adsLogin","click",login);
bind("#adsWithdraw","click",()=>openTerms());
const terms=$("#adsTerms"),humanModal=$("#adsHumanModal");
let humanAnswer=null,humanMode="withdraw";
function closeTerms(){terms.classList.add("hidden");}
function openTerms(){terms.classList.remove("hidden");}
function openHuman(mode){humanMode=mode;const a=1+Math.floor(Math.random()*9),b=1+Math.floor(Math.random()*9);humanAnswer=a+b;$("#adsHumanQuestion").textContent=a+" + "+b+" = ?";$("#adsHumanAnswer").value="";$("#adsHumanError").textContent="";$("#adsHumanTitle").textContent=mode==="withdraw"?"차단 전 숫자 확인":"재수신 전 숫자 확인";$("#adsHumanDescription").textContent="화면의 계산 결과를 숫자로 입력해 주세요.";$("#adsHumanSkip").classList.toggle("hidden",mode!=="withdraw");humanModal.classList.remove("hidden");$("#adsHumanAnswer").focus();}
function closeHuman(){humanModal.classList.add("hidden");humanAnswer=null;}
bind("#adsTermsClose","click",closeTerms);bind("#adsTermsCancel","click",closeTerms);
bind("#adsTermsConfirm","click",()=>{closeTerms();openHuman("withdraw");});
bind("#adsHumanClose","click",closeHuman);
bind("#adsHumanVerify","click",async()=>{const entered=Number($("#adsHumanAnswer").value);if(!$("#adsHumanAnswer").value.trim()||!Number.isInteger(entered)||entered!==humanAnswer){$("#adsHumanError").textContent="숫자가 맞지 않습니다. 다시 확인해 주세요.";$("#adsHumanAnswer").select();return;}const mode=humanMode;closeHuman();if(mode==="withdraw")await performWithdraw();else await consent();});
bind("#adsHumanSkip","click",async()=>{if(humanMode!=="withdraw")return;closeHuman();await performWithdraw();});
bind("#adsHumanAnswer","keydown",e=>{if(e.key==="Enter")$("#adsHumanVerify").click();});
bind("#adsConsent","click",()=>openHuman("consent"));
bind("#adsLogout","click",async()=>{const {error}=await db.auth.signOut();if(error)say("로그아웃에 실패했습니다.",true);else signedOut();});
if(!$("#adsLogin")||!$("#adsWithdraw")||!$("#adsConsent")||!$("#adsLogout"))say("페이지 구성 요소를 불러오지 못했습니다. 새로고침해 주세요.",true);
db.auth.onAuthStateChange((_event,session)=>setTimeout(()=>session?.user?signedIn(session):signedOut(),0));
(async()=>{const {data}=await db.auth.getSession();if(data.session?.user)await signedIn(data.session);else signedOut();})();
})();