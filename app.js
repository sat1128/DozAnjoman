// === تنظیمات ثابت (ورژن ۴.۵) ===
const ROWS = 6;
const COLS = 7;
const TURN_SECONDS = 25;
const REMATCH_SECONDS = 10;
const EMPTY_BOARD = "0".repeat(ROWS * COLS);

const RANKS = [
  { name: "برنز", icon: "🥉", min: 0 },
  { name: "نقره", icon: "🥈", min: 50 },
  { name: "طلا", icon: "🥇", min: 150 },
  { name: "پلاتینیوم", icon: "💎", min: 350 },
  { name: "استاد بزرگ", icon: "👑", min: 700 },
];

const tg = window.Telegram ? window.Telegram.WebApp : null;
if (tg) { tg.ready(); tg.expand(); }

const tgUser = tg?.initDataUnsafe?.user;
const USER_ID = tgUser ? String(tgUser.id) : (localStorage.getItem("doz_uid") || (() => {
  const id = "guest_" + Math.random().toString(36).slice(2, 9);
  localStorage.setItem("doz_uid", id);
  return id;
})());

const prefs = {
  theme: localStorage.getItem("doz_theme") || "neon",
  skin: localStorage.getItem("doz_skin") || "classic",
  sound: localStorage.getItem("doz_sound") !== "false",
  haptic: localStorage.getItem("doz_haptic") !== "false",
};

let myProfile = {
  name: tgUser?.first_name || localStorage.getItem("doz_name") || "بازیکن",
  points: 0, wins: 0, losses: 0, draws: 0, streak: 0, bestStreak: 0,
};

const state = {
  mode: null, aiLevel: "medium", roomCode: null, myRole: 0, timed: true,
  selectedStarter: "1", boardStr: EMPTY_BOARD, lastMoveIdx: -1, turn: 1, startingTurn: 1,
  status: "waiting", winner: 0, winCells: [],
  p1Name: "بازیکن ۱", p2Name: "در انتظار...", scores: { p1: 0, p2: 0 },
  roomRef: null, timerInterval: null, rematchInterval: null, timeLeft: TURN_SECONDS,
  lastReactionTime: 0, matchQueueRef: null, isQuickMatchHost: false,
  aiThinking: false, resultRecorded: false, tourInfo: null,
  lbGame: "all", lbPeriod: "daily",
};

const $ = (id) => document.getElementById(id);
const els = {
  lobby: $("screen-lobby"), game: $("screen-game"), greeting: $("user-greeting"),
  nameInput: $("player-name-input"), roomInput: $("room-code-input"),
  quickStatus: $("quick-match-status"), board: $("board"),
  roomBadge: $("room-badge"), specBadge: $("spectator-badge"),
  shareBtn: $("btn-share-room"), p1Name: $("p1-name"), p2Name: $("p2-name"),
  p1Score: $("p1-score"), p2Score: $("p2-score"), p1Card: $("p1-card"), p2Card: $("p2-card"),
  timerText: $("timer-text"), timerFill: $("timer-bar-fill"), turnStatus: $("turn-status"),
  liveLayer: $("live-reactions-layer"), gameOver: $("game-over-overlay"),
  viewBoardBar: $("view-board-bar"),
  winnerEmoji: $("winner-emoji"), winnerTitle: $("winner-title"), winnerSub: $("winner-subtitle"),
  pointsBadge: $("points-earned-badge"), rematchBtn: $("btn-rematch"), backLobbyBtn: $("btn-back-lobby"),
  settingsModal: $("settings-modal"), profileModal: $("profile-modal"),
  lbModal: $("leaderboard-modal"), lbList: $("lb-list"),
  recentModal: $("recent-modal"), recentList: $("recent-list"),
  toggleSound: $("toggle-sound"), toggleHaptic: $("toggle-haptic"),
};

function getPeriodKeys() {
  const now = new Date();
  const y = now.getFullYear(), m = String(now.getMonth() + 1).padStart(2, "0"), d = String(now.getDate()).padStart(2, "0");
  const start = new Date(y, 0, 1);
  const week = String(Math.ceil((Math.floor((now - start) / 86400000) + start.getDay() + 1) / 7)).padStart(2, "0");
  return { daily: `${y}-${m}-${d}`, weekly: `${y}-W${week}`, monthly: `${y}-${m}` };
}

function getRankInfo(points) {
  let idx = 0;
  for (let i = RANKS.length - 1; i >= 0; i--) if (points >= RANKS[i].min) { idx = i; break; }
  const current = RANKS[idx], next = RANKS[idx + 1] || null;
  const progress = next ? Math.min(100, Math.round(((points - current.min) / (next.min - current.min)) * 100)) : 100;
  return { current, next, progress };
}

function loadMyProfile() {
  db.ref(`players/${USER_ID}`).on("value", (snap) => {
    if (snap.exists()) myProfile = { ...myProfile, ...snap.val() };
    renderProfileUI();
  });
}

function renderProfileUI() {
  const { current, next, progress } = getRankInfo(myProfile.points || 0);
  const total = (myProfile.wins || 0) + (myProfile.losses || 0) + (myProfile.draws || 0);
  const winRate = total ? Math.round(((myProfile.wins || 0) / total) * 100) : 0;

  $("lobby-rank-icon").textContent = current.icon;
  $("lobby-rank-name").textContent = current.name;
  $("lobby-points").textContent = `${myProfile.points || 0} امتیاز`;
  $("prof-rank-icon").textContent = current.icon;
  $("prof-name").textContent = getPlayerName();
  $("prof-rank-badge").textContent = `${current.name} • ${myProfile.points || 0} امتیاز`;
  $("prof-rank-fill").style.width = `${progress}%`;
  $("prof-next-rank").textContent = next ? `${next.min - (myProfile.points || 0)} امتیاز تا ${next.name} ${next.icon}` : "به بالاترین سطح رسیدی! 👑";
  $("stat-games").textContent = total;
  $("stat-winrate").textContent = `${winRate}%`;
  $("stat-wins").textContent = myProfile.wins || 0;
  $("stat-streak").textContent = `${myProfile.bestStreak || 0} 🔥`;
}

function recordMatchResult(outcome) {
  if (state.myRole === 0 || state.resultRecorded) return 0;
  state.resultRecorded = true;

  let pts = 0;
  if (state.mode === "online") {
    const bonus = state.tourInfo ? 10 : 0;
    pts = (outcome === "win" ? 15 + bonus : outcome === "draw" ? 5 : 2);
  } else {
    if (outcome === "win") pts = state.aiLevel === "hard" ? 8 : state.aiLevel === "medium" ? 4 : 2;
    else if (outcome === "draw") pts = 1;
  }

  const name = getPlayerName();
  const isWin = outcome === "win" ? 1 : 0, isLoss = outcome === "loss" ? 1 : 0, isDraw = outcome === "draw" ? 1 : 0;

  db.ref(`players/${USER_ID}`).transaction((curr) => {
    const p = curr || { points: 0, wins: 0, losses: 0, draws: 0, streak: 0, bestStreak: 0 };
    const newStreak = isWin ? (p.streak || 0) + 1 : 0;
    return {
      name, points: (p.points || 0) + pts, wins: (p.wins || 0) + isWin,
      losses: (p.losses || 0) + isLoss, draws: (p.draws || 0) + isDraw,
      streak: newStreak, bestStreak: Math.max(p.bestStreak || 0, newStreak), updatedAt: Date.now(),
    };
  });

  if (pts > 0) {
    const keys = getPeriodKeys();
    [
      `leaderboards/daily/${keys.daily}/${USER_ID}`,
      `leaderboards/weekly/${keys.weekly}/${USER_ID}`,
      `leaderboards/monthly/${keys.monthly}/${USER_ID}`,
      `gameLeaderboards/connect4/all/${USER_ID}`,
      `gameLeaderboards/connect4/daily/${keys.daily}/${USER_ID}`,
      `gameLeaderboards/connect4/weekly/${keys.weekly}/${USER_ID}`,
      `gameLeaderboards/connect4/monthly/${keys.monthly}/${USER_ID}`,
    ].forEach((path) => db.ref(path).transaction((curr) => ({
      name,
      points: ((curr && curr.points) || 0) + pts,
      wins: ((curr && curr.wins) || 0) + isWin,
    })));
  }

  // ثبت در لیست بازی‌های اخیر (فقط یک بار برای هر بازی)
  if (state.mode === "ai" || state.myRole === 1) {
    const resTxt = state.winner === 3 ? "مساوی" : `برنده: ${state.winner === 1 ? state.p1Name : state.p2Name}`;
    db.ref("recentGames").push({
      game: "connect4",
      gameTitle: "🔴 دوز چهارتایی",
      mode: state.tourInfo ? "تورنومنت" : state.mode === "ai" ? "هوش مصنوعی" : "آنلاین",
      p1: state.p1Name,
      p2: state.p2Name,
      result: resTxt,
      ts: Date.now(),
    });
  }
  return pts;
}

async function loadLeaderboard(period = state.lbPeriod, game = state.lbGame) {
  state.lbPeriod = period;
  state.lbGame = game;
  els.lbList.innerHTML = `<div class="lb-empty">در حال بارگذاری...</div>`;
  const keys = getPeriodKeys();
  let path = "";
  if (game === "all") path = period === "all" ? "players" : `leaderboards/${period}/${keys[period]}`;
  else path = period === "all" ? `gameLeaderboards/${game}/all` : `gameLeaderboards/${game}/${period}/${keys[period]}`;

  try {
    const snap = await db.ref(path).orderByChild("points").limitToLast(50).once("value");
    const items = [];
    snap.forEach((child) => {
      const val = child.val();
      const pts = Number(val?.points || 0);
      if (val && pts > 0) items.push({ id: child.key, name: val.name || "بازیکن", points: pts, wins: Number(val.wins || 0) });
    });
    items.sort((a, b) => (b.points - a.points) || (b.wins - a.wins));
    if (!items.length) {
      els.lbList.innerHTML = `<div class="lb-empty">هنوز کسی توی این بخش امتیازی نگرفته!<br>اولین نفر باش 🚀</div>`;
      return;
    }
    els.lbList.innerHTML = items.slice(0, 30).map((u, idx) => {
      const pos = idx === 0 ? "🥇" : idx === 1 ? "🥈" : idx === 2 ? "🥉" : `${idx + 1}`;
      const isMe = u.id === USER_ID ? "me" : "";
      return `<div class="lb-row ${isMe}"><div class="lb-left"><span class="lb-pos">${pos}</span><div><div class="lb-name">${escapeHtml(u.name)} ${isMe ? "(شما)" : ""}</div><div class="lb-wins">${u.wins} برد</div></div></div><span class="lb-pts">${u.points} امتیاز</span></div>`;
    }).join("");
  } catch (e) { els.lbList.innerHTML = `<div class="lb-empty">خطا در دریافت اطلاعات!</div>`; }
}

async function loadRecentGames() {
  els.recentList.innerHTML = `<div class="lb-empty">در حال بارگذاری...</div>`;
  try {
    const snap = await db.ref("recentGames").limitToLast(25).once("value");
    const items = [];
    snap.forEach((c) => items.push(c.val()));
    items.reverse();
    if (!items.length) { els.recentList.innerHTML = `<div class="lb-empty">هنوز بازی‌ای ثبت نشده!</div>`; return; }
    els.recentList.innerHTML = items.map((g) => {
      const mins = Math.max(1, Math.floor((Date.now() - (g.ts || Date.now())) / 60000));
      const ago = mins < 60 ? `${mins} دقیقه پیش` : `${Math.floor(mins / 60)} ساعت پیش`;
      return `<div class="recent-row"><div class="recent-top"><span>${escapeHtml(g.gameTitle)} • ${escapeHtml(g.mode || "")}</span><span>${ago}</span></div><div class="recent-mid">${escapeHtml(g.p1)} ⚔️ ${escapeHtml(g.p2)}</div><div class="subtitle">${escapeHtml(g.result)}</div></div>`;
    }).join("");
  } catch (e) { els.recentList.innerHTML = `<div class="lb-empty">خطا در دریافت لیست!</div>`; }
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
}

const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
function playTone(freq, duration = 0.09, type = "sine", vol = 0.12) {
  if (!prefs.sound) return;
  if (audioCtx.state === "suspended") audioCtx.resume();
  const osc = audioCtx.createOscillator(), gain = audioCtx.createGain();
  osc.type = type; osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
  gain.gain.setValueAtTime(vol, audioCtx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
  osc.connect(gain); gain.connect(audioCtx.destination);
  osc.start(); osc.stop(audioCtx.currentTime + duration);
}
function playWinSound() { [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => playTone(f, 0.18, "triangle", 0.14), i * 100)); }
function vibrate(type = "light") {
  if (!prefs.haptic || !tg?.HapticFeedback) return;
  if (type === "win") tg.HapticFeedback.notificationOccurred("success");
  else if (type === "error") tg.HapticFeedback.notificationOccurred("error");
  else tg.HapticFeedback.impactOccurred(type);
}

function applyPrefs() {
  document.body.dataset.theme = prefs.theme; document.body.dataset.skin = prefs.skin;
  els.toggleSound.checked = prefs.sound; els.toggleHaptic.checked = prefs.haptic;
  document.querySelectorAll(".theme-option").forEach((b) => b.classList.toggle("selected", b.dataset.theme === prefs.theme));
  document.querySelectorAll(".skin-option").forEach((b) => b.classList.toggle("selected", b.dataset.skin === prefs.skin));
}

function strToGrid(str) {
  const g = [];
  for (let r = 0; r < ROWS; r++) { const row = []; for (let c = 0; c < COLS; c++) row.push(Number(str[r * COLS + c])); g.push(row); }
  return g;
}
function gridToStr(grid) { return grid.flat().join(""); }
function getDropRow(grid, col) { for (let r = ROWS - 1; r >= 0; r--) if (grid[r][col] === 0) return r; return -1; }

function checkWinner(grid) {
  const dirs = [[0, 1], [1, 0], [1, 1], [1, -1]];
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const p = grid[r][c]; if (!p) continue;
      for (const [dr, dc] of dirs) {
        const cells = [[r, c]];
        for (let k = 1; k < 4; k++) {
          const nr = r + dr * k, nc = c + dc * k;
          if (nr >= 0 && nr < ROWS && nc >= 0 && nc < COLS && grid[nr][nc] === p) cells.push([nr, nc]); else break;
        }
        if (cells.length === 4) return { winner: p, cells: cells.map(([rr, cc]) => rr * COLS + cc) };
      }
    }
  }
  if (grid[0].every((v) => v !== 0)) return { winner: 3, cells: [] };
  return { winner: 0, cells: [] };
}

function getPlayerName() {
  const val = els.nameInput.value.trim();
  if (val) { localStorage.setItem("doz_name", val); return val; }
  return tgUser?.first_name || "بازیکن";
}

function buildBoardDOM() {
  els.board.innerHTML = "";
  for (let i = 0; i < ROWS * COLS; i++) {
    const cell = document.createElement("div");
    cell.className = "cell";
    cell.addEventListener("click", () => handleColumnClick(i % COLS));
    els.board.appendChild(cell);
  }
}

function renderGame() {
  els.p1Name.textContent = state.p1Name; els.p2Name.textContent = state.p2Name;
  els.p1Score.textContent = state.scores.p1; els.p2Score.textContent = state.scores.p2;
  els.p1Card.classList.toggle("active-turn", state.status === "playing" && state.turn === 1);
  els.p2Card.classList.toggle("active-turn", state.status === "playing" && state.turn === 2);

  const cells = els.board.children;
  for (let i = 0; i < ROWS * COLS; i++) {
    const val = Number(state.boardStr[i]), cell = cells[i], existing = cell.firstChild;
    if (val === 0) { if (existing) cell.innerHTML = ""; }
    else {
      if (!existing) {
        const disc = document.createElement("div");
        disc.className = `disc p${val}` + (i === state.lastMoveIdx ? " drop" : "");
        cell.appendChild(disc);
      }
      cell.firstChild.classList.toggle("win", state.winCells.includes(i));
    }
  }

  if (state.status === "waiting") els.turnStatus.textContent = "⏳ منتظر ورود حریف... دکمه 📤 بالا رو بزن و دعوتش کن!";
  else if (state.status === "playing") {
    if (state.myRole === 0) els.turnStatus.textContent = `👁️ نوبت ${state.turn === 1 ? state.p1Name : state.p2Name}`;
    else if (state.turn === state.myRole) els.turnStatus.textContent = "🟢 نوبت توئه! یه ستون انتخاب کن";
    else els.turnStatus.textContent = state.mode === "ai" ? "🤖 ربات داره فکر می‌کنه..." : `⏳ نوبت ${state.turn === 1 ? state.p1Name : state.p2Name}...`;
  } else if (state.status === "finished") showGameOverModal();
}

function startRematchCountdown() {
  clearInterval(state.rematchInterval);
  let left = REMATCH_SECONDS;
  els.rematchBtn.disabled = false;
  els.rematchBtn.textContent = `🔄 دست بعدی (${left}s)`;
  state.rematchInterval = setInterval(() => {
    left--;
    if (left <= 0) {
      clearInterval(state.rematchInterval);
      els.rematchBtn.disabled = true;
      els.rematchBtn.textContent = "⏳ فرصت دست بعدی تمام شد";
    } else {
      els.rematchBtn.textContent = `🔄 دست بعدی (${left}s)`;
    }
  }, 1000);
}

function showGameOverModal() {
  const alreadyOpen = !els.gameOver.classList.contains("hidden") || !els.viewBoardBar.classList.contains("hidden");
  if (!alreadyOpen) els.gameOver.classList.remove("hidden");
  const hideRematch = state.myRole === 0 || (state.tourInfo && state.winner !== 3);
  els.rematchBtn.classList.toggle("hidden", hideRematch);
  els.backLobbyBtn.textContent = state.tourInfo ? "🏆 بازگشت به جدول جام" : "🏠 منوی اصلی";
  if (alreadyOpen) return;

  if (!hideRematch) startRematchCountdown();

  if (state.tourInfo && (state.winner === 1 || state.winner === 2)) {
    onTournamentMatchFinished(state.tourInfo.tourCode, state.tourInfo.matchId, state.winner);
  }

  let earned = 0;
  if (state.winner === 3) {
    els.winnerEmoji.textContent = "🤝"; els.winnerTitle.textContent = "مساوی شد!";
    els.winnerSub.textContent = state.tourInfo ? "برای تعیین برنده یه دست دیگه بزنید!" : "عجب رقابت نزدیکی بود!";
    earned = recordMatchResult("draw");
  } else {
    const winnerName = state.winner === 1 ? state.p1Name : state.p2Name;
    if (state.myRole === state.winner) {
      els.winnerEmoji.textContent = "🏆"; els.winnerTitle.textContent = "ایول! بردی!";
      els.winnerSub.textContent = state.tourInfo ? "صعود کردی به مرحله بعد! 🔥" : `امتیاز اتاق: ${state.scores.p1} - ${state.scores.p2}`;
      earned = recordMatchResult("win");
      playWinSound(); vibrate("win"); launchConfetti();
    } else if (state.myRole === 0) {
      els.winnerEmoji.textContent = "🎉"; els.winnerTitle.textContent = `${winnerName} برنده شد!`;
      els.winnerSub.textContent = `امتیاز اتاق: ${state.scores.p1} - ${state.scores.p2}`;
    } else {
      els.winnerEmoji.textContent = "😅"; els.winnerTitle.textContent = `${winnerName} این دست رو برد!`;
      els.winnerSub.textContent = state.tourInfo ? "حذف شدی، ولی دمت گرم!" : "دست بعدی جبران کن!";
      earned = recordMatchResult("loss"); vibrate("error");
    }
  }
  if (earned > 0) { els.pointsBadge.textContent = `+${earned} امتیاز ثبت شد!`; els.pointsBadge.classList.remove("hidden"); }
  else els.pointsBadge.classList.add("hidden");
}

function startTurnTimer() {
  clearInterval(state.timerInterval);
  if (state.status !== "playing" || state.mode === "ai" || !state.timed) {
    els.timerText.textContent = (state.mode === "ai" || !state.timed) ? "∞" : `${TURN_SECONDS}s`;
    els.timerFill.style.width = "100%"; return;
  }
  state.timeLeft = TURN_SECONDS; updateTimerUI();
  state.timerInterval = setInterval(() => {
    state.timeLeft--; updateTimerUI();
    if (state.timeLeft <= 0) {
      clearInterval(state.timerInterval);
      if (state.turn === state.myRole && state.status === "playing") {
        const grid = strToGrid(state.boardStr), validCols = [];
        for (let c = 0; c < COLS; c++) if (getDropRow(grid, c) !== -1) validCols.push(c);
        if (validCols.length) handleColumnClick(validCols[Math.floor(Math.random() * validCols.length)]);
      }
    }
  }, 1000);
}
function updateTimerUI() {
  els.timerText.textContent = `${Math.max(0, state.timeLeft)}s`;
  els.timerFill.style.width = `${(Math.max(0, state.timeLeft) / TURN_SECONDS) * 100}%`;
}

function handleColumnClick(col) {
  if (state.status !== "playing" || state.myRole === 0 || state.turn !== state.myRole || state.aiThinking) return;
  const grid = strToGrid(state.boardStr), row = getDropRow(grid, col);
  if (row === -1) return;
  grid[row][col] = state.myRole;
  const moveIdx = row * COLS + col, newBoardStr = gridToStr(grid), res = checkWinner(grid);
  playTone(320, 0.08, "sine", 0.14); vibrate("medium");

  if (state.mode === "ai") {
    applyLocalMove(newBoardStr, moveIdx, res);
    if (state.status === "playing" && state.turn === 2) { state.aiThinking = true; renderGame(); setTimeout(() => makeAIMove(), 420); }
  } else {
    const updates = { board: newBoardStr, lastMove: moveIdx, turn: state.turn === 1 ? 2 : 1, updatedAt: Date.now() };
    if (res.winner !== 0) {
      updates.status = "finished"; updates.winner = res.winner; updates.winCells = res.cells;
      if (res.winner === 1) updates["scores/p1"] = state.scores.p1 + 1;
      if (res.winner === 2) updates["scores/p2"] = state.scores.p2 + 1;
    }
    state.roomRef.update(updates);
  }
}

function applyLocalMove(newBoardStr, moveIdx, res) {
  state.boardStr = newBoardStr; state.lastMoveIdx = moveIdx;
  if (res.winner !== 0) {
    state.status = "finished"; state.winner = res.winner; state.winCells = res.cells;
    if (res.winner === 1) state.scores.p1++; if (res.winner === 2) state.scores.p2++;
  } else state.turn = state.turn === 1 ? 2 : 1;
  renderGame();
}

function makeAIMove() {
  const grid = strToGrid(state.boardStr), validCols = [];
  for (let c = 0; c < COLS; c++) if (getDropRow(grid, c) !== -1) validCols.push(c);
  if (!validCols.length) return;
  let chosenCol = validCols[0];
  if (state.aiLevel === "easy") chosenCol = validCols[Math.floor(Math.random() * validCols.length)];
  else if (state.aiLevel === "medium") chosenCol = Math.random() < 0.75 ? getBestCol(grid, 2) : validCols[Math.floor(Math.random() * validCols.length)];
  else chosenCol = getBestCol(grid, 5);
  const row = getDropRow(grid, chosenCol); grid[row][chosenCol] = 2;
  const moveIdx = row * COLS + chosenCol, res = checkWinner(grid);
  state.aiThinking = false; playTone(260, 0.08, "sine", 0.12); vibrate("light");
  applyLocalMove(gridToStr(grid), moveIdx, res);
}

function getBestCol(grid, depth) {
  const order = [3, 2, 4, 1, 5, 0, 6]; let bestScore = -Infinity, bestCol = order.find((c) => getDropRow(grid, c) !== -1);
  for (const c of order) {
    const r = getDropRow(grid, c); if (r === -1) continue;
    grid[r][c] = 2; const score = minimax(grid, depth - 1, -Infinity, Infinity, false); grid[r][c] = 0;
    if (score > bestScore) { bestScore = score; bestCol = c; }
  }
  return bestCol;
}

function minimax(grid, depth, alpha, beta, maximizing) {
  const res = checkWinner(grid);
  if (res.winner === 2) return 10000 + depth;
  if (res.winner === 1) return -10000 - depth;
  if (res.winner === 3 || depth === 0) return evaluateGrid(grid);
  const order = [3, 2, 4, 1, 5, 0, 6];
  if (maximizing) {
    let maxEval = -Infinity;
    for (const c of order) {
      const r = getDropRow(grid, c); if (r === -1) continue;
      grid[r][c] = 2; const val = minimax(grid, depth - 1, alpha, beta, false); grid[r][c] = 0;
      maxEval = Math.max(maxEval, val); alpha = Math.max(alpha, val); if (beta <= alpha) break;
    }
    return maxEval;
  } else {
    let minEval = Infinity;
    for (const c of order) {
      const r = getDropRow(grid, c); if (r === -1) continue;
      grid[r][c] = 1; const val = minimax(grid, depth - 1, alpha, beta, true); grid[r][c] = 0;
      minEval = Math.min(minEval, val); beta = Math.min(beta, val); if (beta <= alpha) break;
    }
    return minEval;
  }
}

function evaluateGrid(grid) {
  let score = 0;
  for (let r = 0; r < ROWS; r++) { if (grid[r][3] === 2) score += 4; if (grid[r][3] === 1) score -= 4; }
  const scoreWindow = (w) => {
    const ai = w.filter((x) => x === 2).length, hu = w.filter((x) => x === 1).length, em = w.filter((x) => x === 0).length;
    if (ai === 3 && em === 1) return 12; if (ai === 2 && em === 2) return 3; if (hu === 3 && em === 1) return -14; return 0;
  };
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS - 3; c++) score += scoreWindow([grid[r][c], grid[r][c + 1], grid[r][c + 2], grid[r][c + 3]]);
  for (let c = 0; c < COLS; c++) for (let r = 0; r < ROWS - 3; r++) score += scoreWindow([grid[r][c], grid[r + 1][c], grid[r + 2][c], grid[r + 3][c]]);
  for (let r = 0; r < ROWS - 3; r++) for (let c = 0; c < COLS - 3; c++) score += scoreWindow([grid[r][c], grid[r + 1][c + 1], grid[r + 2][c + 2], grid[r + 3][c + 3]]);
  for (let r = 3; r < ROWS; r++) for (let c = 0; c < COLS - 3; c++) score += scoreWindow([grid[r][c], grid[r - 1][c + 1], grid[r - 2][c + 2], grid[r - 3][c + 3]]);
  return score;
}

function startAIGame(level) {
  state.mode = "ai"; state.aiLevel = level; state.myRole = 1; state.tourInfo = null; state.timed = false;
  state.p1Name = getPlayerName();
  const labels = { easy: "ربات آسان", medium: "ربات متوسط", hard: "ربات سخت 🔥" };
  state.p2Name = labels[level]; state.scores = { p1: 0, p2: 0 }; state.startingTurn = 1;
  openGameScreen(`🤖 ${labels[level]}`, false, false);
  resetLocalRound();
}

function resetLocalRound() {
  clearInterval(state.rematchInterval);
  els.viewBoardBar.classList.add("hidden");
  state.boardStr = EMPTY_BOARD; state.lastMoveIdx = -1; state.winner = 0; state.winCells = [];
  state.status = "playing"; state.turn = state.startingTurn; state.aiThinking = false; state.resultRecorded = false;
  els.gameOver.classList.add("hidden"); renderGame(); startTurnTimer();
  if (state.turn === 2) { state.aiThinking = true; renderGame(); setTimeout(() => makeAIMove(), 450); }
}

function generateRoomCode() { return String(Math.floor(1000 + Math.random() * 9000)); }

async function createOnlineRoom(customCode = null) {
  const code = customCode || generateRoomCode();
  state.tourInfo = null;
  const timed = $("c4-timed-toggle") ? $("c4-timed-toggle").checked : true;
  const startTurn = state.selectedStarter === "random" ? (Math.random() < 0.5 ? 1 : 2) : Number(state.selectedStarter || 1);
  await db.ref(`rooms/${code}`).set({
    board: EMPTY_BOARD, lastMove: -1, turn: startTurn, startingTurn: startTurn, timed,
    status: "waiting", winner: 0, winCells: [],
    p1: { id: USER_ID, name: getPlayerName() }, p2: null, scores: { p1: 0, p2: 0 }, createdAt: Date.now(),
  });
  attachOnlineRoom(code, 1, true);
  return code;
}

async function joinOnlineRoom(code) {
  const cleanCode = String(code).trim();
  if (!/^\d{4}$/.test(cleanCode)) { alert("کد اتاق باید دقیقاً ۴ رقم باشد."); return; }
  const ref = db.ref(`rooms/${cleanCode}`), snap = await ref.once("value");
  if (!snap.exists()) { alert("اتاقی با این کد پیدا نشد!"); return; }
  const data = snap.val(); let role = 0;
  if (data.p1 && data.p1.id === USER_ID) role = 1;
  else if (data.p2 && data.p2.id === USER_ID) role = 2;
  else if (!data.p2) { role = 2; await ref.update({ p2: { id: USER_ID, name: getPlayerName() }, status: "playing", updatedAt: Date.now() }); }
  state.tourInfo = null;
  attachOnlineRoom(cleanCode, role, true);
}

async function startTournamentMatch(tourCode, matchId, m) {
  const roomId = `T_${tourCode}_${matchId}`;
  const ref = db.ref(`rooms/${roomId}`), snap = await ref.once("value");
  if (!snap.exists()) {
    await ref.set({
      board: EMPTY_BOARD, lastMove: -1, turn: 1, startingTurn: 1, timed: true, status: "playing", winner: 0, winCells: [],
      p1: m.p1, p2: m.p2, scores: { p1: 0, p2: 0 }, createdAt: Date.now(),
    });
  }
  const role = m.p1.id === USER_ID ? 1 : m.p2.id === USER_ID ? 2 : 0;
  state.tourInfo = { tourCode, matchId };
  $("screen-tournament").classList.remove("active");
  attachOnlineRoom(roomId, role, false);
}

function attachOnlineRoom(code, role, showShare) {
  cleanupListeners();
  state.mode = "online"; state.roomCode = code; state.myRole = role;
  state.roomRef = db.ref(`rooms/${code}`); state.lastReactionTime = Date.now(); state.resultRecorded = false;
  openGameScreen(state.tourInfo ? "🏆 مسابقه جام" : `کد: ${code}`, showShare, role === 0);
  let prevTurn = null, prevStatus = null;
  state.roomRef.on("value", (snap) => {
    const data = snap.val(); if (!data) return;
    state.boardStr = data.board || EMPTY_BOARD; state.lastMoveIdx = data.lastMove ?? -1;
    state.turn = data.turn || 1; state.startingTurn = data.startingTurn || 1;
    state.timed = data.timed !== false;
    state.status = data.status || "waiting"; state.winner = data.winner || 0;
    state.winCells = data.winCells || []; state.p1Name = data.p1?.name || "بازیکن ۱";
    state.p2Name = data.p2?.name || "در انتظار..."; state.scores = data.scores || { p1: 0, p2: 0 };
    if (state.status !== "finished") {
      clearInterval(state.rematchInterval);
      els.gameOver.classList.add("hidden");
      els.viewBoardBar.classList.add("hidden");
      state.resultRecorded = false;
    }
    if (prevTurn !== state.turn || prevStatus !== state.status) { prevTurn = state.turn; prevStatus = state.status; startTurnTimer(); }
    if (data.reaction && data.reaction.ts > state.lastReactionTime) {
      state.lastReactionTime = data.reaction.ts;
      spawnLiveReaction(data.reaction.emoji, data.reaction.sender, data.reaction.role ?? 1);
    }
    renderGame();
  });
}

async function startQuickMatch() {
  els.quickStatus.classList.remove("hidden");
  const queueRef = db.ref("matchmaking/waiting");
  const snap = await queueRef.once("value");
  const waiting = snap.val();

  if (waiting && waiting.userId !== USER_ID && Date.now() - waiting.ts < 60000) {
    const roomSnap = await db.ref(`rooms/${waiting.roomCode}`).once("value");
    const rData = roomSnap.val();
    await queueRef.remove();
    if (rData && rData.status === "waiting" && !rData.p2) {
      els.quickStatus.classList.add("hidden");
      await joinOnlineRoom(waiting.roomCode);
      return;
    }
  }

  const code = await createOnlineRoom();
  state.isQuickMatchHost = true;
  state.matchQueueRef = queueRef;
  await queueRef.set({ roomCode: code, userId: USER_ID, ts: Date.now() });
  queueRef.onDisconnect().remove();
  db.ref(`rooms/${code}`).onDisconnect().remove();

  db.ref(`rooms/${code}/p2`).on("value", (s) => {
    if (s.exists()) {
      els.quickStatus.classList.add("hidden");
      state.isQuickMatchHost = false;
      queueRef.onDisconnect().cancel();
      db.ref(`rooms/${code}`).onDisconnect().cancel();
      db.ref(`rooms/${code}/p2`).off();
    }
  });
}

function cleanupQuickMatch() {
  if (state.isQuickMatchHost) {
    if (state.matchQueueRef) { state.matchQueueRef.onDisconnect().cancel(); state.matchQueueRef.remove(); state.matchQueueRef = null; }
    if (state.roomCode && state.status === "waiting") {
      db.ref(`rooms/${state.roomCode}`).onDisconnect().cancel();
      db.ref(`rooms/${state.roomCode}`).remove();
    }
    state.isQuickMatchHost = false;
  }
  els.quickStatus.classList.add("hidden");
}

function cancelQuickMatch() { cleanupQuickMatch(); leaveGame(); }

// === ریکشن‌های لایو شناور با پرچم تیم ===
function sendReaction(emoji) {
  playTone(520, 0.06, "sine", 0.1); vibrate("light");
  if (state.mode === "online" && state.roomRef) {
    state.roomRef.child("reaction").set({ emoji, sender: getPlayerName(), role: state.myRole, ts: Date.now() });
  } else {
    spawnLiveReaction(emoji, getPlayerName(), 1);
  }
}

function spawnLiveReaction(emoji, sender, role) {
  if (!els.liveLayer) return;
  const bubble = document.createElement("div");
  const sideClass = role === 2 ? "side-p2" : "side-p1";
  const flag = role === 1 ? "🚩🔴" : role === 2 ? "🚩🟡" : "👁️";
  bubble.className = `live-react-bubble ${sideClass}`;
  bubble.innerHTML = `<span class="live-react-flag">${flag}</span><span>${emoji}</span><span class="live-react-name">${escapeHtml(sender || "")}</span>`;
  els.liveLayer.appendChild(bubble);
  setTimeout(() => bubble.remove(), 2400);
}

function shareRoomLink() {
  if (!state.roomCode) return;
  const directUrl = `${TELEGRAM_APP_LINK}?startapp=${state.roomCode}`;
  const shareText = `بیا یه دست دوز چهارتایی بزنیم! 🔴🟡\nکد اتاق: ${state.roomCode}`;
  const tgShare = `https://t.me/share/url?url=${encodeURIComponent(directUrl)}&text=${encodeURIComponent(shareText)}`;
  if (tg?.openTelegramLink) tg.openTelegramLink(tgShare);
  else { navigator.clipboard?.writeText(directUrl); alert(`لینک اتاق کپی شد:\n${directUrl}`); }
}

function requestRematch() {
  if (els.rematchBtn.disabled) return;
  clearInterval(state.rematchInterval);
  els.viewBoardBar.classList.add("hidden");
  const nextStart = state.startingTurn === 1 ? 2 : 1;
  state.resultRecorded = false;
  if (state.mode === "ai") { state.startingTurn = nextStart; resetLocalRound(); }
  else if (state.roomRef) state.roomRef.update({ board: EMPTY_BOARD, lastMove: -1, status: "playing", winner: 0, winCells: [], startingTurn: nextStart, turn: nextStart, updatedAt: Date.now() });
}

function openGameScreen(badgeText, showShare, isSpectator) {
  els.lobby.classList.remove("active"); els.game.classList.add("active");
  els.roomBadge.textContent = badgeText; els.shareBtn.classList.toggle("hidden", !showShare);
  els.specBadge.classList.toggle("hidden", !isSpectator);
  els.gameOver.classList.add("hidden"); els.viewBoardBar.classList.add("hidden");
  buildBoardDOM(); renderGame();
}

function cleanupListeners() {
  clearInterval(state.timerInterval);
  clearInterval(state.rematchInterval);
  if (state.roomRef) { state.roomRef.off(); state.roomRef = null; }
}

function leaveGame() {
  cleanupQuickMatch();
  cleanupListeners();
  els.game.classList.remove("active");
  els.gameOver.classList.add("hidden");
  els.viewBoardBar.classList.add("hidden");
  if (state.tourInfo) {
    state.tourInfo = null;
    $("screen-tournament").classList.add("active");
  } else {
    els.lobby.classList.add("active");
  }
}

function launchConfetti() {
  const canvas = $("confetti-canvas"), ctx = canvas.getContext("2d");
  canvas.width = window.innerWidth; canvas.height = window.innerHeight;
  const pieces = Array.from({ length: 70 }, () => ({
    x: Math.random() * canvas.width, y: -20 - Math.random() * 120, w: 7 + Math.random() * 6, h: 5 + Math.random() * 5,
    vy: 3 + Math.random() * 4, vx: (Math.random() - 0.5) * 3,
    color: ["#ef4444", "#facc15", "#38bdf8", "#4ade80", "#f472b6"][Math.floor(Math.random() * 5)], rot: Math.random() * 360,
  }));
  let frames = 0;
  function draw() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    pieces.forEach((p) => { p.x += p.vx; p.y += p.vy; p.rot += 5; ctx.save(); ctx.translate(p.x, p.y); ctx.rotate((p.rot * Math.PI) / 180); ctx.fillStyle = p.color; ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); ctx.restore(); });
    if (++frames < 110) requestAnimationFrame(draw); else ctx.clearRect(0, 0, canvas.width, canvas.height);
  }
  draw();
}

function init() {
  applyPrefs(); loadMyProfile(); initTournamentEvents();
  const savedName = tgUser?.first_name || localStorage.getItem("doz_name") || "";
  els.nameInput.value = savedName;
  els.greeting.textContent = savedName ? `سلام ${savedName} 👋 آماده‌ای؟` : "خوش اومدی! آماده رقابتی؟";

  document.querySelectorAll(".c4-starter-opt").forEach((b) => b.addEventListener("click", () => {
    state.selectedStarter = b.dataset.starter;
    document.querySelectorAll(".c4-starter-opt").forEach((x) => x.classList.remove("selected"));
    b.classList.add("selected");
  }));

  $("btn-create-room").addEventListener("click", () => createOnlineRoom());
  $("btn-join-room").addEventListener("click", () => joinOnlineRoom(els.roomInput.value));
  $("btn-quick-match").addEventListener("click", startQuickMatch);
  $("btn-cancel-match").addEventListener("click", cancelQuickMatch);
  document.querySelectorAll(".ai-btn").forEach((btn) => btn.addEventListener("click", () => startAIGame(btn.dataset.level)));
  $("btn-leave-game").addEventListener("click", leaveGame);
  $("btn-back-lobby").addEventListener("click", leaveGame);
  $("btn-rematch").addEventListener("click", requestRematch);
  $("btn-view-board").addEventListener("click", () => { els.gameOver.classList.add("hidden"); els.viewBoardBar.classList.remove("hidden"); });
  $("btn-reopen-gameover").addEventListener("click", () => { els.viewBoardBar.classList.add("hidden"); els.gameOver.classList.remove("hidden"); });
  $("btn-share-room").addEventListener("click", shareRoomLink);
  document.querySelectorAll(".react-btn").forEach((btn) => btn.addEventListener("click", () => sendReaction(btn.dataset.emoji)));

  $("btn-open-recent").addEventListener("click", () => { els.recentModal.classList.remove("hidden"); loadRecentGames(); });
  $("btn-close-recent").addEventListener("click", () => els.recentModal.classList.add("hidden"));

  const openProfile = () => { renderProfileUI(); els.profileModal.classList.remove("hidden"); };
  $("btn-open-profile").addEventListener("click", openProfile);
  $("mini-profile-bar").addEventListener("click", (e) => { if (e.target.id !== "btn-quick-lb") openProfile(); });
  $("btn-close-profile").addEventListener("click", () => els.profileModal.classList.add("hidden"));

  const openLB = () => {
    els.lbModal.classList.remove("hidden");
    loadLeaderboard(state.lbPeriod, state.lbGame);
  };
  $("btn-open-leaderboard").addEventListener("click", openLB);
  $("btn-quick-lb").addEventListener("click", openLB);
  $("btn-close-lb").addEventListener("click", () => els.lbModal.classList.add("hidden"));

  document.querySelectorAll(".lb-game-tab").forEach((tab) => tab.addEventListener("click", () => {
    document.querySelectorAll(".lb-game-tab").forEach((t) => t.classList.remove("active"));
    tab.classList.add("active");
    loadLeaderboard(state.lbPeriod, tab.dataset.game);
  }));
  document.querySelectorAll(".lb-tab").forEach((tab) => tab.addEventListener("click", () => {
    document.querySelectorAll(".lb-tab").forEach((t) => t.classList.remove("active"));
    tab.classList.add("active");
    loadLeaderboard(tab.dataset.period, state.lbGame);
  }));

  const openSettings = () => els.settingsModal.classList.remove("hidden");
  $("btn-open-settings").addEventListener("click", openSettings);
  $("btn-game-settings").addEventListener("click", openSettings);
  $("btn-close-settings").addEventListener("click", () => els.settingsModal.classList.add("hidden"));
  document.querySelectorAll(".theme-option").forEach((b) => b.addEventListener("click", () => { prefs.theme = b.dataset.theme; localStorage.setItem("doz_theme", prefs.theme); applyPrefs(); vibrate("light"); }));
  document.querySelectorAll(".skin-option").forEach((b) => b.addEventListener("click", () => { prefs.skin = b.dataset.skin; localStorage.setItem("doz_skin", prefs.skin); applyPrefs(); vibrate("light"); }));
  els.toggleSound.addEventListener("change", () => { prefs.sound = els.toggleSound.checked; localStorage.setItem("doz_sound", prefs.sound); });
  els.toggleHaptic.addEventListener("change", () => { prefs.haptic = els.toggleHaptic.checked; localStorage.setItem("doz_haptic", prefs.haptic); });

  const startParam = tg?.initDataUnsafe?.start_param || new URLSearchParams(location.search).get("room");
  if (startParam) {
    if (/^T\d{4}$/i.test(startParam)) joinTournament(startParam);
    else if (/^\d{4}$/.test(startParam)) joinOnlineRoom(startParam);
  }
}

init();
// === ورژن ۶.۰: هاب، رنک‌بندی سخت، آواتارها، راهنمای متحرک و بازی‌های اخیر ===
const V6_AVATARS = ["🦊", "🦁", "🐼", "🦉", "🐺", "🐉", "🤖", "👾", "🧙‍♂️", "🧠"];

const V6_RANKS = [
  { min: 0, name: "نوآموز", icon: "🪵" },
  { min: 150, name: "جوینده", icon: "🪨" },
  { min: 400, name: "جنگجو", icon: "⚔️" },
  { min: 800, name: "شوالیه", icon: "🛡️" },
  { min: 1500, name: "جادوگر", icon: "🔮" },
  { min: 2500, name: "الماس", icon: "💎" },
  { min: 4000, name: "استاد بزرگ", icon: "👑" },
  { min: 6500, name: "افسانه ریاضی", icon: "🌌" },
];

function getV6RankInfo(pts) {
  let curr = V6_RANKS[0], next = V6_RANKS[1];
  for (let i = 0; i < V6_RANKS.length; i++) {
    if (pts >= V6_RANKS[i].min) {
      curr = V6_RANKS[i];
      next = V6_RANKS[i + 1] || null;
    }
  }
  const pct = next ? Math.min(100, Math.round(((pts - curr.min) / (next.min - curr.min)) * 100)) : 100;
  return { curr, next, pct };
}

function getMyAvatar() {
  return localStorage.getItem("gc_avatar") || "🦊";
}

function setMyAvatar(av) {
  localStorage.setItem("gc_avatar", av);
  if ($("lobby-avatar")) $("lobby-avatar").textContent = av;
  if ($("prof-avatar")) $("prof-avatar").textContent = av;
  if (typeof db !== "undefined" && typeof USER_ID !== "undefined") {
    db.ref(`players/${USER_ID}/avatar`).set(av);
  }
  document.querySelectorAll(".avatar-item").forEach((el) => {
    el.classList.toggle("selected", el.dataset.av === av);
  });
}

function refreshV6Profile() {
  const av = getMyAvatar();
  if ($("lobby-avatar")) $("lobby-avatar").textContent = av;
  if ($("prof-avatar")) $("prof-avatar").textContent = av;

  db.ref(`players/${USER_ID}`).once("value").then((snap) => {
    const p = snap.val() || {};
    const pts = p.points || 0;
    const { curr, next, pct } = getV6RankInfo(pts);

    if (p.avatar) {
      localStorage.setItem("gc_avatar", p.avatar);
      if ($("lobby-avatar")) $("lobby-avatar").textContent = p.avatar;
      if ($("prof-avatar")) $("prof-avatar").textContent = p.avatar;
    }
    if ($("lobby-rank-icon")) $("lobby-rank-icon").textContent = curr.icon;
    if ($("lobby-rank-name")) $("lobby-rank-name").textContent = curr.name;
    if ($("lobby-points")) $("lobby-points").textContent = `${pts} امتیاز`;
    if ($("prof-name")) $("prof-name").textContent = getPlayerName();
    if ($("prof-rank-badge")) $("prof-rank-badge").textContent = `${curr.icon} ${curr.name} • ${pts} امتیاز`;
    if ($("prof-rank-fill")) $("prof-rank-fill").style.width = `${pct}%`;
    if ($("prof-next-rank")) {
      $("prof-next-rank").textContent = next
        ? `${next.min - pts} امتیاز تا سطح ${next.name} ${next.icon}`
        : "🌌 به بالاترین سطح رسیدی!";
    }

    const wins = p.wins || 0, losses = p.losses || 0, draws = p.draws || 0;
    const total = wins + losses + draws;
    if ($("stat-games")) $("stat-games").textContent = total;
    if ($("stat-wins")) $("stat-wins").textContent = wins;
    if ($("stat-winrate")) $("stat-winrate").textContent = total ? `${Math.round((wins / total) * 100)}%` : "0%";
    if ($("stat-streak")) $("stat-streak").textContent = `${p.bestStreak || 0} 🔥`;
  });

  // تعداد برد به تفکیک هر بازی
  ["connect4", "math", "mine"].forEach((g) => {
    const mapId = g === "connect4" ? "stat-wins-c4" : g === "math" ? "stat-wins-math" : "stat-wins-mine";
    db.ref(`gameLeaderboards/${g}/all/${USER_ID}/wins`).once("value").then((s) => {
      if ($(mapId)) $(mapId).textContent = s.val() || 0;
    });
  });
}

// === رفع باگ و تفکیک بازی‌های اخیر (۵ اخیر کلی و ۵ اخیر هر بازی) ===
let currentRecentFilter = "all";
function loadV6RecentGames(filter = currentRecentFilter) {
  currentRecentFilter = filter;
  const list = $("recent-list");
  if (!list) return;
  list.innerHTML = `<div class="lb-empty">در حال بارگذاری...</div>`;

  db.ref("recentGames").limitToLast(50).once("value").then((snap) => {
    const raw = snap.val();
    if (!raw) {
      list.innerHTML = `<div class="lb-empty">هنوز بازی‌ای ثبت نشده!</div>`;
      return;
    }
    let items = Object.values(raw).sort((a, b) => (b.ts || 0) - (a.ts || 0));
    if (filter !== "all") {
      items = items.filter((it) => it.game === filter);
    }
    items = items.slice(0, 5);

    if (!items.length) {
      list.innerHTML = `<div class="lb-empty">هنوز مسابقه‌ای در این بخش ثبت نشده!</div>`;
      return;
    }

    list.innerHTML = items.map((it) => `
      <div class="lb-row" style="flex-direction:column; align-items:flex-start; gap:4px;">
        <div style="display:flex; justify-content:space-between; width:100%; font-weight:800;">
          <span>${escapeHtml(it.gameTitle || "بازی")} • <small style="opacity:0.75;">${escapeHtml(it.mode || "")}</small></span>
          <span style="color:var(--accent, #38bdf8); font-size:0.8rem;">${escapeHtml(it.result || "")}</span>
        </div>
        <div style="font-size:0.78rem; opacity:0.8;">
          ${escapeHtml(it.p1 || "-")} 🆚 ${escapeHtml(it.p2 || "-")}
        </div>
      </div>
    `).join("");
  }).catch(() => {
    list.innerHTML = `<div class="lb-empty">خطا در دریافت بازی‌های اخیر</div>`;
  });
}

// === راهنمای متحرک بازی‌ها ===
const V6_GUIDES = {
  connect4: {
    title: "❓ راهنمای دوز چهارتایی",
    demo: `
      <div class="demo-c4-row"><span></span><span></span><span></span><span></span></div>
      <div class="guide-demo-caption">۴ مهره هم‌رنگ در یک ردیف (افقی، عمودی یا مورب) = برد!</div>
    `,
    steps: [
      "🔴 نوبتی مهره بنداز و سعی کن ۴ مهره‌ی خودت رو کنار هم ردیف کنی.",
      "⏱️ در حالت زمان‌دار، برای هر حرکت ۲۵ ثانیه وقت داری.",
      "🏆 در تورنومنت و بازی آنلاین امتیاز بیشتری برای جدول رده‌بندی می‌گیری.",
    ],
  },
  math: {
    title: "❓ راهنمای دوئل ریاضی",
    demo: `
      <div style="font-size:1.6rem; font-weight:900; color:#facc15;">7 × 8 = <span style="color:#4ade80;">56 ⚡</span></div>
      <div class="guide-demo-caption">سرعت + دقت = حفظ قلب‌ها و پیروزی!</div>
    `,
    steps: [
      "⚡ در دوئل آنلاین، هر دو همزمان به یک سوال پاسخ می‌دید؛ هر اشتباه یک قلب کم می‌کنه.",
      "🔥 با ۳ پاسخ درستِ پشت‌سرهم وارد حالت کمبو (آتیشی) می‌شی.",
      "🎯 در تمرین بدون زمان، خودت تعداد سوال رو مشخص می‌کنی و آخرش بر اساس قلب‌های باقی‌مونده نمره می‌گیری.",
    ],
  },
  mine: {
    title: "❓ راهنمای مین‌روب",
    demo: `
      <div class="demo-mine-grid">
        <span class="dm-num">1</span><span class="dm-num">2</span><span class="dm-safe">+10</span><span></span>
        <span class="dm-num">1</span><span class="dm-bomb">💣</span><span class="dm-num">1</span><span></span>
      </div>
      <div class="guide-demo-caption">عدد هر خونه می‌گه دوروبرش چند تا بمب هست (کل صفحه ۹ بمب داره)</div>
    `,
    steps: [
      "🎯 <b>شکار بمب:</b> نوبتی خونه باز می‌کنید؛ هرکی بمب پیدا کنه ۱ امتیاز و یه نوبت اضافه می‌گیره. اولی که به ۵ بمب برسه برنده‌ست!",
      "🛡️ <b>جنگ بقا:</b> همزمان یه خونه امن انتخاب می‌کنید. خونه‌ی مجزا <b>۱۰+ استریک</b>، خونه‌ی مشترک با حریف <b>۵+ استریک</b> امتیاز داره.",
      "💥 برخورد به بمب در جنگ بقا <b>۱۵- امتیاز</b> کم می‌کنه و استریک رو صفر می‌کنه.",
      "🚩 در حالت تک‌نفره با دکمه‌ی پرچم می‌تونی جای بمب‌ها رو علامت بزنی.",
    ],
  },
};

function openV6Guide(gameKey) {
  const g = V6_GUIDES[gameKey];
  if (!g) return;
  $("guide-title").textContent = g.title;
  $("guide-demo-stage").innerHTML = g.demo;
  $("guide-steps").innerHTML = g.steps.map((s) => `<div class="guide-step-item">${s}</div>`).join("");
  $("guide-modal").classList.remove("hidden");
}

// === راه‌اندازی رویدادهای ورژن ۶.۰ ===
function initV6UI() {
  // ساخت گرید آواتارها
  const ag = $("avatar-grid");
  if (ag) {
    const cur = getMyAvatar();
    ag.innerHTML = V6_AVATARS.map((av) => `<button class="avatar-item ${av === cur ? "selected" : ""}" data-av="${av}">${av}</button>`).join("");
    ag.querySelectorAll(".avatar-item").forEach((btn) => {
      btn.addEventListener("click", () => setMyAvatar(btn.dataset.av));
    });
  }

  // ذخیره نام در پروفایل
  if ($("btn-save-name")) {
    $("btn-save-name").addEventListener("click", () => {
      const val = ($("player-name-input")?.value || "").trim();
      if (!val) return;
      localStorage.setItem("c4_player_name", val);
      if ($("user-greeting")) $("user-greeting").textContent = `سلام ${val} 👋 آماده‌ای؟`;
      if ($("prof-name")) $("prof-name").textContent = val;
      db.ref(`players/${USER_ID}/name`).set(val);
      $("btn-save-name").textContent = "ذخیره شد ✅";
      setTimeout(() => ($("btn-save-name").textContent = "ذخیره"), 1200);
    });
  }

  // ناوبری هاب به منوی هر بازی و برعکس
  document.querySelectorAll("[data-open-menu]").forEach((card) => {
    card.addEventListener("click", () => {
      document.querySelectorAll(".screen").forEach((s) => s.classList.remove("active"));
      const target = $(card.dataset.openMenu);
      if (target) target.classList.add("active");
    });
  });

  document.querySelectorAll("[data-back-hub]").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".screen").forEach((s) => s.classList.remove("active"));
      $("screen-lobby").classList.add("active");
      refreshV6Profile();
    });
  });

  // باز و بسته کردن مودال‌های اتاق شخصی و راهنما
  if ($("btn-c4-private-modal")) $("btn-c4-private-modal").addEventListener("click", () => $("c4-private-modal").classList.remove("hidden"));
  if ($("btn-math-private-modal")) $("btn-math-private-modal").addEventListener("click", () => $("math-private-modal").classList.remove("hidden"));
  if ($("btn-mine-private-modal")) $("btn-mine-private-modal").addEventListener("click", () => $("mine-private-modal").classList.remove("hidden"));

  // بستن خودکار مودال اتاق پس از ساخت یا ورود
  ["btn-create-room", "btn-join-room"].forEach((id) => {
    if ($(id)) $(id).addEventListener("click", () => $("c4-private-modal").classList.add("hidden"));
  });
  ["btn-math-create", "btn-math-join"].forEach((id) => {
    if ($(id)) $(id).addEventListener("click", () => $("math-private-modal").classList.add("hidden"));
  });
  ["btn-mine-create", "btn-mine-join"].forEach((id) => {
    if ($(id)) $(id).addEventListener("click", () => $("mine-private-modal").classList.add("hidden"));
  });

  document.querySelectorAll("[data-close-modal]").forEach((btn) => {
    btn.addEventListener("click", () => $(btn.dataset.closeModal)?.classList.add("hidden"));
  });

  // تب‌های ساخت/ورود داخل مودال‌های اتاق شخصی
  document.querySelectorAll(".room-tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      const parent = tab.closest(".modal-card");
      parent.querySelectorAll(".room-tab").forEach((t) => t.classList.remove("active"));
      tab.classList.add("active");
      const targetId = `rtab-${tab.dataset.rtab}`;
      parent.querySelectorAll("[id^='rtab-']").forEach((pane) => {
        pane.classList.toggle("hidden", pane.id !== targetId);
      });
    });
  });

  // دکمه‌های راهنمای متحرک
  document.querySelectorAll("[data-guide]").forEach((btn) => {
    btn.addEventListener("click", () => openV6Guide(btn.dataset.guide));
  });

  // تب‌های بازی‌های اخیر
  document.querySelectorAll(".recent-game-tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      document.querySelectorAll(".recent-game-tab").forEach((t) => t.classList.remove("active"));
      tab.classList.add("active");
      loadV6RecentGames(tab.dataset.rgame);
    });
  });

  if ($("btn-open-recent")) {
    $("btn-open-recent").addEventListener("click", () => {
      $("recent-modal").classList.remove("hidden");
      loadV6RecentGames("all");
    });
  }
  if ($("btn-open-profile")) {
    $("btn-open-profile").addEventListener("click", refreshV6Profile);
  }

  refreshV6Profile();
}

initV6UI();
// === فیکس ورژن ۶.۰.۱: جلوگیری از باز ماندن همزمان دو صفحه + باز شدن تضمینی پروفایل ===
(function fixV6Bugs() {
  // ۱. هر وقت هر صفحه‌ای active شد، بقیه صفحات خودکار بسته شن
  const screens = document.querySelectorAll(".screen");
  const obs = new MutationObserver((mutations) => {
    for (const m of mutations) {
      if (m.type === "attributes" && m.attributeName === "class") {
        const el = m.target;
        if (el.classList.contains("active")) {
          screens.forEach((s) => {
            if (s !== el && s.classList.contains("active")) s.classList.remove("active");
          });
        }
      }
    }
  });
  screens.forEach((s) => obs.observe(s, { attributes: true, attributeFilter: ["class"] }));

  // ۲. باز و بسته شدن تضمینی مودال پروفایل
  const profBtn = $("btn-open-profile");
  if (profBtn) {
    const freshProfBtn = profBtn.cloneNode(true);
    profBtn.replaceWith(freshProfBtn);
    freshProfBtn.addEventListener("click", () => {
      $("profile-modal")?.classList.remove("hidden");
      refreshV6Profile();
    });
  }
  const closeProf = $("btn-close-profile");
  if (closeProf) {
    closeProf.addEventListener("click", () => $("profile-modal")?.classList.add("hidden"));
  }
})();
// === فیکس ورژن ۶.۰.۲: انتقال طرح مهره‌های دوز از تنظیمات اصلی به صفحه دوز ===
(function moveC4SkinsToMenu() {
  const skinGroup = document.querySelector("#settings-modal .skin-option")?.closest(".setting-group");
  const c4Menu = $("screen-menu-connect4");
  if (skinGroup && c4Menu) {
    const card = document.createElement("section");
    card.className = "card";
    card.innerHTML = `<h2 class="section-title">🎨 طرح و رنگ مهره‌ها</h2>`;
    const label = skinGroup.querySelector(".setting-label");
    if (label) label.remove();
    card.appendChild(skinGroup);
    c4Menu.appendChild(card);
  }
})();

// === ورژن ۶.۱: آیکون‌های SVG خطی، ۱۰ آواتار اختصاصی و بازی‌های اخیر شخصی ===
const V61_ICONS = {
  profile: `<svg viewBox="0 0 24 24"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>`,
  leaderboard: `<svg viewBox="0 0 24 24"><path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/></svg>`,
  recent: `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>`,
  settings: `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/></svg>`,
  guide: `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`,
  back: `<svg viewBox="0 0 24 24"><polyline points="9 14 4 9 9 4"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/></svg>`,
};

const V61_AVATARS = {
  pi: `<svg viewBox="0 0 64 64"><defs><linearGradient id="g1" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#38bdf8"/><stop offset="100%" stop-color="#6366f1"/></linearGradient></defs><rect width="64" height="64" rx="18" fill="url(#g1)"/><path d="M18 23h28M26 23v20c0 2-1 4-3 5M39 23v16c0 4 2 6 5 5" stroke="#fff" stroke-width="5" stroke-linecap="round" fill="none"/></svg>`,
  sigma: `<svg viewBox="0 0 64 64"><defs><linearGradient id="g2" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#f59e0b"/><stop offset="100%" stop-color="#ef4444"/></linearGradient></defs><rect width="64" height="64" rx="18" fill="url(#g2)"/><path d="M44 19H21l13 13-13 13h23" stroke="#fff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>`,
  inf: `<svg viewBox="0 0 64 64"><defs><linearGradient id="g3" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#10b981"/><stop offset="100%" stop-color="#06b6d4"/></linearGradient></defs><rect width="64" height="64" rx="18" fill="url(#g3)"/><path d="M22 39c-4 0-7-3-7-7s3-7 7-7c6 0 14 14 20 14 4 0 7-3 7-7s-3-7-7-7c-6 0-14 14-20 14Z" stroke="#fff" stroke-width="4.5" fill="none"/></svg>`,
  bot: `<svg viewBox="0 0 64 64"><defs><linearGradient id="g4" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#8b5cf6"/><stop offset="100%" stop-color="#ec4899"/></linearGradient></defs><rect width="64" height="64" rx="18" fill="url(#g4)"/><rect x="16" y="22" width="32" height="24" rx="8" fill="none" stroke="#fff" stroke-width="3.5"/><circle cx="26" cy="33" r="3.5" fill="#fff"/><circle cx="38" cy="33" r="3.5" fill="#fff"/><path d="M32 14v8M26 41h12" stroke="#fff" stroke-width="3.5" stroke-linecap="round"/></svg>`,
  crown: `<svg viewBox="0 0 64 64"><defs><linearGradient id="g5" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#facc15"/><stop offset="100%" stop-color="#d97706"/></linearGradient></defs><rect width="64" height="64" rx="18" fill="url(#g5)"/><path d="M14 43l4-20 14 10 14-10 4 20H14Z" fill="none" stroke="#fff" stroke-width="4" stroke-linejoin="round"/><circle cx="32" cy="18" r="3" fill="#fff"/></svg>`,
  gem: `<svg viewBox="0 0 64 64"><defs><linearGradient id="g6" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#0ea5e9"/><stop offset="100%" stop-color="#2563eb"/></linearGradient></defs><rect width="64" height="64" rx="18" fill="url(#g6)"/><polygon points="22,18 42,18 50,28 32,48 14,28" fill="none" stroke="#fff" stroke-width="3.5" stroke-linejoin="round"/><path d="M14 28h36M22 18l10 30 10-30" stroke="#fff" stroke-width="2.5" opacity="0.8"/></svg>`,
  cube: `<svg viewBox="0 0 64 64"><defs><linearGradient id="g7" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#f43f5e"/><stop offset="100%" stop-color="#9333ea"/></linearGradient></defs><rect width="64" height="64" rx="18" fill="url(#g7)"/><polygon points="32,14 48,23 48,41 32,50 16,41 16,23" fill="none" stroke="#fff" stroke-width="3.5" stroke-linejoin="round"/><path d="M32 32v18M32 32l16-9M32 32L16 23" stroke="#fff" stroke-width="3"/></svg>`,
  atom: `<svg viewBox="0 0 64 64"><defs><linearGradient id="g8" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#14b8a6"/><stop offset="100%" stop-color="#0f766e"/></linearGradient></defs><rect width="64" height="64" rx="18" fill="url(#g8)"/><ellipse cx="32" cy="32" rx="18" ry="7" fill="none" stroke="#fff" stroke-width="3" transform="rotate(30 32 32)"/><ellipse cx="32" cy="32" rx="18" ry="7" fill="none" stroke="#fff" stroke-width="3" transform="rotate(-30 32 32)"/><circle cx="32" cy="32" r="4" fill="#fff"/></svg>`,
  shield: `<svg viewBox="0 0 64 64"><defs><linearGradient id="g9" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#64748b"/><stop offset="100%" stop-color="#1e293b"/></linearGradient></defs><rect width="64" height="64" rx="18" fill="url(#g9)"/><path d="M32 14l15 6v12c0 10-6.5 16.5-15 20-8.5-3.5-15-10-15-20V20l15-6Z" fill="none" stroke="#38bdf8" stroke-width="3.5"/><path d="M26 32l4 4 9-9" fill="none" stroke="#fff" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  star: `<svg viewBox="0 0 64 64"><defs><linearGradient id="g10" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#fb7185"/><stop offset="100%" stop-color="#f97316"/></linearGradient></defs><rect width="64" height="64" rx="18" fill="url(#g10)"/><polygon points="32,14 37,26 50,27 40,36 43,49 32,42 21,49 24,36 14,27 27,26" fill="none" stroke="#fff" stroke-width="3.5" stroke-linejoin="round"/></svg>`,
};

function getV61AvatarKey() {
  const saved = localStorage.getItem("gc_avatar_svg");
  return V61_AVATARS[saved] ? saved : "pi";
}

function applyV61Avatar(key) {
  if (!V61_AVATARS[key]) key = "pi";
  localStorage.setItem("gc_avatar_svg", key);
  const svg = V61_AVATARS[key];
  if ($("lobby-avatar")) $("lobby-avatar").innerHTML = svg;
  if ($("prof-avatar")) $("prof-avatar").innerHTML = svg;
  if (typeof db !== "undefined" && typeof USER_ID !== "undefined") {
    db.ref(`players/${USER_ID}/avatarSvg`).set(key);
  }
  document.querySelectorAll(".avatar-item").forEach((el) => {
    el.classList.toggle("selected", el.dataset.av === key);
  });
}

// جایگزینی بازی‌های اخیر با نسخه کاملاً شخصی (فقط بازی‌های خود کاربر)
loadV6RecentGames = function (filter = currentRecentFilter) {
  currentRecentFilter = filter;
  const list = $("recent-list");
  if (!list) return;
  list.innerHTML = `<div class="lb-empty">در حال بارگذاری...</div>`;

  const myName = getPlayerName();
  db.ref("recentGames").limitToLast(100).once("value").then((snap) => {
    const raw = snap.val();
    if (!raw) {
      list.innerHTML = `<div class="lb-empty">هنوز بازی‌ای ثبت نکردی!</div>`;
      return;
    }
    let items = Object.values(raw)
      .filter((it) => it.uid === USER_ID || it.p1 === myName || it.p2 === myName)
      .sort((a, b) => (b.ts || 0) - (a.ts || 0));

    if (filter !== "all") items = items.filter((it) => it.game === filter);
    items = items.slice(0, 5);

    if (!items.length) {
      list.innerHTML = `<div class="lb-empty">هنوز مسابقه‌ای در این بخش انجام ندادی!</div>`;
      return;
    }

    list.innerHTML = items.map((it) => `
      <div class="lb-row" style="flex-direction:column; align-items:flex-start; gap:4px;">
        <div style="display:flex; justify-content:space-between; width:100%; font-weight:800;">
          <span>${escapeHtml(it.gameTitle || "بازی")} • <small style="opacity:0.75;">${escapeHtml(it.mode || "")}</small></span>
          <span style="color:var(--accent, #38bdf8); font-size:0.8rem;">${escapeHtml(it.result || "")}</span>
        </div>
        <div style="font-size:0.78rem; opacity:0.8;">
          ${escapeHtml(it.p1 || "-")} 🆚 ${escapeHtml(it.p2 || "-")}
        </div>
      </div>
    `).join("");
  }).catch(() => {
    list.innerHTML = `<div class="lb-empty">خطا در دریافت بازی‌های اخیر</div>`;
  });
};

// راه‌اندازی ورژن ۶.۱
(function initV61Visuals() {
  // ۱. جایگزینی ایموجی دکمه‌های منو و راهنما با SVG خطی
  const iconMap = {
    "btn-open-profile": V61_ICONS.profile,
    "btn-open-leaderboard": V61_ICONS.leaderboard,
    "btn-open-recent": V61_ICONS.recent,
    "btn-open-settings": V61_ICONS.settings,
  };
  Object.entries(iconMap).forEach(([id, svg]) => {
    const span = $(id)?.querySelector(".hub-action-icon");
    if (span) span.innerHTML = svg;
  });
  document.querySelectorAll("[data-guide]").forEach((b) => (b.innerHTML = V61_ICONS.guide));
  document.querySelectorAll("[data-back-hub]").forEach((b) => (b.innerHTML = V61_ICONS.back));

  // ۲. جایگزینی گرید آواتارها با ۱۰ آواتار SVG اختصاصی
  const ag = $("avatar-grid");
  if (ag) {
    const cur = getV61AvatarKey();
    ag.innerHTML = Object.entries(V61_AVATARS)
      .map(([k, svg]) => `<button class="avatar-item ${k === cur ? "selected" : ""}" data-av="${k}">${svg}</button>`)
      .join("");
    ag.querySelectorAll(".avatar-item").forEach((btn) => {
      btn.addEventListener("click", () => applyV61Avatar(btn.dataset.av));
    });
  }

  // ۳. همگام‌سازی آواتار SVG با پروفایل
  applyV61Avatar(getV61AvatarKey());
  if (typeof db !== "undefined" && typeof USER_ID !== "undefined") {
    db.ref(`players/${USER_ID}/avatarSvg`).once("value").then((s) => {
      if (s.val() && V61_AVATARS[s.val()]) applyV61Avatar(s.val());
    });
  }
})();
// === ورژن ۶.۱.۱: نمایش مسیر کامل ۸ سطح و دستاوردها در پروفایل ===
function renderV61RankPath(pts) {
  const modalCard = document.querySelector("#profile-modal .modal-card");
  if (!modalCard) return;

  let section = $("rank-path-section");
  if (!section) {
    section = document.createElement("div");
    section.id = "rank-path-section";
    section.className = "setting-group";
    section.style.marginTop = "14px";
    section.innerHTML = `
      <span class="setting-label">🏅 مسیر سطوح و دستاوردها</span>
      <div id="rank-path-list" class="rank-path-list"></div>
    `;
    modalCard.appendChild(section);
  }

  const list = $("rank-path-list");
  if (!list) return;

  const { curr } = getV6RankInfo(pts);
  list.innerHTML = V6_RANKS.map((r) => {
    const isCurrent = r.name === curr.name;
    const isUnlocked = pts >= r.min;
    const cls = isCurrent ? "current" : isUnlocked ? "unlocked" : "locked";
    const status = isCurrent
      ? `<span style="color:#facc15;">⭐ سطح فعلی</span>`
      : isUnlocked
      ? `<span style="color:#4ade80;">✅ باز شده</span>`
      : `<span>🔒 ${r.min - pts} مانده</span>`;

    return `
      <div class="rank-path-item ${cls}">
        <div class="rank-path-left">
          <span class="rank-path-icon">${r.icon}</span>
          <div class="rank-path-meta">
            <strong>${r.name}</strong>
            <small>از ${r.min} امتیاز</small>
          </div>
        </div>
        <div class="rank-path-status">${status}</div>
      </div>
    `;
  }).join("");
}

(function hookRankPath() {
  const origRefresh = refreshV6Profile;
  refreshV6Profile = function () {
    origRefresh();
    if (typeof db !== "undefined" && typeof USER_ID !== "undefined") {
      db.ref(`players/${USER_ID}/points`).once("value").then((s) => {
        renderV61RankPath(s.val() || 0);
      });
    }
  };

  // با کلیک روی بجِ سطح در پروفایل، نرم اسکرول کنه به لیست سطوح
  if ($("prof-rank-badge")) {
    $("prof-rank-badge").style.cursor = "pointer";
    $("prof-rank-badge").addEventListener("click", () => {
      $("rank-path-section")?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }

  refreshV6Profile();
})();
// === فیکس قطعی ورژن ۶.۱.۳: حذف کامل بازنویسی ایموجی روی آواتار SVG ===
refreshV6Profile = function () {
  applyV61Avatar(getV61AvatarKey());
  if (typeof renderV61RankPath === "function") renderV61RankPath(0);

  db.ref(`players/${USER_ID}`).once("value").then((snap) => {
    const p = snap.val() || {};
    const pts = p.points || 0;
    const { curr, next, pct } = getV6RankInfo(pts);

    if (p.avatarSvg && V61_AVATARS[p.avatarSvg]) {
      applyV61Avatar(p.avatarSvg);
    } else {
      applyV61Avatar(getV61AvatarKey());
    }

    if ($("lobby-rank-icon")) $("lobby-rank-icon").textContent = curr.icon;
    if ($("lobby-rank-name")) $("lobby-rank-name").textContent = curr.name;
    if ($("lobby-points")) $("lobby-points").textContent = `${pts} امتیاز`;
    if ($("prof-name")) $("prof-name").textContent = getPlayerName();
    if ($("prof-rank-badge")) $("prof-rank-badge").textContent = `${curr.icon} ${curr.name} • ${pts} امتیاز`;
    if ($("prof-rank-fill")) $("prof-rank-fill").style.width = `${pct}%`;
    if ($("prof-next-rank")) {
      $("prof-next-rank").textContent = next
        ? `${next.min - pts} امتیاز تا سطح ${next.name} ${next.icon}`
        : "🌌 به بالاترین سطح رسیدی!";
    }

    const wins = p.wins || 0, losses = p.losses || 0, draws = p.draws || 0;
    const total = wins + losses + draws;
    if ($("stat-games")) $("stat-games").textContent = total;
    if ($("stat-wins")) $("stat-wins").textContent = wins;
    if ($("stat-winrate")) $("stat-winrate").textContent = total ? `${Math.round((wins / total) * 100)}%` : "0%";
    if ($("stat-streak")) $("stat-streak").textContent = `${p.bestStreak || 0} 🔥`;

    if (typeof renderV61RankPath === "function") renderV61RankPath(pts);
  });

  ["connect4", "math", "mine"].forEach((g) => {
    const mapId = g === "connect4" ? "stat-wins-c4" : g === "math" ? "stat-wins-math" : "stat-wins-mine";
    db.ref(`gameLeaderboards/${g}/all/${USER_ID}/wins`).once("value").then((s) => {
      if ($(mapId)) $(mapId).textContent = s.val() || 0;
    });
  });
};

refreshV6Profile();
// === فوتر رسمی کانال و ربات انجمن علمی ریاضی ===
(function injectAssociationFooter() {
  const hub =
    document.querySelector("#screen-hub") ||
    document.querySelector("#hub-screen") ||
    document.querySelector(".hub-header")?.parentElement;
  if (!hub || hub.querySelector(".hub-footer")) return;

  const openTg = (url) => {
    if (window.Telegram?.WebApp?.openTelegramLink) {
      window.Telegram.WebApp.openTelegramLink(url);
    } else {
      window.open(url, "_blank");
    }
  };

  const footer = document.createElement("footer");
  footer.className = "hub-footer";
  footer.innerHTML = `
    <div class="hub-footer-links">
      <button type="button" class="hub-footer-btn" id="btn-assoc-channel">
        <svg viewBox="0 0 24 24"><path d="M22 2 11 13"/><path d="M22 2 15 22 11 13 2 9l20-7Z"/></svg>
        <span>کانال انجمن</span>
      </button>
      <button type="button" class="hub-footer-btn" id="btn-assoc-bot">
        <svg viewBox="0 0 24 24"><rect x="3" y="11" width="18" height="10" rx="2"/><circle cx="12" cy="5" r="2"/><path d="M12 7v4"/><line x1="8" y1="16" x2="8.01" y2="16"/><line x1="16" y1="16" x2="16.01" y2="16"/></svg>
        <span>ربات انجمن</span>
      </button>
    </div>
    <div class="hub-footer-copy">انجمن علمی ریاضی دانشگاه تربیت دبیر شهید رجایی</div>
  `;

  hub.appendChild(footer);

  footer.querySelector("#btn-assoc-channel").addEventListener("click", () => {
    openTg("https://t.me/math_rajae");
  });
  footer.querySelector("#btn-assoc-bot").addEventListener("click", () => {
    openTg("https://t.me/Rajamathbot");
  });
})();
// === فیکس دکمه برگشت داخل بازی‌ها (آیکون SVG + برگشت به منوی خود بازی) ===
(function fixInGameBackButtons() {
  // ۱. تبدیل ایموجی دکمه برگشت داخل بازی‌ها به آیکون SVG
  ["btn-leave-game", "btn-leave-math", "btn-leave-mine"].forEach((id) => {
    const btn = $(id);
    if (btn && typeof V61_ICONS !== "undefined") {
      btn.innerHTML = V61_ICONS.back;
    }
  });

  // ۲. برگشت دوز چهارتایی به منوی دوز (به جای صفحه اصلی)
  const origLeaveGame = leaveGame;
  leaveGame = function () {
    const wasTour = !!state.tourInfo;
    origLeaveGame();
    if (!wasTour && $("screen-menu-connect4")) {
      $("screen-lobby")?.classList.remove("active");
      $("screen-menu-connect4").classList.add("active");
    }
  };

  if ($("btn-leave-game")) {
    const b1 = $("btn-leave-game").cloneNode(true);
    $("btn-leave-game").replaceWith(b1);
    b1.addEventListener("click", leaveGame);
  }
  if ($("btn-back-lobby")) {
    const b2 = $("btn-back-lobby").cloneNode(true);
    $("btn-back-lobby").replaceWith(b2);
    b2.textContent = "منوی دوز";
    b2.addEventListener("click", leaveGame);
  }

  // ۳. برگشت دوئل ریاضی به منوی دوئل ریاضی
  ["btn-leave-math", "btn-math-back"].forEach((id) => {
    $(id)?.addEventListener("click", () => {
      setTimeout(() => {
        if ($("screen-lobby")?.classList.contains("active") && $("screen-menu-math")) {
          $("screen-lobby").classList.remove("active");
          $("screen-menu-math").classList.add("active");
        }
      }, 10);
    });
  });
})();
// === فیکس فوری ذخیره و نمایش اسم کاربر ===
(function fixPlayerNamePersistence() {
  const getSavedCustomName = () =>
    (localStorage.getItem("doz_name") || localStorage.getItem("c4_player_name") || "").trim();

  // ۱. اولویت دادن به اسم ذخیره‌شده به جای اسم پیش‌فرض تلگرام
  window.getPlayerName = function () {
    const saved = getSavedCustomName();
    if (saved) return saved;
    const inputVal = (document.getElementById("player-name-input")?.value || "").trim();
    if (inputVal) return inputVal;
    return (typeof tgUser !== "undefined" && tgUser?.first_name) || "بازیکن";
  };

  const applyNameEverywhere = (val) => {
    const inp = document.getElementById("player-name-input");
    if (inp) inp.value = val;
    const gr = document.getElementById("user-greeting");
    if (gr) gr.textContent = `سلام ${val} 👋 آماده‌ای؟`;
    const pn = document.getElementById("prof-name");
    if (pn) pn.textContent = val;
  };

  // ۲. اعمال فوری اسم ذخیره‌شده هنگام باز شدن اپ
  const initialName = getSavedCustomName();
  if (initialName) {
    applyNameEverywhere(initialName);
  } else if (typeof db !== "undefined" && typeof USER_ID !== "undefined") {
    db.ref(`players/${USER_ID}/name`).once("value").then((s) => {
      const dbName = (s.val() || "").trim();
      if (dbName) {
        localStorage.setItem("doz_name", dbName);
        localStorage.setItem("c4_player_name", dbName);
        applyNameEverywhere(dbName);
      }
    });
  }

  // ۳. اتصال مجدد دکمه ذخیره به هر دو کلید + دیتابیس
  const saveBtn = document.getElementById("btn-save-name");
  if (saveBtn) {
    const freshBtn = saveBtn.cloneNode(true);
    saveBtn.replaceWith(freshBtn);
    freshBtn.addEventListener("click", () => {
      const val = (document.getElementById("player-name-input")?.value || "").trim();
      if (!val) return;
      localStorage.setItem("doz_name", val);
      localStorage.setItem("c4_player_name", val);
      applyNameEverywhere(val);
      if (typeof db !== "undefined" && typeof USER_ID !== "undefined") {
        db.ref(`players/${USER_ID}/name`).set(val);
      }
      freshBtn.textContent = "ذخیره شد ✅";
      setTimeout(() => (freshBtn.textContent = "ذخیره"), 1200);
    });
  }
})();
// === دکمه راه ارتباطی و پشتیبانی انجمن ===
(function injectSupportButton() {
  const footer = document.querySelector(".hub-footer");
  if (!footer || document.getElementById("btn-assoc-support")) return;

  const SUPPORT_URL = "https://t.me/rajaeemath_admin";

  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "hub-footer-btn";
  btn.id = "btn-assoc-support";
  btn.style.cssText = "width:100%; margin-top:8px; justify-content:center;";
  btn.innerHTML = `
    <svg viewBox="0 0 24 24"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
    <span>پشتیبانی و ارتباط با انجمن (گزارش باگ / پیشنهاد)</span>
  `;

  btn.addEventListener("click", () => {
    if (window.Telegram?.WebApp?.openTelegramLink) {
      window.Telegram.WebApp.openTelegramLink(SUPPORT_URL);
    } else {
      window.open(SUPPORT_URL, "_blank");
    }
  });

  const copyEl = footer.querySelector(".hub-footer-copy");
  if (copyEl) footer.insertBefore(btn, copyEl);
  else footer.appendChild(btn);
})();
