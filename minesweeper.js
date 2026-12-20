// === بازی مین‌روب (ورژن ۵.۰) ===
const MINE_SIZE = 8;
const MINE_TOTAL = 9;
const MINE_CELLS = MINE_SIZE * MINE_SIZE;

const mineState = {
  mode: null, // 'solo' | 'ai' | 'online'
  variant: "find", // 'find' | 'escape'
  targetScore: 0, // 0 = تا آخر صفحه، 50 یا 100
  roomCode: null,
  myRole: 1,
  roomRef: null,
  mines: [], // آرایه 64تایی 0 و 1
  opened: [], // 0=بسته، 1=باز، 2=بمب p1، 3=بمب p2، 4=بمب منفجرشده
  flags: new Set(),
  flagMode: false,
  firstClickDone: false,
  turn: 1,
  status: "waiting",
  winner: 0,
  p1: { name: "بازیکن ۱", score: 0, streak: 0 },
  p2: { name: "حریف", score: 0, streak: 0 },
  myPick: null,
  aiThinking: false,
  resultSaved: false,
  quickRef: null,
  isQuickHost: false,
  tourInfo: null,
  tourCode: null,
  tourRef: null,
  tourSize: 4,
  tourData: null,
};

function getNeighbors(idx) {
  const r = Math.floor(idx / MINE_SIZE), c = idx % MINE_SIZE, res = [];
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      if (dr === 0 && dc === 0) continue;
      const nr = r + dr, nc = c + dc;
      if (nr >= 0 && nr < MINE_SIZE && nc >= 0 && nc < MINE_SIZE) res.push(nr * MINE_SIZE + nc);
    }
  }
  return res;
}

function generateMines(safeIdx = -1) {
  const arr = Array(MINE_CELLS).fill(0);
  let placed = 0;
  while (placed < MINE_TOTAL) {
    const idx = Math.floor(Math.random() * MINE_CELLS);
    if (idx !== safeIdx && arr[idx] === 0) {
      arr[idx] = 1;
      placed++;
    }
  }
  return arr;
}

function countAdjMines(mines, idx) {
  return getNeighbors(idx).reduce((sum, n) => sum + (mines[n] ? 1 : 0), 0);
}

// باز شدن موجی خونه‌های پوچ (Flood Fill)
function floodOpen(mines, opened, startIdx) {
  const newlyOpened = [];
  const queue = [{ idx: startIdx, dist: 0 }];
  const visited = new Set([startIdx]);
  while (queue.length) {
    const { idx, dist } = queue.shift();
    if (opened[idx] !== 0) continue;
    opened[idx] = 1;
    newlyOpened.push({ idx, dist });
    if (countAdjMines(mines, idx) === 0) {
      for (const n of getNeighbors(idx)) {
        if (!visited.has(n) && opened[n] === 0 && !mines[n]) {
          visited.add(n);
          queue.push({ idx: n, dist: dist + 1 });
        }
      }
    }
  }
  return newlyOpened;
}

function allSafeOpened(mines, opened) {
  for (let i = 0; i < MINE_CELLS; i++) {
    if (!mines[i] && opened[i] === 0) return false;
  }
  return true;
}

// === انیمیشن‌ها و افکت‌ها ===
function triggerMineShake() {
  const b = $("mine-board");
  b.classList.remove("shake");
  void b.offsetWidth;
  b.classList.add("shake");
  vibrate("error");
}

function spawnFloatScore(idx, text, type = "pos") {
  const board = $("mine-board");
  const layer = $("mine-fx-layer");
  const cell = board.children[idx];
  if (!cell || !layer) return;
  const bRect = board.getBoundingClientRect();
  const cRect = cell.getBoundingClientRect();
  const el = document.createElement("div");
  el.className = `float-score ${type}`;
  el.textContent = text;
  el.style.left = `${cRect.left - bRect.left + cRect.width / 2}px`;
  el.style.top = `${cRect.top - bRect.top + cRect.height / 2}px`;
  layer.appendChild(el);
  setTimeout(() => el.remove(), 1200);
}

// === ثبت امتیاز در لیدربورد و بازی‌های اخیر ===
function recordMinePoints(pts, isWin, isLoss, isDraw) {
  if (mineState.resultSaved || pts <= 0) return;
  mineState.resultSaved = true;
  const name = getPlayerName();
  const wInc = isWin ? 1 : 0;

  db.ref(`players/${USER_ID}`).transaction((curr) => {
    const p = curr || { points: 0, wins: 0, losses: 0, draws: 0, streak: 0, bestStreak: 0 };
    const ns = isWin ? (p.streak || 0) + 1 : 0;
    return {
      name,
      points: (p.points || 0) + pts,
      wins: (p.wins || 0) + wInc,
      losses: (p.losses || 0) + (isLoss ? 1 : 0),
      draws: (p.draws || 0) + (isDraw ? 1 : 0),
      streak: ns,
      bestStreak: Math.max(p.bestStreak || 0, ns),
      updatedAt: Date.now(),
    };
  });

  const keys = getPeriodKeys();
  [
    `leaderboards/daily/${keys.daily}/${USER_ID}`,
    `leaderboards/weekly/${keys.weekly}/${USER_ID}`,
    `leaderboards/monthly/${keys.monthly}/${USER_ID}`,
    `gameLeaderboards/mine/all/${USER_ID}`,
    `gameLeaderboards/mine/daily/${keys.daily}/${USER_ID}`,
    `gameLeaderboards/mine/weekly/${keys.weekly}/${USER_ID}`,
    `gameLeaderboards/mine/monthly/${keys.monthly}/${USER_ID}`,
  ].forEach((path) => {
    db.ref(path).transaction((curr) => ({
      name,
      points: ((curr && curr.points) || 0) + pts,
      wins: ((curr && curr.wins) || 0) + wInc,
    }));
  });
}

function logMineRecent(modeLabel, p1, p2, resultText) {
  db.ref("recentGames").push({
    game: "mine",
    gameTitle: "💣 مین‌روب",
    mode: modeLabel,
    p1,
    p2,
    result: resultText,
    ts: Date.now(),
  });
}

// === ساخت و رندر صفحه مین‌روب ===
function buildMineBoardDOM() {
  const b = $("mine-board");
  b.innerHTML = "";
  for (let i = 0; i < MINE_CELLS; i++) {
    const cell = document.createElement("div");
    cell.className = "mine-cell";
    cell.addEventListener("click", () => handleMineCellClick(i));
    b.appendChild(cell);
  }
}

function renderMineUI(rippleMap = null) {
  const isFind = mineState.variant === "find";
  $("mine-mode-pill").textContent = isFind ? "🎯 شکار بمب" : "🏃 فرار از بمب";
  $("mine-p1-name").textContent = mineState.p1.name;
  $("mine-p1-score").textContent = isFind ? `${mineState.p1.score} 💣` : mineState.p1.score;
  $("mine-p1-streak").textContent = !isFind && mineState.p1.streak > 0 ? `🔥 استریک ${mineState.p1.streak}` : "";

  if (mineState.mode === "solo") {
    $("mine-p2-name").textContent = "خونه‌های باقی‌مانده";
    const rem = mineState.opened.filter((v, i) => !mineState.mines[i] && v === 0).length;
    $("mine-p2-score").textContent = rem;
    $("mine-p2-streak").textContent = "";
    $("mine-center-label").textContent = "بمب";
    $("mine-center-val").textContent = `${MINE_TOTAL} 💣`;
  } else {
    $("mine-p2-name").textContent = mineState.p2.name;
    $("mine-p2-score").textContent = isFind ? `${mineState.p2.score} 💣` : mineState.p2.score;
    $("mine-p2-streak").textContent = !isFind && mineState.p2.streak > 0 ? `🔥 استریک ${mineState.p2.streak}` : "";
    $("mine-center-label").textContent = "هدف";
    $("mine-center-val").textContent = isFind ? "5 💣" : (mineState.targetScore > 0 ? `${mineState.targetScore} ⭐` : "کل صفحه");
  }

  $("mine-p1-card").classList.toggle("active-turn", mineState.status === "playing" && isFind && mineState.turn === 1);
  $("mine-p2-card").classList.toggle("active-turn", mineState.status === "playing" && isFind && mineState.turn === 2);

  const cells = $("mine-board").children;
  for (let i = 0; i < MINE_CELLS; i++) {
    const el = cells[i];
    const st = mineState.opened[i];
    el.className = "mine-cell";
    el.style.animationDelay = "0ms";
    el.textContent = "";

    if (st === 0) {
      if (mineState.mode === "solo" && mineState.flags.has(i)) {
        el.classList.add("flagged");
        el.textContent = "🚩";
      } else if (mineState.myPick === i) {
        el.classList.add("picked-me");
        el.textContent = "🎯";
      }
    } else if (st === 1) {
      el.classList.add("open");
      const n = countAdjMines(mineState.mines, i);
      if (n > 0) {
        el.textContent = n;
        el.classList.add(`num-${n}`);
      }
      if (rippleMap && rippleMap.has(i)) {
        el.classList.add("ripple-in");
        el.style.animationDelay = `${Math.min(rippleMap.get(i) * 35, 280)}ms`;
      }
    } else if (st === 2) {
      el.classList.add("open", "bomb-found-p1");
      el.textContent = "💣";
    } else if (st === 3) {
      el.classList.add("open", "bomb-found-p2");
      el.textContent = "💣";
    } else if (st === 4) {
      el.classList.add("open", "bomb-hit");
      el.textContent = "💥";
    }
  }

  if (mineState.status === "waiting") {
    $("mine-status").textContent = "⏳ منتظر ورود حریف... دکمه 📤 بالا رو بزن!";
  } else if (mineState.status === "playing") {
    if (mineState.mode === "solo") {
      $("mine-status").textContent = mineState.flagMode ? "🚩 حالت پرچم فعاله — روی بمب‌ها پرچم بذار" : "🏃 خونه‌های امن رو باز کن و استریک بساز!";
    } else if (isFind) {
      if (mineState.myRole === 0) $("mine-status").textContent = `👁️ نوبت ${mineState.turn === 1 ? mineState.p1.name : mineState.p2.name}`;
      else if (mineState.turn === mineState.myRole) $("mine-status").textContent = "🟢 نوبت توئه! یه بمب شکار کن 💣";
      else $("mine-status").textContent = `⏳ نوبت ${mineState.turn === 1 ? mineState.p1.name : mineState.p2.name}...`;
    } else {
      if (mineState.myRole === 0) $("mine-status").textContent = "👁️ بازیکنان در حال انتخاب مخفیانه...";
      else if (mineState.myPick !== null) $("mine-status").textContent = "⏳ انتخابت ثبت شد! منتظر انتخاب حریف...";
      else $("mine-status").textContent = "🏃 یه خونه امن انتخاب کن (همزمان با حریف رو می‌شه!)";
    }
  } else if (mineState.status === "finished") {
    showMineGameOver();
  }
}

// === منطق کلیک روی خونه ===
function handleMineCellClick(idx) {
  if (mineState.status !== "playing" || mineState.myRole === 0 || mineState.aiThinking) return;
  if (mineState.opened[idx] !== 0) return;

  if (mineState.mode === "solo") {
    if (mineState.flagMode) {
      if (mineState.flags.has(idx)) mineState.flags.delete(idx);
      else mineState.flags.add(idx);
      playTone(420, 0.05, "sine", 0.08);
      renderMineUI();
      return;
    }
    if (mineState.flags.has(idx)) return;
    if (!mineState.firstClickDone) {
      mineState.mines = generateMines(idx);
      mineState.firstClickDone = true;
    }
    if (mineState.mines[idx]) {
      mineState.opened[idx] = 4;
      mineState.p1.score -= 15;
      mineState.p1.streak = 0;
      triggerMineShake();
      playTone(130, 0.25, "sawtooth", 0.18);
      spawnFloatScore(idx, "-15 💥", "neg");
      renderMineUI();
    } else {
      const pts = 10 + mineState.p1.streak;
      mineState.p1.score += pts;
      mineState.p1.streak++;
      const newly = floodOpen(mineState.mines, mineState.opened, idx);
      const rMap = new Map(newly.map((x) => [x.idx, x.dist]));
      playTone(540, 0.08, "sine", 0.12);
      vibrate("light");
      spawnFloatScore(idx, `+${pts} 🔥`, "pos");
      if (allSafeOpened(mineState.mines, mineState.opened)) {
        mineState.status = "finished";
        mineState.winner = 1;
      }
      renderMineUI(rMap);
    }
    return;
  }

  if (mineState.mode === "ai") {
    if (mineState.variant === "find") {
      if (mineState.turn !== 1) return;
      applyFindMoveLocal(1, idx);
      if (mineState.status === "playing" && mineState.turn === 2) {
        mineState.aiThinking = true;
        renderMineUI();
        setTimeout(runMineAIFindTurn, 650);
      }
    } else {
      if (mineState.myPick !== null) return;
      mineState.myPick = idx;
      renderMineUI();
      mineState.aiThinking = true;
      setTimeout(() => {
        const aiIdx = pickMineAICell(false);
        resolveEscapeRoundLocal(idx, aiIdx);
        mineState.aiThinking = false;
      }, 450);
    }
    return;
  }

  if (mineState.mode === "online" && mineState.roomRef) {
    if (mineState.variant === "find") {
      if (mineState.turn !== mineState.myRole) return;
      applyFindMoveOnline(idx);
    } else {
      if (mineState.myPick !== null) return;
      mineState.myPick = idx;
      playTone(460, 0.06, "sine", 0.1);
      vibrate("light");
      renderMineUI();
      mineState.roomRef.child(`picks/p${mineState.myRole}`).set(idx);
    }
  }
}

// === حالت ۱ (پیدا کردن بمب): لوکال / ربات ===
function applyFindMoveLocal(role, idx) {
  if (mineState.mines[idx]) {
    mineState.opened[idx] = role === 1 ? 2 : 3;
    const p = role === 1 ? mineState.p1 : mineState.p2;
    p.score++;
    triggerMineShake();
    playTone(role === 1 ? 660 : 220, 0.16, "triangle", 0.16);
    spawnFloatScore(idx, "+1 💣", role === 1 ? "pos" : "neg");
    if (p.score >= 5) {
      mineState.status = "finished";
      mineState.winner = role;
    }
    renderMineUI();
  } else {
    const newly = floodOpen(mineState.mines, mineState.opened, idx);
    const rMap = new Map(newly.map((x) => [x.idx, x.dist]));
    playTone(360, 0.07, "sine", 0.1);
    mineState.turn = role === 1 ? 2 : 1;
    renderMineUI(rMap);
  }
}

function pickMineAICell(wantMine) {
  const closed = [];
  for (let i = 0; i < MINE_CELLS; i++) if (mineState.opened[i] === 0) closed.push(i);
  if (!closed.length) return -1;
  const mines = closed.filter((i) => mineState.mines[i]);
  const safes = closed.filter((i) => !mineState.mines[i]);
  if (wantMine && mines.length && Math.random() < 0.35) return mines[Math.floor(Math.random() * mines.length)];
  if (!wantMine && safes.length && Math.random() < 0.8) return safes[Math.floor(Math.random() * safes.length)];
  return closed[Math.floor(Math.random() * closed.length)];
}

function runMineAIFindTurn() {
  if (mineState.status !== "playing" || mineState.turn !== 2) { mineState.aiThinking = false; return; }
  const idx = pickMineAICell(true);
  if (idx === -1) { mineState.aiThinking = false; return; }
  applyFindMoveLocal(2, idx);
  if (mineState.status === "playing" && mineState.turn === 2) {
    setTimeout(runMineAIFindTurn, 700);
  } else {
    mineState.aiThinking = false;
  }
}

// === حالت ۲ (فرار از بمب همزمان): لوکال / ربات ===
function resolveEscapeRoundLocal(p1Idx, p2Idx) {
  const rMap = new Map();
  let shaken = false;
  const same = p1Idx === p2Idx;

  const evalPick = (p, idx, isSame) => {
    if (mineState.mines[idx]) {
      mineState.opened[idx] = 4;
      p.score -= 15;
      p.streak = 0;
      if (!shaken) { triggerMineShake(); shaken = true; }
      spawnFloatScore(idx, "-15 💥", "neg");
    } else {
      const base = isSame ? 5 : 10;
      const gain = base + p.streak;
      p.score += gain;
      p.streak++;
      const newly = floodOpen(mineState.mines, mineState.opened, idx);
      newly.forEach((x) => rMap.set(x.idx, x.dist));
      spawnFloatScore(idx, isSame ? `+${gain} 🤝` : `+${gain} 🔥`, isSame ? "shared" : "pos");
    }
  };

  evalPick(mineState.p1, p1Idx, same);
  if (p2Idx !== -1) evalPick(mineState.p2, p2Idx, same);
  playTone(shaken ? 140 : 560, 0.14, shaken ? "sawtooth" : "sine", 0.14);

  mineState.myPick = null;
  const targetHit = mineState.targetScore > 0 && (mineState.p1.score >= mineState.targetScore || mineState.p2.score >= mineState.targetScore);
  if (targetHit || allSafeOpened(mineState.mines, mineState.opened)) {
    mineState.status = "finished";
    mineState.winner = mineState.p1.score > mineState.p2.score ? 1 : mineState.p2.score > mineState.p1.score ? 2 : 3;
  }
  renderMineUI(rMap);
}

// === آنلاین ۱ به ۱ ===
async function createMineRoom(customCode = null) {
  const code = customCode || String(Math.floor(1000 + Math.random() * 9000));
  mineState.tourInfo = null;
  await db.ref(`mineRooms/${code}`).set({
    variant: mineState.variant,
    targetScore: mineState.variant === "escape" ? mineState.targetScore : 0,
    mines: generateMines(),
    opened: Array(MINE_CELLS).fill(0),
    turn: 1,
    status: "waiting",
    winner: 0,
    p1: { id: USER_ID, name: getPlayerName(), score: 0, streak: 0 },
    p2: null,
    picks: null,
    fx: null,
    createdAt: Date.now(),
  });
  attachMineRoom(code, 1, true);
  return code;
}

async function joinMineRoom(code) {
  const clean = String(code).replace(/^MN/i, "").trim();
  if (!/^\d{4}$/.test(clean)) { alert("کد اتاق باید ۴ رقم باشد."); return; }
  const ref = db.ref(`mineRooms/${clean}`);
  const snap = await ref.once("value");
  if (!snap.exists()) { alert("اتاق مین‌روب پیدا نشد!"); return; }
  const d = snap.val();
  let role = 0;
  if (d.p1?.id === USER_ID) role = 1;
  else if (d.p2?.id === USER_ID) role = 2;
  else if (!d.p2) {
    role = 2;
    await ref.update({ p2: { id: USER_ID, name: getPlayerName(), score: 0, streak: 0 }, status: "playing" });
  }
  mineState.tourInfo = null;
  attachMineRoom(clean, role, true);
}

async function applyFindMoveOnline(idx) {
  const snap = await mineState.roomRef.once("value");
  const d = snap.val();
  if (!d || d.status !== "playing" || d.turn !== mineState.myRole) return;
  const opened = d.opened.slice();
  if (opened[idx] !== 0) return;

  const updates = {};
  if (d.mines[idx]) {
    opened[idx] = mineState.myRole === 1 ? 2 : 3;
    const key = mineState.myRole === 1 ? "p1" : "p2";
    const newScore = (d[key].score || 0) + 1;
    updates[`${key}/score`] = newScore;
    updates.opened = opened;
    updates.fx = { ts: Date.now(), items: [{ idx, text: "+1 💣", type: "pos", shake: true }] };
    if (newScore >= 5) {
      updates.status = "finished";
      updates.winner = mineState.myRole;
    }
  } else {
    floodOpen(d.mines, opened, idx);
    updates.opened = opened;
    updates.turn = mineState.myRole === 1 ? 2 : 1;
    updates.fx = { ts: Date.now(), items: [{ idx, text: "", type: "pos", shake: false }] };
  }
  await mineState.roomRef.update(updates);
}

async function resolveEscapeOnline(d) {
  const p1Idx = d.picks.p1, p2Idx = d.picks.p2;
  const opened = d.opened.slice();
  const p1 = { ...d.p1 }, p2 = { ...d.p2 };
  const same = p1Idx === p2Idx;
  const fxItems = [];

  const evalP = (p, idx) => {
    if (d.mines[idx]) {
      opened[idx] = 4;
      p.score -= 15;
      p.streak = 0;
      fxItems.push({ idx, text: "-15 💥", type: "neg", shake: true });
    } else {
      const gain = (same ? 5 : 10) + (p.streak || 0);
      p.score += gain;
      p.streak = (p.streak || 0) + 1;
      floodOpen(d.mines, opened, idx);
      fxItems.push({ idx, text: same ? `+${gain} 🤝` : `+${gain} 🔥`, type: same ? "shared" : "pos", shake: false });
    }
  };

  evalP(p1, p1Idx);
  evalP(p2, p2Idx);

  const updates = { opened, p1, p2, picks: null, fx: { ts: Date.now(), items: fxItems } };
  const tHit = d.targetScore > 0 && (p1.score >= d.targetScore || p2.score >= d.targetScore);
  if (tHit || allSafeOpened(d.mines, opened)) {
    updates.status = "finished";
    updates.winner = p1.score > p2.score ? 1 : p2.score > p1.score ? 2 : 3;
  }
  await mineState.roomRef.update(updates);
}

function attachMineRoom(code, role, showShare) {
  cleanupMineRoom();
  mineState.mode = "online";
  mineState.roomCode = code;
  mineState.myRole = role;
  mineState.roomRef = db.ref(`mineRooms/${code}`);
  mineState.resultSaved = false;
  mineState.myPick = null;

  openMineScreen(mineState.tourInfo ? "🏆 جام مین‌روب" : `اتاق مین‌روب: ${code}`, showShare, false);

  let lastFxTs = Date.now();
  mineState.roomRef.on("value", (snap) => {
    const d = snap.val();
    if (!d) return;

    mineState.variant = d.variant || "find";
    mineState.targetScore = d.targetScore || 0;
    mineState.mines = d.mines || [];
    mineState.opened = d.opened || Array(MINE_CELLS).fill(0);
    mineState.turn = d.turn || 1;
    mineState.status = d.status || "waiting";
    mineState.winner = d.winner || 0;
    mineState.p1 = d.p1 || { name: "بازیکن ۱", score: 0, streak: 0 };
    mineState.p2 = d.p2 || { name: "در انتظار...", score: 0, streak: 0 };

    if (!d.picks || d.picks[`p${role}`] === undefined) mineState.myPick = null;
    else mineState.myPick = d.picks[`p${role}`];

    if (d.status !== "finished") {
      $("mine-over-overlay").classList.add("hidden");
      mineState.resultSaved = false;
    }

    if (d.fx && d.fx.ts > lastFxTs) {
      lastFxTs = d.fx.ts;
      (d.fx.items || []).forEach((it) => {
        if (it.shake) triggerMineShake();
        if (it.text) spawnFloatScore(it.idx, it.text, it.type);
      });
    }

    renderMineUI();

    if (d.status === "playing" && d.variant === "escape" && role === 1 && d.picks && d.picks.p1 !== undefined && d.picks.p2 !== undefined) {
      resolveEscapeOnline(d);
    }
  });
}

// === جستجوی حریف تصادفی مین‌روب ===
async function startMineQuickMatch() {
  $("mine-quick-status").classList.remove("hidden");
  const qRef = db.ref(`mineMatchmaking/${mineState.variant}`);
  const snap = await qRef.once("value");
  const w = snap.val();

  if (w && w.userId !== USER_ID && Date.now() - w.ts < 60000) {
    const rSnap = await db.ref(`mineRooms/${w.roomCode}`).once("value");
    const rData = rSnap.val();
    await qRef.remove();
    if (rData && rData.status === "waiting" && !rData.p2) {
      $("mine-quick-status").classList.add("hidden");
      await joinMineRoom(w.roomCode);
      return;
    }
  }

  const code = await createMineRoom();
  mineState.isQuickHost = true;
  mineState.quickRef = qRef;
  await qRef.set({ roomCode: code, userId: USER_ID, ts: Date.now() });
  qRef.onDisconnect().remove();
  db.ref(`mineRooms/${code}`).onDisconnect().remove();

  db.ref(`mineRooms/${code}/p2`).on("value", (s) => {
    if (s.exists()) {
      $("mine-quick-status").classList.add("hidden");
      mineState.isQuickHost = false;
      qRef.onDisconnect().cancel();
      db.ref(`mineRooms/${code}`).onDisconnect().cancel();
      db.ref(`mineRooms/${code}/p2`).off();
    }
  });
}

function cleanupMineQuick() {
  if (mineState.isQuickHost) {
    if (mineState.quickRef) { mineState.quickRef.onDisconnect().cancel(); mineState.quickRef.remove(); mineState.quickRef = null; }
    if (mineState.roomCode && mineState.status === "waiting") {
      db.ref(`mineRooms/${mineState.roomCode}`).onDisconnect().cancel();
      db.ref(`mineRooms/${mineState.roomCode}`).remove();
    }
    mineState.isQuickHost = false;
  }
  $("mine-quick-status").classList.add("hidden");
}

// === پایان بازی و انیمیشن برد و باخت ===
function showMineGameOver() {
  if (!$("mine-over-overlay").classList.contains("hidden")) return;
  const card = $("mine-over-card");
  card.classList.remove("win-fx", "lose-fx");
  $("mine-over-overlay").classList.remove("hidden");

  if (mineState.tourInfo && (mineState.winner === 1 || mineState.winner === 2)) {
    onMineTourFinished(mineState.tourInfo.tourCode, mineState.tourInfo.matchId, mineState.winner);
  }

  let pts = 0;
  if (mineState.mode === "solo") {
    card.classList.add("win-fx");
    pts = Math.max(2, Math.min(20, Math.floor(mineState.p1.score / 25)));
    recordMinePoints(pts, true, false, false);
    logMineRecent("تک‌نفره", mineState.p1.name, "مین‌روب", `امتیاز: ${mineState.p1.score}`);
    $("mine-over-emoji").textContent = "🏆";
    $("mine-over-title").textContent = "تمومش کردی!";
    $("mine-over-sub").textContent = `امتیاز نهایی: ${mineState.p1.score}`;
    playWinSound(); vibrate("win"); launchConfetti();
  } else if (mineState.winner === 3) {
    pts = mineState.mode === "online" ? 5 : 2;
    recordMinePoints(pts, false, false, true);
    $("mine-over-emoji").textContent = "🤝";
    $("mine-over-title").textContent = "مساوی شد!";
    $("mine-over-sub").textContent = `${mineState.p1.score} - ${mineState.p2.score}`;
  } else if (mineState.myRole === mineState.winner) {
    card.classList.add("win-fx");
    pts = mineState.mode === "online" ? (mineState.tourInfo ? 25 : 15) : 6;
    recordMinePoints(pts, true, false, false);
    $("mine-over-emoji").textContent = "🏆";
    $("mine-over-title").textContent = "ایول! بردی!";
    $("mine-over-sub").textContent = `نتیجه: ${mineState.p1.score} - ${mineState.p2.score}`;
    playWinSound(); vibrate("win"); launchConfetti();
  } else {
    card.classList.add("lose-fx");
    pts = mineState.mode === "online" ? 2 : 0;
    recordMinePoints(pts, false, true, false);
    const wName = mineState.winner === 1 ? mineState.p1.name : mineState.p2.name;
    $("mine-over-emoji").textContent = "💥";
    $("mine-over-title").textContent = `${wName} برنده شد!`;
    $("mine-over-sub").textContent = `نتیجه: ${mineState.p1.score} - ${mineState.p2.score}`;
    vibrate("error");
  }

  if (mineState.mode === "ai" || (mineState.mode === "online" && mineState.myRole === 1)) {
    const resTxt = mineState.winner === 3 ? "مساوی" : `برنده: ${mineState.winner === 1 ? mineState.p1.name : mineState.p2.name}`;
    logMineRecent(mineState.tourInfo ? "تورنومنت" : mineState.mode === "ai" ? "ربات" : "آنلاین", mineState.p1.name, mineState.p2.name, resTxt);
  }

  $("mine-over-pts").textContent = pts > 0 ? `+${pts} امتیاز ثبت شد!` : "";
  $("mine-over-pts").classList.toggle("hidden", pts <= 0);
  $("btn-mine-rematch").classList.toggle("hidden", mineState.mode === "online" && mineState.tourInfo && mineState.winner !== 3);
}

// === شروع تک‌نفره و ربات ===
function startMineSolo() {
  cleanupMineRoom();
  mineState.mode = "solo";
  mineState.variant = "escape";
  mineState.myRole = 1;
  mineState.mines = Array(MINE_CELLS).fill(0);
  mineState.opened = Array(MINE_CELLS).fill(0);
  mineState.flags = new Set();
  mineState.flagMode = false;
  mineState.firstClickDone = false;
  mineState.status = "playing";
  mineState.winner = 0;
  mineState.p1 = { name: getPlayerName(), score: 0, streak: 0 };
  mineState.resultSaved = false;
  mineState.tourInfo = null;
  openMineScreen("🚩 تک‌نفره", false, true);
  renderMineUI();
}

function startMineAI() {
  cleanupMineRoom();
  mineState.mode = "ai";
  mineState.myRole = 1;
  mineState.mines = generateMines();
  mineState.opened = Array(MINE_CELLS).fill(0);
  mineState.turn = 1;
  mineState.myPick = null;
  mineState.aiThinking = false;
  mineState.status = "playing";
  mineState.winner = 0;
  mineState.p1 = { name: getPlayerName(), score: 0, streak: 0 };
  mineState.p2 = { name: "ربات مین‌روب 🤖", score: 0, streak: 0 };
  mineState.resultSaved = false;
  mineState.tourInfo = null;
  openMineScreen("🤖 دوئل با ربات", false, false);
  renderMineUI();
}

// === تورنومنت مین‌روب ===
function openMineTourScreen() {
  els.lobby.classList.remove("active");
  $("screen-mine-tour").classList.add("active");
  $("mintour-setup").classList.remove("hidden");
  $("mintour-active").classList.add("hidden");
  $("btn-share-mintour").classList.add("hidden");
}

async function createMineTournament() {
  const code = String(Math.floor(1000 + Math.random() * 9000));
  await db.ref(`mineTournaments/${code}`).set({
    size: mineState.tourSize,
    variant: mineState.variant,
    targetScore: mineState.variant === "escape" ? (mineState.targetScore || 50) : 0,
    status: "waiting",
    createdAt: Date.now(),
    players: { [USER_ID]: { id: USER_ID, name: getPlayerName() } },
  });
  attachMineTournament(code);
}

async function joinMineTournament(code) {
  const clean = String(code).replace(/^MNT/i, "").trim();
  if (!/^\d{4}$/.test(clean)) { alert("کد تورنومنت ۴ رقم است."); return; }
  const ref = db.ref(`mineTournaments/${clean}`);
  const snap = await ref.once("value");
  if (!snap.exists()) { alert("تورنومنت مین‌روب پیدا نشد!"); return; }
  const d = snap.val();
  const players = d.players || {};
  if (!players[USER_ID] && d.status === "waiting" && Object.keys(players).length < d.size) {
    await ref.child(`players/${USER_ID}`).set({ id: USER_ID, name: getPlayerName() });
    if (Object.keys(players).length + 1 === d.size) {
      const updated = (await ref.child("players").once("value")).val();
      await startTournamentBracket(ref, d.size, updated);
    }
  }
  attachMineTournament(clean);
}

function attachMineTournament(code) {
  if (mineState.tourRef) mineState.tourRef.off();
  mineState.tourCode = code;
  mineState.tourRef = db.ref(`mineTournaments/${code}`);
  els.lobby.classList.remove("active");
  $("screen-mine-tour").classList.add("active");
  $("mintour-setup").classList.add("hidden");
  $("mintour-active").classList.remove("hidden");
  $("mintour-badge").textContent = `جام مین‌روب #${code}`;
  $("btn-share-mintour").classList.remove("hidden");

  mineState.tourRef.on("value", (snap) => {
    if (!snap.exists()) return;
    mineState.tourData = snap.val();
    renderMineTour();
  });
}

function renderMineTour() {
  const d = mineState.tourData;
  const players = Object.values(d.players || {});
  if (d.status === "waiting") {
    $("mintour-status").textContent = `⏳ منتظر تکمیل ظرفیت (${players.length} از ${d.size} نفر)`;
    $("mintour-waiting").classList.remove("hidden");
    $("mintour-bracket-wrap").classList.add("hidden");
    $("mintour-champ").classList.add("hidden");
    $("mintour-players").innerHTML = players.map((p, i) => `<div class="lb-row"><span>${i + 1}. ${escapeHtml(p.name)}</span><span>✅ آماده</span></div>`).join("");
  } else {
    $("mintour-waiting").classList.add("hidden");
    $("mintour-bracket-wrap").classList.remove("hidden");
    if (d.status === "finished" && d.champion) {
      $("mintour-champ").classList.remove("hidden");
      $("mintour-champ-name").textContent = d.champion.name;
      $("mintour-status").textContent = "🎉 تورنومنت مین‌روب به پایان رسید!";
    } else {
      $("mintour-champ").classList.add("hidden");
      $("mintour-status").textContent = "💣 مسابقات در حال برگزاری است!";
    }
    const matches = d.matches || {};
    $("mintour-bracket").innerHTML = Object.keys(matches).sort().map((mId) => {
      const m = matches[mId];
      const wId = m.winner?.id;
      const canPlay = m.p1 && m.p2 && !wId;
      const isMine = canPlay && (m.p1.id === USER_ID || m.p2.id === USER_ID);
      let btn = "";
      if (isMine) btn = `<button class="btn btn-primary tour-play-btn" onclick="enterMineTourMatch('${mId}')">💣 ورود به مسابقه</button>`;
      else if (canPlay) btn = `<button class="btn btn-secondary tour-play-btn" onclick="enterMineTourMatch('${mId}')">👁️ تماشا</button>`;
      else if (wId) btn = `<span class="tour-done-tag">برنده: ${escapeHtml(m.winner.name)} 🏆</span>`;
      return `<div class="match-card ${isMine ? "my-match" : ""}"><div class="match-title">${m.title}</div><div class="match-players"><span class="${wId === m.p1?.id ? "winner-text" : ""}">${m.p1 ? escapeHtml(m.p1.name) : "..."}</span><span class="vs-small">VS</span><span class="${wId === m.p2?.id ? "winner-text" : ""}">${m.p2 ? escapeHtml(m.p2.name) : "..."}</span></div>${btn}</div>`;
    }).join("");
  }
}

window.enterMineTourMatch = async function (matchId) {
  const m = mineState.tourData?.matches?.[matchId];
  if (!m || !m.p1 || !m.p2) return;
  const roomId = `MNT_${mineState.tourCode}_${matchId}`;
  const ref = db.ref(`mineRooms/${roomId}`);
  const snap = await ref.once("value");
  if (!snap.exists()) {
    await ref.set({
      variant: mineState.tourData.variant || "find",
      targetScore: mineState.tourData.targetScore || 0,
      mines: generateMines(),
      opened: Array(MINE_CELLS).fill(0),
      turn: 1,
      status: "playing",
      winner: 0,
      p1: { id: m.p1.id, name: m.p1.name, score: 0, streak: 0 },
      p2: { id: m.p2.id, name: m.p2.name, score: 0, streak: 0 },
      picks: null,
      fx: null,
    });
  }
  const role = m.p1.id === USER_ID ? 1 : m.p2.id === USER_ID ? 2 : 0;
  mineState.tourInfo = { tourCode: mineState.tourCode, matchId };
  $("screen-mine-tour").classList.remove("active");
  attachMineRoom(roomId, role, false);
};

async function onMineTourFinished(tourCode, matchId, winnerRole) {
  const mRef = db.ref(`mineTournaments/${tourCode}/matches/${matchId}`);
  const m = (await mRef.once("value")).val();
  if (!m || m.winner) return;
  const winner = winnerRole === 1 ? m.p1 : m.p2;
  await mRef.update({ winner });
  if (m.nextMatch === "CHAMPION") await db.ref(`mineTournaments/${tourCode}`).update({ status: "finished", champion: winner });
  else await db.ref(`mineTournaments/${tourCode}/matches/${m.nextMatch}/${m.nextSlot}`).set(winner);
}

// === ناوبری و رویدادها ===
function openMineScreen(badge, showShare, isSolo) {
  els.lobby.classList.remove("active");
  $("screen-mine").classList.add("active");
  $("mine-room-badge").textContent = badge;
  $("btn-share-mine").classList.toggle("hidden", !showShare);
  $("mine-solo-tools").classList.toggle("hidden", !isSolo);
  $("mine-over-overlay").classList.add("hidden");
  buildMineBoardDOM();
}

function cleanupMineRoom() {
  if (mineState.roomRef) { mineState.roomRef.off(); mineState.roomRef = null; }
}

function leaveMineScreen() {
  cleanupMineQuick();
  cleanupMineRoom();
  $("screen-mine").classList.remove("active");
  $("mine-over-overlay").classList.add("hidden");
  if (mineState.tourInfo) { mineState.tourInfo = null; $("screen-mine-tour").classList.add("active"); }
  else els.lobby.classList.add("active");
}

function initMinesweeper() {
// === موتور هوش مصنوعی استنتاجی (۳ سطح: آسان / متوسط / سخت) ===
mineState.aiDiff = "medium";
let pendingMineAiVariant = "find";

function analyzeMineBoard() {
  const certainBombs = new Set();
  const certainSafes = new Set();
  const riskMap = new Map();

  for (let i = 0; i < MINE_CELLS; i++) {
    if (mineState.opened[i] !== 1) continue;
    const adj = countAdjMines(mineState.mines, i);
    if (adj === 0) continue;

    const nbrs = getNeighbors(i);
    const knownBombs = nbrs.filter((n) => mineState.opened[n] >= 2);
    const closed = nbrs.filter((n) => mineState.opened[n] === 0);
    if (!closed.length) continue;

    const remBombs = adj - knownBombs.length;
    if (remBombs === closed.length) {
      closed.forEach((c) => certainBombs.add(c));
    } else if (remBombs === 0) {
      closed.forEach((c) => certainSafes.add(c));
    } else if (remBombs > 0) {
      const r = remBombs / closed.length;
      closed.forEach((c) => riskMap.set(c, Math.max(riskMap.get(c) || 0, r)));
    }
  }
  return { certainBombs: [...certainBombs], certainSafes: [...certainSafes], riskMap };
}

// جایگزینی هوشمند pickMineAICell (بدون تقلب؛ فقط بر اساس عددهای بازشده!)
pickMineAICell = function (wantMine) {
  const closed = [];
  for (let i = 0; i < MINE_CELLS; i++) if (mineState.opened[i] === 0) closed.push(i);
  if (!closed.length) return -1;

  const { certainBombs, certainSafes, riskMap } = analyzeMineBoard();
  const diff = mineState.aiDiff || "medium";
  const logicChance = diff === "hard" ? 1.0 : diff === "medium" ? 0.55 : 0.28;

  if (wantMine) {
    // شکار بمب: اگر بمب قطعی لو رفته باشد
    if (certainBombs.length && Math.random() < logicChance) {
      return certainBombs[Math.floor(Math.random() * certainBombs.length)];
    }
    // در سطح سخت اگر بمب قطعی نبود، پرریسک‌ترین خونه را می‌زند
    if (diff === "hard" && riskMap.size) {
      let best = -1, maxR = -1;
      for (const [cell, r] of riskMap.entries()) {
        if (r > maxR) { maxR = r; best = cell; }
      }
      if (best !== -1) return best;
    }
    // از خونه‌های قطعاً امن دوری می‌کند (در سخت و متوسط)
    const nonSafe = closed.filter((c) => !certainSafes.includes(c));
    if (nonSafe.length && Math.random() < logicChance) {
      return nonSafe[Math.floor(Math.random() * nonSafe.length)];
    }
    return closed[Math.floor(Math.random() * closed.length)];
  } else {
    // جنگ بقا (فرار از بمب): اگر خونه‌ی ۱۰۰٪ امن پیدا شد
    if (certainSafes.length && Math.random() < logicChance) {
      return certainSafes[Math.floor(Math.random() * certainSafes.length)];
    }
    // از بمب‌های قطعی فرار می‌کند
    const pool = closed.filter((c) => !certainBombs.includes(c));
    const candidates = (pool.length && Math.random() < logicChance) ? pool : closed;

    // در سطح سخت، کم‌ریسک‌ترین خونه را انتخاب می‌کند
    if (diff === "hard") {
      let best = candidates[0], minR = 2;
      for (const c of candidates) {
        const r = riskMap.has(c) ? riskMap.get(c) : 0.14;
        if (r < minR) { minR = r; best = c; }
      }
      return best;
    }
    return candidates[Math.floor(Math.random() * candidates.length)];
  }
};

function startMineAIWithLevel(variant, diff) {
  mineState.variant = variant;
  mineState.aiDiff = diff;
  startMineAI();
  const lbl = diff === "hard" ? "سخت 🔥" : diff === "medium" ? "متوسط 🧠" : "آسان 😊";
  mineState.p2.name = `ربات (${lbl})`;
  renderMineUI();
}

function initMinesweeper() {
  document.querySelectorAll(".mine-variant-opt").forEach((b) => b.addEventListener("click", () => {
    mineState.variant = b.dataset.variant;
    document.querySelectorAll(".mine-variant-opt").forEach((x) => x.classList.remove("selected"));
    b.classList.add("selected");
    if ($("mine-target-wrap")) $("mine-target-wrap").classList.toggle("hidden", mineState.variant !== "escape");
  }));

  document.querySelectorAll(".mine-target-opt").forEach((b) => b.addEventListener("click", () => {
    mineState.targetScore = Number(b.dataset.target);
    document.querySelectorAll(".mine-target-opt").forEach((x) => x.classList.remove("selected"));
    b.classList.add("selected");
  }));

  if ($("btn-mine-solo")) $("btn-mine-solo").addEventListener("click", startMineSolo);

  if ($("btn-mine-ai-find")) {
    $("btn-mine-ai-find").addEventListener("click", () => {
      pendingMineAiVariant = "find";
      $("mine-ai-modal-title").textContent = "🤖 ربات: شکار بمب";
      $("mine-ai-modal").classList.remove("hidden");
    });
  }
  if ($("btn-mine-ai-escape")) {
    $("btn-mine-ai-escape").addEventListener("click", () => {
      pendingMineAiVariant = "escape";
      $("mine-ai-modal-title").textContent = "🤖 ربات: جنگ بقا";
      $("mine-ai-modal").classList.remove("hidden");
    });
  }
  document.querySelectorAll(".mine-ai-diff-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      $("mine-ai-modal").classList.add("hidden");
      startMineAIWithLevel(pendingMineAiVariant, btn.dataset.diff);
    });
  });

  if ($("btn-mine-create")) $("btn-mine-create").addEventListener("click", () => createMineRoom());
  if ($("btn-mine-join")) $("btn-mine-join").addEventListener("click", () => joinMineRoom($("mine-code-input").value));
  if ($("btn-mine-quick")) $("btn-mine-quick").addEventListener("click", startMineQuickMatch);
  if ($("btn-mine-cancel-quick")) $("btn-mine-cancel-quick").addEventListener("click", () => { cleanupMineQuick(); leaveMineScreen(); });
  if ($("btn-mine-tour")) $("btn-mine-tour").addEventListener("click", openMineTourScreen);

  if ($("btn-mine-flag")) {
    $("btn-mine-flag").addEventListener("click", () => {
      mineState.flagMode = !mineState.flagMode;
      $("btn-mine-flag").textContent = mineState.flagMode ? "🚩 حالت پرچم: روشن ✅" : "🚩 حالت پرچم: خاموش";
      renderMineUI();
    });
  }

  if ($("btn-leave-mine")) $("btn-leave-mine").addEventListener("click", leaveMineScreen);
  if ($("btn-mine-back")) $("btn-mine-back").addEventListener("click", leaveMineScreen);
  if ($("btn-mine-rematch")) {
    $("btn-mine-rematch").addEventListener("click", () => {
      if (mineState.mode === "solo") startMineSolo();
      else if (mineState.mode === "ai") startMineAIWithLevel(mineState.variant, mineState.aiDiff);
      else if (mineState.roomRef) {
        mineState.roomRef.update({
          mines: generateMines(),
          opened: Array(MINE_CELLS).fill(0),
          turn: 1,
          status: "playing",
          winner: 0,
          "p1/score": 0, "p1/streak": 0,
          "p2/score": 0, "p2/streak": 0,
          picks: null,
          fx: null,
        });
      }
    });
  }

  if ($("btn-leave-mintour")) {
    $("btn-leave-mintour").addEventListener("click", () => {
      if (mineState.tourRef) { mineState.tourRef.off(); mineState.tourRef = null; }
      $("screen-mine-tour").classList.remove("active");
      $("screen-menu-mine").classList.add("active");
    });
  }
  if ($("btn-create-mintour")) $("btn-create-mintour").addEventListener("click", createMineTournament);
  if ($("btn-join-mintour")) $("btn-join-mintour").addEventListener("click", () => joinMineTournament($("mintour-code-input").value));
  document.querySelectorAll(".mintour-size-btn").forEach((b) => b.addEventListener("click", () => {
    mineState.tourSize = Number(b.dataset.size);
    document.querySelectorAll(".mintour-size-btn").forEach((x) => x.classList.remove("selected"));
    b.classList.add("selected");
  }));

  if ($("btn-share-mine")) {
    $("btn-share-mine").addEventListener("click", () => {
      if (!mineState.roomCode) return;
      const url = `${TELEGRAM_APP_LINK}?startapp=MN${mineState.roomCode}`;
      const txt = `بیا یه دست مین‌روب بزنیم! 💣🔥\nکد اتاق: ${mineState.roomCode}`;
      const share = `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(txt)}`;
      if (tg?.openTelegramLink) tg.openTelegramLink(share); else alert(url);
    });
  }

  if ($("btn-share-mintour")) {
    $("btn-share-mintour").addEventListener("click", () => {
      if (!mineState.tourCode) return;
      const url = `${TELEGRAM_APP_LINK}?startapp=MNT${mineState.tourCode}`;
      const txt = `بیا توی تورنومنت مین‌روب! 🏆💣\nکد جام: ${mineState.tourCode}`;
      const share = `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(txt)}`;
      if (tg?.openTelegramLink) tg.openTelegramLink(share); else alert(url);
    });
  }

  const sp = tg?.initDataUnsafe?.start_param;
  if (sp) {
    if (/^MNT\d{4}$/i.test(sp)) joinMineTournament(sp);
    else if (/^MN\d{4}$/i.test(sp)) joinMineRoom(sp);
  }
}

initMinesweeper();
