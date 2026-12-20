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
