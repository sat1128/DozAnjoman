// === تنظیمات ثابت ===
const ROWS = 6;
const COLS = 7;
const TURN_SECONDS = 25;
const EMPTY_BOARD = "0".repeat(ROWS * COLS);

// === تلگرام ===
const tg = window.Telegram ? window.Telegram.WebApp : null;
if (tg) {
  tg.ready();
  tg.expand();
}

// === هویت کاربر ===
const tgUser = tg?.initDataUnsafe?.user;
const USER_ID = tgUser ? String(tgUser.id) : (localStorage.getItem("doz_uid") || (() => {
  const id = "guest_" + Math.random().toString(36).slice(2, 9);
  localStorage.setItem("doz_uid", id);
  return id;
})());

// === تنظیمات شخصی کاربر ===
const prefs = {
  theme: localStorage.getItem("doz_theme") || "neon",
  skin: localStorage.getItem("doz_skin") || "classic",
  sound: localStorage.getItem("doz_sound") !== "false",
  haptic: localStorage.getItem("doz_haptic") !== "false",
};

// === وضعیت بازی ===
const state = {
  mode: null,          // 'online' | 'ai'
  aiLevel: "medium",   // 'easy' | 'medium' | 'hard'
  roomCode: null,
  myRole: 0,           // 1 (P1), 2 (P2), 0 (Spectator)
  boardStr: EMPTY_BOARD,
  lastMoveIdx: -1,
  turn: 1,
  startingTurn: 1,
  status: "waiting",   // 'waiting' | 'playing' | 'finished'
  winner: 0,           // 0 none, 1, 2, 3 draw
  winCells: [],
  p1Name: "بازیکن ۱",
  p2Name: "در انتظار...",
  scores: { p1: 0, p2: 0 },
  roomRef: null,
  timerInterval: null,
  timeLeft: TURN_SECONDS,
  lastReactionTime: 0,
  matchQueueRef: null,
  aiThinking: false,
};

// === عناصر صفحه ===
const $ = (id) => document.getElementById(id);
const els = {
  lobby: $("screen-lobby"),
  game: $("screen-game"),
  greeting: $("user-greeting"),
  nameInput: $("player-name-input"),
  roomInput: $("room-code-input"),
  quickStatus: $("quick-match-status"),
  board: $("board"),
  roomBadge: $("room-badge"),
  specBadge: $("spectator-badge"),
  shareBtn: $("btn-share-room"),
  p1Name: $("p1-name"),
  p2Name: $("p2-name"),
  p1Score: $("p1-score"),
  p2Score: $("p2-score"),
  p1Card: $("p1-card"),
  p2Card: $("p2-card"),
  timerText: $("timer-text"),
  timerFill: $("timer-bar-fill"),
  turnStatus: $("turn-status"),
  reactionsBar: $("reactions-bar"),
  reactionToast: $("reaction-toast"),
  gameOver: $("game-over-overlay"),
  winnerEmoji: $("winner-emoji"),
  winnerTitle: $("winner-title"),
  winnerSub: $("winner-subtitle"),
  rematchBtn: $("btn-rematch"),
  settingsModal: $("settings-modal"),
  toggleSound: $("toggle-sound"),
  toggleHaptic: $("toggle-haptic"),
};

// === موتور صدا و ویبره ===
const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
function playTone(freq, duration = 0.09, type = "sine", vol = 0.12) {
  if (!prefs.sound) return;
  if (audioCtx.state === "suspended") audioCtx.resume();
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
  gain.gain.setValueAtTime(vol, audioCtx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
  osc.connect(gain);
  gain.connect(audioCtx.destination);
  osc.start();
  osc.stop(audioCtx.currentTime + duration);
}

function playWinSound() {
  [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => playTone(f, 0.18, "triangle", 0.14), i * 100));
}

function vibrate(type = "light") {
  if (!prefs.haptic) return;
  if (tg?.HapticFeedback) {
    if (type === "win") tg.HapticFeedback.notificationOccurred("success");
    else if (type === "error") tg.HapticFeedback.notificationOccurred("error");
    else tg.HapticFeedback.impactOccurred(type);
  }
}

// === تنظیمات ظاهر ===
function applyPrefs() {
  document.body.dataset.theme = prefs.theme;
  document.body.dataset.skin = prefs.skin;
  els.toggleSound.checked = prefs.sound;
  els.toggleHaptic.checked = prefs.haptic;

  document.querySelectorAll(".theme-option").forEach((b) =>
    b.classList.toggle("selected", b.dataset.theme === prefs.theme)
  );
  document.querySelectorAll(".skin-option").forEach((b) =>
    b.classList.toggle("selected", b.dataset.skin === prefs.skin)
  );
}

// === ابزارهای صفحه بازی ===
function strToGrid(str) {
  const g = [];
  for (let r = 0; r < ROWS; r++) {
    const row = [];
    for (let c = 0; c < COLS; c++) row.push(Number(str[r * COLS + c]));
    g.push(row);
  }
  return g;
}

function gridToStr(grid) {
  return grid.flat().join("");
}

function getDropRow(grid, col) {
  for (let r = ROWS - 1; r >= 0; r--) {
    if (grid[r][col] === 0) return r;
  }
  return -1;
}

function checkWinner(grid) {
  const dirs = [[0, 1], [1, 0], [1, 1], [1, -1]];
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const p = grid[r][c];
      if (!p) continue;
      for (const [dr, dc] of dirs) {
        const cells = [[r, c]];
        for (let k = 1; k < 4; k++) {
          const nr = r + dr * k, nc = c + dc * k;
          if (nr >= 0 && nr < ROWS && nc >= 0 && nc < COLS && grid[nr][nc] === p) {
            cells.push([nr, nc]);
          } else break;
        }
        if (cells.length === 4) return { winner: p, cells: cells.map(([rr, cc]) => rr * COLS + cc) };
      }
    }
  }
  const full = grid[0].every((v) => v !== 0);
  if (full) return { winner: 3, cells: [] };
  return { winner: 0, cells: [] };
}

function getPlayerName() {
  const val = els.nameInput.value.trim();
  if (val) {
    localStorage.setItem("doz_name", val);
    return val;
  }
  return tgUser?.first_name || "بازیکن";
}

// === رندر صفحه بازی ===
function buildBoardDOM() {
  els.board.innerHTML = "";
  for (let i = 0; i < ROWS * COLS; i++) {
    const cell = document.createElement("div");
    cell.className = "cell";
    cell.dataset.col = i % COLS;
    cell.addEventListener("click", () => handleColumnClick(i % COLS));
    els.board.appendChild(cell);
  }
}

function renderGame() {
  els.p1Name.textContent = state.p1Name;
  els.p2Name.textContent = state.p2Name;
  els.p1Score.textContent = state.scores.p1;
  els.p2Score.textContent = state.scores.p2;

  els.p1Card.classList.toggle("active-turn", state.status === "playing" && state.turn === 1);
  els.p2Card.classList.toggle("active-turn", state.status === "playing" && state.turn === 2);

  // آپدیت خانه‌ها
  const cells = els.board.children;
  for (let i = 0; i < ROWS * COLS; i++) {
    const val = Number(state.boardStr[i]);
    const cell = cells[i];
    const existing = cell.firstChild;

    if (val === 0) {
      if (existing) cell.innerHTML = "";
    } else {
      if (!existing) {
        const disc = document.createElement("div");
        disc.className = `disc p${val}` + (i === state.lastMoveIdx ? " drop" : "");
        cell.appendChild(disc);
      }
      cell.firstChild.classList.toggle("win", state.winCells.includes(i));
    }
  }

  // متن وضعیت
  if (state.status === "waiting") {
    els.turnStatus.textContent = "⏳ منتظر ورود حریف... دکمه 📤 بالا رو بزن و دعوتش کن!";
  } else if (state.status === "playing") {
    if (state.myRole === 0) {
      els.turnStatus.textContent = `👁️ نوبت ${state.turn === 1 ? state.p1Name : state.p2Name}`;
    } else if (state.turn === state.myRole) {
      els.turnStatus.textContent = "🟢 نوبت توئه! یه ستون انتخاب کن";
    } else {
      els.turnStatus.textContent = state.mode === "ai" ? "🤖 ربات داره فکر می‌کنه..." : `⏳ نوبت ${state.turn === 1 ? state.p1Name : state.p2Name}...`;
    }
  } else if (state.status === "finished") {
    showGameOverModal();
  }
}

function showGameOverModal() {
  els.gameOver.classList.remove("hidden");
  els.rematchBtn.classList.toggle("hidden", state.myRole === 0);

  if (state.winner === 3) {
    els.winnerEmoji.textContent = "🤝";
    els.winnerTitle.textContent = "مساوی شد!";
    els.winnerSub.textContent = "عجب رقابت نزدیکی بود!";
  } else {
    const winnerName = state.winner === 1 ? state.p1Name : state.p2Name;
    if (state.myRole === state.winner) {
      els.winnerEmoji.textContent = "🏆";
      els.winnerTitle.textContent = "ایول! بردی!";
      els.winnerSub.textContent = `امتیاز اتاق: ${state.scores.p1} - ${state.scores.p2}`;
      playWinSound();
      vibrate("win");
      launchConfetti();
    } else if (state.myRole === 0) {
      els.winnerEmoji.textContent = "🎉";
      els.winnerTitle.textContent = `${winnerName} برنده شد!`;
      els.winnerSub.textContent = `امتیاز اتاق: ${state.scores.p1} - ${state.scores.p2}`;
    } else {
      els.winnerEmoji.textContent = "😅";
      els.winnerTitle.textContent = `${winnerName} این دست رو برد!`;
      els.winnerSub.textContent = "دست بعدی جبران کن!";
      vibrate("error");
    }
  }
}

// === تایمر نوبت ===
function startTurnTimer() {
  clearInterval(state.timerInterval);
  if (state.status !== "playing" || state.mode === "ai") {
    els.timerText.textContent = state.mode === "ai" ? "∞" : `${TURN_SECONDS}s`;
    els.timerFill.style.width = "100%";
    return;
  }

  state.timeLeft = TURN_SECONDS;
  updateTimerUI();

  state.timerInterval = setInterval(() => {
    state.timeLeft--;
    updateTimerUI();
    if (state.timeLeft <= 0) {
      clearInterval(state.timerInterval);
      // فقط بازیکنی که نوبتش بوده مهره تصادفی می‌ندازه
      if (state.turn === state.myRole && state.status === "playing") {
        const grid = strToGrid(state.boardStr);
        const validCols = [];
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

// === حرکت روی صفحه ===
function handleColumnClick(col) {
  if (state.status !== "playing" || state.myRole === 0) return;
  if (state.turn !== state.myRole || state.aiThinking) return;

  const grid = strToGrid(state.boardStr);
  const row = getDropRow(grid, col);
  if (row === -1) return;

  grid[row][col] = state.myRole;
  const moveIdx = row * COLS + col;
  const newBoardStr = gridToStr(grid);
  const res = checkWinner(grid);

  playTone(320, 0.08, "sine", 0.14);
  vibrate("medium");

  if (state.mode === "ai") {
    applyLocalMove(newBoardStr, moveIdx, res);
    if (state.status === "playing" && state.turn === 2) {
      state.aiThinking = true;
      renderGame();
      setTimeout(() => makeAIMove(), 420);
    }
  } else {
    const updates = {
      board: newBoardStr,
      lastMove: moveIdx,
      turn: state.turn === 1 ? 2 : 1,
      updatedAt: Date.now(),
    };
    if (res.winner !== 0) {
      updates.status = "finished";
      updates.winner = res.winner;
      updates.winCells = res.cells;
      if (res.winner === 1) updates["scores/p1"] = state.scores.p1 + 1;
      if (res.winner === 2) updates["scores/p2"] = state.scores.p2 + 1;
    }
    state.roomRef.update(updates);
  }
}

function applyLocalMove(newBoardStr, moveIdx, res) {
  state.boardStr = newBoardStr;
  state.lastMoveIdx = moveIdx;
  if (res.winner !== 0) {
    state.status = "finished";
    state.winner = res.winner;
    state.winCells = res.cells;
    if (res.winner === 1) state.scores.p1++;
    if (res.winner === 2) state.scores.p2++;
  } else {
    state.turn = state.turn === 1 ? 2 : 1;
  }
  renderGame();
}

// === هوش مصنوعی (آسان / متوسط / سخت با Minimax) ===
function makeAIMove() {
  const grid = strToGrid(state.boardStr);
  const validCols = [];
  for (let c = 0; c < COLS; c++) if (getDropRow(grid, c) !== -1) validCols.push(c);
  if (!validCols.length) return;

  let chosenCol = validCols[0];

  if (state.aiLevel === "easy") {
    chosenCol = validCols[Math.floor(Math.random() * validCols.length)];
  } else if (state.aiLevel === "medium") {
    chosenCol = Math.random() < 0.75 ? getBestCol(grid, 2) : validCols[Math.floor(Math.random() * validCols.length)];
  } else {
    chosenCol = getBestCol(grid, 5);
  }

  const row = getDropRow(grid, chosenCol);
  grid[row][chosenCol] = 2;
  const moveIdx = row * COLS + chosenCol;
  const res = checkWinner(grid);

  state.aiThinking = false;
  playTone(260, 0.08, "sine", 0.12);
  vibrate("light");
  applyLocalMove(gridToStr(grid), moveIdx, res);
}

function getBestCol(grid, depth) {
  const order = [3, 2, 4, 1, 5, 0, 6];
  let bestScore = -Infinity;
  let bestCol = order.find((c) => getDropRow(grid, c) !== -1);

  for (const c of order) {
    const r = getDropRow(grid, c);
    if (r === -1) continue;
    grid[r][c] = 2;
    const score = minimax(grid, depth - 1, -Infinity, Infinity, false);
    grid[r][c] = 0;
    if (score > bestScore) {
      bestScore = score;
      bestCol = c;
    }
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
      const r = getDropRow(grid, c);
      if (r === -1) continue;
      grid[r][c] = 2;
      const val = minimax(grid, depth - 1, alpha, beta, false);
      grid[r][c] = 0;
      maxEval = Math.max(maxEval, val);
      alpha = Math.max(alpha, val);
      if (beta <= alpha) break;
    }
    return maxEval;
  } else {
    let minEval = Infinity;
    for (const c of order) {
      const r = getDropRow(grid, c);
      if (r === -1) continue;
      grid[r][c] = 1;
      const val = minimax(grid, depth - 1, alpha, beta, true);
      grid[r][c] = 0;
      minEval = Math.min(minEval, val);
      beta = Math.min(beta, val);
      if (beta <= alpha) break;
    }
    return minEval;
  }
}

function evaluateGrid(grid) {
  let score = 0;
  for (let r = 0; r < ROWS; r++) {
    if (grid[r][3] === 2) score += 4;
    if (grid[r][3] === 1) score -= 4;
  }
  const scoreWindow = (w) => {
    const ai = w.filter((x) => x === 2).length;
    const hu = w.filter((x) => x === 1).length;
    const em = w.filter((x) => x === 0).length;
    if (ai === 3 && em === 1) return 12;
    if (ai === 2 && em === 2) return 3;
    if (hu === 3 && em === 1) return -14;
    return 0;
  };
  for (let r = 0; r < ROWS; r++)
    for (let c = 0; c < COLS - 3; c++)
      score += scoreWindow([grid[r][c], grid[r][c + 1], grid[r][c + 2], grid[r][c + 3]]);
  for (let c = 0; c < COLS; c++)
    for (let r = 0; r < ROWS - 3; r++)
      score += scoreWindow([grid[r][c], grid[r + 1][c], grid[r + 2][c], grid[r + 3][c]]);
  for (let r = 0; r < ROWS - 3; r++)
    for (let c = 0; c < COLS - 3; c++)
      score += scoreWindow([grid[r][c], grid[r + 1][c + 1], grid[r + 2][c + 2], grid[r + 3][c + 3]]);
  for (let r = 3; r < ROWS; r++)
    for (let c = 0; c < COLS - 3; c++)
      score += scoreWindow([grid[r][c], grid[r - 1][c + 1], grid[r - 2][c + 2], grid[r - 3][c + 3]]);
  return score;
}

// === شروع حالت ربات ===
function startAIGame(level) {
  state.mode = "ai";
  state.aiLevel = level;
  state.myRole = 1;
  state.p1Name = getPlayerName();
  const labels = { easy: "ربات آسان", medium: "ربات متوسط", hard: "ربات سخت 🔥" };
  state.p2Name = labels[level];
  state.scores = { p1: 0, p2: 0 };
  state.startingTurn = 1;
  resetLocalRound();
  openGameScreen(`🤖 ${labels[level]}`, false, false);
}

function resetLocalRound() {
  state.boardStr = EMPTY_BOARD;
  state.lastMoveIdx = -1;
  state.winner = 0;
  state.winCells = [];
  state.status = "playing";
  state.turn = state.startingTurn;
  state.aiThinking = false;
  els.gameOver.classList.add("hidden");
  renderGame();
  startTurnTimer();
  if (state.turn === 2) {
    state.aiThinking = true;
    renderGame();
    setTimeout(() => makeAIMove(), 450);
  }
}

// === حالت آنلاین (ساخت اتاق / ورود / تماشاگر) ===
function generateRoomCode() {
  return String(Math.floor(1000 + Math.random() * 9000));
}

async function createOnlineRoom(customCode = null) {
  const code = customCode || generateRoomCode();
  const name = getPlayerName();
  const ref = db.ref(`rooms/${code}`);

  await ref.set({
    board: EMPTY_BOARD,
    lastMove: -1,
    turn: 1,
    startingTurn: 1,
    status: "waiting",
    winner: 0,
    winCells: [],
    p1: { id: USER_ID, name },
    p2: null,
    scores: { p1: 0, p2: 0 },
    createdAt: Date.now(),
  });

  attachOnlineRoom(code, 1);
  return code;
}

async function joinOnlineRoom(code) {
  const cleanCode = String(code).trim();
  if (!/^\d{4}$/.test(cleanCode)) {
    alert("کد اتاق باید دقیقاً ۴ رقم باشد.");
    return;
  }
  const ref = db.ref(`rooms/${cleanCode}`);
  const snap = await ref.once("value");
  if (!snap.exists()) {
    alert("اتاقی با این کد پیدا نشد!");
    return;
  }

  const data = snap.val();
  const name = getPlayerName();
  let role = 0; // تماشاگر

  if (data.p1 && data.p1.id === USER_ID) {
    role = 1;
  } else if (data.p2 && data.p2.id === USER_ID) {
    role = 2;
  } else if (!data.p2) {
    role = 2;
    await ref.update({
      p2: { id: USER_ID, name },
      status: "playing",
      updatedAt: Date.now(),
    });
  } else {
    role = 0; // هر دو نفر پر هستند -> حالت تماشاگر!
  }

  attachOnlineRoom(cleanCode, role);
}

function attachOnlineRoom(code, role) {
  cleanupListeners();
  state.mode = "online";
  state.roomCode = code;
  state.myRole = role;
  state.roomRef = db.ref(`rooms/${code}`);
  state.lastReactionTime = Date.now();

  openGameScreen(`کد: ${code}`, true, role === 0);

  let prevTurn = null;
  let prevStatus = null;

  state.roomRef.on("value", (snap) => {
    const data = snap.val();
    if (!data) return;

    state.boardStr = data.board || EMPTY_BOARD;
    state.lastMoveIdx = data.lastMove ?? -1;
    state.turn = data.turn || 1;
    state.startingTurn = data.startingTurn || 1;
    state.status = data.status || "waiting";
    state.winner = data.winner || 0;
    state.winCells = data.winCells || [];
    state.p1Name = data.p1?.name || "بازیکن ۱";
    state.p2Name = data.p2?.name || "در انتظار...";
    state.scores = data.scores || { p1: 0, p2: 0 };

    if (state.status !== "finished") els.gameOver.classList.add("hidden");

    if (prevTurn !== state.turn || prevStatus !== state.status) {
      prevTurn = state.turn;
      prevStatus = state.status;
      startTurnTimer();
    }

    if (data.reaction && data.reaction.ts > state.lastReactionTime) {
      state.lastReactionTime = data.reaction.ts;
      showReactionToast(`${data.reaction.sender}: ${data.reaction.emoji}`);
    }

    renderGame();
  });
}

// === جستجوی حریف تصادفی (Quick Match) ===
async function startQuickMatch() {
  els.quickStatus.classList.remove("hidden");
  const queueRef = db.ref("matchmaking/waiting");
  const snap = await queueRef.once("value");
  const waiting = snap.val();

  if (waiting && waiting.userId !== USER_ID && Date.now() - waiting.ts < 60000) {
    await queueRef.remove();
    els.quickStatus.classList.add("hidden");
    await joinOnlineRoom(waiting.roomCode);
  } else {
    const code = await createOnlineRoom();
    await queueRef.set({ roomCode: code, userId: USER_ID, ts: Date.now() });
    state.matchQueueRef = queueRef;

    // اگر حریف وارد شد، پنجره جستجو بسته بشه
    db.ref(`rooms/${code}/p2`).on("value", (s) => {
      if (s.exists()) {
        els.quickStatus.classList.add("hidden");
        db.ref(`rooms/${code}/p2`).off();
      }
    });
  }
}

function cancelQuickMatch() {
  if (state.matchQueueRef) {
    state.matchQueueRef.remove();
    state.matchQueueRef = null;
  }
  els.quickStatus.classList.add("hidden");
  leaveGame();
}

// === ایموجی سریع ===
function sendReaction(emoji) {
  playTone(520, 0.06, "sine", 0.1);
  vibrate("light");
  if (state.mode === "online" && state.roomRef) {
    state.roomRef.child("reaction").set({
      emoji,
      sender: getPlayerName(),
      ts: Date.now(),
    });
  } else {
    showReactionToast(`${getPlayerName()}: ${emoji}`);
  }
}

let toastTimer = null;
function showReactionToast(text) {
  els.reactionToast.textContent = text;
  els.reactionToast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.reactionToast.classList.remove("show"), 1800);
}

// === دعوت مستقیم تلگرام ===
function shareRoomLink() {
  if (!state.roomCode) return;
  const directUrl = `${TELEGRAM_APP_LINK}?startapp=${state.roomCode}`;
  const shareText = `بیا یه دست دوز چهارتایی بزنیم! 🔴🟡\nکد اتاق: ${state.roomCode}`;
  const tgShare = `https://t.me/share/url?url=${encodeURIComponent(directUrl)}&text=${encodeURIComponent(shareText)}`;

  if (tg?.openTelegramLink) {
    tg.openTelegramLink(tgShare);
  } else {
    navigator.clipboard?.writeText(directUrl);
    alert(`لینک اتاق کپی شد:\n${directUrl}`);
  }
}

// === دست بعدی و خروج ===
function requestRematch() {
  const nextStart = state.startingTurn === 1 ? 2 : 1;
  if (state.mode === "ai") {
    state.startingTurn = nextStart;
    resetLocalRound();
  } else if (state.roomRef) {
    state.roomRef.update({
      board: EMPTY_BOARD,
      lastMove: -1,
      status: "playing",
      winner: 0,
      winCells: [],
      startingTurn: nextStart,
      turn: nextStart,
      updatedAt: Date.now(),
    });
  }
}

function openGameScreen(badgeText, showShare, isSpectator) {
  els.lobby.classList.remove("active");
  els.game.classList.add("active");
  els.roomBadge.textContent = badgeText;
  els.shareBtn.classList.toggle("hidden", !showShare);
  els.specBadge.classList.toggle("hidden", !isSpectator);
  els.gameOver.classList.add("hidden");
  buildBoardDOM();
  renderGame();
}

function cleanupListeners() {
  clearInterval(state.timerInterval);
  if (state.roomRef) {
    state.roomRef.off();
    state.roomRef = null;
  }
}

function leaveGame() {
  cleanupListeners();
  els.game.classList.remove("active");
  els.lobby.classList.add("active");
  els.gameOver.classList.add("hidden");
}

// === جشن کاغذرنگی (Confetti) ===
function launchConfetti() {
  const canvas = $("confetti-canvas");
  const ctx = canvas.getContext("2d");
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
  const pieces = Array.from({ length: 70 }, () => ({
    x: Math.random() * canvas.width,
    y: -20 - Math.random() * 120,
    w: 7 + Math.random() * 6,
    h: 5 + Math.random() * 5,
    vy: 3 + Math.random() * 4,
    vx: (Math.random() - 0.5) * 3,
    color: ["#ef4444", "#facc15", "#38bdf8", "#4ade80", "#f472b6"][Math.floor(Math.random() * 5)],
    rot: Math.random() * 360,
  }));

  let frames = 0;
  function draw() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    pieces.forEach((p) => {
      p.x += p.vx;
      p.y += p.vy;
      p.rot += 5;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate((p.rot * Math.PI) / 180);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      ctx.restore();
    });
    if (++frames < 110) requestAnimationFrame(draw);
    else ctx.clearRect(0, 0, canvas.width, canvas.height);
  }
  draw();
}

// === اتصال رویدادها و شروع برنامه ===
function init() {
  applyPrefs();

  const savedName = tgUser?.first_name || localStorage.getItem("doz_name") || "";
  els.nameInput.value = savedName;
  els.greeting.textContent = savedName ? `سلام ${savedName} 👋 آماده‌ای؟` : "خوش اومدی! آماده رقابتی؟";

  $("btn-create-room").addEventListener("click", () => createOnlineRoom());
  $("btn-join-room").addEventListener("click", () => joinOnlineRoom(els.roomInput.value));
  $("btn-quick-match").addEventListener("click", startQuickMatch);
  $("btn-cancel-match").addEventListener("click", cancelQuickMatch);

  document.querySelectorAll(".ai-btn").forEach((btn) =>
    btn.addEventListener("click", () => startAIGame(btn.dataset.level))
  );

  $("btn-leave-game").addEventListener("click", leaveGame);
  $("btn-back-lobby").addEventListener("click", leaveGame);
  $("btn-rematch").addEventListener("click", requestRematch);
  $("btn-share-room").addEventListener("click", shareRoomLink);

  document.querySelectorAll(".react-btn").forEach((btn) =>
    btn.addEventListener("click", () => sendReaction(btn.dataset.emoji))
  );

  // تنظیمات
  const openSettings = () => els.settingsModal.classList.remove("hidden");
  $("btn-open-settings").addEventListener("click", openSettings);
  $("btn-game-settings").addEventListener("click", openSettings);
  $("btn-close-settings").addEventListener("click", () => els.settingsModal.classList.add("hidden"));

  document.querySelectorAll(".theme-option").forEach((b) =>
    b.addEventListener("click", () => {
      prefs.theme = b.dataset.theme;
      localStorage.setItem("doz_theme", prefs.theme);
      applyPrefs();
      vibrate("light");
    })
  );

  document.querySelectorAll(".skin-option").forEach((b) =>
    b.addEventListener("click", () => {
      prefs.skin = b.dataset.skin;
      localStorage.setItem("doz_skin", prefs.skin);
      applyPrefs();
      vibrate("light");
    })
  );

  els.toggleSound.addEventListener("change", () => {
    prefs.sound = els.toggleSound.checked;
    localStorage.setItem("doz_sound", prefs.sound);
  });

  els.toggleHaptic.addEventListener("change", () => {
    prefs.haptic = els.toggleHaptic.checked;
    localStorage.setItem("doz_haptic", prefs.haptic);
  });

  // ورود مستقیم از لینک دعوت تلگرام (?startapp=1234)
  const startParam = tg?.initDataUnsafe?.start_param || new URLSearchParams(location.search).get("room");
  if (startParam && /^\d{4}$/.test(startParam)) {
    joinOnlineRoom(startParam);
  }
}

init();
