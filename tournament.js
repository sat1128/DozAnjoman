// === سیستم تورنومنت (جام حذفی) ===
const tourState = {
  code: null,
  ref: null,
  data: null,
  selectedSize: 4,
};

function openTournamentScreen() {
  els.lobby.classList.remove("active");
  $("screen-tournament").classList.add("active");
  showTourSetup();
}

function leaveTournamentScreen() {
  if (tourState.ref) {
    tourState.ref.off();
    tourState.ref = null;
  }
  tourState.code = null;
  tourState.data = null;
  $("screen-tournament").classList.remove("active");
  els.lobby.classList.add("active");
}

function showTourSetup() {
  $("tour-setup-view").classList.remove("hidden");
  $("tour-active-view").classList.add("hidden");
  $("tour-badge").textContent = "🏆 تورنومنت";
  $("btn-share-tour").classList.add("hidden");
}

async function createTournament() {
  const code = String(Math.floor(1000 + Math.random() * 9000));
  const name = getPlayerName();
  await db.ref(`tournaments/${code}`).set({
    size: tourState.selectedSize,
    status: "waiting",
    hostId: USER_ID,
    createdAt: Date.now(),
    players: {
      [USER_ID]: { id: USER_ID, name, joinedAt: Date.now() },
    },
  });
  attachTournament(code);
}

async function joinTournament(code) {
  const clean = String(code).replace(/^T/i, "").trim();
  if (!/^\d{4}$/.test(clean)) {
    alert("کد تورنومنت باید دقیقاً ۴ رقم باشد.");
    return;
  }
  const ref = db.ref(`tournaments/${clean}`);
  const snap = await ref.once("value");
  if (!snap.exists()) {
    alert("تورنومنتی با این کد پیدا نشد!");
    return;
  }

  const data = snap.val();
  const players = data.players || {};

  if (!players[USER_ID] && data.status === "waiting") {
    const count = Object.keys(players).length;
    if (count < data.size) {
      await ref.child(`players/${USER_ID}`).set({
        id: USER_ID,
        name: getPlayerName(),
        joinedAt: Date.now(),
      });
      if (count + 1 === data.size) {
        const updatedSnap = await ref.child("players").once("value");
        await startTournamentBracket(ref, data.size, updatedSnap.val());
      }
    }
  }
  attachTournament(clean);
}

async function startTournamentBracket(ref, size, playersObj) {
  const list = Object.values(playersObj).sort(() => Math.random() - 0.5);
  const matches = {};

  if (size === 4) {
    matches.r1_m1 = { round: 1, title: "نیمه‌نهایی ۱", p1: list[0], p2: list[1], winner: null, nextMatch: "r2_m1", nextSlot: "p1" };
    matches.r1_m2 = { round: 1, title: "نیمه‌نهایی ۲", p1: list[2], p2: list[3], winner: null, nextMatch: "r2_m1", nextSlot: "p2" };
    matches.r2_m1 = { round: 2, title: "فینال 🏆", p1: null, p2: null, winner: null, nextMatch: "CHAMPION", nextSlot: null };
  } else {
    matches.r1_m1 = { round: 1, title: "یک‌چهارم ۱", p1: list[0], p2: list[1], winner: null, nextMatch: "r2_m1", nextSlot: "p1" };
    matches.r1_m2 = { round: 1, title: "یک‌چهارم ۲", p1: list[2], p2: list[3], winner: null, nextMatch: "r2_m1", nextSlot: "p2" };
    matches.r1_m3 = { round: 1, title: "یک‌چهارم ۳", p1: list[4], p2: list[5], winner: null, nextMatch: "r2_m2", nextSlot: "p1" };
    matches.r1_m4 = { round: 1, title: "یک‌چهارم ۴", p1: list[6], p2: list[7], winner: null, nextMatch: "r2_m2", nextSlot: "p2" };
    matches.r2_m1 = { round: 2, title: "نیمه‌نهایی ۱", p1: null, p2: null, winner: null, nextMatch: "r3_m1", nextSlot: "p1" };
    matches.r2_m2 = { round: 2, title: "نیمه‌نهایی ۲", p1: null, p2: null, winner: null, nextMatch: "r3_m1", nextSlot: "p2" };
    matches.r3_m1 = { round: 3, title: "فینال 🏆", p1: null, p2: null, winner: null, nextMatch: "CHAMPION", nextSlot: null };
  }

  await ref.update({ status: "playing", matches });
}

function attachTournament(code) {
  if (tourState.ref) tourState.ref.off();
  tourState.code = code;
  tourState.ref = db.ref(`tournaments/${code}`);

  els.lobby.classList.remove("active");
  $("screen-tournament").classList.add("active");
  $("tour-setup-view").classList.add("hidden");
  $("tour-active-view").classList.remove("hidden");
  $("tour-badge").textContent = `جام #${code}`;
  $("btn-share-tour").classList.remove("hidden");

  tourState.ref.on("value", (snap) => {
    if (!snap.exists()) return;
    tourState.data = snap.val();
    renderTournament();
  });
}

function renderTournament() {
  const data = tourState.data;
  if (!data) return;

  const players = Object.values(data.players || {});
  const waitBox = $("tour-waiting-box");
  const bracketBox = $("tour-bracket-box");
  const champBox = $("tour-champion-box");

  if (data.status === "waiting") {
    waitBox.classList.remove("hidden");
    bracketBox.classList.add("hidden");
    champBox.classList.add("hidden");
    $("tour-status-text").textContent = `⏳ منتظر تکمیل ظرفیت (${players.length} از ${data.size} نفر)`;
    $("tour-players-list").innerHTML = players
      .map((p, i) => `<div class="lb-row"><span>${i + 1}. ${escapeHtml(p.name)}</span><span>✅ آماده</span></div>`)
      .join("");
  } else {
    waitBox.classList.add("hidden");
    bracketBox.classList.remove("hidden");

    if (data.status === "finished" && data.champion) {
      champBox.classList.remove("hidden");
      $("tour-champion-name").textContent = data.champion.name;
      $("tour-status-text").textContent = "🎉 تورنومنت به پایان رسید!";
    } else {
      champBox.classList.add("hidden");
      $("tour-status-text").textContent = "🔥 تورنومنت در حال برگزاری است!";
    }

    const matches = data.matches || {};
    const orderedKeys = Object.keys(matches).sort();
    $("tour-bracket").innerHTML = orderedKeys
      .map((mId) => {
        const m = matches[mId];
        const p1Name = m.p1 ? escapeHtml(m.p1.name) : "در انتظار...";
        const p2Name = m.p2 ? escapeHtml(m.p2.name) : "در انتظار...";
        const wId = m.winner?.id;
        const canPlay = m.p1 && m.p2 && !wId;
        const isMyMatch = canPlay && (m.p1.id === USER_ID || m.p2.id === USER_ID);

        let btnHtml = "";
        if (isMyMatch) {
          btnHtml = `<button class="btn btn-primary tour-play-btn" onclick="enterTourMatch('${mId}')">🎮 ورود به بازی</button>`;
        } else if (canPlay) {
          btnHtml = `<button class="btn btn-secondary tour-play-btn" onclick="enterTourMatch('${mId}')">👁️ تماشا</button>`;
        } else if (wId) {
          btnHtml = `<span class="tour-done-tag">برنده: ${escapeHtml(m.winner.name)} 🏆</span>`;
        }

        return `
          <div class="match-card ${isMyMatch ? "my-match" : ""}">
            <div class="match-title">${m.title}</div>
            <div class="match-players">
              <span class="${wId && wId === m.p1?.id ? "winner-text" : ""}">🔴 ${p1Name}</span>
              <span class="vs-small">VS</span>
              <span class="${wId && wId === m.p2?.id ? "winner-text" : ""}">🟡 ${p2Name}</span>
            </div>
            ${btnHtml}
          </div>`;
      })
      .join("");
  }
}

window.enterTourMatch = function (matchId) {
  const m = tourState.data?.matches?.[matchId];
  if (!m || !m.p1 || !m.p2) return;
  startTournamentMatch(tourState.code, matchId, m);
};

async function onTournamentMatchFinished(tourCode, matchId, winnerRole) {
  const mRef = db.ref(`tournaments/${tourCode}/matches/${matchId}`);
  const snap = await mRef.once("value");
  const m = snap.val();
  if (!m || m.winner) return;

  const winner = winnerRole === 1 ? m.p1 : m.p2;
  const loser = winnerRole === 1 ? m.p2 : m.p1;
  await mRef.update({ winner });

  if (m.nextMatch === "CHAMPION") {
    await db.ref(`tournaments/${tourCode}`).update({
      status: "finished",
      champion: winner,
      runnerUp: loser,
    });
  } else {
    await db.ref(`tournaments/${tourCode}/matches/${m.nextMatch}/${m.nextSlot}`).set(winner);
  }
}

function shareTournamentLink() {
  if (!tourState.code) return;
  const directUrl = `${TELEGRAM_APP_LINK}?startapp=T${tourState.code}`;
  const shareText = `بیا توی تورنومنت دوز چهارتایی! 🏆\nکد تورنومنت: ${tourState.code}`;
  const tgShare = `https://t.me/share/url?url=${encodeURIComponent(directUrl)}&text=${encodeURIComponent(shareText)}`;
  if (tg?.openTelegramLink) tg.openTelegramLink(tgShare);
  else {
    navigator.clipboard?.writeText(directUrl);
    alert(`لینک تورنومنت کپی شد:\n${directUrl}`);
  }
}

function initTournamentEvents() {
  $("btn-open-tournament").addEventListener("click", openTournamentScreen);
  $("btn-leave-tournament").addEventListener("click", leaveTournamentScreen);
  $("btn-create-tour").addEventListener("click", createTournament);
  $("btn-join-tour").addEventListener("click", () => joinTournament($("tour-code-input").value));
  $("btn-share-tour").addEventListener("click", shareTournamentLink);

  document.querySelectorAll(".tour-size-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      tourState.selectedSize = Number(btn.dataset.size);
      document.querySelectorAll(".tour-size-btn").forEach((b) => b.classList.remove("selected"));
      btn.classList.add("selected");
    });
  });
}
