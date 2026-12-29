const App = (() => {
  const state = {
    tab: "feed",
    region: "all",
    search: "",
    feedType: "all",
    spotType: "all",
    selectedSpotId: null,
    selectedStreamId: 1,
    selectedGroupId: 1,
    groupStyle: "all",
    lbRegion: "all",
    shopCategory: "all",
    user: null,
    regions: [],
    spotsCache: [],
    shopCache: [],
    activeVouchers: [],
    cart: [], // [{product_id, name, price_vnd, points_bonus, icon, qty}]
    engine: { backend: "python-fallback", is_native_c: false },
    counts: {},
    cameraStream: null,
    liveAnimId: null,
  };

  const REGION_LABELS = {
    all: "Toàn quốc",
    bac: "Miền Bắc",
    trung: "Miền Trung",
    nam: "Miền Nam",
    tay: "Miền Tây",
  };

  const POST_TYPE_LABELS = {
    catch: { text: "🐟 Chiến tích Lên hàng", cls: "tag-emerald" },
    tip: { text: "💡 Mẹo câu", cls: "tag-violet" },
    video: { text: "🎬 Video ngắn", cls: "tag-gold" },
    story: { text: "📣 Giao lưu / Rủ đi câu", cls: "tag-sky" },
  };

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function vnd(n) {
    return Number(n || 0).toLocaleString("vi-VN") + "đ";
  }

  async function api(url, opts = {}) {
    const res = await fetch(url, {
      headers: { "Content-Type": "application/json" },
      ...opts,
    });
    const data = await res.json();
    if (!res.ok || data.ok === false) {
      throw new Error(data.error || `HTTP ${res.status}`);
    }
    return data;
  }

  function toast(msg, type = "") {
    const stack = document.getElementById("toastStack");
    const el = document.createElement("div");
    el.className = `toast ${type}`;
    el.textContent = msg;
    stack.appendChild(el);
    setTimeout(() => {
      el.style.opacity = "0";
      el.style.transform = "translateX(20px)";
      setTimeout(() => el.remove(), 220);
    }, 3400);
  }

  function showNotes(notes) {
    if (Array.isArray(notes)) {
      notes.forEach((n) => toast("🎉 " + n, "gold"));
    }
  }

  function stopLiveMedia() {
    if (state.liveAnimId) {
      cancelAnimationFrame(state.liveAnimId);
      state.liveAnimId = null;
    }
    if (state.cameraStream) {
      state.cameraStream.getTracks().forEach((t) => t.stop());
      state.cameraStream = null;
    }
  }

  function updateHeader() {
    if (!state.user) return;
    document.getElementById("topPoints").textContent = Number(state.user.loyalty_points).toLocaleString("vi-VN");
    document.getElementById("topUserName").textContent = state.user.name;
    document.getElementById("topUserTier").textContent = `${state.user.tier_name} · ${REGION_LABELS[state.user.region] || ""}`;
    const av = document.getElementById("topAvatar");
    av.textContent = state.user.avatar_initials;
    av.style.background = state.user.avatar_color;

    const pill = document.getElementById("engineStatusText");
    pill.textContent = state.engine.is_native_c
      ? "C Native Engine (DLL) · Đã kết nối"
      : "Python Fallback · Sẵn sàng biên dịch C";

    const qb = document.getElementById("navQuestBadge");
    if (state.counts.claimable_quests > 0) {
      qb.style.display = "inline-block";
      qb.textContent = state.counts.claimable_quests;
    } else {
      qb.style.display = "none";
    }

    const cartCount = state.cart.reduce((a, b) => a + b.qty, 0);
    const cb = document.getElementById("navCartBadge");
    if (cartCount > 0) {
      cb.style.display = "inline-block";
      cb.textContent = cartCount;
    } else {
      cb.style.display = "none";
    }
  }

  async function bootstrap() {
    const data = await api("/api/bootstrap");
    state.user = data.user;
    state.regions = data.regions;
    state.engine = data.engine;
    state.counts = data.counts;
    document.getElementById("navLiveBadge").textContent = data.counts.livestreams || 0;
    updateHeader();
    if (!state.spotsCache.length) {
      const sd = await api("/api/spots");
      state.spotsCache = sd.spots;
    }
  }

  function openModal(html) {
    document.getElementById("modalContent").innerHTML = html;
    document.getElementById("modalBackdrop").classList.add("open");
  }

  function closeModal() {
    document.getElementById("modalBackdrop").classList.remove("open");
  }

  function toggleSidebar() {
    document.getElementById("sidebar").classList.toggle("open");
  }

  async function navigate(tab) {
    stopLiveMedia();
    state.tab = tab;
    document.querySelectorAll(".nav-item").forEach((b) => {
      b.classList.toggle("active", b.dataset.tab === tab);
    });
    document.getElementById("sidebar").classList.remove("open");
    await render();
  }

  async function render() {
    const container = document.getElementById("viewContainer");
    try {
      if (state.tab === "feed") await renderFeed(container);
      else if (state.tab === "live") await renderLiveAndChat(container);
      else if (state.tab === "map") await renderMap(container);
      else if (state.tab === "game") await renderGame(container);
      else if (state.tab === "shop") await renderShop(container);
      else if (state.tab === "events") await renderEvents(container);
      else if (state.tab === "profile") await renderProfile(container);
    } catch (err) {
      container.innerHTML = `<div class="card"><h3>Không thể tải dữ liệu</h3><p class="muted">${esc(err.message)}</p></div>`;
    }
  }

  /* ==================== TAB 1: SOCIAL FEED ==================== */
  async function renderFeed(el) {
    const [feedData, spotsData, questsData] = await Promise.all([
      api(`/api/feed?region=${encodeURIComponent(state.region)}&type=${encodeURIComponent(state.feedType)}&q=${encodeURIComponent(state.search)}`),
      api("/api/spots"),
      api("/api/quests"),
    ]);
    state.spotsCache = spotsData.spots;
    const claimable = questsData.quests.filter((q) => q.progress >= q.target && !q.claimed).length;
    state.counts.claimable_quests = claimable;
    updateHeader();

    const postsHtml = feedData.posts.length
      ? feedData.posts
          .map((p) => {
            const tp = POST_TYPE_LABELS[p.post_type] || POST_TYPE_LABELS.story;
            const hasCatch = p.weight_kg > 0 || p.fish_species;
            const commentsHtml = (p.comments || [])
              .map(
                (c) => `
                <div class="comment-item">
                  <div class="avatar avatar-sm" style="background:${esc(c.avatar_color)};width:26px;height:26px;font-size:.66rem">${esc(c.avatar_initials)}</div>
                  <div><strong>${esc(c.angler_name)}</strong> <span class="muted small">· ${esc(c.created_at)}</span><div>${esc(c.content)}</div></div>
                </div>`
              )
              .join("");

            return `
            <article class="card post-card">
              <div class="post-head">
                <div class="avatar avatar-md" style="background:${esc(p.avatar_color)}">${esc(p.avatar_initials)}</div>
                <div class="post-meta">
                  <div class="post-author">
                    <span>${esc(p.angler_name)}</span>
                    <span class="tag tag-gold">${esc(p.angler_badge)}</span>
                    <span class="tag ${tp.cls}">${tp.text}</span>
                  </div>
                  <div class="post-sub">${esc(p.angler_handle)} · 📍 ${esc(p.city)} · ${esc(p.created_at)}${p.spot_name ? ` · <strong>${esc(p.spot_name)}</strong>` : ""}</div>
                </div>
              </div>
              <div class="post-title">${esc(p.title)}</div>
              <p class="post-body">${esc(p.content)}</p>
              ${
                hasCatch
                  ? `
                <div class="catch-banner theme-${esc(p.accent_theme || "emerald")}">
                  <div class="catch-metric"><small>Loài cá</small><strong>${esc(p.fish_species || "—")}</strong></div>
                  <div class="catch-metric"><small>Trọng lượng</small><strong>${p.weight_kg ? p.weight_kg + " kg" : "—"}</strong></div>
                  <div class="catch-metric"><small>Kỹ thuật</small><strong>${esc(p.technique || "—")}</strong></div>
                  <div class="catch-metric"><small>Điểm C Engine</small><strong>${p.catch_score ? "⚡ " + p.catch_score : "—"}${p.is_released ? " 🌿" : ""}</strong></div>
                </div>`
                  : ""
              }
              <div class="post-actions">
                <button class="btn btn-sm ${p.liked_by_me ? "btn-primary" : "btn-outline"}" onclick="App.toggleLike(${p.id})">
                  ${p.liked_by_me ? "❤️" : "🤍"} ${p.likes_count}
                </button>
                <button class="btn btn-sm btn-ghost" onclick="document.getElementById('cform-${p.id}').focus()">
                  💬 ${(p.comments || []).length} bình luận
                </button>
                ${
                  p.spot_id
                    ? `<button class="btn btn-sm btn-ghost" style="margin-left:auto" onclick="App.jumpToSpot(${p.spot_id})">🗺️ Xem hồ</button>`
                    : ""
                }
              </div>
              ${commentsHtml ? `<div class="comment-list">${commentsHtml}</div>` : ""}
              <form class="comment-form" onsubmit="App.submitComment(event, ${p.id})">
                <input id="cform-${p.id}" placeholder="Viết bình luận giao lưu (+10 điểm)..." />
                <button class="btn btn-sm btn-outline" type="submit">Gửi</button>
              </form>
            </article>`;
          })
          .join("")
      : `<div class="card" style="text-align:center;padding:38px"><h3>Chưa có bài viết khớp bộ lọc</h3><p class="muted">Hãy là người đầu tiên khoe chiến tích tại khu vực này!</p><button class="btn btn-primary" onclick="App.openPostModal()">+ Đăng chiến tích ngay</button></div>`;

    const miniQuests = questsData.quests.slice(0, 3)
      .map(
        (q) => `
        <div class="mb-2">
          <div class="flex-between small"><strong>${q.icon} ${esc(q.title)}</strong><span class="muted">${q.progress}/${q.target}</span></div>
          <div class="progress-track mt-1"><div class="progress-fill ${q.progress >= q.target ? "gold" : ""}" style="width:${Math.min(100, (q.progress / q.target) * 100)}%"></div></div>
        </div>`
      )
      .join("");

    const regCards = state.regions
      .map(
        (r) => `
        <div class="flex-between small mb-1" style="cursor:pointer;padding:6px 8px;border-radius:9px;background:${state.region === r.id ? "rgba(20,184,166,0.16)" : "transparent"}" onclick="App.setRegion('${r.id}')">
          <span>📍 <strong>${esc(r.name)}</strong> (${esc(r.city)})</span>
          <span class="muted">${Number(r.members).toLocaleString("vi-VN")}</span>
        </div>`
      )
      .join("");

    el.innerHTML = `
      <section class="hero">
        <div>
          <h1>Chào mừng trở lại, ${esc(state.user.name)}! 🎣</h1>
          <p>Hệ sinh thái All-in-one cho cần thủ Việt: kết nối cộng đồng 3 miền, định vị hồ câu Google Maps, săn nhiệm vụ đổi voucher O2O và mua sắm đồ câu.</p>
        </div>
        <div class="hero-stats">
          <div class="stat-chip"><div class="num">${state.user.catch_count}</div><div class="lbl">Chiến tích</div></div>
          <div class="stat-chip"><div class="num">${Number(state.user.total_weight_kg).toFixed(1)} kg</div><div class="lbl">Tổng sản lượng</div></div>
          <div class="stat-chip"><div class="num">${state.user.tier_name}</div><div class="lbl">${state.user.xp} XP</div></div>
        </div>
      </section>

      <div class="tabs-row">
        ${["all", "catch", "tip", "video", "story"]
          .map(
            (t) =>
              `<button class="pill-tab ${state.feedType === t ? "active" : ""}" onclick="App.setFeedType('${t}')">${
                t === "all" ? "Tất cả bài đăng" : POST_TYPE_LABELS[t].text
              }</button>`
          )
          .join("")}
        <button class="btn btn-gold btn-sm" style="margin-left:auto" onclick="App.openPostModal()">✨ Khoe cá "Lên hàng"</button>
      </div>

      <div class="grid-feed">
        <div>${postsHtml}</div>
        <aside style="display:flex;flex-direction:column;gap:16px">
          <div class="card">
            <div class="card-title"><span>🎯 Nhiệm vụ đang mở</span><button class="btn btn-ghost btn-sm" onclick="App.navigate('game')">Xem hết</button></div>
            ${miniQuests}
          </div>
          <div class="card">
            <div class="card-title"><span>🗺️ Phân vùng địa lý</span><button class="btn btn-ghost btn-sm" onclick="App.setRegion('all')">Tất cả</button></div>
            ${regCards}
          </div>
          <div class="card">
            <div class="card-title"><span>📡 Đang phát trực tiếp</span><button class="btn btn-ghost btn-sm" onclick="App.navigate('live')">Vào xem</button></div>
            <p class="small muted mb-1">3 cần thủ đang livestream tại Đông Anh, Cần Thơ và Phá Tam Giang.</p>
            <button class="btn btn-outline btn-sm" style="width:100%" onclick="App.navigate('live')">🔴 Tham gia phòng Live</button>
          </div>
        </aside>
      </div>`;
  }

  /* ==================== TAB 2: LIVESTREAM & CHAT GROUPS ==================== */
  async function renderLiveAndChat(el) {
    const [liveData, groupData] = await Promise.all([
      api("/api/livestreams"),
      api(`/api/groups?region=${encodeURIComponent(state.region)}&style=${encodeURIComponent(state.groupStyle)}`),
    ]);
    const streams = liveData.livestreams;
    const activeStream = streams.find((s) => s.id === state.selectedStreamId) || streams[0];
    if (activeStream) state.selectedStreamId = activeStream.id;

    const groups = groupData.groups;
    const activeGroup = groups.find((g) => g.id === state.selectedGroupId) || groups[0];
    let groupMsgs = [];
    if (activeGroup && activeGroup.joined) {
      state.selectedGroupId = activeGroup.id;
      groupMsgs = (await api(`/api/groups/${activeGroup.id}/messages`)).messages;
    }

    el.innerHTML = `
      <div class="flex-between mb-2">
        <div>
          <h1 style="margin:0;font-size:1.4rem">📡 Livestream tại hồ & Nhóm Chat</h1>
          <p class="muted small" style="margin:3px 0 0">Theo dõi các pha dòng cá trực tiếp hoặc tạo nhóm chat Công khai / Kín theo sở thích & khu vực.</p>
        </div>
        <button class="btn btn-primary btn-sm" onclick="App.openCreateGroupModal()">+ Tạo nhóm chat mới</button>
      </div>

      <div class="grid-map mb-2">
        <div class="card">
          <div class="card-title">
            <span>🔴 ${esc(activeStream?.title || "Livestream")}</span>
            <button class="btn btn-outline btn-sm" onclick="App.toggleCamera()">${state.cameraStream ? "⏹ Tắt camera" : "📷 Bật camera phát thử"}</button>
          </div>
          <div class="live-stage" id="liveStage">
            <video id="liveWebcam" autoplay muted playsinline style="display:${state.cameraStream ? "block" : "none"}"></video>
            <canvas id="liveCanvas" width="800" height="450" style="display:${state.cameraStream ? "none" : "block"}"></canvas>
            <div class="live-overlay-top">
              <span class="tag tag-live">● LIVE · ${activeStream?.viewers || 0} người xem</span>
              <span class="tag">${esc(activeStream?.style || "")} · ${esc(activeStream?.spot_name || "")}</span>
            </div>
            <div class="live-overlay-bottom">
              <div>
                <strong>${esc(activeStream?.host_name || "")}</strong>
                <div class="small muted">${esc(activeStream?.spot_name || "")}</div>
              </div>
              <span class="tag tag-gold">Chế độ mô phỏng sóng nước & phao</span>
            </div>
          </div>
          <div class="tabs-row mt-2" style="margin-bottom:0">
            ${streams
              .map(
                (s) =>
                  `<button class="pill-tab ${s.id === activeStream?.id ? "active" : ""}" onclick="App.selectStream(${s.id})">🔴 ${esc(s.host_name)} (${s.viewers})</button>`
              )
              .join("")}
          </div>
        </div>

        <div class="card">
          <div class="card-title"><span>💬 Bình luận trực tiếp</span><span class="tag tag-emerald">Realtime</span></div>
          <div class="chat-box" id="liveChatBox">
            ${(activeStream?.messages || [])
              .map(
                (m) => `
                <div class="chat-msg">
                  <div class="chat-bubble"><strong>${esc(m.sender_name)}:</strong> ${esc(m.content)}<div class="muted" style="font-size:.66rem">${esc(m.created_at)}</div></div>
                </div>`
              )
              .join("")}
          </div>
          <form class="comment-form" onsubmit="App.sendLiveMessage(event, ${activeStream?.id})">
            <input id="liveChatInput" placeholder="Cổ vũ cần thủ hoặc hỏi bài mồi..." />
            <button class="btn btn-primary btn-sm" type="submit">Gửi</button>
          </form>
        </div>
      </div>

      <div class="tabs-row">
        ${["all", "Câu Đài", "Câu Lure", "Câu Lục"]
          .map(
            (st) =>
              `<button class="pill-tab ${state.groupStyle === st ? "active" : ""}" onclick="App.setGroupStyle('${st}')">${
                st === "all" ? "Tất cả kỹ thuật" : st
              }</button>`
          )
          .join("")}
      </div>

      <div class="grid-map">
        <div class="card">
          <div class="card-title"><span>👥 Danh sách nhóm (${groups.length})</span></div>
          ${groups
            .map(
              (g) => `
              <div class="spot-card ${activeGroup?.id === g.id ? "active" : ""}" onclick="App.selectGroup(${g.id})">
                <div class="flex-between">
                  <strong>${g.is_private ? "🔒" : "🌐"} ${esc(g.name)}</strong>
                  <span class="tag ${g.joined ? "tag-emerald" : "tag-sky"}">${g.joined ? "Đã tham gia" : g.is_private ? "Nhóm kín" : "Công khai"}</span>
                </div>
                <p class="small muted" style="margin:6px 0">${esc(g.description)}</p>
                <div class="flex-between small">
                  <span class="muted">${esc(g.style)} · ${REGION_LABELS[g.region] || ""} · ${Number(g.member_count).toLocaleString("vi-VN")} thành viên</span>
                  ${!g.joined ? `<button class="btn btn-sm btn-primary" onclick="event.stopPropagation();App.joinGroup(${g.id}, ${g.is_private}, '${esc(g.invite_hint || "")}')">Tham gia</button>` : ""}
                </div>
              </div>`
            )
            .join("")}
        </div>

        <div class="card">
          <div class="card-title"><span>${activeGroup ? (activeGroup.is_private ? "🔒 " : "🌐 ") + esc(activeGroup.name) : "Chọn nhóm chat"}</span></div>
          ${
            activeGroup?.joined
              ? `
              <div class="chat-box" id="groupChatBox" style="height:360px">
                ${groupMsgs
                  .map(
                    (m) => `
                    <div class="chat-msg ${m.is_mine ? "mine" : ""}">
                      <div class="avatar avatar-sm" style="background:${esc(m.avatar_color)};width:28px;height:28px;font-size:.68rem">${esc(m.avatar_initials)}</div>
                      <div class="chat-bubble"><strong>${esc(m.sender_name)}</strong><div class="mt-1">${esc(m.content)}</div><div class="muted" style="font-size:.65rem;margin-top:2px">${esc(m.created_at)}</div></div>
                    </div>`
                  )
                  .join("")}
              </div>
              <form class="comment-form" onsubmit="App.sendGroupMessage(event, ${activeGroup.id})">
                <input id="groupChatInput" placeholder="Nhắn tin rủ anh em đi câu..." />
                <button class="btn btn-primary btn-sm" type="submit">Gửi</button>
              </form>`
              : `<div style="padding:40px 20px;text-align:center" class="muted">Hãy nhấn <strong>Tham gia</strong> nhóm để xem và gửi tin nhắn!</div>`
          }
        </div>
      </div>`;

    if (state.cameraStream) {
      const v = document.getElementById("liveWebcam");
      if (v) v.srcObject = state.cameraStream;
    } else {
      startWaterAnimation();
    }
    const gbox = document.getElementById("groupChatBox");
    if (gbox) gbox.scrollTop = gbox.scrollHeight;
    const lbox = document.getElementById("liveChatBox");
    if (lbox) lbox.scrollTop = lbox.scrollHeight;
  }

  function startWaterAnimation() {
    const canvas = document.getElementById("liveCanvas");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    let t = 0;
    function frame() {
      if (!document.getElementById("liveCanvas")) return;
      const w = canvas.width, h = canvas.height;
      const sky = ctx.createLinearGradient(0, 0, 0, h * 0.52);
      sky.addColorStop(0, "#0b2232");
      sky.addColorStop(0.65, "#114b59");
      sky.addColorStop(1, "#e68a2e");
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h * 0.52);

      // Sun reflection
      ctx.fillStyle = "rgba(253, 224, 71, 0.35)";
      ctx.beginPath();
      ctx.arc(w * 0.72, h * 0.44, 48, 0, Math.PI * 2);
      ctx.fill();

      // Distant hills
      ctx.fillStyle = "#082028";
      ctx.beginPath();
      ctx.moveTo(0, h * 0.52);
      ctx.quadraticCurveTo(w * 0.2, h * 0.34, w * 0.42, h * 0.49);
      ctx.quadraticCurveTo(w * 0.65, h * 0.39, w, h * 0.5);
      ctx.lineTo(w, h * 0.52);
      ctx.fill();

      // Water
      const water = ctx.createLinearGradient(0, h * 0.52, 0, h);
      water.addColorStop(0, "#0e4754");
      water.addColorStop(1, "#041821");
      ctx.fillStyle = water;
      ctx.fillRect(0, h * 0.52, w, h * 0.48);

      // Ripples
      for (let i = 0; i < 8; i++) {
        ctx.strokeStyle = `rgba(94, 234, 212, ${0.12 + i * 0.025})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        const yBase = h * 0.56 + i * 24;
        for (let x = 0; x <= w; x += 20) {
          const y = yBase + Math.sin(x * 0.015 + t * 0.04 + i) * 5;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }

      // Fishing bobber
      const bobY = h * 0.68 + Math.sin(t * 0.09) * 5 + (Math.sin(t * 0.025) > 0.92 ? 9 : 0);
      const bobX = w * 0.44;
      ctx.strokeStyle = "rgba(255,255,255,0.22)";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(bobX, h * 0.70, 22 + ((t * 0.6) % 45), 6 + ((t * 0.16) % 12), 0, 0, Math.PI * 2);
      ctx.stroke();

      // Fishing rod line
      ctx.strokeStyle = "rgba(255,255,255,0.5)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(w * 0.12, h * 0.85);
      ctx.quadraticCurveTo(w * 0.25, h * 0.42, bobX, bobY - 18);
      ctx.stroke();

      ctx.fillStyle = "#ef4444";
      ctx.fillRect(bobX - 3, bobY - 18, 6, 16);
      ctx.fillStyle = "#fde047";
      ctx.fillRect(bobX - 3, bobY - 4, 6, 10);

      // Rod
      ctx.strokeStyle = "#d4d4d8";
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(0, h * 0.98);
      ctx.quadraticCurveTo(w * 0.09, h * 0.78, w * 0.19, h * 0.56);
      ctx.stroke();

      t++;
      state.liveAnimId = requestAnimationFrame(frame);
    }
    state.liveAnimId = requestAnimationFrame(frame);
  }

  /* ==================== TAB 3: MAP & FISHING SPOTS ==================== */
  function projectVN(lat, lng) {
    // Map lat 8.4..23.5, lng 102.0..110.2 onto SVG 420x520
    const x = ((lng - 101.8) / (110.4 - 101.8)) * 340 + 40;
    const y = ((23.6 - lat) / (23.6 - 8.3)) * 460 + 28;
    return [x, y];
  }

  async function renderMap(el) {
    const data = await api(`/api/spots?region=${encodeURIComponent(state.region)}&type=${encodeURIComponent(state.spotType)}`);
    const spots = data.spots;
    state.spotsCache = spots;
    const selected = spots.find((s) => s.id === state.selectedSpotId) || spots[0];
    if (selected) state.selectedSpotId = selected.id;

    const pinsHtml = spots
      .map((s) => {
        const [cx, cy] = projectVN(s.lat, s.lng);
        const color = s.sponsored ? "#fbbf24" : s.spot_type === "natural" ? "#38bdf8" : "#10b981";
        const isSel = selected && selected.id === s.id;
        return `
        <g class="map-pin" onclick="App.selectSpot(${s.id})" transform="translate(${cx.toFixed(1)}, ${cy.toFixed(1)})">
          ${isSel ? `<circle r="18" fill="${color}" opacity="0.28"/>` : ""}
          <circle r="${isSel ? 10 : 7.5}" fill="${color}" stroke="#06131a" stroke-width="2.2"/>
          <text x="12" y="4" fill="#eef7f6" font-size="10.5" font-weight="700" style="text-shadow:0 1px 4px #000">${esc(s.city)}</text>
        </g>`;
      })
      .join("");

    const listHtml = spots
      .map(
        (s) => `
        <div class="spot-card ${selected?.id === s.id ? "active" : ""}" onclick="App.selectSpot(${s.id})">
          <div class="flex-between">
            <strong>${esc(s.name)}</strong>
            <span class="tag tag-gold">★ ${s.trust_score}</span>
          </div>
          <div class="small muted mt-1">
            ${s.sponsored ? `<span class="tag tag-gold">Tài trợ · Top</span> ` : ""}
            <span class="tag ${s.spot_type === "natural" ? "tag-sky" : "tag-emerald"}">${s.spot_type === "natural" ? "Tự nhiên" : "Hồ dịch vụ"}</span>
            · ${esc(s.city)} · ${s.distance_km} km
          </div>
          <div class="small muted mt-1">💰 ${esc(s.ticket_price)} · 🐟 ${esc(s.fish_types)}</div>
        </div>`
      )
      .join("");

    el.innerHTML = `
      <div class="flex-between mb-2">
        <div>
          <h1 style="margin:0;font-size:1.4rem">🗺️ Bản đồ Hồ Câu & Điểm Tự Nhiên</h1>
          <p class="muted small" style="margin:3px 0 0">Điểm uy tín & khoảng cách Haversine tính bởi C Engine. Mở chỉ đường trực tiếp qua Google Maps.</p>
        </div>
        <button class="btn btn-primary btn-sm" onclick="App.openAddSpotModal()">+ Thêm điểm câu mới</button>
      </div>

      <div class="tabs-row">
        <button class="pill-tab ${state.spotType === "all" ? "active" : ""}" onclick="App.setSpotType('all')">Tất cả điểm câu (${spots.length})</button>
        <button class="pill-tab ${state.spotType === "service" ? "active" : ""}" onclick="App.setSpotType('service')">Hồ dịch vụ</button>
        <button class="pill-tab ${state.spotType === "natural" ? "active" : ""}" onclick="App.setSpotType('natural')">Điểm câu tự nhiên</button>
      </div>

      <div class="grid-map">
        <div class="card vn-map-card">
          <div class="vn-map-wrap">
            <svg viewBox="0 0 420 520" xmlns="http://www.w3.org/2000/svg">
              <defs>
                <linearGradient id="vnGrad" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stop-color="#134e4a" stop-opacity="0.72"/>
                  <stop offset="100%" stop-color="#0f3d56" stop-opacity="0.82"/>
                </linearGradient>
              </defs>
              <!-- Grid -->
              ${[100,200,300,400].map(y => `<line x1="0" y1="${y}" x2="420" y2="${y}" stroke="rgba(94,234,212,0.06)"/>`).join("")}
              ${[100,200,300].map(x => `<line x1="${x}" y1="0" x2="${x}" y2="520" stroke="rgba(94,234,212,0.06)"/>`).join("")}
              <!-- Stylized Vietnam Silhouette -->
              <path d="M126 42 L176 34 L228 62 L248 92 L222 126 L192 152 L212 198 L254 236 L296 276 L310 326 L282 372 L246 398 L216 422 L192 468 L158 482 L148 446 L176 410 L212 374 L240 342 L252 292 L216 248 L174 214 L156 168 L142 128 L108 92 Z"
                    fill="url(#vnGrad)" stroke="rgba(94,234,212,0.45)" stroke-width="2"/>
              <text x="275" y="130" fill="rgba(147,176,184,0.35)" font-size="11" font-weight="700">BIỂN ĐÔNG</text>
              ${pinsHtml}
            </svg>
            <div class="map-legend">
              <span>🟡 Tài trợ / Đẩy top</span>
              <span>🟢 Hồ dịch vụ</span>
              <span>🔵 Tự nhiên</span>
            </div>
          </div>
        </div>

        <div>
          <div class="spot-list-scroll">${listHtml}</div>
        </div>
      </div>

      ${
        selected
          ? `
        <div class="card mt-2">
          <div class="flex-between">
            <div>
              <h2 style="margin:0">${esc(selected.name)} ${selected.sponsored ? `<span class="tag tag-gold">Đối tác B2B</span>` : ""}</h2>
              <div class="small muted mt-1">📍 ${esc(selected.address)} · 🕒 ${esc(selected.open_hours)} · 📞 ${esc(selected.phone)}</div>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap">
              <a class="btn btn-outline btn-sm" href="${esc(selected.maps_dir_url)}" target="_blank" rel="noopener">🧭 Chỉ đường Google Maps</a>
              <button class="btn btn-primary btn-sm" onclick="App.checkInSpot(${selected.id})">📍 Check-in (+35 điểm)</button>
              <button class="btn btn-gold btn-sm" onclick="App.openReviewModal(${selected.id})">⭐ Đánh giá hồ</button>
            </div>
          </div>
          <p class="small muted mt-2">${esc(selected.description)}</p>
          <div class="catch-banner theme-emerald mt-2" style="grid-template-columns:repeat(5,1fr)">
            <div class="catch-metric"><small>Độ uy tín (C)</small><strong>★ ${selected.trust_score} / 5</strong></div>
            <div class="catch-metric"><small>Lượng cá</small><strong>${selected.fish_density}/5</strong></div>
            <div class="catch-metric"><small>Giá vé</small><strong>${selected.ticket_value}/5</strong></div>
            <div class="catch-metric"><small>Phục vụ</small><strong>${selected.service_score}/5</strong></div>
            <div class="catch-metric"><small>Không gian</small><strong>${selected.space_score}/5</strong></div>
          </div>
          <div class="card-title mt-2"><span>Đánh giá từ cần thủ (${selected.review_count})</span><span class="small muted">${selected.checkins_count} lượt check-in</span></div>
          ${(selected.reviews || []).length
            ? selected.reviews
                .map(
                  (r) => `
                  <div class="comment-item mb-1">
                    <div style="flex:1">
                      <div class="flex-between"><strong>${esc(r.angler_name)}</strong><span class="small muted">Cá: ${r.fish_density} · Giá: ${r.ticket_value} · PV: ${r.service_score} · KG: ${r.space_score}</span></div>
                      <div class="mt-1">${esc(r.comment)}</div>
                    </div>
                  </div>`
                )
                .join("")
            : `<p class="small muted">Chưa có đánh giá nào. Hãy là người đầu tiên chia sẻ!</p>`}
        </div>`
          : ""
      }`;
  }

  /* ==================== TAB 4: GAMIFICATION ==================== */
  async function renderGame(el) {
    const [qData, aData, lData] = await Promise.all([
      api("/api/quests"),
      api("/api/achievements"),
      api(`/api/leaderboard?region=${encodeURIComponent(state.lbRegion)}`),
    ]);
    state.counts.claimable_quests = qData.quests.filter((q) => q.progress >= q.target && !q.claimed).length;
    updateHeader();

    el.innerHTML = `
      <div class="hero">
        <div>
          <h1>🏆 Trung tâm Nhiệm vụ, Thành tựu & Bảng Xếp Hạng</h1>
          <p>Biến mỗi chuyến đi câu thành trải nghiệm game hóa: hoàn thành thử thách để kiếm XP, mở khóa huy hiệu và leo top toàn quốc (xếp hạng bởi C Engine <code>lh_rank_indices</code>).</p>
        </div>
        <div class="stat-chip" style="min-width:210px">
          <div class="flex-between small"><strong>${esc(state.user.tier_name)}</strong><span>${state.user.tier_progress}%</span></div>
          <div class="progress-track mt-1"><div class="progress-fill gold" style="width:${state.user.tier_progress}%"></div></div>
          <div class="lbl mt-1">${state.user.xp} XP tổng tích lũy</div>
        </div>
      </div>

      <div class="card mb-2">
        <div class="card-title"><span>🎯 Nhiệm vụ hằng ngày & hằng tuần</span></div>
        <div class="grid-2">
          ${qData.quests
            .map((q) => {
              const done = q.progress >= q.target;
              const pct = Math.min(100, Math.round((q.progress / q.target) * 100));
              return `
              <div class="spot-card" style="cursor:default">
                <div class="flex-between">
                  <strong>${q.icon} ${esc(q.title)}</strong>
                  <span class="tag ${q.cadence === "Hằng ngày" ? "tag-sky" : "tag-violet"}">${esc(q.cadence)}</span>
                </div>
                <p class="small muted" style="margin:6px 0">${esc(q.description)}</p>
                <div class="flex-between small mb-1"><span>Tiến độ: ${q.progress}/${q.target}</span><span style="color:#fcd34d">+${q.reward_points} điểm · +${q.reward_xp} XP</span></div>
                <div class="progress-track mb-2"><div class="progress-fill ${done ? "gold" : ""}" style="width:${pct}%"></div></div>
                ${
                  q.claimed
                    ? `<button class="btn btn-sm btn-outline" disabled>✅ Đã nhận thưởng</button>`
                    : done
                    ? `<button class="btn btn-sm btn-gold" onclick="App.claimQuest(${q.id})">🎁 Nhận thưởng ngay</button>`
                    : `<span class="small muted">Đang thực hiện (${pct}%)</span>`
                }
              </div>`;
            })
            .join("")}
        </div>
      </div>

      <div class="card mb-2">
        <div class="card-title"><span>🎖️ Bộ sưu tập Thành tựu & Huy hiệu</span><span class="small muted">Chọn huy hiệu đã mở để đeo lên trang cá nhân</span></div>
        <div class="grid-3">
          ${aData.achievements
            .map(
              (b) => `
              <div class="badge-card ${b.unlocked ? "" : "locked"}">
                <div class="badge-icon" style="border:1px solid ${esc(b.color)}">${b.icon}</div>
                <div style="flex:1;min-width:0">
                  <div class="flex-between"><strong style="font-size:.9rem">${esc(b.title)}</strong><span class="tag">${esc(b.rarity_label)}</span></div>
                  <div class="small muted">${esc(b.description)}</div>
                  ${
                    b.unlocked
                      ? `<button class="btn btn-sm ${aData.equipped_badge === b.title ? "btn-primary" : "btn-outline"} mt-1" onclick="App.equipBadge('${esc(b.title)}')">${aData.equipped_badge === b.title ? "Đang đeo" : "Đeo danh hiệu"}</button>`
                      : `<span class="small muted">🔒 Chưa mở khóa</span>`
                  }
                </div>
              </div>`
            )
            .join("")}
        </div>
      </div>

      <div class="card">
        <div class="flex-between mb-2">
          <h3 style="margin:0">📊 Bảng xếp hạng Cần Thủ</h3>
          <div class="tabs-row" style="margin:0">
            ${["all", "bac", "trung", "nam", "tay"]
              .map(
                (r) =>
                  `<button class="pill-tab ${state.lbRegion === r ? "active" : ""}" onclick="App.setLbRegion('${r}')">${REGION_LABELS[r]}</button>`
              )
              .join("")}
          </div>
        </div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr><th>Hạng</th><th>Cần thủ</th><th>Khu vực</th><th>Cấp bậc</th><th>Tổng kg</th><th>Cá lớn nhất</th><th>Điểm XH (C)</th></tr>
            </thead>
            <tbody>
              ${lData.leaderboard
                .map(
                  (a) => `
                  <tr class="${a.is_current ? "me-row" : ""}">
                    <td><span class="rank-num rank-${a.rank}">${a.rank}</span></td>
                    <td><strong>${esc(a.name)}</strong> ${a.is_current ? `<span class="tag tag-emerald">Bạn</span>` : ""}<div class="small muted">${esc(a.equipped_badge)}</div></td>
                    <td>${REGION_LABELS[a.region] || ""} · ${esc(a.city)}</td>
                    <td><span class="tag" style="color:${esc(a.tier_color)}">${esc(a.tier_name)}</span></td>
                    <td>${Number(a.total_weight_kg).toFixed(1)} kg</td>
                    <td>${Number(a.biggest_fish_kg).toFixed(1)} kg</td>
                    <td><strong>${Number(a.ranking_score).toLocaleString("vi-VN")}</strong></td>
                  </tr>`
                )
                .join("")}
            </tbody>
          </table>
        </div>
      </div>`;
  }

  /* ==================== TAB 5: SHOP ==================== */
  async function renderShop(el) {
    const data = await api(`/api/shop?category=${encodeURIComponent(state.shopCategory)}`);
    state.shopCache = data.products;
    state.activeVouchers = data.active_vouchers;
    const cartCount = state.cart.reduce((a, b) => a + b.qty, 0);

    el.innerHTML = `
      <div class="flex-between mb-2">
        <div>
          <h1 style="margin:0;font-size:1.4rem">🛒 Cửa hàng đồ câu & Vật phẩm Game</h1>
          <p class="muted small" style="margin:3px 0 0">Áp dụng trực tiếp mã Voucher đổi từ điểm thưởng. Giá sau giảm tính bởi C Engine <code>lh_apply_voucher</code>.</p>
        </div>
        <button class="btn btn-gold btn-sm" onclick="App.toggleCart(true)">🛒 Giỏ hàng (${cartCount})</button>
      </div>

      <div class="tabs-row">
        ${["all", "Cần câu", "Máy câu", "Mồi câu", "Phụ kiện", "Vật phẩm game"]
          .map(
            (c) =>
              `<button class="pill-tab ${state.shopCategory === c ? "active" : ""}" onclick="App.setShopCategory('${c}')">${
                c === "all" ? "Tất cả sản phẩm" : c
              }</button>`
          )
          .join("")}
      </div>

      <div class="grid-3">
        ${data.products
          .map(
            (p) => `
            <div class="card" style="display:flex;flex-direction:column">
              <div class="product-thumb">
                ${p.tag ? `<span class="tag tag-gold">${esc(p.tag)}</span>` : ""}
                <span>${p.icon}</span>
              </div>
              <div class="small muted">${esc(p.brand)} · ★ ${p.rating} · ${esc(p.category)}</div>
              <strong style="margin:5px 0;font-size:.96rem">${esc(p.name)}</strong>
              <p class="small muted" style="flex:1;margin:0 0 10px">${esc(p.description)}</p>
              <div class="flex-between">
                <div>
                  <div class="price">${vnd(p.price_vnd)}</div>
                  <div class="small" style="color:#6ee7b7">+${p.points_bonus} điểm thưởng</div>
                </div>
                <button class="btn btn-primary btn-sm" onclick="App.addToCart(${p.id})">+ Thêm</button>
              </div>
            </div>`
          )
          .join("")}
      </div>

      ${
        data.orders.length
          ? `
        <div class="card mt-2">
          <div class="card-title"><span>📦 Đơn hàng gần đây</span></div>
          <div class="table-wrap">
            <table>
              <thead><tr><th>Mã đơn</th><th>Sản phẩm</th><th>Giảm giá</th><th>Thanh toán</th><th>Thưởng</th><th>Thời gian</th></tr></thead>
              <tbody>
                ${data.orders
                  .map(
                    (o) => `
                    <tr>
                      <td><strong>${esc(o.order_code)}</strong></td>
                      <td>${esc(o.items_summary)}</td>
                      <td style="color:#6ee7b7">${o.discount_amount ? "-" + vnd(o.discount_amount) : "—"} ${o.voucher_code ? `<span class="tag tag-gold">${esc(o.voucher_code)}</span>` : ""}</td>
                      <td><strong>${vnd(o.final_total)}</strong></td>
                      <td>+${o.points_earned} điểm</td>
                      <td class="muted small">${esc(o.created_at)}</td>
                    </tr>`
                  )
                  .join("")}
              </tbody>
            </table>
          </div>
        </div>`
          : ""
      }`;
  }

  /* ==================== TAB 6: TOURNAMENTS & VOUCHERS ==================== */
  async function renderEvents(el) {
    const [tData, vData] = await Promise.all([api("/api/tournaments"), api("/api/vouchers")]);
    state.user.loyalty_points = vData.points;
    updateHeader();

    el.innerHTML = `
      <div class="hero">
        <div>
          <h1>🎟️ Trung tâm Giải đấu & Đổi Voucher O2O</h1>
          <p>Đăng ký thi đấu online/offline cập nhật bảng điểm realtime (tính bởi C Engine), và dùng điểm Loyalty để đổi mã giảm giá vé hồ câu / shop đồ câu đối tác.</p>
        </div>
        <div class="stat-chip"><div class="num" style="color:#fde68a">🪙 ${Number(vData.points).toLocaleString("vi-VN")}</div><div class="lbl">Điểm khả dụng</div></div>
      </div>

      <h2 style="font-size:1.2rem;margin:8px 0 12px">🏆 Giải đấu đang mở & trực tuyến</h2>
      <div class="grid-2 mb-2">
        ${tData.tournaments
          .map(
            (t) => `
            <div class="card">
              <div class="flex-between">
                <span class="tag ${t.mode === "online" ? "tag-sky" : "tag-emerald"}">${t.mode === "online" ? "🌐 Online" : "📍 Offline"}</span>
                <span class="tag tag-gold">${esc(t.status === "live" ? "Đang diễn ra" : t.status === "open" ? "Đang mở ĐK" : "Sắp mở")}</span>
              </div>
              <h3 style="margin:10px 0 5px">${esc(t.title)}</h3>
              <p class="small muted" style="margin:0 0 10px">${esc(t.description)}</p>
              <div class="small muted mb-2">
                <div>📍 ${esc(t.spot_name)} · 📅 ${esc(t.event_date)}</div>
                <div>🎁 Giải thưởng: <strong style="color:#fde68a">${esc(t.prize_pool)}</strong> · Lệ phí: ${esc(t.entry_fee)}</div>
                <div>🤝 Tài trợ: ${esc(t.sponsor)} · 👥 ${t.participants_count} cần thủ</div>
              </div>
              <div style="display:flex;gap:8px;flex-wrap:wrap" class="mb-2">
                ${
                  t.joined
                    ? `<button class="btn btn-sm btn-gold" onclick="App.openSubmitCatchModal(${t.id}, '${esc(t.title)}')">🐟 Ghi nhận cá thi đấu</button>`
                    : `<button class="btn btn-sm btn-primary" onclick="App.joinTournament(${t.id})">✅ Đăng ký ngay (+40 điểm)</button>`
                }
              </div>
              <div class="table-wrap">
                <table>
                  <thead><tr><th>#</th><th>Cần thủ</th><th>Tổng kg</th><th>Con</th><th>Lớn nhất</th><th>Điểm (C)</th></tr></thead>
                  <tbody>
                    ${(t.entries || [])
                      .map(
                        (e) => `
                        <tr class="${e.is_me ? "me-row" : ""}">
                          <td>${e.rank}</td>
                          <td>${esc(e.angler_name)} ${e.is_me ? `<span class="tag tag-emerald">Bạn</span>` : ""}</td>
                          <td>${e.total_weight_kg}</td>
                          <td>${e.fish_count}</td>
                          <td>${e.biggest_fish_kg}</td>
                          <td><strong>${e.score}</strong></td>
                        </tr>`
                      )
                      .join("")}
                  </tbody>
                </table>
              </div>
            </div>`
          )
          .join("")}
      </div>

      <h2 style="font-size:1.2rem;margin:20px 0 12px">🎟️ Đổi Voucher O2O (Dùng tại hồ & Shop)</h2>
      <div class="grid-3 mb-2">
        ${vData.catalog
          .map(
            (v) => `
            <div class="voucher-card">
              <div class="flex-between">
                <span class="tag tag-gold">${esc(v.badge_text)}</span>
                <span class="tag">${esc(v.category)}</span>
              </div>
              <strong>${esc(v.title)}</strong>
              <div class="small muted">${esc(v.partner_name)} · Còn ${v.stock} lượt</div>
              <div class="small muted">${esc(v.description)}</div>
              <div class="flex-between mt-1">
                <strong style="color:#fde68a">🪙 ${v.points_cost} điểm</strong>
                <button class="btn btn-sm btn-gold" ${vData.points < v.points_cost || v.stock <= 0 ? "disabled" : ""} onclick="App.redeemVoucher(${v.id})">Đổi ngay</button>
              </div>
            </div>`
          )
          .join("")}
      </div>

      <div class="card">
        <div class="card-title"><span>👛 Voucher của tôi (${vData.mine.length})</span></div>
        <div class="grid-2">
          ${vData.mine
            .map(
              (mv) => `
              <div class="voucher-card" style="opacity:${mv.status === "used" ? 0.55 : 1}">
                <div class="flex-between"><strong>${esc(mv.title)}</strong><span class="tag ${mv.status === "active" ? "tag-emerald" : ""}">${mv.status === "active" ? "Còn hiệu lực" : "Đã sử dụng"}</span></div>
                <div class="small muted">${esc(mv.partner_name)} · HSD: ${esc(mv.expires_at)}</div>
                <div class="code-box"><span>${esc(mv.code)}</span><button class="btn btn-sm btn-ghost" onclick="navigator.clipboard?.writeText('${esc(mv.code)}');App.toast('Đã copy mã ${esc(mv.code)}')">Copy</button></div>
                ${mv.status === "active" ? `<button class="btn btn-sm btn-outline" onclick="App.useVoucher(${mv.id})">Đánh dấu đã dùng tại quầy</button>` : ""}
              </div>`
            )
            .join("")}
        </div>
      </div>`;
  }

  /* ==================== TAB 7: PROFILE, MONETIZATION & C ENGINE ==================== */
  async function renderProfile(el) {
    const [pData, engData] = await Promise.all([api("/api/profile"), api("/api/engine/info")]);
    state.user = pData.user;
    updateHeader();

    el.innerHTML = `
      <div class="grid-map mb-2">
        <div class="card">
          <div style="display:flex;align-items:center;gap:16px;margin-bottom:16px">
            <div class="avatar avatar-lg" style="background:${esc(pData.user.avatar_color)}">${esc(pData.user.avatar_initials)}</div>
            <div>
              <h2 style="margin:0">${esc(pData.user.name)}</h2>
              <div class="small muted">${esc(pData.user.handle)} · ${esc(pData.user.city)} · ${esc(pData.user.style)}</div>
              <div class="mt-1"><span class="tag tag-gold">${esc(pData.user.equipped_badge)}</span> <span class="tag tag-emerald">${esc(pData.user.tier_name)}</span></div>
            </div>
          </div>
          <form onsubmit="App.saveProfile(event)">
            <div class="form-grid">
              <div class="field"><label>Tên hiển thị</label><input id="profName" value="${esc(pData.user.name)}" required /></div>
              <div class="field"><label>Khu vực sinh hoạt</label>
                <select id="profRegion">
                  ${state.regions.map((r) => `<option value="${r.id}" ${pData.user.region === r.id ? "selected" : ""}>${esc(r.name)} (${esc(r.city)})</option>`).join("")}
                </select>
              </div>
              <div class="field"><label>Sở trường câu cá</label>
                <select id="profStyle">
                  ${["Câu Lure", "Câu Đài", "Câu Lục", "Câu Sông"].map((s) => `<option ${pData.user.style === s ? "selected" : ""}>${s}</option>`).join("")}
                </select>
              </div>
              <div class="field"><label>Danh hiệu đang đeo</label>
                <select id="profBadge">
                  ${pData.badges.filter((b) => b.unlocked).map((b) => `<option ${pData.user.equipped_badge === b.title ? "selected" : ""}>${esc(b.title)}</option>`).join("")}
                </select>
              </div>
            </div>
            <button class="btn btn-primary btn-sm" type="submit">💾 Lưu thay đổi</button>
          </form>
        </div>

        <div class="card">
          <div class="card-title"><span>🪙 Sổ cái điểm thưởng Loyalty</span><strong style="color:#fde68a">${pData.user.loyalty_points} điểm</strong></div>
          <div style="max-height:260px;overflow-y:auto">
            ${pData.ledger
              .map(
                (l) => `
                <div class="flex-between small" style="padding:8px 0;border-bottom:1px solid rgba(255,255,255,0.06)">
                  <div><strong>${esc(l.reason)}</strong><div class="muted" style="font-size:.7rem">${esc(l.category)} · ${esc(l.created_at)}</div></div>
                  <strong style="color:${l.delta >= 0 ? "#6ee7b7" : "#fca5a5"}">${l.delta >= 0 ? "+" : ""}${l.delta}</strong>
                </div>`
              )
              .join("")}
          </div>
        </div>
      </div>

      <div class="card mb-2">
        <div class="card-title"><span>💼 Mô hình doanh thu B2B & Lộ trình 3 giai đoạn</span></div>
        <div class="grid-3">
          <div class="spot-card" style="cursor:default"><strong>1. Hợp tác B2B Chủ hồ</strong><p class="small muted mt-1">Thu phí đẩy top hồ câu (nhãn Tài trợ trên bản đồ), tổ chức giải đấu đồng thương hiệu & hoa hồng voucher O2O.</p></div>
          <div class="spot-card" style="cursor:default"><strong>2. Thương mại điện tử</strong><p class="small muted mt-1">Bán trực tiếp dụng cụ, mồi câu, phụ kiện và vật phẩm ảo in-app (khung avatar, thẻ x2 điểm).</p></div>
          <div class="spot-card" style="cursor:default"><strong>3. Quảng cáo ngách</strong><p class="small muted mt-1">Thương hiệu đồ câu & outdoor tài trợ giải đấu, nhiệm vụ tuần và banner đúng tệp cần thủ.</p></div>
        </div>
      </div>

      <div class="card">
        <div class="flex-between mb-2">
          <div>
            <h3 style="margin:0">⚙️ Kiến trúc Đa ngôn ngữ: HTML/JS + Python + C Engine</h3>
            <p class="small muted" style="margin:3px 0 0">${esc(engData.note)}</p>
          </div>
          <span class="tag ${engData.is_native_c ? "tag-emerald" : "tag-gold"}">${engData.is_native_c ? "C Native DLL Active" : "Python Fallback Active"}</span>
        </div>

        <form class="form-grid" onsubmit="App.testEngine(event)">
          <div class="field"><label>Cân nặng cá (kg)</label><input id="engWeight" type="number" step="0.1" value="8.5" /></div>
          <div class="field"><label>Độ hiếm loài cá</label>
            <select id="engRarity">
              <option value="1">1 - Phổ biến (Rô phi, Chép nhỏ)</option>
              <option value="2">2 - Khá hiếm (Cá tra, Trắm cỏ)</option>
              <option value="3" selected>3 - Hàng khủng (Trắm đen, Lóc bông)</option>
              <option value="4">4 - Huyền thoại (Cá Hô, Tra dầu)</option>
            </select>
          </div>
          <div class="field"><label>Giá đơn hàng / vé (VND)</label><input id="engPrice" type="number" value="300000" /></div>
          <div class="field"><label>Phần trăm giảm voucher (%)</label><input id="engDisc" type="number" value="30" /></div>
          <div class="checkbox-row"><input id="engNatural" type="checkbox" checked /> Điểm câu tự nhiên (+25%)</div>
          <div class="checkbox-row"><input id="engRelease" type="checkbox" checked /> Thả lại cá (+20%)</div>
          <div style="grid-column:1/-1"><button class="btn btn-primary btn-sm" type="submit">⚡ Chạy thử hàm tính toán C</button></div>
        </form>
        <div id="engResult" class="mt-2"></div>

        <div class="card-title mt-2"><span>Mã nguồn C thật: <code>core_c/angler_engine.c</code></span></div>
        <pre class="code-block">${esc(engData.c_source || "")}</pre>
      </div>`;
  }

  /* ==================== MODALS & DRAWERS ==================== */
  function openPostModal() {
    const spotOpts = state.spotsCache
      .map((s) => `<option value="${s.id}">${esc(s.name)} (${esc(s.city)})</option>`)
      .join("");
    openModal(`
      <div class="modal-header"><h2>✨ Đăng bài & Khoe chiến tích "Lên hàng"</h2><button class="icon-btn" onclick="App.closeModal()">✕</button></div>
      <form onsubmit="App.submitPost(event)">
        <div class="form-grid">
          <div class="field"><label>Loại bài đăng</label>
            <select id="pmType">
              <option value="catch">🐟 Chiến tích Lên hàng</option>
              <option value="tip">💡 Chia sẻ mẹo câu</option>
              <option value="video">🎬 Video ngắn</option>
              <option value="story">📣 Giao lưu / Rủ đi câu</option>
            </select>
          </div>
          <div class="field"><label>Khu vực</label>
            <select id="pmRegion">
              ${state.regions.map((r) => `<option value="${r.id}" ${state.user?.region === r.id ? "selected" : ""}>${esc(r.name)}</option>`).join("")}
            </select>
          </div>
        </div>
        <div class="field"><label>Tiêu đề</label><input id="pmTitle" required placeholder="VD: Lên em cá Tra 10.5kg cực căng tại Cần Thơ!" /></div>
        <div class="field"><label>Nội dung / Mồi câu / Kinh nghiệm</label><textarea id="pmContent" required placeholder="Chia sẻ chi tiết bài mồi, độ sâu, thời điểm cá ăn..."></textarea></div>
        <div class="form-grid">
          <div class="field"><label>Loài cá (nếu có)</label><input id="pmSpecies" placeholder="Cá tra, Trắm đen, Lóc bông..." /></div>
          <div class="field"><label>Trọng lượng (kg)</label><input id="pmWeight" type="number" step="0.1" min="0" value="0" /></div>
          <div class="field"><label>Độ hiếm (tính điểm C)</label>
            <select id="pmRarity">
              <option value="1">1 - Phổ biến</option>
              <option value="2" selected>2 - Khá hiếm</option>
              <option value="3">3 - Hàng khủng</option>
              <option value="4">4 - Huyền thoại</option>
            </select>
          </div>
          <div class="field"><label>Điểm câu</label><select id="pmSpot"><option value="">-- Không chọn --</option>${spotOpts}</select></div>
        </div>
        <div class="field"><label>Kỹ thuật câu</label><input id="pmTech" value="${esc(state.user?.style || "Câu Lure")}" /></div>
        <label class="checkbox-row"><input id="pmReleased" type="checkbox" /> 🌿 Đã thả cá lại (Catch & Release — +20% điểm thưởng & mở huy hiệu!)</label>
        <div style="display:flex;justify-content:flex-end;gap:8px">
          <button type="button" class="btn btn-outline" onclick="App.closeModal()">Hủy</button>
          <button type="submit" class="btn btn-primary">🚀 Đăng ngay</button>
        </div>
      </form>
    `);
  }

  function openCreateGroupModal() {
    openModal(`
      <div class="modal-header"><h2>👥 Tạo nhóm trò chuyện mới</h2><button class="icon-btn" onclick="App.closeModal()">✕</button></div>
      <form onsubmit="App.submitCreateGroup(event)">
        <div class="field"><label>Tên nhóm</label><input id="gmName" required placeholder="VD: Hội Săn Lóc Bông Thủ Đức" /></div>
        <div class="field"><label>Mô tả</label><textarea id="gmDesc" placeholder="Mục tiêu, lịch offline cuối tuần..."></textarea></div>
        <div class="form-grid">
          <div class="field"><label>Khu vực</label>
            <select id="gmRegion">${state.regions.map((r) => `<option value="${r.id}">${esc(r.name)}</option>`).join("")}</select>
          </div>
          <div class="field"><label>Chủ đề / Kỹ thuật</label>
            <select id="gmStyle"><option>Câu Đài</option><option>Câu Lure</option><option>Câu Lục</option><option>Câu Sông</option></select>
          </div>
        </div>
        <label class="checkbox-row"><input id="gmPrivate" type="checkbox" /> 🔒 Đặt làm nhóm kín (cần mã mời để tham gia)</label>
        <div class="field"><label>Mã mời (tuỳ chọn cho nhóm kín)</label><input id="gmCode" placeholder="VD: LURE2026" /></div>
        <div style="display:flex;justify-content:flex-end;gap:8px">
          <button type="button" class="btn btn-outline" onclick="App.closeModal()">Hủy</button>
          <button type="submit" class="btn btn-primary">Tạo nhóm (+20 điểm)</button>
        </div>
      </form>
    `);
  }

  function openAddSpotModal() {
    openModal(`
      <div class="modal-header"><h2>📍 Thêm hồ câu / điểm câu tự nhiên</h2><button class="icon-btn" onclick="App.closeModal()">✕</button></div>
      <form onsubmit="App.submitAddSpot(event)">
        <div class="field"><label>Tên hồ / điểm câu</label><input id="smName" required placeholder="VD: Hồ Câu Sinh Thái Bình Chánh" /></div>
        <div class="form-grid">
          <div class="field"><label>Loại điểm câu</label><select id="smType"><option value="service">Hồ dịch vụ</option><option value="natural">Điểm tự nhiên</option></select></div>
          <div class="field"><label>Khu vực</label><select id="smRegion">${state.regions.map((r) => `<option value="${r.id}">${esc(r.name)}</option>`).join("")}</select></div>
          <div class="field"><label>Giá vé</label><input id="smPrice" value="150.000đ / ca" /></div>
          <div class="field"><label>Các loại cá</label><input id="smFish" value="Cá tra, Chép, Rô phi" /></div>
        </div>
        <div class="field"><label>Địa chỉ</label><input id="smAddress" placeholder="Nhập địa chỉ cụ thể..." /></div>
        <div class="field"><label>Mô tả</label><textarea id="smDesc" placeholder="Không gian, giờ mở cửa, dịch vụ..."></textarea></div>
        <div style="display:flex;justify-content:flex-end;gap:8px">
          <button type="button" class="btn btn-outline" onclick="App.closeModal()">Hủy</button>
          <button type="submit" class="btn btn-primary">Lưu lên bản đồ (+40 điểm)</button>
        </div>
      </form>
    `);
  }

  function openReviewModal(spotId) {
    openModal(`
      <div class="modal-header"><h2>⭐ Đánh giá độ uy tín hồ câu</h2><button class="icon-btn" onclick="App.closeModal()">✕</button></div>
      <form onsubmit="App.submitReview(event, ${spotId})">
        <div class="form-grid">
          <div class="field"><label>Lượng cá (1–5)</label><input id="rvFish" type="number" min="1" max="5" step="0.5" value="5" /></div>
          <div class="field"><label>Giá vé hợp lý (1–5)</label><input id="rvPrice" type="number" min="1" max="5" step="0.5" value="4.5" /></div>
          <div class="field"><label>Thái độ phục vụ (1–5)</label><input id="rvService" type="number" min="1" max="5" step="0.5" value="4.5" /></div>
          <div class="field"><label>Không gian sạch đẹp (1–5)</label><input id="rvSpace" type="number" min="1" max="5" step="0.5" value="4.5" /></div>
        </div>
        <div class="field"><label>Nhận xét chi tiết</label><textarea id="rvComment" required placeholder="Cá ăn có nhạy không, độ sâu, bãi đậu xe..."></textarea></div>
        <div style="display:flex;justify-content:flex-end;gap:8px">
          <button type="button" class="btn btn-outline" onclick="App.closeModal()">Hủy</button>
          <button type="submit" class="btn btn-gold">Gửi đánh giá (+30 điểm)</button>
        </div>
      </form>
    `);
  }

  function openSubmitCatchModal(tid, title) {
    openModal(`
      <div class="modal-header"><h2>🐟 Ghi nhận kết quả giải đấu</h2><button class="icon-btn" onclick="App.closeModal()">✕</button></div>
      <p class="small muted">${esc(title)}</p>
      <form onsubmit="App.submitTournamentCatch(event, ${tid})">
        <div class="field"><label>Cân nặng con cá vừa bắt (kg)</label><input id="tcWeight" type="number" step="0.1" min="0.1" value="5.2" required /></div>
        <div style="display:flex;justify-content:flex-end;gap:8px">
          <button type="button" class="btn btn-outline" onclick="App.closeModal()">Hủy</button>
          <button type="submit" class="btn btn-gold">Cập nhật bảng điểm</button>
        </div>
      </form>
    `);
  }

  function toggleCart(open) {
    const bd = document.getElementById("cartBackdrop");
    if (open) {
      renderCartDrawer();
      bd.classList.add("open");
    } else {
      bd.classList.remove("open");
    }
  }

  function renderCartDrawer() {
    const drawer = document.getElementById("cartDrawer");
    const subtotal = state.cart.reduce((s, i) => s + i.price_vnd * i.qty, 0);
    const pts = state.cart.reduce((s, i) => s + i.points_bonus * i.qty, 0);
    const vOpts = state.activeVouchers
      .map((v) => `<option value="${esc(v.code)}">${esc(v.code)} — Giảm ${v.discount_percent}% (tối đa ${vnd(v.max_discount_vnd)})</option>`)
      .join("");

    drawer.innerHTML = `
      <div class="modal-header"><h2>🛒 Giỏ hàng của bạn</h2><button class="icon-btn" onclick="App.toggleCart(false)">✕</button></div>
      <div style="flex:1">
        ${
          state.cart.length
            ? state.cart
                .map(
                  (i) => `
                  <div class="spot-card" style="cursor:default">
                    <div class="flex-between">
                      <strong>${i.icon} ${esc(i.name)}</strong>
                      <button class="btn btn-sm btn-ghost" onclick="App.removeFromCart(${i.product_id})">✕</button>
                    </div>
                    <div class="flex-between small mt-1">
                      <span class="price" style="font-size:.95rem">${vnd(i.price_vnd * i.qty)}</span>
                      <div style="display:flex;align-items:center;gap:6px">
                        <button class="btn btn-sm btn-outline" onclick="App.changeCartQty(${i.product_id}, -1)">-</button>
                        <strong>${i.qty}</strong>
                        <button class="btn btn-sm btn-outline" onclick="App.changeCartQty(${i.product_id}, 1)">+</button>
                      </div>
                    </div>
                  </div>`
                )
                .join("")
            : `<p class="muted" style="text-align:center;margin-top:40px">Giỏ hàng đang trống. Hãy chọn cần câu hoặc mồi câu nhé!</p>`
        }
      </div>
      ${
        state.cart.length
          ? `
        <div style="border-top:1px solid var(--border);padding-top:14px">
          <div class="field"><label>Áp dụng Voucher của tôi (tính bởi C Engine)</label>
            <select id="cartVoucher"><option value="">-- Không dùng voucher --</option>${vOpts}</select>
          </div>
          <div class="flex-between mb-1"><span class="muted">Tạm tính</span><strong>${vnd(subtotal)}</strong></div>
          <div class="flex-between mb-2"><span class="muted">Điểm thưởng nhận được</span><strong style="color:#6ee7b7">+${pts} điểm</strong></div>
          <button class="btn btn-primary" style="width:100%" onclick="App.checkout()">💳 Thanh toán mô phỏng</button>
        </div>`
          : ""
      }`;
  }

  /* ==================== ACTIONS ==================== */
  async function setRegion(r) {
    state.region = r;
    document.getElementById("globalRegion").value = r;
    await render();
  }
  async function setFeedType(t) { state.feedType = t; await render(); }
  async function setSpotType(t) { state.spotType = t; await render(); }
  async function setGroupStyle(s) { state.groupStyle = s; await render(); }
  async function setLbRegion(r) { state.lbRegion = r; await render(); }
  async function setShopCategory(c) { state.shopCategory = c; await render(); }
  async function selectSpot(id) { state.selectedSpotId = id; await render(); }
  async function jumpToSpot(id) { state.selectedSpotId = id; state.region = "all"; document.getElementById("globalRegion").value = "all"; await navigate("map"); }
  async function selectStream(id) { state.selectedStreamId = id; stopLiveMedia(); await render(); }
  async function selectGroup(id) { state.selectedGroupId = id; await render(); }

  async function toggleCamera() {
    if (state.cameraStream) {
      stopLiveMedia();
      await render();
      return;
    }
    try {
      state.cameraStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      toast("Đã bật camera xem trước phát trực tiếp!");
      await render();
    } catch {
      toast("Không mở được camera (thiết bị chưa cấp quyền), tiếp tục dùng mô phỏng sóng nước.", "error");
    }
  }

  async function toggleLike(pid) {
    const res = await api(`/api/posts/${pid}/like`, { method: "POST" });
    state.user = res.user;
    updateHeader();
    showNotes(res.notes);
    await render();
  }

  async function submitComment(e, pid) {
    e.preventDefault();
    const input = document.getElementById(`cform-${pid}`);
    const content = input.value.trim();
    if (!content) return;
    const res = await api(`/api/posts/${pid}/comments`, { method: "POST", body: JSON.stringify({ content }) });
    state.user = res.user;
    updateHeader();
    toast("Đã gửi bình luận (+10 điểm thưởng!)");
    await render();
  }

  async function submitPost(e) {
    e.preventDefault();
    try {
      const payload = {
        post_type: document.getElementById("pmType").value,
        region: document.getElementById("pmRegion").value,
        title: document.getElementById("pmTitle").value,
        content: document.getElementById("pmContent").value,
        fish_species: document.getElementById("pmSpecies").value,
        weight_kg: Number(document.getElementById("pmWeight").value || 0),
        rarity: Number(document.getElementById("pmRarity").value || 2),
        spot_id: document.getElementById("pmSpot").value ? Number(document.getElementById("pmSpot").value) : null,
        technique: document.getElementById("pmTech").value,
        is_released: document.getElementById("pmReleased").checked,
      };
      const res = await api("/api/posts", { method: "POST", body: JSON.stringify(payload) });
      state.user = res.user;
      closeModal();
      toast(`Đăng bài thành công! +${res.points_earned} điểm & +${res.xp_earned} XP`, "gold");
      showNotes(res.notes);
      await bootstrap();
      await navigate("feed");
    } catch (err) {
      toast(err.message, "error");
    }
  }

  async function sendLiveMessage(e, sid) {
    e.preventDefault();
    const input = document.getElementById("liveChatInput");
    const content = input.value.trim();
    if (!content) return;
    await api(`/api/livestreams/${sid}/chat`, { method: "POST", body: JSON.stringify({ content }) });
    await render();
  }

  async function joinGroup(gid, isPrivate, hint) {
    let invite_code = "";
    if (isPrivate) {
      invite_code = prompt(`Nhóm kín! Nhập mã mời để tham gia (gợi ý demo: ${hint || "MOI2026"}):`) || "";
      if (!invite_code) return;
    }
    try {
      const res = await api(`/api/groups/${gid}/join`, { method: "POST", body: JSON.stringify({ invite_code }) });
      state.user = res.user;
      state.selectedGroupId = gid;
      updateHeader();
      toast("Đã tham gia nhóm chat (+15 điểm!)");
      await render();
    } catch (err) {
      toast(err.message, "error");
    }
  }

  async function sendGroupMessage(e, gid) {
    e.preventDefault();
    const input = document.getElementById("groupChatInput");
    const content = input.value.trim();
    if (!content) return;
    await api(`/api/groups/${gid}/messages`, { method: "POST", body: JSON.stringify({ content }) });
    await render();
  }

  async function submitCreateGroup(e) {
    e.preventDefault();
    try {
      const res = await api("/api/groups", {
        method: "POST",
        body: JSON.stringify({
          name: document.getElementById("gmName").value,
          description: document.getElementById("gmDesc").value,
          region: document.getElementById("gmRegion").value,
          style: document.getElementById("gmStyle").value,
          is_private: document.getElementById("gmPrivate").checked,
          invite_code: document.getElementById("gmCode").value,
        }),
      });
      state.user = res.user;
      state.selectedGroupId = res.group.id;
      closeModal();
      updateHeader();
      toast("Đã tạo nhóm chat mới (+20 điểm!)");
      await render();
    } catch (err) {
      toast(err.message, "error");
    }
  }

  async function submitAddSpot(e) {
    e.preventDefault();
    try {
      const res = await api("/api/spots", {
        method: "POST",
        body: JSON.stringify({
          name: document.getElementById("smName").value,
          spot_type: document.getElementById("smType").value,
          region: document.getElementById("smRegion").value,
          ticket_price: document.getElementById("smPrice").value,
          fish_types: document.getElementById("smFish").value,
          address: document.getElementById("smAddress").value,
          description: document.getElementById("smDesc").value,
        }),
      });
      state.user = res.user;
      state.selectedSpotId = res.spot.id;
      closeModal();
      updateHeader();
      toast("Đã thêm điểm câu lên bản đồ (+40 điểm!)");
      await render();
    } catch (err) {
      toast(err.message, "error");
    }
  }

  async function checkInSpot(sid) {
    const res = await api(`/api/spots/${sid}/checkin`, { method: "POST", body: JSON.stringify({}) });
    state.user = res.user;
    await bootstrap();
    toast(`📍 Check-in thành công! +${res.points_earned} điểm thưởng`, "gold");
    showNotes(res.notes);
    await render();
  }

  async function submitReview(e, sid) {
    e.preventDefault();
    try {
      const res = await api(`/api/spots/${sid}/reviews`, {
        method: "POST",
        body: JSON.stringify({
          fish_density: Number(document.getElementById("rvFish").value),
          ticket_value: Number(document.getElementById("rvPrice").value),
          service_score: Number(document.getElementById("rvService").value),
          space_score: Number(document.getElementById("rvSpace").value),
          comment: document.getElementById("rvComment").value,
        }),
      });
      state.user = res.user;
      closeModal();
      updateHeader();
      toast(`Đã gửi đánh giá! Điểm uy tín hồ mới: ★ ${res.spot.trust_score}`);
      showNotes(res.notes);
      await render();
    } catch (err) {
      toast(err.message, "error");
    }
  }

  async function claimQuest(qid) {
    const res = await api(`/api/quests/${qid}/claim`, { method: "POST" });
    state.user = res.user;
    await bootstrap();
    toast(`🎁 Nhận thưởng thành công: +${res.reward_points} điểm & +${res.reward_xp} XP!`, "gold");
    await render();
  }

  async function equipBadge(title) {
    const res = await api("/api/profile", { method: "POST", body: JSON.stringify({ equipped_badge: title }) });
    state.user = res.user;
    updateHeader();
    toast(`Đã đeo danh hiệu "${title}"`);
    await render();
  }

  function addToCart(pid) {
    const p = state.shopCache.find((x) => x.id === pid);
    if (!p) return;
    const exist = state.cart.find((x) => x.product_id === pid);
    if (exist) exist.qty++;
    else state.cart.push({ product_id: p.id, name: p.name, price_vnd: p.price_vnd, points_bonus: p.points_bonus, icon: p.icon, qty: 1 });
    updateHeader();
    toast(`Đã thêm "${p.name}" vào giỏ hàng`);
    if (state.tab === "shop") render();
  }

  function removeFromCart(pid) {
    state.cart = state.cart.filter((x) => x.product_id !== pid);
    updateHeader();
    renderCartDrawer();
  }

  function changeCartQty(pid, delta) {
    const item = state.cart.find((x) => x.product_id === pid);
    if (!item) return;
    item.qty += delta;
    if (item.qty <= 0) removeFromCart(pid);
    else { updateHeader(); renderCartDrawer(); }
  }

  async function checkout() {
    try {
      const voucher_code = document.getElementById("cartVoucher")?.value || "";
      const res = await api("/api/shop/checkout", {
        method: "POST",
        body: JSON.stringify({ items: state.cart.map((i) => ({ product_id: i.product_id, qty: i.qty })), voucher_code }),
      });
      state.cart = [];
      state.user = res.user;
      toggleCart(false);
      updateHeader();
      toast(`✅ Đặt hàng ${res.order_code} thành công! Thanh toán ${vnd(res.final_total)} (+${res.points_earned} điểm)`, "gold");
      await render();
    } catch (err) {
      toast(err.message, "error");
    }
  }

  async function joinTournament(tid) {
    const res = await api(`/api/tournaments/${tid}/join`, { method: "POST" });
    state.user = res.user;
    await bootstrap();
    toast("🏆 Đăng ký giải đấu thành công! (+40 điểm)", "gold");
    showNotes(res.notes);
    await render();
  }

  async function submitTournamentCatch(e, tid) {
    e.preventDefault();
    const w = Number(document.getElementById("tcWeight").value);
    const res = await api(`/api/tournaments/${tid}/submit`, { method: "POST", body: JSON.stringify({ weight_kg: w }) });
    state.user = res.user;
    closeModal();
    updateHeader();
    toast(`Đã cập nhật bảng điểm! Điểm giải đấu (C Engine): ${res.score}`, "gold");
    showNotes(res.notes);
    await render();
  }

  async function redeemVoucher(vid) {
    try {
      const res = await api(`/api/vouchers/${vid}/redeem`, { method: "POST" });
      state.user = res.user;
      updateHeader();
      toast(`🎟️ Đổi voucher thành công! Mã của bạn: ${res.code}`, "gold");
      await render();
    } catch (err) {
      toast(err.message, "error");
    }
  }

  async function useVoucher(mid) {
    await api(`/api/vouchers/mine/${mid}/use`, { method: "POST" });
    toast("Đã đánh dấu sử dụng voucher tại quầy đối tác!");
    await render();
  }

  async function saveProfile(e) {
    e.preventDefault();
    const res = await api("/api/profile", {
      method: "POST",
      body: JSON.stringify({
        name: document.getElementById("profName").value,
        region: document.getElementById("profRegion").value,
        style: document.getElementById("profStyle").value,
        equipped_badge: document.getElementById("profBadge").value,
      }),
    });
    state.user = res.user;
    updateHeader();
    toast("Đã lưu thông tin hồ sơ!");
    await render();
  }

  async function testEngine(e) {
    e.preventDefault();
    const res = await api("/api/engine/simulate", {
      method: "POST",
      body: JSON.stringify({
        weight_kg: Number(document.getElementById("engWeight").value),
        rarity: Number(document.getElementById("engRarity").value),
        price_vnd: Number(document.getElementById("engPrice").value),
        discount_percent: Number(document.getElementById("engDisc").value),
        is_natural: document.getElementById("engNatural").checked,
        is_released: document.getElementById("engRelease").checked,
      }),
    });
    document.getElementById("engResult").innerHTML = `
      <div class="catch-banner theme-emerald">
        <div class="catch-metric"><small>Điểm chiến tích (C)</small><strong>⚡ ${res.catch_score}</strong></div>
        <div class="catch-metric"><small>Điểm giải đấu mẫu</small><strong>🏆 ${res.tournament_score}</strong></div>
        <div class="catch-metric"><small>Giá sau voucher</small><strong>${vnd(res.final_price_vnd)}</strong></div>
        <div class="catch-metric"><small>Backend đang chạy</small><strong>${esc(res.backend)}</strong></div>
      </div>`;
  }

  /* ==================== INIT ==================== */
  document.addEventListener("DOMContentLoaded", async () => {
    document.querySelectorAll(".nav-item").forEach((btn) => {
      btn.addEventListener("click", () => navigate(btn.dataset.tab));
    });
    document.getElementById("globalRegion").addEventListener("change", (e) => setRegion(e.target.value));
    let searchTimer;
    document.getElementById("globalSearch").addEventListener("input", (e) => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        state.search = e.target.value;
        if (state.tab !== "feed") navigate("feed");
        else render();
      }, 240);
    });
    await bootstrap();
    await render();
  });

  return {
    navigate, toggleSidebar, closeModal, toast,
    setRegion, setFeedType, setSpotType, setGroupStyle, setLbRegion, setShopCategory,
    selectSpot, jumpToSpot, selectStream, selectGroup, toggleCamera,
    toggleLike, submitComment, openPostModal, submitPost,
    sendLiveMessage, joinGroup, sendGroupMessage, openCreateGroupModal, submitCreateGroup,
    openAddSpotModal, submitAddSpot, checkInSpot, openReviewModal, submitReview,
    claimQuest, equipBadge,
    toggleCart, addToCart, removeFromCart, changeCartQty, checkout,
    joinTournament, openSubmitCatchModal, submitTournamentCatch, redeemVoucher, useVoucher,
    saveProfile, testEngine,
  };
})();
