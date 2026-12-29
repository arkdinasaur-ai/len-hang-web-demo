const App = (() => {
  const state = {
    tab: "home",
    region: "all",
    search: "",
    // Spots filters
    spotType: "all",
    spotCrowd: "all",
    spotMinQuiet: "0",
    spotNeeds: [],
    selectedSpotId: null,
    // Buddy filters
    buddyRegion: "all",
    buddyAvail: "all",
    buddyStyle: "all",
    buddySkill: "all",
    // Feed / points
    feedFilter: "all",
    lbRegion: "all",
    showHiddenQuests: false,
    // Live / chat / shop
    selectedStreamId: 1,
    selectedGroupId: 1,
    shopCategory: "all",
    faqQuery: "",
    // Onboarding wizard
    obStep: 1,
    obGoal: "thu_gian",
    obRegion: "nam",
    obHideQuests: false,
    obQuiet: false,
    // Cached data
    user: null,
    settings: null,
    regions: [],
    spotNeedsMeta: [],
    availabilityOptions: [],
    skillLevels: [],
    weatherOptions: [],
    timeSlots: [],
    tiersGuide: [],
    spotsCache: [],
    shopCache: [],
    activeVouchers: [],
    counts: {},
    cart: [],
    cameraStream: null,
    liveAnimId: null,
  };

  const REGION_LABELS = { all: "Toàn quốc", bac: "Miền Bắc", trung: "Miền Trung", nam: "Miền Nam", tay: "Miền Tây" };
  const GOAL_LABELS = { thu_gian: "Thư giãn cuối tuần", ket_ban: "Kết bạn đi câu", chinh_phuc: "Săn cá & xếp hạng" };

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }
  function vnd(n) { return Number(n || 0).toLocaleString("vi-VN") + "đ"; }

  async function api(url, opts = {}) {
    const res = await fetch(url, { headers: { "Content-Type": "application/json" }, ...opts });
    const data = await res.json();
    if (!res.ok || data.ok === false) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  }

  // Notification toast respects user notification settings!
  function toast(msg, type = "", category = "system") {
    const s = state.settings || {};
    if (category === "quest" && (s.hide_all_quests || !s.notify_quests)) return;
    if (category === "meetup" && !s.notify_meetups) return;
    if (category === "event" && !s.notify_events) return;
    if (category === "community" && !s.notify_community) return;
    if (category === "deal" && !s.notify_deals) return;

    const stack = document.getElementById("toastStack");
    const el = document.createElement("div");
    el.className = `toast ${type}`;
    el.textContent = msg;
    stack.appendChild(el);
    setTimeout(() => { el.style.opacity = "0"; setTimeout(() => el.remove(), 220); }, 3400);
  }

  function showNotes(notes, category = "quest") {
    if (Array.isArray(notes)) notes.forEach((n) => toast("🎉 " + n, "gold", category));
  }

  function stopLiveMedia() {
    if (state.liveAnimId) { cancelAnimationFrame(state.liveAnimId); state.liveAnimId = null; }
    if (state.cameraStream) { state.cameraStream.getTracks().forEach((t) => t.stop()); state.cameraStream = null; }
  }

  function updateHeader() {
    if (!state.user) return;
    document.getElementById("topPoints").textContent = Number(state.user.loyalty_points).toLocaleString("vi-VN");
    document.getElementById("topUserName").textContent = state.user.name;
    document.getElementById("topUserTier").textContent = `${state.user.tier_name} · ${REGION_LABELS[state.user.region] || ""}`;
    const av = document.getElementById("topAvatar");
    av.textContent = state.user.avatar_initials;
    av.style.background = state.user.avatar_color;

    const qb = document.getElementById("navQuestBadge");
    const showQB = state.settings && !state.settings.hide_all_quests && state.settings.notify_quests && state.counts.claimable_quests > 0;
    qb.style.display = showQB ? "inline-block" : "none";
    qb.textContent = state.counts.claimable_quests || 0;

    const mb = document.getElementById("navMeetupBadge");
    const showMB = state.settings && state.settings.notify_meetups && state.counts.meetups > 0;
    mb.style.display = showMB ? "inline-block" : "none";
    mb.textContent = state.counts.meetups || 0;

    const cartCnt = state.cart.reduce((a, b) => a + b.qty, 0);
    const cb = document.getElementById("navCartBadge");
    cb.style.display = cartCnt > 0 ? "inline-block" : "none";
    cb.textContent = cartCnt;
  }

  async function bootstrap() {
    const d = await api("/api/bootstrap");
    state.user = d.user;
    state.settings = d.settings;
    state.regions = d.regions;
    state.spotNeedsMeta = d.spot_needs;
    state.availabilityOptions = d.availability_options;
    state.skillLevels = d.skill_levels;
    state.weatherOptions = d.weather_options;
    state.timeSlots = d.time_slots;
    state.tiersGuide = d.tiers_guide;
    state.counts = d.counts;
    state.obGoal = d.settings.goal || "thu_gian";
    state.obRegion = d.user.region || "nam";
    state.obHideQuests = Boolean(d.settings.hide_all_quests);
    state.obQuiet = Boolean(d.settings.quiet_hours);
    updateHeader();
    if (!state.spotsCache.length) {
      state.spotsCache = (await api("/api/spots")).spots;
    }
  }

  function openModal(html) {
    document.getElementById("modalContent").innerHTML = html;
    document.getElementById("modalBackdrop").classList.add("open");
  }
  function closeModal() { document.getElementById("modalBackdrop").classList.remove("open"); }
  function toggleSidebar() { document.getElementById("sidebar").classList.toggle("open"); }

  async function navigate(tab) {
    stopLiveMedia();
    state.tab = tab;
    document.querySelectorAll(".nav-item").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
    document.getElementById("sidebar").classList.remove("open");
    await render();
  }

  async function render() {
    const el = document.getElementById("viewContainer");
    try {
      if (state.tab === "home") await renderHome(el);
      else if (state.tab === "spots") await renderSpots(el);
      else if (state.tab === "buddies") await renderBuddies(el);
      else if (state.tab === "trips") await renderTrips(el);
      else if (state.tab === "points") await renderPoints(el);
      else if (state.tab === "community") await renderCommunity(el);
      else if (state.tab === "shop") await renderShop(el);
      else if (state.tab === "help") await renderHelp(el);
    } catch (err) {
      el.innerHTML = `<div class="card"><h3>Chưa tải được dữ liệu</h3><p class="muted">${esc(err.message)}</p></div>`;
    }
  }

  /* ==================== ONBOARDING WIZARD ==================== */
  function openOnboarding(step = 1) {
    state.obStep = step;
    const dots = [1, 2, 3].map((i) => `<div class="ob-dot ${i <= step ? "active" : ""}"></div>`).join("");
    let body = "";
    if (step === 1) {
      body = `
        <h2 style="margin:0 0 6px">Chào mừng bạn đến với Lên Hàng v2! 🎣</h2>
        <p class="muted small">Chỉ mất 20 giây để tùy chỉnh ứng dụng cho đúng nhu cầu đi câu của bạn.</p>
        <div class="field mt-2"><label>Bạn thường đi câu ở khu vực nào?</label>
          <select id="obRegion" onchange="App.setObField('obRegion', this.value)">
            ${state.regions.map((r) => `<option value="${r.id}" ${state.obRegion === r.id ? "selected" : ""}>${esc(r.name)} (${esc(r.city)})</option>`).join("")}
          </select>
        </div>
        <div class="small muted" style="font-weight:600">Mục đích chính của bạn là gì?</div>
        <div class="goal-grid">
          <div class="goal-card ${state.obGoal === "thu_gian" ? "active" : ""}" onclick="App.setObField('obGoal','thu_gian',true)"><div style="font-size:1.5rem">🌿</div><strong>Thư giãn</strong><div class="small muted">Tìm hồ yên tĩnh</div></div>
          <div class="goal-card ${state.obGoal === "ket_ban" ? "active" : ""}" onclick="App.setObField('obGoal','ket_ban',true)"><div style="font-size:1.5rem">🤝</div><strong>Kết bạn</strong><div class="small muted">Hẹn đi cùng</div></div>
          <div class="goal-card ${state.obGoal === "chinh_phuc" ? "active" : ""}" onclick="App.setObField('obGoal','chinh_phuc',true)"><div style="font-size:1.5rem">🏆</div><strong>Thi đua</strong><div class="small muted">Leo bảng xếp hạng</div></div>
        </div>
        <div class="flex-between">
          <button class="btn btn-ghost" onclick="App.finishOnboarding()">Bỏ qua</button>
          <button class="btn btn-primary" onclick="App.openOnboarding(2)">Tiếp tục →</button>
        </div>`;
    } else if (step === 2) {
      body = `
        <h2 style="margin:0 0 6px">3 việc chính bạn làm ngay được</h2>
        <p class="muted small mb-2">Mọi thông tin phức tạp đã được ẩn gọn gàng.</p>
        <div class="sub-card mb-1"><strong>1. 🗺️ Tìm hồ hợp nhu cầu</strong><div class="small muted">Xem trước hồ đang vắng hay đông, độ yên tĩnh bao nhiêu sao, lọc hồ hợp gia đình hoặc người mới.</div></div>
        <div class="sub-card mb-1"><strong>2. 🤝 Tìm bạn & Đặt lịch hẹn</strong><div class="small muted">Chọn bạn cùng khu vực, hợp lịch rảnh cuối tuần và hẹn đi câu ngay trong app.</div></div>
        <div class="sub-card mb-2"><strong>3. 📓 Ghi nhật ký & Tính điểm rõ ràng</strong><div class="small muted">Ghi lại loại mồi, thời tiết, thời gian để xem thống kê — và xem rõ quy tắc tính điểm & xác thực chiến tích.</div></div>
        <div class="flex-between">
          <button class="btn btn-outline" onclick="App.openOnboarding(1)">← Quay lại</button>
          <button class="btn btn-primary" onclick="App.openOnboarding(3)">Tiếp tục →</button>
        </div>`;
    } else {
      body = `
        <h2 style="margin:0 0 6px">Tùy chỉnh trải nghiệm cho riêng bạn</h2>
        <p class="muted small mb-2">Bạn luôn đổi lại được bất cứ lúc nào trong mục Hồ sơ & Trợ giúp.</p>
        <label class="checkbox-row"><input type="checkbox" ${state.obHideQuests ? "checked" : ""} onchange="App.setObField('obHideQuests', this.checked)" /> Ẩn khu vực nhiệm vụ (tôi chỉ muốn tìm hồ & ghi nhật ký)</label>
        <label class="checkbox-row mb-2"><input type="checkbox" ${state.obQuiet ? "checked" : ""} onchange="App.setObField('obQuiet', this.checked)" /> Bật chế độ không làm phiền buổi tối (22:00 – 06:00)</label>
        <div class="flex-between">
          <button class="btn btn-outline" onclick="App.openOnboarding(2)">← Quay lại</button>
          <button class="btn btn-primary" onclick="App.finishOnboarding()">Bắt đầu dùng ngay! 🚀</button>
        </div>`;
    }
    openModal(`<div class="ob-dots">${dots}</div>${body}`);
  }

  function setObField(k, v, rerender = false) {
    state[k] = v;
    if (rerender) openOnboarding(state.obStep);
  }

  async function finishOnboarding() {
    const res = await api("/api/settings", {
      method: "POST",
      body: JSON.stringify({
        onboarding_done: true,
        goal: state.obGoal,
        region: state.obRegion,
        hide_all_quests: state.obHideQuests,
        quiet_hours: state.obQuiet,
      }),
    });
    state.settings = res.settings;
    state.user = res.user;
    closeModal();
    await bootstrap();
    await render();
    toast("Chúc bạn có những buổi đi câu thật vui! 🎣");
  }

  /* ==================== TAB 1: CLEAN HOME ==================== */
  async function renderHome(el) {
    const [feedRes, buddyRes] = await Promise.all([
      api(`/api/feed?region=${encodeURIComponent(state.region)}&verified=${encodeURIComponent(state.feedFilter)}&q=${encodeURIComponent(state.search)}`),
      api("/api/buddies"),
    ]);
    const upcoming = buddyRes.meetups.filter((m) => m.status !== "cancelled").slice(0, 2);

    const postsHtml = feedRes.posts.slice(0, 5).map((p) => renderPostCard(p)).join("")
      || `<div class="card" style="text-align:center;padding:28px"><p class="muted">Chưa có bài chia sẻ phù hợp.</p></div>`;

    el.innerHTML = `
      <section class="welcome-banner">
        <div>
          <h1>Xin chào, ${esc(state.user.name)}! 👋</h1>
          <p>Hôm nay bạn muốn đi câu thư giãn, hẹn thêm bạn mới hay xem lại nhật ký những chuyến câu hiệu quả nhất?</p>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn btn-primary" onclick="App.navigate('spots')">🗺️ Tìm hồ câu ngay</button>
          <button class="btn btn-outline" onclick="App.navigate('trips')">📓 Ghi nhật ký</button>
        </div>
      </section>

      <!-- 4 Main Actions Up Front -->
      <div class="quick-grid">
        <button class="quick-card" onclick="App.navigate('spots')">
          <div class="quick-icon">🗺️</div>
          <h3>Tìm hồ câu</h3>
          <p>Xem độ đông đúc, yên tĩnh & lọc theo nhu cầu của bạn.</p>
        </button>
        <button class="quick-card" onclick="App.openPostModal()">
          <div class="quick-icon" style="background:rgba(245,158,11,0.16)">🐟</div>
          <h3>Đăng chiến tích</h3>
          <p>Ghi cân nặng, kèm minh chứng để được xác thực điểm.</p>
        </button>
        <button class="quick-card" onclick="App.navigate('buddies')">
          <div class="quick-icon" style="background:rgba(56,189,248,0.16)">🤝</div>
          <h3>Tìm bạn đi câu</h3>
          <p>Lọc theo khu vực, lịch rảnh và tạo lịch hẹn nhanh.</p>
        </button>
        <button class="quick-card" onclick="App.navigate('trips')">
          <div class="quick-icon" style="background:rgba(34,197,94,0.16)">📊</div>
          <h3>Nhật ký & Thống kê</h3>
          <p>Theo dõi loại mồi, thời tiết, thời gian và sản lượng.</p>
        </button>
      </div>

      <div class="grid-home">
        <div>
          <div class="flex-between mb-1">
            <h2 style="margin:0;font-size:1.15rem">Chia sẻ mới từ cộng đồng</h2>
            <div class="tabs-row" style="margin:0">
              <button class="pill-tab ${state.feedFilter === "all" ? "active" : ""}" onclick="App.setFeedFilter('all')">Tất cả</button>
              <button class="pill-tab ${state.feedFilter === "verified" ? "active" : ""}" onclick="App.setFeedFilter('verified')">✅ Đã xác thực</button>
              <button class="pill-tab ${state.feedFilter === "pending" ? "active" : ""}" onclick="App.setFeedFilter('pending')">⏳ Chờ xác thực</button>
            </div>
          </div>
          ${postsHtml}
        </div>

        <aside style="display:flex;flex-direction:column;gap:16px">
          <div class="card">
            <div class="card-title"><span>✨ Bắt đầu nhanh</span><button class="btn btn-ghost btn-sm" onclick="App.openOnboarding()">Mở lại</button></div>
            <div class="check-item done" onclick="App.navigate('spots')">
              <div class="check-dot">✓</div>
              <div><strong class="small">Chọn hồ hợp nhu cầu</strong><div class="muted" style="font-size:.74rem">Đã có gợi ý vắng/đông & yên tĩnh</div></div>
            </div>
            <div class="check-item ${state.counts.trips > 0 ? "done" : ""}" onclick="App.navigate('trips')">
              <div class="check-dot">${state.counts.trips > 0 ? "✓" : "2"}</div>
              <div><strong class="small">Ghi nhật ký chuyến câu</strong><div class="muted" style="font-size:.74rem">${state.counts.trips} buổi đã lưu</div></div>
            </div>
            <div class="check-item ${state.counts.pending_verifications === 0 ? "done" : ""}" onclick="App.navigate('points')">
              <div class="check-dot">${state.counts.pending_verifications === 0 ? "✓" : "3"}</div>
              <div><strong class="small">Xem quy tắc điểm & xác thực</strong><div class="muted" style="font-size:.74rem">${state.counts.pending_verifications} bài đang chờ minh chứng</div></div>
            </div>
          </div>

          <div class="card">
            <div class="card-title"><span>📅 Lịch hẹn sắp tới</span><button class="btn btn-ghost btn-sm" onclick="App.navigate('buddies')">Xem hết</button></div>
            ${upcoming.length
              ? upcoming.map((m) => `
                  <div class="sub-card mb-1">
                    <div class="flex-between"><strong class="small">${esc(m.title)}</strong><span class="tag ${m.status === "confirmed" ? "tag-verified" : "tag-pending"}">${m.status === "confirmed" ? "Đã chốt" : "Chờ"}</span></div>
                    <div class="muted" style="font-size:.76rem;margin-top:4px">📍 ${esc(m.spot_name)}<br>🗓️ ${esc(m.meet_date)} · ${esc(m.time_slot.split(" (")[0])}</div>
                  </div>`).join("")
              : `<p class="small muted">Chưa có lịch hẹn nào. Vào Tìm bạn câu để rủ đi cuối tuần!</p>`}
          </div>

          <div class="card">
            <div class="card-title"><span>❓ Cần hỗ trợ?</span></div>
            <p class="small muted" style="margin:0 0 10px">Xem nhanh cách tính điểm, xác thực chiến tích, ẩn nhiệm vụ hoặc tắt thông báo buổi tối.</p>
            <button class="btn btn-outline btn-sm" style="width:100%" onclick="App.navigate('help')">Mở mục Hỏi đáp</button>
          </div>
        </aside>
      </div>`;
  }

  function renderPostCard(p) {
    const verBadge = p.verification_status === "verified"
      ? `<span class="tag tag-verified">✅ Đã xác thực</span>`
      : p.verification_status === "pending"
      ? `<span class="tag tag-pending">⏳ Chờ xác thực</span>`
      : "";
    return `
      <article class="card post-card">
        <div class="post-head">
          <div class="avatar avatar-md" style="background:${esc(p.avatar_color)}">${esc(p.avatar_initials)}</div>
          <div style="flex:1;min-width:0">
            <div style="display:flex;align-items:center;gap:7px;flex-wrap:wrap">
              <strong>${esc(p.angler_name)}</strong>
              ${verBadge}
            </div>
            <div class="small muted">📍 ${esc(p.city)} · ${esc(p.created_at)}${p.spot_name ? ` · ${esc(p.spot_name)}` : ""}</div>
          </div>
        </div>
        <div style="font-size:1.03rem;font-weight:700;margin-bottom:5px">${esc(p.title)}</div>
        <p class="small" style="color:#d6e7ea;margin:0 0 8px">${esc(p.content)}</p>
        ${p.weight_kg > 0 ? `
          <div class="post-metrics">
            <div><small>Loài cá</small><strong>${esc(p.fish_species || "—")}</strong></div>
            <div><small>Cân nặng</small><strong>${p.weight_kg} kg</strong></div>
            <div><small>Điểm ước tính</small><strong>${p.catch_score} điểm</strong></div>
            <div><small>Trạng thái điểm</small><strong>${p.verification_status === "verified" ? "Đã cộng BXH" : "Cần minh chứng"}</strong></div>
          </div>` : ""}
        ${p.verification_status === "verified" && p.evidence_note ? `<div class="small muted" style="color:#86efac">🔎 Minh chứng: ${esc(p.evidence_note)}</div>` : ""}
        <div style="display:flex;align-items:center;gap:8px;margin-top:10px;padding-top:10px;border-top:1px solid rgba(255,255,255,0.06);flex-wrap:wrap">
          <button class="btn btn-sm ${p.liked_by_me ? "btn-primary" : "btn-outline"}" onclick="App.toggleLike(${p.id})">${p.liked_by_me ? "❤️" : "🤍"} ${p.likes_count}</button>
          <span class="small muted">💬 ${(p.comments || []).length} bình luận</span>
          ${p.verification_status === "pending" ? `<button class="btn btn-sm btn-gold" style="margin-left:auto" onclick="App.openVerifyModal(${p.id}, '${esc(p.title)}')">🔎 Gửi xác thực chiến tích</button>` : ""}
        </div>
        <form class="comment-form" onsubmit="App.submitComment(event, ${p.id})">
          <input id="cform-${p.id}" placeholder="Viết bình luận chia sẻ..." />
          <button class="btn btn-sm btn-outline" type="submit">Gửi</button>
        </form>
      </article>`;
  }

  /* ==================== TAB 2: SPOTS (CROWD + QUIET + NEEDS) ==================== */
  function projectVN(lat, lng) {
    return [((lng - 101.8) / (110.4 - 101.8)) * 340 + 40, ((23.6 - lat) / (23.6 - 8.3)) * 420 + 24];
  }

  async function renderSpots(el) {
    const qs = new URLSearchParams({
      region: state.region,
      type: state.spotType,
      crowd: state.spotCrowd,
      min_quiet: state.spotMinQuiet,
      needs: state.spotNeeds.join(","),
    });
    const data = await api(`/api/spots?${qs.toString()}`);
    const spots = data.spots;
    const selected = spots.find((s) => s.id === state.selectedSpotId) || spots[0];
    if (selected) state.selectedSpotId = selected.id;

    const needLabelMap = Object.fromEntries(state.spotNeedsMeta.map((n) => [n.id, `${n.icon} ${n.label}`]));

    const pinsHtml = spots.map((s) => {
      const [cx, cy] = projectVN(s.lat, s.lng);
      const color = s.crowd_level === 1 ? "#22c55e" : s.crowd_level === 2 ? "#f59e0b" : "#ef4444";
      const isSel = selected && selected.id === s.id;
      return `
        <g style="cursor:pointer" onclick="App.selectSpot(${s.id})" transform="translate(${cx.toFixed(1)}, ${cy.toFixed(1)})">
          ${isSel ? `<circle r="18" fill="${color}" opacity="0.28"/>` : ""}
          <circle r="${isSel ? 10 : 7.5}" fill="${color}" stroke="#06131a" stroke-width="2"/>
          <text x="12" y="4" fill="#eef7f6" font-size="10.5" font-weight="700" style="text-shadow:0 1px 4px #000">${esc(s.city)}</text>
        </g>`;
    }).join("");

    el.innerHTML = `
      <div class="page-head">
        <div>
          <h1>🗺️ Tìm hồ câu hợp nhu cầu</h1>
          <p>Biết trước hồ đang vắng hay đông, độ yên tĩnh bao nhiêu sao trước khi xách cần lên đường.</p>
        </div>
        <button class="btn btn-primary btn-sm" onclick="App.openAddSpotModal()">+ Thêm điểm câu mới</button>
      </div>

      <div class="filter-bar">
        <div class="filter-row">
          <label class="small muted">Loại điểm:</label>
          <select onchange="App.setSpotFilter('spotType', this.value)">
            <option value="all" ${state.spotType === "all" ? "selected" : ""}>Tất cả</option>
            <option value="service" ${state.spotType === "service" ? "selected" : ""}>Hồ dịch vụ</option>
            <option value="natural" ${state.spotType === "natural" ? "selected" : ""}>Điểm tự nhiên</option>
          </select>
          <label class="small muted">Độ đông đúc:</label>
          <select onchange="App.setSpotFilter('spotCrowd', this.value)">
            <option value="all" ${state.spotCrowd === "all" ? "selected" : ""}>Mọi mức độ</option>
            <option value="1" ${state.spotCrowd === "1" ? "selected" : ""}>🟢 Vắng thoáng</option>
            <option value="2" ${state.spotCrowd === "2" ? "selected" : ""}>🟡 Vừa phải</option>
            <option value="3" ${state.spotCrowd === "3" ? "selected" : ""}>🔴 Đông đúc</option>
          </select>
          <label class="small muted">Độ yên tĩnh:</label>
          <select onchange="App.setSpotFilter('spotMinQuiet', this.value)">
            <option value="0" ${state.spotMinQuiet === "0" ? "selected" : ""}>Bất kỳ</option>
            <option value="3.5" ${state.spotMinQuiet === "3.5" ? "selected" : ""}>Từ 3.5★ trở lên</option>
            <option value="4.5" ${state.spotMinQuiet === "4.5" ? "selected" : ""}>Rất yên tĩnh (≥ 4.5★)</option>
          </select>
          ${(state.spotNeeds.length || state.spotCrowd !== "all" || state.spotMinQuiet !== "0")
            ? `<button class="btn btn-ghost btn-sm" onclick="App.resetSpotFilters()">Xóa lọc</button>` : ""}
        </div>
        <div class="tabs-row" style="margin:0">
          <span class="small muted" style="font-weight:600">Lọc theo nhu cầu:</span>
          ${state.spotNeedsMeta.map((n) => `
            <button class="pill-tab ${state.spotNeeds.includes(n.id) ? "active" : ""}" onclick="App.toggleSpotNeed('${n.id}')">${n.icon} ${esc(n.label)}</button>`).join("")}
        </div>
      </div>

      <div class="grid-map">
        <div class="card" style="padding:14px">
          <div class="vn-map-wrap">
            <svg viewBox="0 0 420 470">
              <path d="M126 36 L176 28 L228 54 L248 82 L222 114 L192 138 L212 180 L254 214 L296 250 L310 296 L282 338 L246 362 L216 384 L192 426 L158 438 L148 406 L176 374 L212 340 L240 310 L252 264 L216 226 L174 194 L156 152 L142 116 L108 82 Z"
                    fill="rgba(20,108,104,0.48)" stroke="rgba(94,234,212,0.45)" stroke-width="2"/>
              ${pinsHtml}
            </svg>
            <div class="map-legend">
              <span>🟢 Vắng thoáng</span>
              <span>🟡 Vừa phải</span>
              <span>🔴 Đông đúc</span>
            </div>
          </div>
        </div>

        <div class="spot-scroll">
          ${spots.length ? spots.map((s) => {
            const cCls = s.crowd_level === 1 ? "tag-verified" : s.crowd_level === 2 ? "tag-pending" : "tag-danger";
            return `
            <div class="sub-card ${selected?.id === s.id ? "active" : ""}" style="cursor:pointer" onclick="App.selectSpot(${s.id})">
              <div class="flex-between">
                <strong>${esc(s.name)}</strong>
                <span class="tag tag-gold">★ ${s.trust_score}</span>
              </div>
              <div style="display:flex;gap:6px;flex-wrap:wrap;margin:7px 0">
                <span class="tag ${cCls}">${esc(s.crowd_label)}</span>
                <span class="tag tag-sky">🤫 Yên tĩnh ${s.quiet_level}/5</span>
                <span class="tag">${s.distance_km} km</span>
              </div>
              <div class="small muted">💰 ${esc(s.ticket_price)} · 🐟 ${esc(s.fish_types)}</div>
              <div style="display:flex;gap:5px;flex-wrap:wrap;margin-top:7px">
                ${s.needs_list.map((nid) => `<span class="tag">${needLabelMap[nid] || nid}</span>`).join("")}
              </div>
            </div>`;
          }).join("") : `<div class="card" style="text-align:center;padding:30px"><p class="muted">Không có hồ khớp tất cả bộ lọc. Hãy thử bớt điều kiện lọc nhé!</p></div>`}
        </div>
      </div>

      ${selected ? `
        <div class="card mt-2">
          <div class="flex-between">
            <div>
              <h2 style="margin:0">${esc(selected.name)}</h2>
              <div class="small muted mt-1">📍 ${esc(selected.address)} · 🕒 ${esc(selected.open_hours)} · 📞 ${esc(selected.phone)}</div>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap">
              <a class="btn btn-outline btn-sm" href="${esc(selected.maps_dir_url)}" target="_blank" rel="noopener">🧭 Chỉ đường Google Maps</a>
              <button class="btn btn-primary btn-sm" onclick="App.checkInSpot(${selected.id})">📍 Check-in</button>
              <button class="btn btn-gold btn-sm" onclick="App.openReviewModal(${selected.id})">⭐ Đánh giá & Cập nhật độ đông</button>
            </div>
          </div>
          <p class="small muted mt-2">${esc(selected.description)}</p>
          <div class="post-metrics" style="grid-template-columns:repeat(6,1fr)">
            <div><small>Độ uy tín</small><strong>★ ${selected.trust_score}/5</strong></div>
            <div><small>Độ đông đúc</small><strong>${esc(selected.crowd_label)}</strong></div>
            <div><small>Độ yên tĩnh</small><strong>${selected.quiet_level}/5</strong></div>
            <div><small>Lượng cá</small><strong>${selected.fish_density}/5</strong></div>
            <div><small>Giá vé</small><strong>${selected.ticket_value}/5</strong></div>
            <div><small>Không gian</small><strong>${selected.space_score}/5</strong></div>
          </div>
          <h3 class="small muted mt-2 mb-1">Đánh giá gần đây (${selected.review_count})</h3>
          ${(selected.reviews || []).map((r) => `
            <div class="sub-card mb-1">
              <div class="flex-between"><strong class="small">${esc(r.angler_name)}</strong><span class="small muted">${r.crowd_level === 1 ? "Vắng" : r.crowd_level === 2 ? "Vừa" : "Đông"} · Yên tĩnh ${r.quiet_level}/5</span></div>
              <div class="small mt-1">${esc(r.comment)}</div>
            </div>`).join("") || `<p class="small muted">Chưa có đánh giá nào.</p>`}
        </div>` : ""}`;
  }

  /* ==================== TAB 3: BUDDY FINDER & MEETUPS ==================== */
  async function renderBuddies(el) {
    const qs = new URLSearchParams({
      region: state.buddyRegion,
      availability: state.buddyAvail,
      style: state.buddyStyle,
      skill: state.buddySkill,
    });
    const d = await api(`/api/buddies?${qs.toString()}`);

    el.innerHTML = `
      <div class="page-head">
        <div>
          <h1>🤝 Tìm bạn câu & Lịch hẹn</h1>
          <p>Dễ dàng tìm người cùng khu vực, hợp lịch rảnh và tạo lịch hẹn đi câu cuối tuần.</p>
        </div>
        <button class="btn btn-primary btn-sm" onclick="App.openMeetupModal()">+ Tạo lịch hẹn mới</button>
      </div>

      <div class="filter-bar">
        <div class="filter-row">
          <label class="small muted">Khu vực:</label>
          <select onchange="App.setBuddyFilter('buddyRegion', this.value)">
            ${["all", "bac", "trung", "nam", "tay"].map((r) => `<option value="${r}" ${state.buddyRegion === r ? "selected" : ""}>${REGION_LABELS[r]}</option>`).join("")}
          </select>
          <label class="small muted">Lịch rảnh:</label>
          <select onchange="App.setBuddyFilter('buddyAvail', this.value)">
            <option value="all">Tất cả lịch rảnh</option>
            ${state.availabilityOptions.map((a) => `<option value="${esc(a)}" ${state.buddyAvail === a ? "selected" : ""}>${esc(a)}</option>`).join("")}
          </select>
          <label class="small muted">Phong cách:</label>
          <select onchange="App.setBuddyFilter('buddyStyle', this.value)">
            <option value="all">Mọi phong cách</option>
            ${["Câu Đài", "Câu Lure", "Câu Lục", "Câu Sông"].map((s) => `<option value="${s}" ${state.buddyStyle === s ? "selected" : ""}>${s}</option>`).join("")}
          </select>
          <label class="small muted">Trình độ:</label>
          <select onchange="App.setBuddyFilter('buddySkill', this.value)">
            <option value="all">Mọi trình độ</option>
            ${state.skillLevels.map((k) => `<option value="${esc(k)}" ${state.buddySkill === k ? "selected" : ""}>${esc(k)}</option>`).join("")}
          </select>
        </div>
      </div>

      <div class="grid-3 mb-2">
        ${d.buddies.length ? d.buddies.map((b) => `
          <div class="card" style="display:flex;flex-direction:column;gap:10px">
            <div style="display:flex;align-items:center;gap:11px">
              <div class="avatar avatar-md" style="background:${esc(b.avatar_color)}">${esc(b.avatar_initials)}</div>
              <div style="flex:1;min-width:0">
                <strong>${esc(b.name)}</strong>
                <div class="small muted">📍 ${esc(b.city)} · ${esc(b.skill_level)}</div>
              </div>
              <span class="tag tag-verified">Hợp ${b.match_score}%</span>
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap">
              <span class="tag tag-sky">🕒 ${esc(b.availability)}</span>
              <span class="tag">${esc(b.style)}</span>
            </div>
            <p class="small muted" style="margin:0;flex:1">${esc(b.bio)}</p>
            <button class="btn btn-primary btn-sm" onclick="App.openMeetupModal(${b.id}, '${esc(b.name)}')">📅 Mời đi câu</button>
          </div>`).join("") : `<div class="card" style="grid-column:1/-1;text-align:center;padding:30px"><p class="muted">Không có bạn câu khớp bộ lọc. Hãy thử chọn "Tất cả lịch rảnh".</p></div>`}
      </div>

      <div class="card">
        <div class="card-title"><span>📅 Danh sách lịch hẹn đi câu (${d.meetups.length})</span></div>
        <div class="grid-2">
          ${d.meetups.map((m) => `
            <div class="sub-card">
              <div class="flex-between">
                <strong>${esc(m.title)}</strong>
                <span class="tag ${m.status === "confirmed" ? "tag-verified" : m.status === "cancelled" ? "tag-danger" : "tag-pending"}">
                  ${m.status === "confirmed" ? "Đã xác nhận" : m.status === "cancelled" ? "Đã hủy" : "Chờ xác nhận"}
                </span>
              </div>
              <div class="small muted mt-1">
                <div>👤 Cùng: <strong>${esc(m.buddy_name)}</strong> (${m.participants_count} người)</div>
                <div>📍 ${esc(m.spot_name)}</div>
                <div>🗓️ ${esc(m.meet_date)} · ${esc(m.time_slot)}</div>
                <div class="mt-1">📝 ${esc(m.note)}</div>
              </div>
              ${m.status !== "cancelled" ? `
                <div style="display:flex;gap:8px;margin-top:10px">
                  ${m.status === "pending" ? `<button class="btn btn-sm btn-primary" onclick="App.updateMeetup(${m.id}, 'confirmed')">✓ Xác nhận tham gia</button>` : ""}
                  <button class="btn btn-sm btn-danger" onclick="App.updateMeetup(${m.id}, 'cancelled')">Hủy hẹn</button>
                </div>` : ""}
            </div>`).join("")}
        </div>
      </div>`;
  }

  /* ==================== TAB 4: TRIP LOG & ANALYTICS ==================== */
  async function renderTrips(el) {
    const d = await api("/api/trips");
    const a = d.analytics;
    const renderBars = (items, cls = "") => {
      if (!items.length) return `<p class="small muted">Chưa có dữ liệu.</p>`;
      const max = Math.max(...items.map((x) => x.total_kg), 1);
      return items.map((x) => `
        <div class="bar-row">
          <div class="bar-head"><span><strong>${esc(x.label)}</strong> <span class="muted">(${x.trips} buổi)</span></span><strong>${x.total_kg} kg (TB ${x.avg_kg})</strong></div>
          <div class="bar-track"><div class="bar-fill ${cls}" style="width:${Math.max(6, (x.total_kg / max) * 100)}%"></div></div>
        </div>`).join("");
    };

    el.innerHTML = `
      <div class="page-head">
        <div>
          <h1>📓 Nhật ký chuyến câu & Thống kê chi tiết</h1>
          <p>Lưu loại mồi, thời gian, thời tiết và sản lượng để biết khi nào và dùng mồi nào hiệu quả nhất.</p>
        </div>
        <button class="btn btn-primary btn-sm" onclick="App.openTripModal()">+ Ghi nhật ký mới</button>
      </div>

      <div class="grid-4 mb-2">
        <div class="kpi"><div class="val">${a.total_trips}</div><div class="lbl">Số buổi đã ghi</div></div>
        <div class="kpi"><div class="val">${a.total_weight_kg} kg</div><div class="lbl">Tổng sản lượng (${a.total_fish} con)</div></div>
        <div class="kpi"><div class="val">${a.avg_weight_per_trip} kg</div><div class="lbl">Trung bình mỗi buổi</div></div>
        <div class="kpi"><div class="val" style="color:#fde68a">${a.biggest_fish_kg} kg</div><div class="lbl">Cá lớn nhất đã ghi</div></div>
      </div>

      <div class="grid-3 mb-2">
        <div class="card">
          <div class="card-title"><span>🥣 Sản lượng theo loại mồi</span></div>
          ${renderBars(a.by_bait, "green")}
          <div class="small mt-1" style="color:#86efac">✨ Hiệu quả nhất: <strong>${esc(a.best_bait)}</strong></div>
        </div>
        <div class="card">
          <div class="card-title"><span>🌤️ Sản lượng theo thời tiết</span></div>
          ${renderBars(a.by_weather, "")}
          <div class="small mt-1" style="color:#7dd3fc">✨ Thuận lợi nhất: <strong>${esc(a.best_weather)}</strong></div>
        </div>
        <div class="card">
          <div class="card-title"><span>⏰ Sản lượng theo khung giờ</span></div>
          ${renderBars(a.by_time, "gold")}
          <div class="small mt-1" style="color:#fcd34d">✨ Khung giờ vàng: <strong>${esc(a.best_time_slot)}</strong></div>
        </div>
      </div>

      <div class="card">
        <div class="card-title"><span>📋 Lịch sử các buổi câu (${d.logs.length})</span></div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Ngày & Giờ</th><th>Điểm câu</th><th>Thời tiết</th><th>Loại mồi</th><th>Sản lượng</th><th>Ghi chú</th><th></th></tr></thead>
            <tbody>
              ${d.logs.map((lg) => `
                <tr>
                  <td><strong>${esc(lg.trip_date)}</strong><div class="small muted">${esc(lg.time_slot.split(" (")[0])} · ${lg.duration_hours}h</div></td>
                  <td>${esc(lg.spot_name)}<div class="small muted">${esc(lg.technique)}</div></td>
                  <td><span class="tag tag-sky">${esc(lg.weather)}</span></td>
                  <td><strong>${esc(lg.bait_type)}</strong></td>
                  <td><strong>${lg.total_weight_kg} kg</strong><div class="small muted">${lg.fish_count} con (max ${lg.biggest_fish_kg}kg)</div></td>
                  <td class="small muted">${esc(lg.note || "—")}</td>
                  <td><button class="btn btn-ghost btn-sm" onclick="App.deleteTrip(${lg.id})" title="Xóa">🗑️</button></td>
                </tr>`).join("")}
            </tbody>
          </table>
        </div>
      </div>`;
  }

  /* ==================== TAB 5: SCORING, VERIFICATION, QUESTS & RANKING ==================== */
  async function renderPoints(el) {
    const [guide, qData, lbData, feedData] = await Promise.all([
      api("/api/scoring-guide"),
      api(`/api/quests?show_hidden=${state.showHiddenQuests ? 1 : 0}`),
      api(`/api/leaderboard?region=${encodeURIComponent(state.lbRegion)}`),
      api("/api/feed?verified=pending"),
    ]);
    state.counts.pending_verifications = feedData.posts.length;
    updateHeader();

    el.innerHTML = `
      <div class="page-head">
        <div>
          <h1>⭐ Điểm thưởng, Cấp bậc & Xác thực</h1>
          <p>Minh bạch cách tính điểm, lộ trình cấp bậc và tùy chọn ẩn nhiệm vụ nếu bạn không muốn bị nhắc nhở.</p>
        </div>
      </div>

      <!-- Clear Scoring Rules + Calculator -->
      <div class="grid-map mb-2">
        <div class="card">
          <div class="card-title"><span>📐 Quy tắc tính điểm chiến tích</span></div>
          ${guide.rules.map((r) => `
            <div class="sub-card mb-1">
              <strong class="small">${esc(r.title)}</strong>
              <div class="small muted">${esc(r.detail)}</div>
            </div>`).join("")}
        </div>
        <div class="card">
          <div class="card-title"><span>🧮 Tính thử điểm nhanh</span></div>
          <form onsubmit="App.calcScore(event)">
            <div class="form-grid">
              <div class="field"><label>Cân nặng cá (kg)</label><input id="scW" type="number" step="0.1" value="6.0" /></div>
              <div class="field"><label>Độ hiếm loài cá</label>
                <select id="scR">
                  <option value="1">Phổ biến (×1.0)</option>
                  <option value="2" selected>Khá hiếm (×1.35)</option>
                  <option value="3">Hàng khủng (×1.85)</option>
                  <option value="4">Huyền thoại (×2.6)</option>
                </select>
              </div>
            </div>
            <label class="checkbox-row"><input id="scNat" type="checkbox" /> Điểm tự nhiên (+25%)</label>
            <label class="checkbox-row"><input id="scRel" type="checkbox" checked /> Thả lại cá (+20%)</label>
            <button class="btn btn-primary btn-sm" type="submit">Xem điểm ước tính</button>
          </form>
          <div id="scResult" class="mt-2"></div>
        </div>
      </div>

      <!-- Tier Roadmap -->
      <div class="card mb-2">
        <div class="card-title"><span>🪜 Bảng 6 cấp bậc (Bạn đang là: ${esc(state.user.tier_name)} — ${state.user.xp} XP)</span></div>
        <div class="progress-track mb-2"><div class="progress-fill gold" style="width:${state.user.tier_progress}%"></div></div>
        <div class="grid-3">
          ${guide.tiers.map((t) => `
            <div class="sub-card ${t.name === state.user.tier_name ? "active" : ""}">
              <div class="flex-between"><strong style="color:${esc(t.color)}">${esc(t.name)}</strong><span class="tag">${t.min_xp.toLocaleString("vi-VN")}+ XP</span></div>
              <div class="small muted mt-1">${esc(t.perk)}</div>
            </div>`).join("")}
        </div>
      </div>

      <!-- Pending Verification -->
      ${feedData.posts.length ? `
        <div class="card mb-2">
          <div class="card-title"><span>⏳ Chiến tích chờ xác thực (${feedData.posts.length})</span><span class="small muted">Gửi minh chứng để cộng điểm chính thức</span></div>
          ${feedData.posts.map((p) => `
            <div class="sub-card mb-1 flex-between">
              <div>
                <strong>${esc(p.title)}</strong> (${p.weight_kg} kg · ước tính ${p.catch_score} điểm)
                <div class="small muted">Chưa có ảnh/mã check-in hồ nên chưa cộng vào bảng xếp hạng.</div>
              </div>
              <button class="btn btn-sm btn-gold" onclick="App.openVerifyModal(${p.id}, '${esc(p.title)}')">🔎 Bổ sung minh chứng</button>
            </div>`).join("")}
        </div>` : ""}

      <!-- Quests with Hide option -->
      <div class="card mb-2">
        <div class="flex-between mb-2">
          <div>
            <h3 style="margin:0">🎯 Nhiệm vụ tùy chọn</h3>
            <div class="small muted">Không phù hợp với phong cách của bạn? Nhấn <strong>Ẩn</strong> từng nhiệm vụ hoặc tắt hoàn toàn.</div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            ${qData.hidden_count > 0 ? `<button class="btn btn-sm btn-outline" onclick="App.toggleShowHidden()">${state.showHiddenQuests ? "Ẩn mục đã tắt" : `Hiện lại đã ẩn (${qData.hidden_count})`}</button>` : ""}
            <button class="btn btn-sm ${qData.hide_all_quests ? "btn-primary" : "btn-outline"}" onclick="App.toggleHideAllQuests(${!qData.hide_all_quests})">${qData.hide_all_quests ? "Bật lại khu nhiệm vụ" : "Tắt toàn bộ nhiệm vụ"}</button>
          </div>
        </div>
        ${qData.hide_all_quests
          ? `<div class="sub-card" style="text-align:center;padding:24px"><p class="muted" style="margin:0">Bạn đã tắt khu vực nhiệm vụ để tập trung tìm hồ và ghi nhật ký. Nhấn <strong>Bật lại khu nhiệm vụ</strong> bất cứ lúc nào.</p></div>`
          : `<div class="grid-2">
              ${qData.quests.map((q) => {
                const done = q.progress >= q.target;
                return `
                <div class="sub-card" style="opacity:${q.hidden ? 0.55 : 1}">
                  <div class="flex-between">
                    <strong>${q.icon} ${esc(q.title)}</strong>
                    <div style="display:flex;gap:6px">
                      <span class="tag">${esc(q.cadence)}</span>
                      <button class="btn btn-sm btn-ghost" onclick="App.hideQuest(${q.id}, ${!q.hidden})">${q.hidden ? "Hiện lại" : "Ẩn"}</button>
                    </div>
                  </div>
                  <p class="small muted" style="margin:5px 0">${esc(q.description)}</p>
                  <div class="flex-between small mb-1"><span>Tiến độ: ${q.progress}/${q.target}</span><span style="color:#fcd34d">+${q.reward_points} điểm</span></div>
                  <div class="progress-track mb-2"><div class="progress-fill ${done ? "gold" : ""}" style="width:${Math.min(100, (q.progress / q.target) * 100)}%"></div></div>
                  ${q.claimed ? `<span class="tag tag-verified">Đã nhận thưởng</span>` : done ? `<button class="btn btn-sm btn-gold" onclick="App.claimQuest(${q.id})">Nhận thưởng</button>` : `<span class="small muted">Đang thực hiện</span>`}
                </div>`;
              }).join("")}
            </div>`}
      </div>

      <!-- Leaderboard (verified points) -->
      <div class="card">
        <div class="flex-between mb-2">
          <div>
            <h3 style="margin:0">🏆 Bảng xếp hạng (chỉ tính điểm đã xác thực)</h3>
          </div>
          <div class="tabs-row" style="margin:0">
            ${["all", "bac", "trung", "nam", "tay"].map((r) => `<button class="pill-tab ${state.lbRegion === r ? "active" : ""}" onclick="App.setLbRegion('${r}')">${REGION_LABELS[r]}</button>`).join("")}
          </div>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>#</th><th>Cần thủ</th><th>Khu vực</th><th>Cấp bậc</th><th>Điểm đã xác thực</th><th>Tổng kg</th></tr></thead>
            <tbody>
              ${lbData.leaderboard.map((a) => `
                <tr class="${a.is_current ? "me-row" : ""}">
                  <td><strong>${a.rank}</strong></td>
                  <td><strong>${esc(a.name)}</strong> ${a.is_current ? `<span class="tag tag-emerald">Bạn</span>` : ""}</td>
                  <td>${esc(a.city)}</td>
                  <td><span class="tag" style="color:${esc(a.tier_color)}">${esc(a.tier_name)}</span></td>
                  <td><strong>${Number(a.verified_points).toLocaleString("vi-VN")}</strong></td>
                  <td>${Number(a.total_weight_kg).toFixed(1)} kg</td>
                </tr>`).join("")}
            </tbody>
          </table>
        </div>
      </div>`;
  }

  /* ==================== TAB 6: LIVE & GROUPS ==================== */
  async function renderCommunity(el) {
    const [liveData, groupData] = await Promise.all([api("/api/livestreams"), api(`/api/groups?region=${encodeURIComponent(state.region)}`)]);
    const streams = liveData.livestreams;
    const activeStream = streams.find((s) => s.id === state.selectedStreamId) || streams[0];
    const groups = groupData.groups;
    const activeGroup = groups.find((g) => g.id === state.selectedGroupId) || groups[0];
    let gMsgs = [];
    if (activeGroup && activeGroup.joined) {
      state.selectedGroupId = activeGroup.id;
      gMsgs = (await api(`/api/groups/${activeGroup.id}/messages`)).messages;
    }

    el.innerHTML = `
      <div class="page-head"><div><h1>💬 Phát trực tiếp & Nhóm trò chuyện</h1><p>Giao lưu trực tiếp tại hồ hoặc tham gia nhóm kín / công khai theo khu vực.</p></div></div>
      <div class="grid-map mb-2">
        <div class="card">
          <div class="card-title"><span>🔴 ${esc(activeStream?.title || "")}</span><button class="btn btn-outline btn-sm" onclick="App.toggleCamera()">${state.cameraStream ? "Tắt camera" : "Bật camera"}</button></div>
          <div class="live-stage">
            <video id="liveWebcam" autoplay muted playsinline style="display:${state.cameraStream ? "block" : "none"}"></video>
            <canvas id="liveCanvas" width="800" height="450" style="display:${state.cameraStream ? "none" : "block"}"></canvas>
          </div>
          <div class="tabs-row mt-2" style="margin-bottom:0">
            ${streams.map((s) => `<button class="pill-tab ${s.id === activeStream?.id ? "active" : ""}" onclick="App.selectStream(${s.id})">🔴 ${esc(s.host_name)}</button>`).join("")}
          </div>
        </div>
        <div class="card">
          <div class="card-title"><span>Bình luận trực tiếp</span></div>
          <div class="chat-box">${(activeStream?.messages || []).map((m) => `<div class="chat-msg"><div class="chat-bubble"><strong>${esc(m.sender_name)}:</strong> ${esc(m.content)}</div></div>`).join("")}</div>
          <form class="comment-form" onsubmit="App.sendLiveMessage(event, ${activeStream?.id})"><input id="liveChatInput" placeholder="Gửi lời chào..." /><button class="btn btn-primary btn-sm">Gửi</button></form>
        </div>
      </div>
      <div class="grid-map">
        <div class="card">
          <div class="card-title"><span>👥 Nhóm trò chuyện</span><button class="btn btn-primary btn-sm" onclick="App.openCreateGroupModal()">+ Tạo nhóm</button></div>
          ${groups.map((g) => `
            <div class="sub-card mb-1 ${activeGroup?.id === g.id ? "active" : ""}" style="cursor:pointer" onclick="App.selectGroup(${g.id})">
              <div class="flex-between"><strong>${g.is_private ? "🔒" : "🌐"} ${esc(g.name)}</strong><span class="tag">${g.joined ? "Đã tham gia" : g.is_private ? "Nhóm kín" : "Công khai"}</span></div>
              <div class="small muted mt-1">${esc(g.description)}</div>
              ${!g.joined ? `<button class="btn btn-sm btn-primary mt-1" onclick="event.stopPropagation();App.joinGroup(${g.id}, ${g.is_private}, '${esc(g.invite_hint || "")}')">Tham gia</button>` : ""}
            </div>`).join("")}
        </div>
        <div class="card">
          <div class="card-title"><span>${activeGroup ? esc(activeGroup.name) : "Chọn nhóm"}</span></div>
          ${activeGroup?.joined ? `
            <div class="chat-box">${gMsgs.map((m) => `<div class="chat-msg ${m.is_mine ? "mine" : ""}"><div class="chat-bubble"><strong>${esc(m.sender_name)}</strong><div>${esc(m.content)}</div></div></div>`).join("")}</div>
            <form class="comment-form" onsubmit="App.sendGroupMessage(event, ${activeGroup.id})"><input id="groupChatInput" placeholder="Nhắn tin..." /><button class="btn btn-primary btn-sm">Gửi</button></form>`
            : `<p class="muted small">Hãy tham gia nhóm để xem và gửi tin nhắn.</p>`}
        </div>
      </div>`;

    if (state.cameraStream) { const v = document.getElementById("liveWebcam"); if (v) v.srcObject = state.cameraStream; }
    else startWaterAnimation();
  }

  function startWaterAnimation() {
    const canvas = document.getElementById("liveCanvas");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    let t = 0;
    function frame() {
      if (!document.getElementById("liveCanvas")) return;
      const w = canvas.width, h = canvas.height;
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, "#0b2232"); g.addColorStop(0.5, "#155e63"); g.addColorStop(1, "#041821");
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 6; i++) {
        ctx.strokeStyle = `rgba(94,234,212,${0.12 + i * 0.03})`; ctx.lineWidth = 2; ctx.beginPath();
        for (let x = 0; x <= w; x += 24) {
          const y = h * 0.56 + i * 28 + Math.sin(x * 0.015 + t * 0.04 + i) * 5;
          if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      const by = h * 0.65 + Math.sin(t * 0.08) * 5;
      ctx.fillStyle = "#ef4444"; ctx.fillRect(w * 0.48, by - 14, 6, 14);
      ctx.fillStyle = "#fde047"; ctx.fillRect(w * 0.48, by, 6, 9);
      t++; state.liveAnimId = requestAnimationFrame(frame);
    }
    state.liveAnimId = requestAnimationFrame(frame);
  }

  /* ==================== TAB 7: SHOP, TOURNAMENTS & VOUCHERS ==================== */
  async function renderShop(el) {
    const [sData, vData, tData] = await Promise.all([api("/api/shop"), api("/api/vouchers"), api("/api/tournaments")]);
    state.shopCache = sData.products;
    state.activeVouchers = sData.active_vouchers;
    const cartCnt = state.cart.reduce((a, b) => a + b.qty, 0);

    el.innerHTML = `
      <div class="page-head">
        <div><h1>🎁 Cửa hàng, Giải đấu & Đổi ưu đãi</h1><p>Dùng điểm thưởng để đổi mã giảm giá vé hồ câu hoặc mua đồ câu tiết kiệm hơn.</p></div>
        <button class="btn btn-gold btn-sm" onclick="App.toggleCart(true)">🛒 Giỏ hàng (${cartCnt})</button>
      </div>

      <h2 style="font-size:1.15rem;margin:4px 0 12px">🛒 Đồ câu & Phụ kiện</h2>
      <div class="grid-3 mb-2">
        ${sData.products.map((p) => `
          <div class="card" style="display:flex;flex-direction:column">
            <div style="font-size:2.2rem;text-align:center;padding:16px;border-radius:12px;background:rgba(20,184,166,0.1);margin-bottom:10px">${p.icon}</div>
            <strong>${esc(p.name)}</strong>
            <p class="small muted" style="flex:1;margin:5px 0 10px">${esc(p.description)}</p>
            <div class="flex-between">
              <div><strong style="color:#fde68a">${vnd(p.price_vnd)}</strong><div class="small" style="color:#86efac">+${p.points_bonus} điểm</div></div>
              <button class="btn btn-sm btn-primary" onclick="App.addToCart(${p.id})">+ Thêm</button>
            </div>
          </div>`).join("")}
      </div>

      <h2 style="font-size:1.15rem;margin:20px 0 12px">🎟️ Đổi mã giảm giá bằng điểm (Bạn có ${vData.points} điểm)</h2>
      <div class="grid-2 mb-2">
        ${vData.catalog.map((v) => `
          <div class="sub-card">
            <div class="flex-between"><strong>${esc(v.title)}</strong><span class="tag tag-gold">${esc(v.badge_text)}</span></div>
            <div class="small muted mt-1">${esc(v.partner_name)} · ${esc(v.description)}</div>
            <div class="flex-between mt-2"><strong style="color:#fde68a">🪙 ${v.points_cost} điểm</strong><button class="btn btn-sm btn-gold" ${vData.points < v.points_cost ? "disabled" : ""} onclick="App.redeemVoucher(${v.id})">Đổi ngay</button></div>
          </div>`).join("")}
      </div>

      ${vData.mine.length ? `
        <div class="card mb-2">
          <div class="card-title"><span>👛 Mã giảm giá của tôi</span></div>
          <div class="grid-2">
            ${vData.mine.map((mv) => `
              <div class="sub-card" style="opacity:${mv.status === "used" ? 0.55 : 1}">
                <div class="flex-between"><strong>${esc(mv.title)}</strong><span class="tag">${mv.status === "active" ? "Dùng được" : "Đã dùng"}</span></div>
                <div class="code-box mt-1"><span>${esc(mv.code)}</span><button class="btn btn-sm btn-ghost" onclick="navigator.clipboard?.writeText('${esc(mv.code)}');App.toast('Đã copy mã ${esc(mv.code)}')">Copy</button></div>
              </div>`).join("")}
          </div>
        </div>` : ""}

      <h2 style="font-size:1.15rem;margin:20px 0 12px">🏆 Sự kiện & Giải giao lưu</h2>
      <div class="grid-3">
        ${tData.tournaments.map((t) => `
          <div class="card">
            <span class="tag tag-sky">${t.mode === "online" ? "Trực tuyến" : "Ngoài hồ"}</span>
            <h3 style="margin:8px 0 4px;font-size:1rem">${esc(t.title)}</h3>
            <div class="small muted mb-2">📍 ${esc(t.spot_name)}<br>📅 ${esc(t.event_date)} · 🎁 ${esc(t.prize_pool)}</div>
            ${t.joined ? `<button class="btn btn-sm btn-gold" onclick="App.openSubmitCatchModal(${t.id}, '${esc(t.title)}')">Ghi nhận cá</button>` : `<button class="btn btn-sm btn-primary" onclick="App.joinTournament(${t.id})">Đăng ký (+40 điểm)</button>`}
          </div>`).join("")}
      </div>`;
  }

  /* ==================== TAB 8: PROFILE, NOTIFICATIONS, FAQ & HIDDEN DEV ==================== */
  async function renderHelp(el) {
    const [pData, faqData] = await Promise.all([
      api("/api/profile"),
      api(`/api/faq?q=${encodeURIComponent(state.faqQuery)}`),
    ]);
    const s = pData.settings;
    state.settings = s;
    state.user = pData.user;
    updateHeader();

    const sw = (key, label, desc) => `
      <div class="switch-row">
        <div><strong class="small">${label}</strong><div class="muted" style="font-size:.76rem">${desc}</div></div>
        <label class="switch"><input type="checkbox" ${s[key] ? "checked" : ""} onchange="App.saveSetting('${key}', this.checked)" /><span class="slider"></span></label>
      </div>`;

    el.innerHTML = `
      <div class="page-head">
        <div><h1>❓ Hồ sơ, Tùy chỉnh & Hỏi đáp</h1><p>Quản lý thông báo theo ý muốn, xem hướng dẫn và tìm câu trả lời nhanh.</p></div>
        <button class="btn btn-outline btn-sm" onclick="App.openOnboarding()">✨ Xem lại hướng dẫn lần đầu</button>
      </div>

      <div class="grid-map mb-2">
        <div class="card">
          <div class="card-title"><span>👤 Hồ sơ cá nhân</span></div>
          <form onsubmit="App.saveProfile(event)">
            <div class="form-grid">
              <div class="field"><label>Tên hiển thị</label><input id="profName" value="${esc(pData.user.name)}" required /></div>
              <div class="field"><label>Khu vực</label><select id="profRegion">${state.regions.map((r) => `<option value="${r.id}" ${pData.user.region === r.id ? "selected" : ""}>${esc(r.name)}</option>`).join("")}</select></div>
              <div class="field"><label>Lịch rảnh thường xuyên</label><select id="profAvail">${state.availabilityOptions.map((a) => `<option ${pData.user.availability === a ? "selected" : ""}>${esc(a)}</option>`).join("")}</select></div>
              <div class="field"><label>Trình độ</label><select id="profSkill">${state.skillLevels.map((k) => `<option ${pData.user.skill_level === k ? "selected" : ""}>${esc(k)}</option>`).join("")}</select></div>
              <div class="field"><label>Phong cách yêu thích</label><select id="profStyle">${["Câu Lure", "Câu Đài", "Câu Lục", "Câu Sông"].map((st) => `<option ${pData.user.style === st ? "selected" : ""}>${st}</option>`).join("")}</select></div>
              <div class="field"><label>Mục tiêu sử dụng</label><select id="profGoal">${Object.entries(GOAL_LABELS).map(([k, v]) => `<option value="${k}" ${s.goal === k ? "selected" : ""}>${v}</option>`).join("")}</select></div>
            </div>
            <div class="field"><label>Giới thiệu ngắn (hiển thị khi tìm bạn câu)</label><textarea id="profBio">${esc(pData.user.bio)}</textarea></div>
            <button class="btn btn-primary btn-sm" type="submit">💾 Lưu hồ sơ</button>
          </form>
        </div>

        <div class="card">
          <div class="card-title"><span>🔔 Tùy chỉnh nhiệm vụ & thông báo</span></div>
          ${sw("hide_all_quests", "Ẩn toàn bộ nhiệm vụ", "Phù hợp nếu bạn chỉ muốn tìm hồ, kết bạn và ghi nhật ký.")}
          ${sw("notify_quests", "Nhắc nhở nhiệm vụ", "Hiện số lượng nhiệm vụ sẵn sàng nhận thưởng.")}
          ${sw("notify_meetups", "Thông báo lịch hẹn bạn câu", "Nhắc khi có lịch hẹn mới hoặc bạn câu xác nhận.")}
          ${sw("notify_community", "Tương tác cộng đồng", "Khi có bình luận hoặc thích bài chia sẻ của bạn.")}
          ${sw("notify_events", "Giải đấu & sự kiện", "Báo khi có giải giao lưu mở đăng ký.")}
          ${sw("notify_deals", "Ưu đãi & mã giảm giá", "Báo khi có ưu đãi mới phù hợp với điểm hiện có.")}
          ${sw("quiet_hours", "Không làm phiền buổi tối (22:00 – 06:00)", "Giữ yên tĩnh ngoài khung giờ đi câu ban ngày.")}
        </div>
      </div>

      <div class="card mb-2">
        <div class="flex-between mb-2">
          <h3 style="margin:0">❓ Câu hỏi thường gặp (Hỏi đáp nhanh)</h3>
          <input id="faqSearch" value="${esc(state.faqQuery)}" placeholder="Tìm câu hỏi..." style="background:#071922;border:1px solid var(--border);color:var(--text);border-radius:999px;padding:7px 14px;font-family:inherit;font-size:.84rem;width:240px" oninput="App.searchFaq(this.value)" />
        </div>
        ${faqData.items.map((it, idx) => `
          <details class="faq-item" ${idx === 0 && !state.faqQuery ? "open" : ""}>
            <summary><span><span class="tag" style="margin-right:8px">${esc(it.category)}</span>${esc(it.q)}</span><span>＋</span></summary>
            <div class="faq-body">${esc(it.a)}</div>
          </details>`).join("") || `<p class="muted small">Không tìm thấy câu hỏi phù hợp.</p>`}
      </div>

      <!-- Technical details hidden cleanly from normal users -->
      <details class="dev-section" ontoggle="if(this.open) App.loadDevInfo()">
        <summary>⚙️ Thông tin kỹ thuật (chỉ dành cho nhà phát triển / giảng viên kiểm tra)</summary>
        <div id="devInfoBox" class="small muted" style="padding-bottom:12px">Đang tải thông tin kỹ thuật...</div>
      </details>`;
  }

  async function loadDevInfo() {
    const d = await api("/api/engine/info");
    document.getElementById("devInfoBox").innerHTML = `
      <p>${esc(d.note)}</p>
      <div><strong>Backend:</strong> ${esc(d.backend)} · <strong>Platform:</strong> ${esc(d.platform)}</div>
      <pre class="code-block">${esc(d.c_source || "")}</pre>`;
  }

  /* ==================== MODALS ==================== */
  function openPostModal() {
    const spotOpts = state.spotsCache.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join("");
    openModal(`
      <div class="modal-header"><h2>🐟 Đăng chiến tích / chia sẻ</h2><button class="icon-btn" onclick="App.closeModal()">✕</button></div>
      <form onsubmit="App.submitPost(event)">
        <div class="form-grid">
          <div class="field"><label>Loại bài</label><select id="pmType"><option value="catch">Chiến tích câu cá</option><option value="tip">Chia sẻ kinh nghiệm</option><option value="story">Câu chuyện / Giao lưu</option></select></div>
          <div class="field"><label>Điểm câu</label><select id="pmSpot"><option value="">-- Không chọn --</option>${spotOpts}</select></div>
        </div>
        <div class="field"><label>Tiêu đề</label><input id="pmTitle" required placeholder="VD: Buổi sáng dính cá tra 8kg ở Đầm Xanh" /></div>
        <div class="field"><label>Nội dung</label><textarea id="pmContent" required placeholder="Kể lại loại mồi, thời gian, cảm giác..."></textarea></div>
        <div class="form-grid">
          <div class="field"><label>Loài cá</label><input id="pmSpecies" placeholder="Cá tra, chép, lóc..." /></div>
          <div class="field"><label>Cân nặng (kg)</label><input id="pmWeight" type="number" step="0.1" min="0" value="0" /></div>
          <div class="field"><label>Độ hiếm</label><select id="pmRarity"><option value="1">Phổ biến</option><option value="2" selected>Khá hiếm</option><option value="3">Hàng khủng</option><option value="4">Huyền thoại</option></select></div>
          <div class="field"><label>Kỹ thuật</label><input id="pmTech" value="${esc(state.user?.style || "Câu đài")}" /></div>
        </div>
        <div class="field"><label>Minh chứng xác thực (mã check-in, link ảnh/video — để trống sẽ là "Chờ xác thực")</label><input id="pmEvidence" placeholder="VD: #DX-1024 hoặc ảnh cân cá" /></div>
        <label class="checkbox-row"><input id="pmReleased" type="checkbox" /> 🌿 Đã thả cá lại (+20% điểm thưởng)</label>
        <div style="display:flex;justify-content:flex-end;gap:8px"><button type="button" class="btn btn-outline" onclick="App.closeModal()">Hủy</button><button type="submit" class="btn btn-primary">Đăng bài</button></div>
      </form>`);
  }

  function openVerifyModal(pid, title) {
    openModal(`
      <div class="modal-header"><h2>🔎 Xác thực chiến tích</h2><button class="icon-btn" onclick="App.closeModal()">✕</button></div>
      <p class="small muted">Bài: <strong>${esc(title)}</strong><br>Bổ sung bằng chứng (mã check-in tại hồ, tên người làm chứng, link ảnh/video cân cá) để được gắn nhãn <strong>Đã xác thực</strong> và cộng đủ điểm xếp hạng.</p>
      <form onsubmit="App.submitVerify(event, ${pid})">
        <div class="field"><label>Mô tả minh chứng</label><textarea id="vfNote" required placeholder="VD: Đã chụp ảnh cân điện tử tại chòi 3 và xác nhận với chủ hồ (#SM-2291)."></textarea></div>
        <div style="display:flex;justify-content:flex-end;gap:8px"><button type="button" class="btn btn-outline" onclick="App.closeModal()">Hủy</button><button type="submit" class="btn btn-gold">✅ Gửi xác thực & cộng điểm</button></div>
      </form>`);
  }

  function openMeetupModal(buddyId = null, buddyName = "") {
    const spotOpts = state.spotsCache.map((s) => `<option value="${s.id}">${esc(s.name)} (${esc(s.city)})</option>`).join("");
    openModal(`
      <div class="modal-header"><h2>📅 Tạo lịch hẹn đi câu</h2><button class="icon-btn" onclick="App.closeModal()">✕</button></div>
      <form onsubmit="App.submitMeetup(event, ${buddyId || "null"}, '${esc(buddyName)}')">
        ${buddyName ? `<div class="sub-card mb-2 small">🤝 Đang mời: <strong>${esc(buddyName)}</strong></div>` : ""}
        <div class="field"><label>Tiêu đề buổi hẹn</label><input id="mmTitle" required value="${buddyName ? `Đi câu cùng ${esc(buddyName)}` : "Rủ đi câu cuối tuần"}" /></div>
        <div class="form-grid">
          <div class="field"><label>Điểm câu</label><select id="mmSpot">${spotOpts}</select></div>
          <div class="field"><label>Ngày hẹn</label><input id="mmDate" type="date" value="${new Date(Date.now() + 86400000 * 3).toISOString().slice(0, 10)}" required /></div>
        </div>
        <div class="field"><label>Khung giờ</label><select id="mmSlot">${state.timeSlots.map((t) => `<option>${esc(t)}</option>`).join("")}</select></div>
        <div class="field"><label>Ghi chú (mồi, dụng cụ, điểm gặp)</label><textarea id="mmNote" placeholder="Hẹn ở cổng chính, mình mang theo mồi..."></textarea></div>
        <div style="display:flex;justify-content:flex-end;gap:8px"><button type="button" class="btn btn-outline" onclick="App.closeModal()">Hủy</button><button type="submit" class="btn btn-primary">Tạo lịch hẹn</button></div>
      </form>`);
  }

  function openTripModal() {
    const spotOpts = state.spotsCache.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join("");
    openModal(`
      <div class="modal-header"><h2>📓 Ghi nhật ký chuyến câu</h2><button class="icon-btn" onclick="App.closeModal()">✕</button></div>
      <form onsubmit="App.submitTrip(event)">
        <div class="form-grid">
          <div class="field"><label>Ngày đi câu</label><input id="trDate" type="date" value="${new Date().toISOString().slice(0, 10)}" required /></div>
          <div class="field"><label>Khung giờ</label><select id="trSlot">${state.timeSlots.map((t) => `<option>${esc(t)}</option>`).join("")}</select></div>
          <div class="field"><label>Điểm câu</label><select id="trSpot">${spotOpts}</select></div>
          <div class="field"><label>Thời lượng (giờ)</label><input id="trDur" type="number" step="0.5" min="0.5" value="3.5" /></div>
          <div class="field"><label>Thời tiết</label><select id="trWeather">${state.weatherOptions.map((w) => `<option>${esc(w)}</option>`).join("")}</select></div>
          <div class="field"><label>Loại mồi đã dùng</label><input id="trBait" required placeholder="VD: Cám sữa + cốt dừa, Nhái hơi..." /></div>
          <div class="field"><label>Kỹ thuật</label><select id="trTech"><option>Câu đài</option><option>Câu Lure</option><option>Câu lục</option><option>Câu ngâm</option></select></div>
          <div class="field"><label>Số con bắt được</label><input id="trCnt" type="number" min="0" value="4" /></div>
          <div class="field"><label>Tổng sản lượng (kg)</label><input id="trWeight" type="number" step="0.1" min="0" value="7.5" /></div>
          <div class="field"><label>Con lớn nhất (kg)</label><input id="trBig" type="number" step="0.1" min="0" value="2.8" /></div>
        </div>
        <div class="field"><label>Ghi chú kinh nghiệm</label><textarea id="trNote" placeholder="Cá ăn mạnh giờ nào, mực nước ra sao..."></textarea></div>
        <div style="display:flex;justify-content:flex-end;gap:8px"><button type="button" class="btn btn-outline" onclick="App.closeModal()">Hủy</button><button type="submit" class="btn btn-primary">Lưu nhật ký (+30 điểm)</button></div>
      </form>`);
  }

  function openAddSpotModal() {
    openModal(`
      <div class="modal-header"><h2>📍 Thêm điểm câu mới</h2><button class="icon-btn" onclick="App.closeModal()">✕</button></div>
      <form onsubmit="App.submitAddSpot(event)">
        <div class="field"><label>Tên hồ / điểm câu</label><input id="smName" required /></div>
        <div class="form-grid">
          <div class="field"><label>Loại</label><select id="smType"><option value="service">Hồ dịch vụ</option><option value="natural">Tự nhiên</option></select></div>
          <div class="field"><label>Khu vực</label><select id="smRegion">${state.regions.map((r) => `<option value="${r.id}">${esc(r.name)}</option>`).join("")}</select></div>
          <div class="field"><label>Độ đông thường gặp</label><select id="smCrowd"><option value="1">Vắng thoáng</option><option value="2" selected>Vừa phải</option><option value="3">Đông đúc</option></select></div>
          <div class="field"><label>Độ yên tĩnh (1-5)</label><input id="smQuiet" type="number" min="1" max="5" step="0.5" value="4.2" /></div>
        </div>
        <div class="field"><label>Giá vé</label><input id="smPrice" value="150.000đ / ca" /></div>
        <div class="field"><label>Phù hợp nhu cầu</label>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            ${state.spotNeedsMeta.map((n) => `<label class="checkbox-row" style="margin:0"><input type="checkbox" class="smNeed" value="${n.id}" /> ${n.icon} ${esc(n.label)}</label>`).join("")}
          </div>
        </div>
        <div style="display:flex;justify-content:flex-end;gap:8px"><button type="button" class="btn btn-outline" onclick="App.closeModal()">Hủy</button><button type="submit" class="btn btn-primary">Lưu lên bản đồ</button></div>
      </form>`);
  }

  function openReviewModal(sid) {
    openModal(`
      <div class="modal-header"><h2>⭐ Đánh giá & Cập nhật tình hình hồ</h2><button class="icon-btn" onclick="App.closeModal()">✕</button></div>
      <form onsubmit="App.submitReview(event, ${sid})">
        <div class="form-grid">
          <div class="field"><label>Lượng cá (1–5)</label><input id="rvFish" type="number" min="1" max="5" step="0.5" value="4.5" /></div>
          <div class="field"><label>Giá vé hợp lý (1–5)</label><input id="rvPrice" type="number" min="1" max="5" step="0.5" value="4.5" /></div>
          <div class="field"><label>Phục vụ (1–5)</label><input id="rvService" type="number" min="1" max="5" step="0.5" value="4.5" /></div>
          <div class="field"><label>Không gian (1–5)</label><input id="rvSpace" type="number" min="1" max="5" step="0.5" value="4.5" /></div>
          <div class="field"><label>Độ đông đúc thực tế</label><select id="rvCrowd"><option value="1">🟢 Vắng thoáng</option><option value="2" selected>🟡 Vừa phải</option><option value="3">🔴 Đông đúc</option></select></div>
          <div class="field"><label>Độ yên tĩnh (1–5)</label><input id="rvQuiet" type="number" min="1" max="5" step="0.5" value="4.2" /></div>
        </div>
        <div class="field"><label>Nhận xét</label><textarea id="rvComment" required placeholder="Chia sẻ tình hình thực tế để người sau dễ chọn hồ..."></textarea></div>
        <div style="display:flex;justify-content:flex-end;gap:8px"><button type="button" class="btn btn-outline" onclick="App.closeModal()">Hủy</button><button type="submit" class="btn btn-gold">Gửi đánh giá</button></div>
      </form>`);
  }

  function openCreateGroupModal() {
    openModal(`
      <div class="modal-header"><h2>👥 Tạo nhóm mới</h2><button class="icon-btn" onclick="App.closeModal()">✕</button></div>
      <form onsubmit="App.submitCreateGroup(event)">
        <div class="field"><label>Tên nhóm</label><input id="gmName" required /></div>
        <div class="field"><label>Mô tả</label><textarea id="gmDesc"></textarea></div>
        <label class="checkbox-row"><input id="gmPrivate" type="checkbox" /> Nhóm kín (dùng mã mời)</label>
        <div style="display:flex;justify-content:flex-end;gap:8px"><button type="button" class="btn btn-outline" onclick="App.closeModal()">Hủy</button><button type="submit" class="btn btn-primary">Tạo nhóm</button></div>
      </form>`);
  }

  function openSubmitCatchModal(tid, title) {
    openModal(`
      <div class="modal-header"><h2>Ghi nhận cá thi đấu</h2><button class="icon-btn" onclick="App.closeModal()">✕</button></div>
      <p class="small muted">${esc(title)}</p>
      <form onsubmit="App.submitTournamentCatch(event, ${tid})">
        <div class="field"><label>Cân nặng (kg)</label><input id="tcWeight" type="number" step="0.1" min="0.1" value="5.0" required /></div>
        <div style="display:flex;justify-content:flex-end;gap:8px"><button type="button" class="btn btn-outline" onclick="App.closeModal()">Hủy</button><button type="submit" class="btn btn-gold">Cập nhật</button></div>
      </form>`);
  }

  function toggleCart(open) {
    const bd = document.getElementById("cartBackdrop");
    if (open) { renderCartDrawer(); bd.classList.add("open"); }
    else bd.classList.remove("open");
  }
  function renderCartDrawer() {
    const d = document.getElementById("cartDrawer");
    const sub = state.cart.reduce((s, i) => s + i.price_vnd * i.qty, 0);
    d.innerHTML = `
      <div class="modal-header"><h2>🛒 Giỏ hàng</h2><button class="icon-btn" onclick="App.toggleCart(false)">✕</button></div>
      <div style="flex:1">${state.cart.map((i) => `<div class="sub-card mb-1 flex-between"><span>${i.icon} ${esc(i.name)} x${i.qty}</span><strong>${vnd(i.price_vnd * i.qty)}</strong></div>`).join("") || `<p class="muted">Chưa có sản phẩm.</p>`}</div>
      ${state.cart.length ? `
        <div class="field"><label>Mã giảm giá</label><select id="cartVoucher"><option value="">Không dùng</option>${state.activeVouchers.map((v) => `<option value="${esc(v.code)}">${esc(v.code)} (-${v.discount_percent}%)</option>`).join("")}</select></div>
        <div class="flex-between mb-2"><span>Tạm tính</span><strong>${vnd(sub)}</strong></div>
        <button class="btn btn-primary" style="width:100%" onclick="App.checkout()">Thanh toán mô phỏng</button>` : ""}`;
  }

  /* ==================== ACTIONS ==================== */
  async function setRegion(r) { state.region = r; document.getElementById("globalRegion").value = r; await render(); }
  async function setFeedFilter(f) { state.feedFilter = f; await render(); }
  async function setSpotFilter(k, v) { state[k] = v; await render(); }
  async function toggleSpotNeed(nid) {
    if (state.spotNeeds.includes(nid)) state.spotNeeds = state.spotNeeds.filter((x) => x !== nid);
    else state.spotNeeds.push(nid);
    await render();
  }
  async function resetSpotFilters() { state.spotType = "all"; state.spotCrowd = "all"; state.spotMinQuiet = "0"; state.spotNeeds = []; await render(); }
  async function selectSpot(id) { state.selectedSpotId = id; await render(); }
  async function setBuddyFilter(k, v) { state[k] = v; await render(); }
  async function setLbRegion(r) { state.lbRegion = r; await render(); }
  async function toggleShowHidden() { state.showHiddenQuests = !state.showHiddenQuests; await render(); }
  async function selectStream(id) { state.selectedStreamId = id; stopLiveMedia(); await render(); }
  async function selectGroup(id) { state.selectedGroupId = id; await render(); }
  async function searchFaq(q) { state.faqQuery = q; await render(); const inp = document.getElementById("faqSearch"); if (inp) { inp.focus(); inp.setSelectionRange(q.length, q.length); } }

  async function toggleCamera() {
    if (state.cameraStream) { stopLiveMedia(); await render(); return; }
    try { state.cameraStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false }); await render(); }
    catch { toast("Không mở được camera, tiếp tục dùng mô phỏng.", "error"); }
  }

  async function toggleLike(pid) {
    const res = await api(`/api/posts/${pid}/like`, { method: "POST" });
    state.user = res.user; updateHeader(); await render();
  }
  async function submitComment(e, pid) {
    e.preventDefault();
    const content = document.getElementById(`cform-${pid}`).value.trim();
    if (!content) return;
    await api(`/api/posts/${pid}/comments`, { method: "POST", body: JSON.stringify({ content }) });
    toast("Đã gửi bình luận!", "", "community"); await render();
  }
  async function submitPost(e) {
    e.preventDefault();
    const res = await api("/api/posts", {
      method: "POST",
      body: JSON.stringify({
        post_type: document.getElementById("pmType").value,
        spot_id: document.getElementById("pmSpot").value ? Number(document.getElementById("pmSpot").value) : null,
        title: document.getElementById("pmTitle").value,
        content: document.getElementById("pmContent").value,
        fish_species: document.getElementById("pmSpecies").value,
        weight_kg: Number(document.getElementById("pmWeight").value || 0),
        rarity: Number(document.getElementById("pmRarity").value),
        technique: document.getElementById("pmTech").value,
        evidence_note: document.getElementById("pmEvidence").value,
        is_released: document.getElementById("pmReleased").checked,
      }),
    });
    closeModal(); await bootstrap();
    toast(`Đã đăng bài! (+${res.points_earned} điểm)`, "gold", "community");
    showNotes(res.notes, "quest");
    await navigate("home");
  }
  async function submitVerify(e, pid) {
    e.preventDefault();
    const res = await api(`/api/posts/${pid}/verify`, { method: "POST", body: JSON.stringify({ evidence_note: document.getElementById("vfNote").value }) });
    closeModal(); await bootstrap();
    toast(`✅ Đã xác thực chiến tích! (+${res.points_bonus} điểm chính thức)`, "gold");
    await render();
  }
  async function submitMeetup(e, buddyId, buddyName) {
    e.preventDefault();
    const res = await api("/api/meetups", {
      method: "POST",
      body: JSON.stringify({
        title: document.getElementById("mmTitle").value,
        buddy_id: buddyId,
        buddy_name: buddyName || "Mở cho cộng đồng",
        spot_id: Number(document.getElementById("mmSpot").value),
        meet_date: document.getElementById("mmDate").value,
        time_slot: document.getElementById("mmSlot").value,
        note: document.getElementById("mmNote").value,
      }),
    });
    closeModal(); await bootstrap();
    toast("📅 Đã tạo lịch hẹn đi câu!", "gold", "meetup");
    showNotes(res.notes, "quest");
    await navigate("buddies");
  }
  async function updateMeetup(mid, status) {
    const res = await api(`/api/meetups/${mid}/status`, { method: "POST", body: JSON.stringify({ status }) });
    await bootstrap();
    toast(status === "confirmed" ? "✓ Đã xác nhận lịch hẹn!" : "Đã hủy lịch hẹn.", "", "meetup");
    showNotes(res.notes, "quest");
    await render();
  }
  async function submitTrip(e) {
    e.preventDefault();
    const res = await api("/api/trips", {
      method: "POST",
      body: JSON.stringify({
        trip_date: document.getElementById("trDate").value,
        time_slot: document.getElementById("trSlot").value,
        spot_id: Number(document.getElementById("trSpot").value),
        duration_hours: Number(document.getElementById("trDur").value),
        weather: document.getElementById("trWeather").value,
        bait_type: document.getElementById("trBait").value,
        technique: document.getElementById("trTech").value,
        fish_count: Number(document.getElementById("trCnt").value),
        total_weight_kg: Number(document.getElementById("trWeight").value),
        biggest_fish_kg: Number(document.getElementById("trBig").value),
        note: document.getElementById("trNote").value,
      }),
    });
    closeModal(); await bootstrap();
    toast("📓 Đã lưu nhật ký & cập nhật thống kê!", "gold");
    showNotes(res.notes, "quest");
    await render();
  }
  async function deleteTrip(id) { await api(`/api/trips/${id}/delete`, { method: "POST" }); await bootstrap(); await render(); }
  async function submitAddSpot(e) {
    e.preventDefault();
    const needs = Array.from(document.querySelectorAll(".smNeed:checked")).map((c) => c.value);
    const res = await api("/api/spots", {
      method: "POST",
      body: JSON.stringify({
        name: document.getElementById("smName").value,
        spot_type: document.getElementById("smType").value,
        region: document.getElementById("smRegion").value,
        crowd_level: Number(document.getElementById("smCrowd").value),
        quiet_level: Number(document.getElementById("smQuiet").value),
        ticket_price: document.getElementById("smPrice").value,
        needs_tags: needs,
      }),
    });
    state.selectedSpotId = res.spot_id; closeModal(); await bootstrap();
    toast("📍 Đã thêm điểm câu mới (+40 điểm)!"); await render();
  }
  async function checkInSpot(sid) {
    const res = await api(`/api/spots/${sid}/checkin`, { method: "POST" });
    await bootstrap(); toast(`📍 Check-in thành công (+${res.points_earned} điểm)!`, "gold"); showNotes(res.notes, "quest"); await render();
  }
  async function submitReview(e, sid) {
    e.preventDefault();
    const res = await api(`/api/spots/${sid}/reviews`, {
      method: "POST",
      body: JSON.stringify({
        fish_density: Number(document.getElementById("rvFish").value),
        ticket_value: Number(document.getElementById("rvPrice").value),
        service_score: Number(document.getElementById("rvService").value),
        space_score: Number(document.getElementById("rvSpace").value),
        crowd_level: Number(document.getElementById("rvCrowd").value),
        quiet_level: Number(document.getElementById("rvQuiet").value),
        comment: document.getElementById("rvComment").value,
      }),
    });
    closeModal(); await bootstrap(); toast("⭐ Đã cập nhật đánh giá & tình hình hồ!"); showNotes(res.notes, "quest"); await render();
  }
  async function calcScore(e) {
    e.preventDefault();
    const r = await api("/api/engine/simulate", {
      method: "POST",
      body: JSON.stringify({
        weight_kg: Number(document.getElementById("scW").value),
        rarity: Number(document.getElementById("scR").value),
        is_natural: document.getElementById("scNat").checked,
        is_released: document.getElementById("scRel").checked,
      }),
    });
    document.getElementById("scResult").innerHTML = `
      <div class="sub-card">
        <div class="flex-between small"><span>Điểm cơ bản & độ hiếm:</span><strong>${r.base_score}</strong></div>
        <div class="flex-between small"><span>Thưởng điểm tự nhiên (+25%):</span><strong>+${r.natural_bonus}</strong></div>
        <div class="flex-between small"><span>Thưởng thả cá lại (+20%):</span><strong>+${r.release_bonus}</strong></div>
        <div class="flex-between mt-1" style="border-top:1px solid var(--border);padding-top:8px"><strong>Tổng điểm khi xác thực:</strong><strong style="color:#fde68a;font-size:1.1rem">${r.catch_score} điểm</strong></div>
      </div>`;
  }
  async function hideQuest(qid, hidden) {
    await api(`/api/quests/${qid}/hide`, { method: "POST", body: JSON.stringify({ hidden }) });
    await bootstrap(); toast(hidden ? "Đã ẩn nhiệm vụ này." : "Đã hiện lại nhiệm vụ."); await render();
  }
  async function toggleHideAllQuests(hide) {
    const res = await api("/api/settings", { method: "POST", body: JSON.stringify({ hide_all_quests: hide }) });
    state.settings = res.settings; await bootstrap();
    toast(hide ? "Đã tắt khu vực nhiệm vụ." : "Đã bật lại khu vực nhiệm vụ."); await render();
  }
  async function claimQuest(qid) {
    const res = await api(`/api/quests/${qid}/claim`, { method: "POST" });
    await bootstrap(); toast(`🎁 +${res.reward_points} điểm thưởng!`, "gold", "quest"); await render();
  }
  async function saveSetting(key, val) {
    const res = await api("/api/settings", { method: "POST", body: JSON.stringify({ [key]: val }) });
    state.settings = res.settings; await bootstrap(); toast("Đã lưu tùy chọn thông báo!");
    if (key === "hide_all_quests") await render();
  }
  async function saveProfile(e) {
    e.preventDefault();
    await api("/api/profile", {
      method: "POST",
      body: JSON.stringify({
        name: document.getElementById("profName").value,
        region: document.getElementById("profRegion").value,
        availability: document.getElementById("profAvail").value,
        skill_level: document.getElementById("profSkill").value,
        style: document.getElementById("profStyle").value,
        bio: document.getElementById("profBio").value,
      }),
    });
    await api("/api/settings", { method: "POST", body: JSON.stringify({ goal: document.getElementById("profGoal").value }) });
    await bootstrap(); toast("Đã lưu hồ sơ của bạn!"); await render();
  }
  async function sendLiveMessage(e, sid) { e.preventDefault(); const v = document.getElementById("liveChatInput").value.trim(); if (!v) return; await api(`/api/livestreams/${sid}/chat`, { method: "POST", body: JSON.stringify({ content: v }) }); await render(); }
  async function joinGroup(gid, isPriv, hint) { let code = ""; if (isPriv) { code = prompt(`Nhập mã mời (gợi ý demo: ${hint || "MOI2026"}):`) || ""; if (!code) return; } try { await api(`/api/groups/${gid}/join`, { method: "POST", body: JSON.stringify({ invite_code: code }) }); state.selectedGroupId = gid; await render(); } catch (err) { toast(err.message, "error"); } }
  async function sendGroupMessage(e, gid) { e.preventDefault(); const v = document.getElementById("groupChatInput").value.trim(); if (!v) return; await api(`/api/groups/${gid}/messages`, { method: "POST", body: JSON.stringify({ content: v }) }); await render(); }
  async function submitCreateGroup(e) { e.preventDefault(); await api("/api/groups", { method: "POST", body: JSON.stringify({ name: document.getElementById("gmName").value, description: document.getElementById("gmDesc").value, is_private: document.getElementById("gmPrivate").checked }) }); closeModal(); await render(); }
  function addToCart(pid) { const p = state.shopCache.find((x) => x.id === pid); if (!p) return; const ex = state.cart.find((x) => x.product_id === pid); if (ex) ex.qty++; else state.cart.push({ product_id: p.id, name: p.name, price_vnd: p.price_vnd, icon: p.icon, qty: 1 }); updateHeader(); toast(`Đã thêm ${p.name}`); }
  async function checkout() { try { const res = await api("/api/shop/checkout", { method: "POST", body: JSON.stringify({ items: state.cart.map((i) => ({ product_id: i.product_id, qty: i.qty })), voucher_code: document.getElementById("cartVoucher")?.value || "" }) }); state.cart = []; toggleCart(false); await bootstrap(); toast(`Đặt hàng thành công ${res.order_code}! (+${res.points_earned} điểm)`, "gold", "deal"); await render(); } catch (err) { toast(err.message, "error"); } }
  async function redeemVoucher(vid) { try { const res = await api(`/api/vouchers/${vid}/redeem`, { method: "POST" }); await bootstrap(); toast(`Đã đổi mã: ${res.code}`, "gold", "deal"); await render(); } catch (err) { toast(err.message, "error"); } }
  async function joinTournament(tid) { await api(`/api/tournaments/${tid}/join`, { method: "POST" }); await bootstrap(); toast("Đăng ký giải thành công!", "gold", "event"); await render(); }
  async function submitTournamentCatch(e, tid) { e.preventDefault(); const res = await api(`/api/tournaments/${tid}/submit`, { method: "POST", body: JSON.stringify({ weight_kg: Number(document.getElementById("tcWeight").value) }) }); closeModal(); await bootstrap(); toast(`Đã cập nhật! Điểm: ${res.score}`, "gold", "event"); await render(); }

  /* ==================== INIT ==================== */
  document.addEventListener("DOMContentLoaded", async () => {
    document.querySelectorAll(".nav-item").forEach((btn) => btn.addEventListener("click", () => navigate(btn.dataset.tab)));
    document.getElementById("globalRegion").addEventListener("change", (e) => setRegion(e.target.value));
    let timer;
    document.getElementById("globalSearch").addEventListener("input", (e) => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        state.search = e.target.value;
        if (state.tab !== "home") navigate("home"); else render();
      }, 240);
    });
    await bootstrap();
    await render();
    // Auto-launch friendly onboarding for first-time users!
    if (state.settings && !state.settings.onboarding_done) {
      setTimeout(() => openOnboarding(1), 250);
    }
  });

  return {
    navigate, toggleSidebar, closeModal, toast,
    openOnboarding, setObField, finishOnboarding,
    setRegion, setFeedFilter, setSpotFilter, toggleSpotNeed, resetSpotFilters, selectSpot,
    setBuddyFilter, setLbRegion, toggleShowHidden, selectStream, selectGroup, searchFaq,
    toggleCamera, toggleLike, submitComment,
    openPostModal, submitPost, openVerifyModal, submitVerify,
    openMeetupModal, submitMeetup, updateMeetup,
    openTripModal, submitTrip, deleteTrip,
    openAddSpotModal, submitAddSpot, checkInSpot, openReviewModal, submitReview,
    calcScore, hideQuest, toggleHideAllQuests, claimQuest,
    saveSetting, saveProfile, loadDevInfo,
    sendLiveMessage, joinGroup, sendGroupMessage, openCreateGroupModal, submitCreateGroup,
    toggleCart, addToCart, checkout, redeemVoucher, joinTournament, openSubmitCatchModal, submitTournamentCatch,
  };
})();
