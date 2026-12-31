(() => {
  const cfg = window.HONGBONET_CONFIG;
  const client = window.supabase?.createClient;
  if (!cfg || !client) {
    document.addEventListener("DOMContentLoaded", () => {
      const state = document.getElementById("resultsState");
      if (state) state.textContent = "서비스 설정을 불러오지 못했습니다.";
    });
    return;
  }

  const supabase = client(cfg.supabaseUrl, cfg.supabaseKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });
  const tendSupabase = client(cfg.supabaseUrl, cfg.supabaseKey, {
    auth: { storageKey:"tend-group-account-auth", persistSession:true, autoRefreshToken:true, detectSessionInUrl:false }
  });
  let dataClient = supabase;
  let activeAuthType = "discord";

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const state = { user: null, session: null, discordSession: null, servers: [], myServers: [], selectedCategory: "전체", query: "", sort: "recent", guilds: [], editingId: null, reportServerId: null, admin: false };
  const categories = ["친목","게임","개발·기술","창작","학습","음악","팬덤","홍보·정보","기타"];
  const columns = "id,discord_guild_id,owner_user_id,guild_name,guild_icon,short_description,description,invite_url,banner_url,category,tags,member_count,bot_in_server,status,is_public,review_note,bump_count,last_bump_at,created_at,updated_at";
  let toastTimer;

  function escapeHTML(value = "") {
    return String(value).replace(/[&<>"']/g, ch => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[ch]));
  }
  function cleanText(value = "") { return String(value).trim(); }
  function toast(message) {
    const el = $("#toast");
    if (!el) return;
    el.textContent = message;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 2800);
  }
  function setButtonLoading(button, loading, label) {
    if (!button) return;
    button.disabled = loading;
    button.dataset.originalLabel ||= button.innerHTML;
    button.innerHTML = loading ? '<span class="loader"></span> 처리 중' : (label || button.dataset.originalLabel);
  }
  function formatNumber(value) {
    return Number.isFinite(Number(value)) ? new Intl.NumberFormat("ko-KR").format(Number(value)) : "—";
  }
  function relativeTime(value) {
    if (!value) return "아직 끌어올리지 않음";
    const diff = Math.max(0, Date.now() - new Date(value).getTime());
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return "방금 전";
    if (mins < 60) return mins + "분 전";
    const hours = Math.floor(mins / 60);
    if (hours < 24) return hours + "시간 전";
    return Math.floor(hours / 24) + "일 전";
  }
  function statusText(status) {
    return ({ pending:"공개 중", approved:"공개 중", rejected:"공개 중", suspended:"비공개 처리" })[status] || status;
  }
  function avatarUrl(guildId, icon) {
    if (!icon || !guildId) return "";
    const ext = icon.startsWith("a_") ? "gif" : "png";
    return "https://cdn.discordapp.com/icons/" + encodeURIComponent(guildId) + "/" + encodeURIComponent(icon) + "." + ext + "?size=128";
  }
  function coverMarkup(server) {
    const colors = ["#ef8745","#477be7","#8059d6","#20a18b","#d45d91","#2798b8","#d5a42d","#d96b5d"];
    const key = String(server.discord_guild_id || server.id || server.guild_name || "hongbonet");
    let hash = 0;
    for (let i = 0; i < key.length; i++) hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
    const color = colors[hash % colors.length];
    const icon = avatarUrl(server.discord_guild_id, server.guild_icon);
    const initial = escapeHTML((server.guild_name || "H").slice(0,1).toUpperCase());
    const visual = icon
      ? '<img class="cover-center-icon" src="' + escapeHTML(icon) + '" alt="" loading="lazy" onerror="this.classList.add(&quot;image-failed&quot;)"><span class="cover-center-fallback">' + initial + '</span>'
      : '<span class="cover-center-fallback">' + initial + '</span>';
    return '<div class="cover-color" style="--cover-color:' + color + '">' + visual + '</div>';
  }
  function avatarMarkup(server, detail = false) {
    const cls = detail ? "detail-avatar" : "server-avatar";
    const fallback = detail ? "detail-avatar-fallback" : "server-avatar-fallback";
    const url = avatarUrl(server.discord_guild_id, server.guild_icon);
    const initial = escapeHTML((server.guild_name || "H").slice(0,1).toUpperCase());
    if (url) return '<img class="' + cls + '" src="' + escapeHTML(url) + '" alt="" loading="lazy" data-fallback="' + initial + '" data-fallback-class="' + fallback + '" onerror="const s=document.createElement(\'span\');s.className=this.dataset.fallbackClass;s.textContent=this.dataset.fallback;this.replaceWith(s)">';
    return '<span class="' + fallback + '">' + initial + '</span>';
  }
  function cardMarkup(server, index) {
    const tags = (server.tags || []).slice(0,4).map(tag => '<span class="card-tag">#' + escapeHTML(tag) + '</span>').join("");
    const memberLabel = server.member_count == null ? "멤버 정보 없음" : "멤버 <b>" + formatNumber(server.member_count) + "</b>";
    return '<article class="server-card" data-server-id="' + escapeHTML(server.id) + '" style="animation-delay:' + Math.min(index * 45, 360) + 'ms">' +
      '<div class="card-cover">' + coverMarkup(server) + '</div>' +
      '<div class="card-body"><div class="card-meta"><span class="card-category">' + escapeHTML(server.category) + '</span><span class="card-bump">' + escapeHTML(relativeTime(server.last_bump_at)) + '</span></div>' +
      '<h3>' + escapeHTML(server.guild_name) + '</h3><p class="card-description">' + escapeHTML(server.short_description) + '</p>' +
      '<div class="card-tags">' + tags + '</div><div class="card-bottom"><span class="card-members">' + memberLabel + '</span><div class="card-actions"><a class="card-join" href="' + escapeHTML(server.invite_url) + '" target="_blank" rel="noopener noreferrer">바로 참가하기 ↗</a><button class="card-open" data-open-detail="' + escapeHTML(server.id) + '">정보 보기</button></div></div></div></article>';
  }
  function filteredServers() {
    const query = state.query.toLocaleLowerCase("ko");
    let list = state.servers.filter(server => {
      if (state.selectedCategory !== "전체" && server.category !== state.selectedCategory) return false;
      if (!query) return true;
      const haystack = [server.guild_name, server.short_description, server.description, server.category, ...(server.tags || [])].join(" ").toLocaleLowerCase("ko");
      return haystack.includes(query);
    });
    if (state.sort === "bump") list.sort((a,b) => new Date(b.last_bump_at || 0) - new Date(a.last_bump_at || 0));
    else if (state.sort === "popular") list.sort((a,b) => (b.member_count || 0) - (a.member_count || 0));
    else list.sort((a,b) => new Date(b.created_at) - new Date(a.created_at));
    return list;
  }
  function renderServers() {
    const grid = $("#serverGrid");
    const empty = $("#emptyState");
    if (!grid) return;
    const list = filteredServers();
    $("#resultCount").textContent = formatNumber(list.length);
    $("#resultsState").textContent = state.query || state.selectedCategory !== "전체" ? "검색 결과" : "공개된 서버";
    $("#clearSearch").style.display = state.query ? "block" : "none";
    grid.innerHTML = list.map(cardMarkup).join("");
    empty?.classList.toggle("hidden", list.length !== 0);
    grid.classList.toggle("hidden", list.length === 0);
  }
  async function loadPublicServers() {
    $("#resultsState").textContent = "서버 목록을 불러오는 중";
    const { data, error } = await dataClient.from("hongbonet_servers")
      .select("id,discord_guild_id,guild_name,guild_icon,short_description,description,invite_url,banner_url,category,tags,member_count,bot_in_server,bump_count,last_bump_at,created_at")
      .eq("status", "approved").eq("is_public", true).eq("bot_in_server", true)
      .order("last_bump_at", { ascending:false, nullsFirst:false })
      .order("created_at", { ascending:false }).limit(300);
    if (error) {
      $("#resultsState").textContent = "서버 목록을 불러오지 못했습니다.";
      $("#serverGrid").innerHTML = '<div class="loading-state">서버 목록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.</div>';
      console.error(error);
      return;
    }
    state.servers = data || [];
    renderServers();
    refreshVisibleServerStats(state.servers).catch(error => console.warn("HONGBONET server stats refresh:", error));
  }

  async function refreshVisibleServerStats(servers) {
    const ids = [...new Set((servers || []).filter(server => server.discord_guild_id).map(server => String(server.discord_guild_id)))].slice(0, 80);
    const { data, error } = await dataClient.functions.invoke("hongbonet-refresh-stats", { body: { guild_ids: ids } });
    if (error) {
      console.warn("서버 인원수 갱신 실패:", error);
      return;
    }
    const refreshed = new Map((data?.servers || []).map(item => [String(item.discord_guild_id), item]));
    state.servers = state.servers
      .map(server => {
        const live = refreshed.get(String(server.discord_guild_id));
        return live ? { ...server, guild_name: live.guild_name || server.guild_name, guild_icon: live.guild_icon ?? server.guild_icon, member_count: live.member_count ?? server.member_count, bot_in_server: live.bot_in_server, banner_url: live.banner_url || server.banner_url, removed: live.removed === true } : server;
      })
      .filter(server => server.bot_in_server === true && server.removed !== true);
    renderServers();
    const inviteLink = document.getElementById("inviteHongbonetBot");
    const inviteLoading = document.getElementById("botInviteLoading");
    if (inviteLink && data?.bot_invite_url) {
      inviteLink.href = data.bot_invite_url;
      inviteLink.classList.remove("hidden");
      if (inviteLoading) inviteLoading.classList.add("hidden");
    } else if (inviteLoading) {
      inviteLoading.textContent = "봇 초대 링크를 불러오지 못했습니다. 새로고침해 주세요.";
    }
  }


  async function loginWithDiscord() {
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "discord",
      options: {
        scopes: "identify guilds",
        redirectTo: window.location.href.split("#")[0]
      }
    });
    if (error) toast("Discord 로그인에 실패했습니다: " + error.message);
  }
  async function logout() {
    const { error } = await dataClient.auth.signOut({ scope:"local" });
    if (error) toast(error.message);
    else { await syncAuth(null, activeAuthType === "tend" ? "tend" : "discord"); toast("로그아웃했습니다."); }
  }
  function currentDisplayName() {
    const meta = state.user?.user_metadata || {};
    const identityData = (state.user?.identities || []).find(item => item.provider === "discord")?.identity_data || {};
    return meta.global_name || meta.full_name || meta.name || meta.preferred_username || identityData.global_name || identityData.username || state.user?.email || "TEND GROUP 사용자";
  }
  function currentAvatar() {
    const meta = state.user?.user_metadata || {};
    if (meta.avatar_url || meta.picture) return meta.avatar_url || meta.picture;
    const identity = (state.user?.identities || []).find(item => item.provider === "discord");
    const identityData = identity?.identity_data || {};
    const userId = meta.provider_id || meta.sub || identityData.provider_id || identityData.sub || identityData.id;
    const avatarHash = meta.avatar || identityData.avatar;
    if (userId && avatarHash) {
      const extension = String(avatarHash).startsWith("a_") ? "gif" : "png";
      return "https://cdn.discordapp.com/avatars/" + encodeURIComponent(userId) + "/" + encodeURIComponent(avatarHash) + "." + extension + "?size=96";
    }
    return "";
  }
  async function syncAuth(session, source = "discord") {
    if (source === "discord") state.discordSession = session?.user ? session : null;
    const {data:{session:tendSession}} = await tendSupabase.auth.getSession();
    const activeSession = tendSession?.user ? tendSession : session;
    activeAuthType = tendSession?.user ? "tend" : "discord";
    dataClient = activeAuthType === "tend" ? tendSupabase : supabase;
    state.session = activeSession;
    state.user = activeSession?.user || null;
    const loginButton = $("#loginButton");
    const userChip = $("#userChip");
    const logoutButton = $("#headerLogoutButton");
    if (loginButton) loginButton.classList.toggle("hidden", !!state.user);
    if (userChip) userChip.classList.toggle("hidden", !state.user);
    if (logoutButton) logoutButton.classList.toggle("hidden", !state.user);
    if (state.user) {
      const userName = $("#userName");
      if (userName) userName.textContent = currentDisplayName();
      const avatar = currentAvatar();
      const userAvatar = $("#userAvatar");
      if (userAvatar) {
        const fallbackAvatar = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 40 40'%3E%3Crect width='40' height='40' rx='20' fill='%236269e8'/%3E%3Ctext x='50%25' y='57%25' text-anchor='middle' font-size='20' fill='white'%3EH%3C/text%3E%3C/svg%3E";
        userAvatar.onerror = () => { userAvatar.onerror = null; userAvatar.src = fallbackAvatar; };
        userAvatar.src = avatar || fallbackAvatar;
      }
      await loadAccountArea();
    } else {
      const accountPanel = $("#accountPanel");
      if (accountPanel) accountPanel.innerHTML = '<div class="account-logged-out"><div class="account-icon">↗</div><div><h3>로그인하고 서버를 관리하세요.</h3><p>Discord 계정으로 로그인하면 등록한 서버 정보를 관리할 수 있습니다.</p></div><button class="button button-primary" id="accountLogin">Discord 로그인</button></div>';
      
    }
  }
  async function loadAccountArea() {
    if (!state.user) return;
    const accountPanel = $("#accountPanel");
    if (!accountPanel) return;
    const { data, error } = await dataClient.from("hongbonet_servers").select(columns).eq("owner_user_id", state.user.id).order("created_at", { ascending:false });
    if (error) {
      accountPanel.innerHTML = '<p class="account-error">내 서버 정보를 불러오지 못했습니다. 권한 설정을 확인해 주세요.</p>';
      console.error(error);
      return;
    }
    state.myServers = data || [];
    state.admin = false;
    renderAccount();
  }
  function renderAccount() {
    const profile = currentAvatar() ? '<img src="' + escapeHTML(currentAvatar()) + '" alt="">' : '<div class="account-icon">H</div>';
    const rows = state.myServers.length ? state.myServers.map(server => {
      const bumpReady = !server.last_bump_at || Date.now() - new Date(server.last_bump_at).getTime() >= 6 * 3600000;
      return '<div class="my-list-row"><div class="my-list-avatar">' + escapeHTML((server.guild_name || "H").slice(0,1).toUpperCase()) + '</div><div class="my-list-info"><strong>' + escapeHTML(server.guild_name) + '</strong><small>' + escapeHTML(server.category) + ' · 등록 ' + new Date(server.created_at).toLocaleDateString("ko-KR") + '</small>' + (server.review_note ? '<small class="review-note">' + escapeHTML(server.review_note) + '</small>' : '') + '</div><span class="status-pill status-' + escapeHTML(server.status) + '">' + escapeHTML(statusText(server.status)) + '</span><div class="row-tools"><button data-edit="' + server.id + '"' + (server.status === "suspended" ? " disabled" : "") + '>수정</button>' +
        (server.status === "approved" ? '<button data-bump="' + server.id + '" ' + (!bumpReady ? 'disabled title="6시간 후 다시 가능"' : '') + '>끌어올리기</button><button data-visibility="' + server.id + '">' + (server.is_public ? '비공개' : '공개') + '</button>' : '') +
        '<button data-delete="' + server.id + '">삭제</button>' + '</div></div>';
    }).join("") : '<div class="empty-account">아직 등록한 서버가 없습니다. 첫 서버를 등록해 보세요.</div>';
    const accountPanel = $("#accountPanel");
    if (!accountPanel) return;
    accountPanel.innerHTML = '<div class="account-top"><div class="account-profile">' + profile + '<div><strong>' + escapeHTML(currentDisplayName()) + '</strong><small>내 홍보넷 계정 · ' + state.myServers.length + '개 등록</small></div></div><div class="account-actions"><button class="id-copy" id="copyUserId">계정 ID 복사</button><button class="id-copy" id="logoutButton">로그아웃</button><button class="button button-primary button-small" id="accountRegister">＋ 서버 등록</button></div></div><div class="my-list">' + rows + '</div>';
  }
  function openModal(id) { const modal = $("#" + id); if (!modal) return; modal.classList.remove("hidden"); document.body.style.overflow = "hidden"; }
  function closeModal(id) { const modal = $("#" + id); if (!modal) return; modal.classList.add("hidden"); document.body.style.overflow = ""; }
  function openRegisterModal(listing = null) {
    state.editingId = listing?.id || null;
    $("#registerTitle").textContent = listing ? "서버 정보 수정" : "서버 등록";
    $("#registerLoginGate")?.classList.toggle("hidden", !!state.user);
    $("#registerForm")?.classList.toggle("hidden", !state.user);
    $("#registerError").textContent = "";
    $("#registerForm").reset();
    $("#guildSelect").innerHTML = '<option value="">서버를 선택하세요</option>';
    if (listing) {
      $("#guildSelect").innerHTML = '<option value="' + escapeHTML(listing.discord_guild_id) + '">' + escapeHTML(listing.guild_name) + '</option>';
      $("#guildSelect").value = listing.discord_guild_id;
      $("#guildSelect").disabled = true;
      $("#loadGuilds")?.classList.add("hidden");
      $("#shortDescription").value = listing.short_description || "";
      $("#description").value = listing.description || "";
      $("#inviteUrl").value = listing.invite_url || "";
      $("#categorySelect").value = listing.category || "";
      $("#tagsInput").value = (listing.tags || []).join(", ");
      $("#bannerUrl").value = listing.banner_url || "";
      $("#publicConsent").checked = true;
      $("#termsConsent").checked = true;
    } else {
      $("#guildSelect").disabled = false;
      $("#loadGuilds")?.classList.remove("hidden");
    }
    openModal("registerModal");
  }
  async function fetchManageableGuilds() {
    const session = state.session;
    if (!state.discordSession?.provider_token) {
      toast("Discord 서버 목록을 불러오려면 Discord 연결이 필요합니다.");
      await loginWithDiscord();
      return;
    }
    const button = $("#loadGuilds");
    setButtonLoading(button, true, "서버 목록 불러오기");
    try {
      const response = await fetch("https://discord.com/api/users/@me/guilds", {
        headers: { Authorization: "Bearer " + state.discordSession.provider_token }
      });
      if (!response.ok) {
        if (response.status === 401 || response.status === 403) throw new Error("Discord 인증이 만료되었습니다. 다시 로그인해 주세요.");
        throw new Error("Discord 서버 목록을 불러오지 못했습니다.");
      }
      const guilds = await response.json();
      const manageable = guilds.filter(guild => {
        try {
          const perms = BigInt(guild.permissions || "0");
          return guild.owner === true || (perms & (1n << 3n)) !== 0n;
        } catch { return guild.owner === true; }
      });
      const candidateIds = manageable.map(guild => String(guild.id)).filter(id => /^\d{17,20}$/.test(id)).slice(0, 100);
      const { data: botCheck, error: botCheckError } = await dataClient.functions.invoke("hongbonet-refresh-stats", {
        body: { guild_ids: [], candidate_guild_ids: candidateIds }
      });
      if (botCheckError || !Array.isArray(botCheck?.bot_guild_ids)) {
        throw new Error("홍보넷 봇 참여 여부를 확인하지 못했습니다. 잠시 후 다시 시도해 주세요.");
      }
      const present = new Set(botCheck.bot_guild_ids.map(String));
      state.guilds = manageable.filter(guild => present.has(String(guild.id))).sort((a,b) => a.name.localeCompare(b.name, "ko"));
      const inviteLink = document.getElementById("inviteHongbonetBot");
      const inviteLoading = document.getElementById("botInviteLoading");
      if (inviteLink && botCheck.bot_invite_url) {
        inviteLink.href = botCheck.bot_invite_url;
        inviteLink.classList.remove("hidden");
        if (inviteLoading) inviteLoading.classList.add("hidden");
      }
      $("#guildSelect").innerHTML = '<option value="">등록할 서버를 선택하세요</option>' + state.guilds.map(guild => '<option value="' + escapeHTML(guild.id) + '">' + escapeHTML(guild.name) + (guild.owner ? " · 소유자" : " · 관리자") + '</option>').join("");
      if (!state.guilds.length) toast("홍보넷 봇이 추가된 관리 서버가 없습니다. 먼저 봇을 초대해 주세요.");
      else toast(state.guilds.length + "개의 홍보넷 봇 연결 서버를 불러왔습니다.");
    } catch (error) {
      toast(error.message);
    } finally {
      setButtonLoading(button, false, "서버 목록 불러오기");
    }
  }
  function parseTags() {
    return [...new Set(cleanText($("#tagsInput").value).split(",").map(tag => tag.trim()).filter(Boolean))].slice(0,8).map(tag => tag.slice(0,20));
  }
  function validInvite(value) {
    try {
      const url = new URL(value);
      return ["discord.gg","www.discord.gg","discord.com","www.discord.com"].includes(url.hostname) && (/^\/(invite\/)?[A-Za-z0-9-]+\/?$/.test(url.pathname));
    } catch { return false; }
  }
  function validHttpUrl(value) {
    if (!value) return true;
    try { const url = new URL(value); return url.protocol === "https:" || url.protocol === "http:"; } catch { return false; }
  }
  async function submitRegistration(event) {
    event.preventDefault();
    const errorBox = $("#registerError");
    errorBox.textContent = "";
    if (!state.user) { errorBox.textContent = "먼저 Discord 로그인을 해주세요."; return; }
    const guildId = $("#guildSelect").value;
    const guild = state.guilds.find(item => item.id === guildId);
    const existing = state.myServers.find(item => item.id === state.editingId);
    const guildName = existing?.guild_name || guild?.name;
    const icon = existing?.guild_icon || guild?.icon || null;
    const invite = cleanText($("#inviteUrl").value);
    const short = cleanText($("#shortDescription").value);
    const description = cleanText($("#description").value);
    const category = $("#categorySelect").value;
    const banner = cleanText($("#bannerUrl").value) || null;
    const tags = parseTags();
    if (!guildId || (!existing && !guild)) { errorBox.textContent = "등록할 서버를 선택해 주세요."; return; }
    if (short.length < 8 || short.length > 160) { errorBox.textContent = "한 줄 소개는 8자 이상 160자 이하로 작성해 주세요."; return; }
    if (!categories.includes(category)) { errorBox.textContent = "카테고리를 선택해 주세요."; return; }
    if (!validInvite(invite)) { errorBox.textContent = "Discord 초대 링크를 올바르게 입력해 주세요."; return; }
    if (!validHttpUrl(banner)) { errorBox.textContent = "배너 URL은 http 또는 https 주소여야 합니다."; return; }
    if (!existing && !$("#publicConsent").checked) { errorBox.textContent = "공개 동의가 필요합니다."; return; }
    if (!$("#termsConsent")?.checked) { errorBox.textContent = "이용약관과 서버 등록·운영 정책에 동의해 주세요."; return; }
    if (!existing && !$("#dmConsent")?.checked) { errorBox.textContent = "서버 구성원에게 홍보 관련 DM이 발송될 수 있다는 안내를 확인해 주세요."; return; }

    const payload = {
      discord_guild_id: guildId,
      owner_user_id: state.user.id,
      guild_name: guildName,
      guild_icon: icon,
      short_description: short,
      description,
      invite_url: invite,
      banner_url: banner,
      category,
      tags
    };
    const button = $("#submitRegistration");
    setButtonLoading(button, true);
    try {
      let result;
      if (existing) {
        result = await dataClient.from("hongbonet_servers")
          .update({ short_description:short, description, invite_url:invite, banner_url:banner, category, tags })
          .eq("id", existing.id).select("id").single();
      } else {
        if (!state.discordSession?.provider_token) {
          errorBox.textContent = "서버 권한을 다시 확인해야 합니다. Discord 로그인을 새로 진행해 주세요.";
          await loginWithDiscord();
          return;
        }
        result = await dataClient.functions.invoke("hongbonet-register", {
          body: payload,
          headers: { "x-discord-provider-token": state.discordSession.provider_token }
        });
        if (result.data?.error) throw new Error(result.data.error);
        if (result.error) throw result.error;
      }
      if (result.error) throw result.error;
      closeModal("registerModal");
      toast(existing ? "서버 정보를 수정했습니다." : "서버가 등록되어 바로 공개됐습니다.");
      await loadAccountArea();
      await loadPublicServers();
    } catch (error) {
      console.error(error);
      if (error.code === "23505") errorBox.textContent = "이미 홍보넷에 등록된 서버입니다.";
      else errorBox.textContent = error.message || "등록 중 오류가 발생했습니다.";
    } finally {
      setButtonLoading(button, false);
    }
  }
  async function bumpServer(id) {
    const { error } = await dataClient.from("hongbonet_bump_events").insert({
      server_id:id,
      user_id:state.user.id
    });
    if (error) {
      toast(error.message.includes("cooldown") ? "끌어올리기는 6시간마다 가능합니다." : error.message);
      return;
    }
    toast("서버가 목록 상단으로 올라갔습니다.");
    await loadAccountArea();
    await loadPublicServers();
  }
  async function toggleVisibility(id) {
    const server = state.myServers.find(item => item.id === id);
    if (!server) return;
    const { error } = await dataClient.from("hongbonet_servers").update({ is_public:!server.is_public }).eq("id",id);
    if (error) { toast(error.message); return; }
    toast(server.is_public ? "서버를 비공개로 전환했습니다." : "서버를 공개했습니다.");
    await loadAccountArea(); await loadPublicServers();
  }
  async function deleteServer(id) {
    if (!confirm("홍보넷에서 이 서버 등록 정보를 삭제할까요?")) return;
    const { error } = await dataClient.from("hongbonet_servers").delete().eq("id",id);
    if (error) { toast(error.message); return; }
    toast("등록 정보를 삭제했습니다."); await loadAccountArea();
  }
  function openDetail(id) {
    const server = state.servers.find(item => item.id === id);
    if (!server) return;
    const tags = (server.tags || []).map(tag => '<span class="card-tag">#' + escapeHTML(tag) + '</span>').join("");
    $("#detailContent").innerHTML = '<div class="detail-cover">' + (server.banner_url ? '<img src="' + escapeHTML(server.banner_url) + '" alt="" onerror="this.remove()">' : '') + avatarMarkup(server,true) + '</div><div class="detail-body"><span class="detail-category">' + escapeHTML(server.category) + '</span><h2 id="detailTitle">' + escapeHTML(server.guild_name) + '</h2><p class="detail-short">' + escapeHTML(server.short_description) + '</p><div class="detail-stats"><span><b>' + (server.member_count == null ? "—" : formatNumber(server.member_count)) + '</b> 멤버</span><span><b>' + formatNumber(server.bump_count || 0) + '</b> 끌어올림</span><span><b>' + escapeHTML(relativeTime(server.last_bump_at)) + '</b> 최근 노출</span></div><div class="detail-description">' + escapeHTML(server.description || "아직 상세 설명이 등록되지 않았습니다.") + '</div><div class="detail-tags">' + tags + '</div><div class="detail-actions"><a class="button button-primary" href="' + escapeHTML(server.invite_url) + '" target="_blank" rel="noopener noreferrer">Discord 서버 참가 ↗</a><button class="button button-quiet" data-copy-invite="' + escapeHTML(server.invite_url) + '">초대 링크 복사</button><button class="button button-quiet" data-report-server="' + escapeHTML(server.id) + '">서버 신고하기</button></div></div>';
    openModal("detailModal");
  }

  document.addEventListener("click", async event => {
    const target = event.target.closest("button,a");
    if (!target) return;
    if (target.id === "loginButton" || target.id === "accountLogin" || target.id === "registerLogin") return loginWithDiscord();
    if (target.id === "openRegister" || target.id === "heroRegister" || target.id === "bannerRegister" || target.id === "manifestoRegister" || target.id === "accountRegister") { event.preventDefault(); return openRegisterModal(); }
    if (target.id === "mobileMenu") { $(".main-nav")?.classList.toggle("open"); return; }
    if (target.dataset.close) return closeModal(target.dataset.close);
    if (target.id === "loadGuilds") return fetchManageableGuilds();
    if (target.id === "logoutButton" || target.id === "headerLogoutButton") return logout();
    if (target.id === "copyUserId") { await navigator.clipboard.writeText(state.user.id); return toast("계정 ID를 복사했습니다."); }
    if (target.dataset.openDetail) return openDetail(target.dataset.openDetail);
    if (target.dataset.edit) { const server = state.myServers.find(item => item.id === target.dataset.edit); if (server) openRegisterModal(server); return; }
    if (target.dataset.bump) return bumpServer(target.dataset.bump);
    if (target.dataset.visibility) return toggleVisibility(target.dataset.visibility);
    if (target.dataset.delete) return deleteServer(target.dataset.delete);
    if (target.dataset.copyInvite) { await navigator.clipboard.writeText(target.dataset.copyInvite); return toast("초대 링크를 복사했습니다."); }
    if (target.dataset.reportServer) {
      if (!state.user) { toast("서버 신고는 Discord 로그인 후 이용할 수 있습니다."); return loginWithDiscord(); }
      state.reportServerId = target.dataset.reportServer;
      $("#reportForm").reset(); $("#reportError").textContent = "";
      closeModal("detailModal"); return openModal("reportModal");
    }
    if (target.id === "clearSearch") { $("#searchInput").value=""; state.query=""; renderServers(); return; }
    if (target.id === "resetFilters") { state.query="";state.selectedCategory="전체";$("#searchInput").value="";$("#categoryFilters .active")?.classList.remove("active");$('#categoryFilters [data-category="전체"]')?.classList.add("active");renderServers();return; }
    if (target.dataset.category) { state.selectedCategory=target.dataset.category; $$(".filter-chip").forEach(btn=>btn.classList.toggle("active",btn===target)); renderServers(); return; }
  });
  $("#registerForm").addEventListener("submit", submitRegistration);
  $("#reportForm").addEventListener("submit", async event => {
    event.preventDefault();
    if (!state.user || !state.reportServerId) return;
    const server = state.servers.find(item => item.id === state.reportServerId);
    if (!server) { $("#reportError").textContent = "신고할 서버 정보를 찾을 수 없습니다."; return; }
    const button = $("#reportSubmit"); button.disabled = true; $("#reportError").textContent = "";
    const { error } = await dataClient.from("hongbonet_server_reports").insert({
      server_id:server.id, server_name:server.guild_name, discord_guild_id:server.discord_guild_id,
      reporter_user_id:state.user.id, reason:$("#reportReason").value, details:cleanText($("#reportDetails").value)
    });
    button.disabled = false;
    if (error) {
      $("#reportError").textContent = error.code === "23505" ? "이미 접수된 신고가 처리 중입니다." : "신고를 접수하지 못했습니다. 잠시 후 다시 시도해 주세요.";
      console.error(error); return;
    }
    closeModal("reportModal"); toast("신고가 접수됐습니다. 확인 후 조치하겠습니다."); state.reportServerId = null;
  });
  $("#searchInput").addEventListener("input", event => { state.query=event.target.value.trim(); renderServers(); });
  $("#sortSelect").addEventListener("change", event => { state.sort=event.target.value; renderServers(); });
  $("#userChip").addEventListener("click", () => { document.querySelector("#my-area").scrollIntoView({behavior:"smooth"}); });
  $("#registerModal").addEventListener("click", event => { if (event.target.id === "registerModal") closeModal("registerModal"); });
  $("#detailModal").addEventListener("click", event => { if (event.target.id === "detailModal") closeModal("detailModal"); });
  document.addEventListener("keydown", event => { if (event.key === "Escape") { closeModal("registerModal"); closeModal("detailModal"); if (event.target.id === "reportModal") closeModal("reportModal"); } });
  window.addEventListener("scroll", () => {
    const max = document.documentElement.scrollHeight - window.innerHeight;
    $(".topline span").style.width = (max > 0 ? window.scrollY / max * 100 : 0) + "%";
  }, { passive:true });

  async function syncTendAccount() {
    const {data:{session},error} = await tendSupabase.auth.getSession();
    if (error) console.warn("Hongbonet TEND GROUP session:",error);
    const label = $("#tendAccountLabel");
    const button = $("#tendAccountLogoutButton");
    if (label) label.textContent = session?.user ? "TEND 연결됨" : "TEND 미연결";
    if (button) button.classList.toggle("hidden",!session?.user);
  }
  $("#tendAccountLogoutButton")?.addEventListener("click",async event=>{
    const button=event.currentTarget;button.disabled=true;
    const {error}=await tendSupabase.auth.signOut({scope:"local"});
    button.disabled=false;
    if(error) toast("TEND 로그아웃에 실패했습니다.");
    else {await syncTendAccount();toast("TEND 로그아웃 완료");}
  });
  supabase.auth.onAuthStateChange((_event, session) => {
    setTimeout(() => syncAuth(session, "discord"), 0);
  });
  tendSupabase.auth.onAuthStateChange(() => {
    setTimeout(async () => {
      const {data:{session}} = await supabase.auth.getSession();
      await syncAuth(session, "tend");
    }, 0);
  });
  tendSupabase.auth.onAuthStateChange(() => { setTimeout(syncTendAccount,0); });

  // Unified login method chooser: TEND GROUP account and Discord remain independent.
  (function installUnifiedLoginChooser(){
    let allowDiscordClick=false;
    const returnUrl="https://tendsite.shop/account/?return=hongbonet";
    const modal=document.createElement("div");
    modal.id="unified-login-chooser";
    modal.hidden=true;
    modal.innerHTML='<div class="ulc-backdrop" data-ulc-close></div><section class="ulc-dialog" role="dialog" aria-modal="true" aria-labelledby="ulc-title"><button class="ulc-close" type="button" data-ulc-close aria-label="닫기">×</button><div class="ulc-brand">ACCOUNT</div><h2 id="ulc-title">로그인 방식 선택</h2><p>로그인할 계정을 선택하세요.</p><button type="button" class="ulc-option" data-ulc-tend><span class="ulc-icon">T</span><span><b>TEND GROUP 계정</b><small>TEND 계정으로 로그인</small></span><span>→</span></button><button type="button" class="ulc-option" data-ulc-discord><span class="ulc-icon ulc-discord">◉</span><span><b>Discord 계정</b><small>Discord로 로그인</small></span><span>→</span></button></section>';
    const style=document.createElement("style");
    style.textContent='#unified-login-chooser[hidden]{display:none!important}#unified-login-chooser{position:fixed;inset:0;z-index:99999;display:grid;place-items:center;font-family:inherit}.ulc-backdrop{position:absolute;inset:0;background:rgba(12,15,20,.62);backdrop-filter:blur(5px)}.ulc-dialog{position:relative;width:min(420px,calc(100% - 36px));padding:30px;border-radius:22px;background:#fff;color:#17191d;box-shadow:0 24px 80px #0003}.ulc-close{position:absolute;right:16px;top:12px;border:0;background:transparent;font-size:28px;color:#777;cursor:pointer}.ulc-brand{font-size:11px;font-weight:800;letter-spacing:1.5px;color:#777}.ulc-dialog h2{font-size:24px;margin:12px 0 6px}.ulc-dialog>p{color:#737780;font-size:14px;margin:0 0 22px}.ulc-option{display:flex;align-items:center;gap:13px;width:100%;padding:15px;border:1px solid #e7e8eb;border-radius:14px;background:#fff;color:#17191d;text-align:left;margin-top:10px;cursor:pointer}.ulc-option:hover{background:#f7f8fa;border-color:#c9cbd0}.ulc-option>span:nth-child(2){flex:1}.ulc-option b,.ulc-option small{display:block}.ulc-option small{font-size:12px;color:#777;margin-top:4px}.ulc-option>span:last-child{font-size:20px;color:#888}.ulc-icon{display:grid;place-items:center;width:38px;height:38px;border-radius:12px;background:#202124;color:#fff;font-weight:800}.ulc-discord{background:#5865f2}';
    document.head.append(style);document.body.append(modal);
    const open=()=>{modal.hidden=false;modal.querySelector("[data-ulc-tend]").focus()};
    const close=()=>{modal.hidden=true};
    document.addEventListener("click",e=>{
      const trigger=e.target.closest('#loginButton, #accountLogin, #registerLogin');
      if(trigger&&!allowDiscordClick){e.preventDefault();e.stopImmediatePropagation();open();return}
      if(e.target.closest("[data-ulc-close]")){close();return}
      if(e.target.closest("[data-ulc-tend]")){close();location.href=returnUrl;return}
      if(e.target.closest("[data-ulc-discord]")){close();const target=document.querySelector('#loginButton, #accountLogin, #registerLogin');if(target){allowDiscordClick=true;target.click();allowDiscordClick=false}}
    },true);
    document.addEventListener("keydown",e=>{if(e.key==="Escape"&&!modal.hidden)close()});
  })();
  (async () => {
    const tendParams = new URLSearchParams(location.hash.slice(1));
    const tendAccess = tendParams.get("tend_access_token"), tendRefresh = tendParams.get("tend_refresh_token");
    if (tendAccess && tendRefresh) {
      try {
        const { error } = await tendSupabase.auth.setSession({access_token:tendAccess,refresh_token:tendRefresh});
        if(error) throw error;
        const {data:verified,error:verifyError}=await tendSupabase.auth.getUser();
        if(verifyError||!verified?.user) throw verifyError||new Error("세션 확인 실패");
        history.replaceState(null,"",location.pathname+location.search);
      } catch(error) {
        console.error("Hongbonet TEND GROUP handoff failed:",error);
        toast("TEND GROUP 계정 연결에 실패했습니다. 다시 로그인해 주세요.");
      }
    }
    await syncTendAccount();
    const { data } = await supabase.auth.getSession();
    await syncAuth(data.session, "discord");
    await loadPublicServers();
    const linkedServerId = new URLSearchParams(window.location.search).get("server");
    if (linkedServerId) openDetail(linkedServerId);
  })();
})();