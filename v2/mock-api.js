/* Static client-side mock API for Lên Hàng (v1 & v2) — works with zero backend! */
(function () {
  const IS_V2 = Boolean(window.LH_DEMO_VERSION === "v2");
  const STORAGE_KEY = IS_V2 ? "len_hang_v2_demo_db_v1" : "len_hang_v1_demo_db_v1";
  const SEED = window.LH_SEED;
  const META = SEED.meta;

  const TIER_NAMES = ["Tân Thủ", "Tay Câu", "Cao Thủ", "Sát Thủ Hồ Câu", "Huyền Thoại", "Đại Sư Cần Thủ"];
  const TIER_COLORS = ["#64748b", "#0ea5e9", "#10b981", "#f59e0b", "#ef4444", "#a855f7"];

  function clone(obj) { return JSON.parse(JSON.stringify(obj)); }
  function nowStr() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  }
  function todayStr(offsetDays = 0) {
    const d = new Date(Date.now() + offsetDays * 86400000);
    return d.toISOString().slice(0, 10);
  }
  function randCode(prefix, len = 6) {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let s = "";
    for (let i = 0; i < len; i++) s += chars[Math.floor(Math.random() * chars.length)];
    return prefix + s;
  }

  function loadDB() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return JSON.parse(raw);
    } catch {}
    return clone(SEED.tables);
  }
  let DB = loadDB();
  function saveDB() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(DB)); } catch {}
  }
  window.LH_RESET_DEMO = function () {
    localStorage.removeItem(STORAGE_KEY);
    DB = clone(SEED.tables);
    location.reload();
  };

  function nextId(tbl) {
    const arr = DB[tbl] || [];
    return arr.reduce((m, x) => Math.max(m, Number(x.id || 0)), 0) + 1;
  }

  // Exact match to core_c/angler_engine.c formulas
  const Engine = {
    backend: "browser-demo-engine",
    catchScore(weight, rarity = 1, isNatural = false, isReleased = false) {
      weight = Number(weight || 0);
      if (weight <= 0) return 0;
      const r = Math.max(1, Math.min(4, Number(rarity || 1)));
      const mult = { 1: 1.0, 2: 1.35, 3: 1.85, 4: 2.6 }[r];
      let base = weight * 22.0 + Math.sqrt(weight) * 18.0;
      if (weight >= 10) base += 120;
      else if (weight >= 5) base += 55;
      const bonus = 1.0 + (isNatural ? 0.25 : 0) + (isReleased ? 0.2 : 0);
      return Math.round(base * mult * bonus);
    },
    haversineKm(lat1, lon1, lat2, lon2) {
      const R = 6371;
      const toRad = (d) => (d * Math.PI) / 180;
      const dLat = toRad(lat2 - lat1), dLon = toRad(lon2 - lon1);
      const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
      return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 100) / 100;
    },
    trustScore(fd, tv, sv, sp, n) {
      const w = fd * 0.4 + tv * 0.2 + sv * 0.2 + sp * 0.2;
      const cnt = Math.max(0, Number(n || 0));
      return Math.round(Math.max(0, Math.min(5, (w * cnt + 12) / (cnt + 3))) * 100) / 100;
    },
    computeTier(xp) {
      xp = Number(xp || 0);
      let idx = 0;
      if (xp >= 12000) idx = 5;
      else if (xp >= 7000) idx = 4;
      else if (xp >= 3500) idx = 3;
      else if (xp >= 1500) idx = 2;
      else if (xp >= 500) idx = 1;
      const th = [0, 500, 1500, 3500, 7000, 12000, 20000];
      const pct = xp >= th[idx + 1] ? 100 : xp <= th[idx] ? 0 : Math.round(((xp - th[idx]) / (th[idx + 1] - th[idx])) * 100);
      return { idx, name: TIER_NAMES[idx], progress: Math.max(0, Math.min(100, pct)), color: TIER_COLORS[idx] };
    },
    tournamentScore(w, c, b) {
      return Math.round(Math.max(0, w) * 100 + Math.max(0, c) * 35 + Math.max(0, b) * 65);
    },
    applyVoucher(price, pct, maxDisc = 0) {
      if (price <= 0) return 0;
      const p = Math.max(0, Math.min(100, Number(pct || 0)));
      let disc = Math.floor((price * p) / 100);
      if (maxDisc > 0 && disc > maxDisc) disc = maxDisc;
      return Math.max(0, price - disc);
    },
  };

  function regionInfo(rid) {
    return META.regions.find((r) => r.id === rid) || META.regions[2];
  }
  function getSettings() {
    if (!IS_V2) return null;
    if (!DB.user_settings || !DB.user_settings.length) {
      DB.user_settings = [{ id: 1, onboarding_done: 0, goal: "thu_gian", hide_all_quests: 0, notify_events: 1, notify_meetups: 1, notify_quests: 1, notify_community: 1, notify_deals: 1, quiet_hours: 0 }];
    }
    return DB.user_settings[0];
  }
  function currentUser() {
    const u = DB.anglers.find((a) => a.is_current) || DB.anglers[0];
    const t = Engine.computeTier(u.xp);
    return { ...u, tier_index: t.idx, tier_name: t.name, tier_progress: t.progress, tier_color: t.color };
  }
  function addPoints(delta, reason, category, xpDelta = 0, verified = true) {
    const u = DB.anglers.find((a) => a.is_current);
    u.loyalty_points = Math.max(0, (u.loyalty_points || 0) + delta);
    u.xp = Math.max(0, (u.xp || 0) + xpDelta);
    if (IS_V2 && verified && xpDelta > 0) u.verified_points = (u.verified_points || 0) + xpDelta;
    if (delta !== 0) {
      DB.points_ledger.push({ id: nextId("points_ledger"), delta, reason, category, created_at: nowStr() });
    }
  }
  function bumpQuest(code, amt = 1) {
    const notes = [];
    if (IS_V2 && getSettings().hide_all_quests) return notes;
    const q = (DB.quests || []).find((x) => x.code === code);
    if (q && !q.claimed && !q.hidden) {
      const next = Math.min(q.target, q.progress + amt);
      if (next !== q.progress) {
        q.progress = next;
        if (next >= q.target && (!IS_V2 || getSettings().notify_quests)) {
          notes.push(`Hoàn thành nhiệm vụ: ${q.title}`);
        }
      }
    }
    return notes;
  }
  function unlockBadge(code) {
    const b = (DB.achievements || []).find((x) => x.code === code);
    if (b && !b.unlocked) {
      b.unlocked = 1;
      b.unlocked_at = nowStr();
      addPoints(100, `Mở khóa huy hiệu ${b.title}`, "Thành tựu", 150);
      return `Mở khóa huy hiệu mới: ${b.title} (+100 điểm!)`;
    }
    return null;
  }
  function serializeSpot(s, ulat, ulng) {
    const trust = Engine.trustScore(s.fish_density, s.ticket_value, s.service_score, s.space_score, s.review_count);
    const dist = Engine.haversineKm(ulat, ulng, s.lat, s.lng);
    const out = {
      ...s,
      trust_score: trust,
      distance_km: Math.round(dist * 10) / 10,
      maps_dir_url: `https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lng}`,
      maps_view_url: `https://www.google.com/maps/search/?api=1&query=${s.lat},${s.lng}`,
      reviews: (DB.spot_reviews || []).filter((r) => r.spot_id === s.id).sort((a, b) => b.id - a.id).slice(0, 10),
    };
    if (IS_V2) {
      out.crowd_label = (META.crowd_labels || {})[s.crowd_level] || "Vừa phải";
      out.needs_list = (s.needs_tags || "").split(",").map((x) => x.trim()).filter(Boolean);
    }
    return out;
  }
  function computeTripAnalytics(logs) {
    if (!logs.length) {
      return { total_trips: 0, total_fish: 0, total_weight_kg: 0, avg_weight_per_trip: 0, biggest_fish_kg: 0, best_bait: "—", best_time_slot: "—", best_weather: "—", by_bait: [], by_weather: [], by_time: [] };
    }
    const bw = {}, bc = {}, ww = {}, wc = {}, tw = {}, tc = {};
    let totalW = 0, totalF = 0, biggest = 0;
    for (const lg of logs) {
      const w = Number(lg.total_weight_kg || 0);
      totalW += w; totalF += Number(lg.fish_count || 0); biggest = Math.max(biggest, Number(lg.biggest_fish_kg || 0));
      const b = lg.bait_type || "Khác"; bw[b] = (bw[b] || 0) + w; bc[b] = (bc[b] || 0) + 1;
      const we = lg.weather || "Khác"; ww[we] = (ww[we] || 0) + w; wc[we] = (wc[we] || 0) + 1;
      const ts = (lg.time_slot || "Khác").split(" (")[0]; tw[ts] = (tw[ts] || 0) + w; tc[ts] = (tc[ts] || 0) + 1;
    }
    const toBars = (wm, cm) => Object.keys(wm).map((k) => ({ label: k, total_kg: Math.round(wm[k] * 10) / 10, trips: cm[k], avg_kg: Math.round((wm[k] / cm[k]) * 10) / 10 })).sort((a, b) => b.total_kg - a.total_kg);
    const by_bait = toBars(bw, bc), by_weather = toBars(ww, wc), by_time = toBars(tw, tc);
    return {
      total_trips: logs.length, total_fish: totalF, total_weight_kg: Math.round(totalW * 10) / 10,
      avg_weight_per_trip: Math.round((totalW / logs.length) * 10) / 10, biggest_fish_kg: Math.round(biggest * 10) / 10,
      best_bait: by_bait[0]?.label || "—", best_time_slot: by_time[0]?.label || "—", best_weather: by_weather[0]?.label || "—",
      by_bait, by_weather, by_time,
    };
  }

  function handle(method, rawUrl, body) {
    const u = new URL(rawUrl, location.origin);
    const path = u.pathname;
    const q = u.searchParams;
    const ok = (data) => ({ status: 200, data: { ok: true, ...data } });
    const fail = (error, status = 400) => ({ status, data: { ok: false, error } });

    if (method === "GET") {
      if (path === "/api/bootstrap") {
        const user = currentUser();
        const s = getSettings();
        const claimable = (IS_V2 && s.hide_all_quests)
          ? 0
          : (DB.quests || []).filter((x) => x.progress >= x.target && !x.claimed && !x.hidden).length;
        const base = {
          app_name: "Lên Hàng",
          version: IS_V2 ? "2.0" : "1.0",
          user,
          regions: META.regions,
          rarity_labels: META.rarity_labels,
          counts: {
            posts: DB.posts.length,
            spots: DB.spots.length,
            groups: DB.chat_groups.length,
            livestreams: DB.livestreams.length,
            tournaments: DB.tournaments.length,
            active_vouchers: DB.my_vouchers.filter((v) => v.status === "active").length,
            claimable_quests: claimable,
            unlocked_badges: DB.achievements.filter((b) => b.unlocked).length,
            trips: (DB.trip_logs || []).length,
            meetups: (DB.meetups || []).filter((m) => m.status !== "cancelled").length,
            pending_verifications: DB.posts.filter((p) => p.verification_status === "pending").length,
          },
          engine: { backend: "browser-demo", is_native_c: false },
        };
        if (IS_V2) {
          Object.assign(base, {
            settings: s,
            spot_needs: META.spot_needs,
            availability_options: META.availability_options,
            skill_levels: META.skill_levels,
            weather_options: META.weather_options,
            time_slots: META.time_slots,
            tiers_guide: META.tiers_guide,
          });
        }
        return ok(base);
      }

      if (path === "/api/faq") {
        const kw = (q.get("q") || "").trim().toLowerCase();
        const items = (META.faq_items || []).filter((it) => !kw || it.q.toLowerCase().includes(kw) || it.a.toLowerCase().includes(kw) || it.category.toLowerCase().includes(kw));
        return ok({ items });
      }
      if (path === "/api/settings") return ok({ settings: getSettings() });
      if (path === "/api/scoring-guide") {
        return ok({
          tiers: META.tiers_guide || [],
          rarity_labels: META.rarity_labels,
          rules: [
            { title: "Điểm cơ bản theo cân nặng", detail: "Cá càng nặng điểm càng tăng mạnh (2kg ≈ 69 điểm nền, 5kg ≈ 205, 10kg ≈ 397)." },
            { title: "Hệ số độ hiếm loài cá", detail: "Phổ biến: ×1.0 · Khá hiếm: ×1.35 · Hàng khủng: ×1.85 · Huyền thoại: ×2.6" },
            { title: "Thưởng điểm tự nhiên", detail: "Cộng +25% khi câu tại sông, đầm, hồ tự nhiên." },
            { title: "Thưởng thả cá lại", detail: "Cộng +20% khuyến khích bảo vệ nguồn lợi thủy sản." },
            { title: "Xác thực chiến tích", detail: "Bài kèm minh chứng có nhãn 'Đã xác thực' và cộng 100% điểm BXH." },
          ],
        });
      }
      if (path === "/api/profile") {
        return ok({
          user: currentUser(),
          settings: getSettings(),
          badges: clone(DB.achievements).sort((a, b) => b.unlocked - a.unlocked || a.id - b.id),
          ledger: clone(DB.points_ledger).reverse().slice(0, 20),
          my_vouchers: clone(DB.my_vouchers).reverse(),
          orders: clone(DB.shop_orders).reverse().slice(0, 10),
        });
      }
      if (path === "/api/feed") {
        const reg = q.get("region") || "all", tp = q.get("type") || "all", ver = q.get("verified") || "all", kw = (q.get("q") || "").trim().toLowerCase();
        const posts = DB.posts.filter((p) => {
          if (reg !== "all" && p.region !== reg) return false;
          if (tp !== "all" && p.post_type !== tp) return false;
          if (ver !== "all" && p.verification_status !== ver) return false;
          if (kw && !(p.title.toLowerCase().includes(kw) || p.content.toLowerCase().includes(kw) || (p.fish_species || "").toLowerCase().includes(kw) || (p.spot_name || "").toLowerCase().includes(kw) || p.angler_name.toLowerCase().includes(kw))) return false;
          return true;
        }).sort((a, b) => b.id - a.id).map((p) => ({
          ...p,
          comments: DB.post_comments.filter((c) => c.post_id === p.id),
        }));
        return ok({ posts });
      }
      if (path === "/api/buddies") {
        const me = currentUser();
        const reg = q.get("region") || "all", av = q.get("availability") || "all", st = q.get("style") || "all", sk = q.get("skill") || "all";
        const buddies = DB.anglers.filter((a) => !a.is_current && a.looking_for_buddy !== 0)
          .filter((a) => (reg === "all" || a.region === reg) && (av === "all" || a.availability === av) && (st === "all" || a.style === st) && (sk === "all" || a.skill_level === sk))
          .map((a) => {
            const t = Engine.computeTier(a.xp);
            let m = 40;
            if (me.region === a.region) m += 28;
            if (me.availability === a.availability || (a.availability || "").includes("Linh hoạt")) m += 18;
            if (me.style === a.style) m += 10;
            if (me.skill_level === a.skill_level) m += 4;
            return { ...a, tier_name: t.name, tier_color: t.color, match_score: Math.min(99, m) };
          }).sort((a, b) => b.match_score - a.match_score);
        const order = { confirmed: 0, pending: 1, cancelled: 2 };
        const meetups = clone(DB.meetups || []).sort((a, b) => (order[a.status] ?? 2) - (order[b.status] ?? 2) || b.id - a.id);
        return ok({ buddies, meetups });
      }
      if (path === "/api/trips") {
        const logs = clone(DB.trip_logs || []).sort((a, b) => b.trip_date.localeCompare(a.trip_date) || b.id - a.id);
        return ok({ logs, analytics: computeTripAnalytics(logs) });
      }
      if (path === "/api/spots") {
        const me = currentUser(), ri = regionInfo(me.region);
        const reg = q.get("region") || "all", tp = q.get("type") || "all", cr = q.get("crowd") || "all", mq = Number(q.get("min_quiet") || 0);
        const needs = (q.get("needs") || "").split(",").filter(Boolean);
        let spots = DB.spots.filter((s) => (reg === "all" || s.region === reg) && (tp === "all" || s.spot_type === tp))
          .filter((s) => !IS_V2 || ((cr === "all" || String(s.crowd_level) === cr) && (mq <= 0 || s.quiet_level >= mq)))
          .map((s) => serializeSpot(s, ri.lat, ri.lng))
          .filter((s) => !needs.length || needs.every((n) => (s.needs_list || []).includes(n)));
        spots.sort((a, b) => (b.sponsored - a.sponsored) || (b.trust_score - a.trust_score));
        return ok({ spots });
      }
      if (path === "/api/quests") {
        const showHidden = q.get("show_hidden") === "1";
        const all = clone(DB.quests || []);
        const hidden_count = all.filter((x) => x.hidden).length;
        const quests = showHidden ? all : all.filter((x) => !x.hidden);
        return ok({ quests, hidden_count, hide_all_quests: IS_V2 ? Boolean(getSettings().hide_all_quests) : false });
      }
      if (path === "/api/achievements") {
        return ok({ achievements: clone(DB.achievements).sort((a, b) => b.unlocked - a.unlocked || a.id - b.id), equipped_badge: currentUser().equipped_badge });
      }
      if (path === "/api/leaderboard") {
        const reg = q.get("region") || "all";
        const rows = DB.anglers.filter((a) => reg === "all" || a.region === reg).map((a) => {
          const t = Engine.computeTier(a.xp);
          const sc = IS_V2 ? Math.round((a.verified_points || a.xp) + a.total_weight_kg * 10) : Math.round(a.xp + a.total_weight_kg * 12);
          return { ...a, ranking_score: sc, tier_name: t.name, tier_color: t.color, tier_progress: t.progress };
        }).sort((a, b) => b.ranking_score - a.ranking_score).map((a, i) => ({ ...a, rank: i + 1 }));
        return ok({ leaderboard: rows, ranked_by: Engine.backend });
      }
      if (path === "/api/livestreams") {
        const livestreams = DB.livestreams.map((s) => ({ ...s, messages: DB.live_messages.filter((m) => m.stream_id === s.id).slice(-25) }));
        return ok({ livestreams });
      }
      if (path === "/api/groups") {
        const reg = q.get("region") || "all", st = q.get("style") || "all";
        const groups = DB.chat_groups.filter((g) => (reg === "all" || g.region === reg) && (st === "all" || g.style === st))
          .map((g) => ({ ...g, invite_hint: g.is_private && !g.joined ? g.invite_code : undefined }))
          .sort((a, b) => b.joined - a.joined || b.member_count - a.member_count);
        return ok({ groups });
      }
      let m = path.match(/^\/api\/groups\/(\d+)\/messages$/);
      if (m) return ok({ messages: DB.group_messages.filter((x) => x.group_id === Number(m[1])) });
      if (path === "/api/shop") {
        const cat = q.get("category") || "all";
        return ok({
          products: DB.shop_products.filter((p) => cat === "all" || p.category === cat),
          orders: clone(DB.shop_orders).reverse().slice(0, 10),
          active_vouchers: DB.my_vouchers.filter((v) => v.status === "active"),
        });
      }
      if (path === "/api/tournaments") {
        const tours = DB.tournaments.map((t) => {
          const entries = DB.tournament_entries.filter((e) => e.tournament_id === t.id)
            .map((e) => ({ ...e, score: Engine.tournamentScore(e.total_weight_kg, e.fish_count, e.biggest_fish_kg) }))
            .sort((a, b) => b.score - a.score)
            .map((e, i) => ({ ...e, rank: i + 1 }));
          return { ...t, entries };
        });
        return ok({ tournaments: tours });
      }
      if (path === "/api/vouchers") {
        return ok({ catalog: clone(DB.vouchers), mine: clone(DB.my_vouchers).reverse(), points: currentUser().loyalty_points });
      }
      if (path === "/api/points/ledger") {
        const user = currentUser();
        return ok({ ledger: clone(DB.points_ledger).reverse(), points: user.loyalty_points, xp: user.xp });
      }
      if (path === "/api/engine/info") {
        return ok({
          backend: "browser-demo (chế độ mô phỏng tĩnh trên web)",
          is_native_c: false,
          platform: "Chạy trực tiếp trên trình duyệt (dữ liệu lưu tạm trong localStorage)",
          note: "Bản web mô phỏng công khai — không cần cài máy chủ Python hay GCC. Mọi công thức tính điểm khớp 100% với core_c/angler_engine.c.",
          c_source: "/* Bản web demo chạy thuần trình duyệt — mã nguồn C gốc nằm trong thư mục dự án core_c/angler_engine.c */",
        });
      }
      return fail("Không tìm thấy đường dẫn", 404);
    }

    // POST handlers
    if (path === "/api/settings") {
      const s = getSettings();
      ["onboarding_done", "hide_all_quests", "notify_events", "notify_meetups", "notify_quests", "notify_community", "notify_deals", "quiet_hours"].forEach((k) => {
        if (k in body) s[k] = body[k] ? 1 : 0;
      });
      if (body.goal) s.goal = body.goal;
      if (body.region) {
        const me = DB.anglers.find((a) => a.is_current);
        me.region = body.region;
        me.city = regionInfo(body.region).city;
      }
      saveDB();
      return ok({ settings: s, user: currentUser() });
    }
    if (path === "/api/profile") {
      const me = DB.anglers.find((a) => a.is_current);
      if (body.name) { me.name = body.name.trim(); me.avatar_initials = me.name.split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase(); }
      if (body.region) { me.region = body.region; me.city = regionInfo(body.region).city; }
      if (body.style) me.style = body.style;
      if (body.skill_level) me.skill_level = body.skill_level;
      if (body.availability) me.availability = body.availability;
      if (body.bio !== undefined) me.bio = body.bio;
      if (body.equipped_badge) me.equipped_badge = body.equipped_badge;
      saveDB();
      return ok({ user: currentUser() });
    }
    if (path === "/api/posts") {
      const me = currentUser();
      const spot = body.spot_id ? DB.spots.find((s) => s.id === Number(body.spot_id)) : null;
      const w = Math.max(0, Number(body.weight_kg || 0));
      const r = Number(body.rarity || 2);
      const isRel = Boolean(body.is_released);
      const cs = body.post_type === "catch" && w > 0 ? Engine.catchScore(w, r, spot?.spot_type === "natural", isRel) : 0;
      const ev = String(body.evidence_note || "").trim();
      const ver = IS_V2 ? (body.post_type === "catch" && w > 0 ? (ev ? "verified" : "pending") : "none") : "verified";
      const reg = body.region || me.region;
      const post = {
        id: nextId("posts"), angler_id: me.id, angler_name: me.name, angler_handle: me.handle, angler_badge: me.equipped_badge,
        avatar_initials: me.avatar_initials, avatar_color: me.avatar_color, region: reg, city: regionInfo(reg).city,
        post_type: body.post_type || "catch", title: body.title, content: body.content,
        spot_id: spot?.id || null, spot_name: spot?.name || "", fish_species: body.fish_species || "",
        weight_kg: w, rarity: r, technique: body.technique || me.style, is_released: isRel ? 1 : 0, catch_score: cs,
        verification_status: ver, evidence_note: ev, verified_at: ver === "verified" ? nowStr() : null,
        accent_theme: "emerald", likes_count: 0, liked_by_me: 0, created_at: nowStr(),
      };
      DB.posts.push(post);
      const notes = [];
      let pts = 25, xp = 40;
      if (body.post_type === "catch" && w > 0) {
        if (ver === "verified") { pts += Math.min(120, Math.floor(cs / 12)); xp += Math.min(250, Math.floor(cs / 5)); }
        else { pts = 15; xp = 20; notes.push("Chiến tích đang chờ xác thực minh chứng."); }
        const u = DB.anglers.find((a) => a.is_current);
        u.total_weight_kg += w; u.catch_count += 1; u.biggest_fish_kg = Math.max(u.biggest_fish_kg, w);
        if (w >= 5) notes.push(...bumpQuest("catch_5kg", 1));
        if (isRel) { const b = unlockBadge("eco_hero"); if (b) notes.push(b); }
      } else if (body.post_type === "tip") { pts = 45; xp = 65; notes.push(...bumpQuest("share_tip", 1)); }
      addPoints(pts, `Đăng bài: ${post.title.slice(0, 36)}`, "Cộng đồng", xp, ver !== "pending");
      saveDB();
      return ok({ post: { ...post, comments: [] }, points_earned: pts, xp_earned: xp, notes, user: currentUser() });
    }
    let m = path.match(/^\/api\/posts\/(\d+)\/verify$/);
    if (m) {
      const p = DB.posts.find((x) => x.id === Number(m[1]));
      if (!p) return fail("Không tìm thấy bài", 404);
      const wasPend = p.verification_status === "pending";
      p.verification_status = "verified"; p.evidence_note = body.evidence_note || "Đã bổ sung minh chứng"; p.verified_at = nowStr();
      let pb = 0, xb = 0;
      if (wasPend && p.catch_score > 0) { pb = Math.min(120, Math.floor(p.catch_score / 12)); xb = Math.min(250, Math.floor(p.catch_score / 5)); addPoints(pb, `Xác thực: ${p.title.slice(0, 30)}`, "Xác thực", xb, true); }
      saveDB();
      return ok({ points_bonus: pb, xp_bonus: xb, user: currentUser() });
    }
    m = path.match(/^\/api\/posts\/(\d+)\/like$/);
    if (m) {
      const p = DB.posts.find((x) => x.id === Number(m[1]));
      p.liked_by_me = p.liked_by_me ? 0 : 1;
      p.likes_count = Math.max(0, p.likes_count + (p.liked_by_me ? 1 : -1));
      const notes = p.liked_by_me ? bumpQuest("like_3", 1) : [];
      if (p.liked_by_me) addPoints(5, "Thích bài chia sẻ", "Cộng đồng", 5);
      saveDB();
      return ok({ liked: Boolean(p.liked_by_me), likes_count: p.likes_count, notes, user: currentUser() });
    }
    m = path.match(/^\/api\/posts\/(\d+)\/comments$/);
    if (m) {
      const me = currentUser();
      const comment = { id: nextId("post_comments"), post_id: Number(m[1]), angler_name: me.name, avatar_initials: me.avatar_initials, avatar_color: me.avatar_color, content: body.content, created_at: nowStr() };
      DB.post_comments.push(comment);
      addPoints(10, "Bình luận giao lưu", "Cộng đồng", 12);
      saveDB();
      return ok({ comment, user: currentUser() });
    }
    if (path === "/api/meetups") {
      const me = currentUser();
      const spot = DB.spots.find((s) => s.id === Number(body.spot_id));
      const mt = {
        id: nextId("meetups"), title: body.title, buddy_id: body.buddy_id || null, buddy_name: body.buddy_name || "Mở cho cộng đồng",
        creator_name: me.name, region: spot?.region || me.region, spot_id: spot?.id || null, spot_name: spot?.name || "Chưa chọn",
        meet_date: body.meet_date || todayStr(3), time_slot: body.time_slot || META.time_slots[0],
        note: body.note || "Đi câu cuối tuần!", status: "pending", participants_count: 1, is_mine: 1, created_at: nowStr(),
      };
      DB.meetups.push(mt);
      addPoints(25, `Tạo lịch hẹn: ${mt.title}`, "Kết nối bạn", 35);
      const notes = bumpQuest("make_meetup", 1);
      saveDB();
      return ok({ meetup: mt, notes, user: currentUser() });
    }
    m = path.match(/^\/api\/meetups\/(\d+)\/status$/);
    if (m) {
      const mt = DB.meetups.find((x) => x.id === Number(m[1]));
      if (mt) {
        if (body.status === "confirmed" && mt.status !== "confirmed") { mt.participants_count += 1; addPoints(20, `Xác nhận hẹn: ${mt.title}`, "Kết nối bạn", 30); }
        mt.status = body.status;
      }
      saveDB();
      return ok({ notes: [], user: currentUser() });
    }
    if (path === "/api/trips") {
      const spot = DB.spots.find((s) => s.id === Number(body.spot_id));
      const lg = { id: nextId("trip_logs"), trip_date: body.trip_date || todayStr(), time_slot: body.time_slot, duration_hours: Number(body.duration_hours || 3), spot_id: spot?.id || null, spot_name: spot?.name || "Điểm tự nhiên", weather: body.weather, bait_type: body.bait_type, technique: body.technique, fish_count: Number(body.fish_count || 0), total_weight_kg: Number(body.total_weight_kg || 0), biggest_fish_kg: Number(body.biggest_fish_kg || 0), note: body.note || "", created_at: nowStr() };
      DB.trip_logs.push(lg);
      addPoints(30, `Ghi nhật ký câu (${lg.spot_name})`, "Nhật ký", 45);
      const notes = bumpQuest("log_trip", 1);
      saveDB();
      return ok({ log: lg, notes, user: currentUser() });
    }
    m = path.match(/^\/api\/trips\/(\d+)\/delete$/);
    if (m) {
      DB.trip_logs = DB.trip_logs.filter((x) => x.id !== Number(m[1]));
      saveDB();
      return ok({});
    }
    if (path === "/api/spots") {
      const ri = regionInfo(body.region || "nam");
      const s = {
        id: nextId("spots"), name: body.name, region: body.region || "nam", city: ri.city, address: body.address || ri.city,
        spot_type: body.spot_type === "natural" ? "natural" : "service", lat: ri.lat + (Math.random() - 0.5) * 0.15, lng: ri.lng + (Math.random() - 0.5) * 0.15,
        ticket_price: body.ticket_price || "150.000đ / ca", fish_types: body.fish_types || "Tra, Chép", open_hours: "06:00 - 21:00",
        phone: "Cập nhật sau", sponsored: 0, crowd_level: Number(body.crowd_level || 2), quiet_level: Number(body.quiet_level || 4),
        needs_tags: Array.isArray(body.needs_tags) ? body.needs_tags.join(",") : (body.needs_tags || ""),
        fish_density: 4.2, ticket_value: 4.2, service_score: 4.2, space_score: 4.2, review_count: 0, checkins_count: 0, description: body.description || "Điểm câu cộng đồng.",
      };
      DB.spots.push(s);
      addPoints(40, `Thêm điểm câu: ${s.name}`, "Bản đồ", 60);
      saveDB();
      return ok({ spot_id: s.id, spot: serializeSpot(s, ri.lat, ri.lng), user: currentUser() });
    }
    m = path.match(/^\/api\/spots\/(\d+)\/checkin$/);
    if (m) {
      const s = DB.spots.find((x) => x.id === Number(m[1]));
      s.checkins_count += 1;
      DB.anglers.find((a) => a.is_current).checkins_count += 1;
      addPoints(35, `Check-in tại ${s.name}`, "Check-in", 50);
      const notes = bumpQuest("checkin_3", 1);
      saveDB();
      return ok({ points_earned: 35, distinct_checkins: DB.anglers.find((a) => a.is_current).checkins_count, notes, user: currentUser() });
    }
    m = path.match(/^\/api\/spots\/(\d+)\/reviews$/);
    if (m) {
      const s = DB.spots.find((x) => x.id === Number(m[1]));
      const me = currentUser();
      DB.spot_reviews.push({ id: nextId("spot_reviews"), spot_id: s.id, angler_id: me.id, angler_name: me.name, fish_density: Number(body.fish_density || 4), ticket_value: Number(body.ticket_value || 4), service_score: Number(body.service_score || 4), space_score: Number(body.space_score || 4), crowd_level: Number(body.crowd_level || 2), quiet_level: Number(body.quiet_level || 4), comment: body.comment, created_at: nowStr() });
      const n = s.review_count;
      s.fish_density = Math.round(((s.fish_density * n + Number(body.fish_density || 4)) / (n + 1)) * 100) / 100;
      s.ticket_value = Math.round(((s.ticket_value * n + Number(body.ticket_value || 4)) / (n + 1)) * 100) / 100;
      s.service_score = Math.round(((s.service_score * n + Number(body.service_score || 4)) / (n + 1)) * 100) / 100;
      s.space_score = Math.round(((s.space_score * n + Number(body.space_score || 4)) / (n + 1)) * 100) / 100;
      if (IS_V2) { s.crowd_level = Number(body.crowd_level || s.crowd_level); s.quiet_level = Math.round(((s.quiet_level * n + Number(body.quiet_level || 4)) / (n + 1)) * 10) / 10; }
      s.review_count = n + 1;
      addPoints(30, `Đánh giá ${s.name}`, "Đánh giá", 40);
      const msg = unlockBadge("critic");
      saveDB();
      return ok({ spot: serializeSpot(s, s.lat, s.lng), notes: msg ? [msg] : [], user: currentUser() });
    }
    m = path.match(/^\/api\/quests\/(\d+)\/claim$/);
    if (m) {
      const qst = DB.quests.find((x) => x.id === Number(m[1]));
      qst.claimed = 1;
      addPoints(qst.reward_points, `Hoàn thành: ${qst.title}`, "Nhiệm vụ", qst.reward_xp);
      saveDB();
      return ok({ reward_points: qst.reward_points, reward_xp: qst.reward_xp, user: currentUser() });
    }
    m = path.match(/^\/api\/quests\/(\d+)\/hide$/);
    if (m) {
      const qst = DB.quests.find((x) => x.id === Number(m[1]));
      qst.hidden = body.hidden ? 1 : 0;
      saveDB();
      return ok({ hidden: Boolean(qst.hidden) });
    }
    m = path.match(/^\/api\/livestreams\/(\d+)\/chat$/);
    if (m) {
      const msg = { id: nextId("live_messages"), stream_id: Number(m[1]), sender_name: currentUser().name, content: body.content, created_at: nowStr() };
      DB.live_messages.push(msg);
      saveDB();
      return ok({ message: msg });
    }
    if (path === "/api/groups") {
      const me = currentUser();
      const g = { id: nextId("chat_groups"), name: body.name, description: body.description || "Nhóm giao lưu.", region: body.region || me.region, style: body.style || "Câu Đài", is_private: body.is_private ? 1 : 0, member_count: 1, joined: 1, invite_code: body.is_private ? (body.invite_code || "LH2026") : null };
      DB.chat_groups.push(g);
      DB.group_messages.push({ id: nextId("group_messages"), group_id: g.id, sender_name: me.name, avatar_initials: me.avatar_initials, avatar_color: me.avatar_color, content: `Chào mừng mọi người đến với ${g.name}!`, is_mine: 1, created_at: nowStr() });
      saveDB();
      return ok({ group: g, group_id: g.id, user: currentUser() });
    }
    m = path.match(/^\/api\/groups\/(\d+)\/join$/);
    if (m) {
      const g = DB.chat_groups.find((x) => x.id === Number(m[1]));
      if (g.is_private && !g.joined && String(body.invite_code || "").trim().toUpperCase() !== (g.invite_code || "").toUpperCase()) {
        return fail(`Mã mời không đúng! (Gợi ý demo: ${g.invite_code})`, 403);
      }
      g.joined = 1; g.member_count += 1;
      saveDB();
      return ok({ group: g, user: currentUser() });
    }
    m = path.match(/^\/api\/groups\/(\d+)\/messages$/);
    if (m) {
      const me = currentUser();
      const msg = { id: nextId("group_messages"), group_id: Number(m[1]), sender_name: me.name, avatar_initials: me.avatar_initials, avatar_color: me.avatar_color, content: body.content, is_mine: 1, created_at: nowStr() };
      DB.group_messages.push(msg);
      saveDB();
      return ok({ message: msg });
    }
    if (path === "/api/shop/checkout") {
      let sub = 0, pts = 0; const parts = [];
      for (const it of body.items || []) {
        const p = DB.shop_products.find((x) => x.id === Number(it.product_id));
        if (p) { sub += p.price_vnd * (it.qty || 1); pts += p.points_bonus * (it.qty || 1); parts.push(`${p.name} x${it.qty || 1}`); }
      }
      let fin = sub, used = null;
      if (body.voucher_code) {
        const mv = DB.my_vouchers.find((v) => v.code.toUpperCase() === body.voucher_code.toUpperCase() && v.status === "active");
        if (mv) { fin = Engine.applyVoucher(sub, mv.discount_percent, mv.max_discount_vnd); mv.status = "used"; used = mv.code; }
      }
      const ocode = randCode("ORD-", 6);
      DB.shop_orders.push({ id: nextId("shop_orders"), order_code: ocode, items_summary: parts.join("; "), original_total: sub, discount_amount: sub - fin, final_total: fin, voucher_code: used, points_earned: pts, created_at: nowStr() });
      addPoints(pts, `Thưởng đơn ${ocode}`, "Cửa hàng", pts);
      saveDB();
      return ok({ order_code: ocode, original_total: sub, discount_amount: sub - fin, final_total: fin, points_earned: pts, user: currentUser() });
    }
    m = path.match(/^\/api\/tournaments\/(\d+)\/join$/);
    if (m) {
      const t = DB.tournaments.find((x) => x.id === Number(m[1]));
      if (t && !t.joined) { t.joined = 1; t.participants_count += 1; DB.tournament_entries.push({ id: nextId("tournament_entries"), tournament_id: t.id, angler_name: currentUser().name, region: currentUser().region, total_weight_kg: 0, fish_count: 0, biggest_fish_kg: 0, score: 0, is_me: 1 }); addPoints(40, `Đăng ký ${t.title}`, "Giải đấu", 50); }
      saveDB();
      return ok({ notes: bumpQuest("join_comp", 1), user: currentUser() });
    }
    m = path.match(/^\/api\/tournaments\/(\d+)\/submit$/);
    if (m) {
      const tid = Number(m[1]), w = Number(body.weight_kg || 0);
      let e = DB.tournament_entries.find((x) => x.tournament_id === tid && x.is_me);
      if (!e) { e = { id: nextId("tournament_entries"), tournament_id: tid, angler_name: currentUser().name, region: currentUser().region, total_weight_kg: w, fish_count: 1, biggest_fish_kg: w, score: 0, is_me: 1 }; DB.tournament_entries.push(e); }
      else { e.total_weight_kg = Math.round((e.total_weight_kg + w) * 100) / 100; e.fish_count += 1; e.biggest_fish_kg = Math.max(e.biggest_fish_kg, w); }
      e.score = Engine.tournamentScore(e.total_weight_kg, e.fish_count, e.biggest_fish_kg);
      addPoints(35, `Ghi nhận cá ${w}kg tại giải đấu`, "Giải đấu", 60);
      saveDB();
      return ok({ score: e.score, notes: [], user: currentUser() });
    }
    m = path.match(/^\/api\/vouchers\/(\d+)\/redeem$/);
    if (m) {
      const v = DB.vouchers.find((x) => x.id === Number(m[1]));
      const me = currentUser();
      if (!v || v.stock <= 0) return fail("Ưu đãi đã hết.");
      if (me.loyalty_points < v.points_cost) return fail("Chưa đủ điểm.");
      const code = randCode("LH-", 6);
      v.stock -= 1;
      DB.my_vouchers.push({ id: nextId("my_vouchers"), voucher_id: v.id, code, title: v.title, partner_name: v.partner_name, discount_percent: v.discount_percent, max_discount_vnd: v.max_discount_vnd, status: "active", redeemed_at: nowStr(), expires_at: todayStr(v.expiry_days) });
      addPoints(-v.points_cost, `Đổi mã ${code}`, "Đổi thưởng");
      saveDB();
      return ok({ code, user: currentUser() });
    }
    m = path.match(/^\/api\/vouchers\/mine\/(\d+)\/use$/);
    if (m) {
      const mv = DB.my_vouchers.find((x) => x.id === Number(m[1]));
      if (mv) mv.status = "used";
      saveDB();
      return ok({});
    }
    if (path === "/api/engine/simulate") {
      const w = Number(body.weight_kg || 5), r = Number(body.rarity || 2);
      const isN = Boolean(body.is_natural), isR = Boolean(body.is_released);
      const base = Engine.catchScore(w, r, false, false);
      return ok({
        backend: "browser-demo",
        base_score: base,
        natural_bonus: isN ? Math.round(base * 0.25) : 0,
        release_bonus: isR ? Math.round(base * 0.2) : 0,
        catch_score: Engine.catchScore(w, r, isN, isR),
        tournament_score: Engine.tournamentScore(w * 2.5, 3, w),
        final_price_vnd: Engine.applyVoucher(Number(body.price_vnd || 300000), Number(body.discount_percent || 25), Number(body.max_discount_vnd || 100000)),
      });
    }
    return fail("Endpoint POST không tồn tại", 404);
  }

  // Intercept fetch("/api/...") transparently
  const origFetch = window.fetch.bind(window);
  window.fetch = async function (input, init) {
    const url = typeof input === "string" ? input : input.url;
    if (url && url.startsWith("/api/")) {
      const method = ((init && init.method) || "GET").toUpperCase();
      let body = {};
      if (init && init.body) {
        try { body = JSON.parse(init.body); } catch {}
      }
      const res = handle(method, url, body);
      return new Response(JSON.stringify(res.data), {
        status: res.status,
        headers: { "Content-Type": "application/json; charset=utf-8" },
      });
    }
    return origFetch(input, init);
  };

  // Add compact floating switcher & reset badge for demo visitors
  document.addEventListener("DOMContentLoaded", () => {
    const bar = document.createElement("div");
    bar.style.cssText = "position:fixed;bottom:14px;left:14px;z-index:99;display:flex;gap:6px;background:rgba(6,19,26,0.92);border:1px solid rgba(94,234,212,0.35);padding:6px 9px;border-radius:999px;font-family:system-ui,sans-serif;font-size:12px;box-shadow:0 8px 24px rgba(0,0,0,0.4)";
    bar.innerHTML = `
      <a href="../index.html" style="color:#93b0b8;text-decoration:none;padding:3px 7px">← So sánh</a>
      <a href="../v1/index.html" style="color:${IS_V2 ? "#cbd5e1" : "#04211e"};background:${IS_V2 ? "transparent" : "#14b8a6"};font-weight:700;text-decoration:none;padding:3px 9px;border-radius:999px">v1</a>
      <a href="../v2/index.html" style="color:${IS_V2 ? "#241300" : "#cbd5e1"};background:${IS_V2 ? "#f59e0b" : "transparent"};font-weight:700;text-decoration:none;padding:3px 9px;border-radius:999px">v2</a>
      <button onclick="window.LH_RESET_DEMO()" title="Đưa dữ liệu mô phỏng về ban đầu" style="background:rgba(255,255,255,0.08);color:#e2e8f0;border:none;border-radius:999px;padding:3px 8px;cursor:pointer;font-size:11px">↻ Reset</button>`;
    document.body.appendChild(bar);
  });
})();
