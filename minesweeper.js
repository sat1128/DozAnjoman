// === بازی مین‌روب (نسخه کامل و بی‌خطا) ===
(function () {
  const $m = (id) => document.getElementById(id);
  const safeTone = (...args) => { if (typeof playTone === "function") playTone(...args); };
  const safeVib = (t) => { if (typeof vibrate === "function") vibrate(t); };
  const safeWinSound = () => { if (typeof playWinSound === "function") playWinSound(); };
  const safeConfetti = () => { if (typeof launchConfetti === "function") launchConfetti(); };
  const safeName = () => (typeof getPlayerName === "function" ? getPlayerName() : "بازیکن");
  const safeUid = () => (typeof USER_ID !== "undefined" ? USER_ID : "guest_" + Math.random().toString(36).slice(2, 8));

  const MINE_SIZE = 8;
  const MINE_TOTAL = 9;
  const MINE_CELLS = MINE_SIZE * MINE_SIZE;

  const mineState = {
    mode: null, // 'solo' | 'ai' | 'online'
    variant: "find", // 'find' | 'escape'
    aiDiff: "medium", // 'easy' | 'medium' | 'hard'
    targetScore: 0, // 0 = تا آخر صفحه، 50 یا 100
    roomCode: null,
    myRole: 1,
    roomRef: null,
    mines: [],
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
    const b = $m("mine-board");
    if (!b) return;
    b.classList.remove("shake");
    void b.offsetWidth;
    b.classList.add("shake");
    safeVib("error");
  }

  function spawnFloatScore(idx, text, type = "pos") {
    const board = $m("mine-board");
    const layer = $m("mine-fx-layer");
    if (!board || !layer) return;
    const cell = board.children[idx];
    if (!cell) return;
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
    if (mineState.resultSaved || pts <= 0 || typeof db === "undefined") return;
    mineState.resultSaved = true;
    const name = safeName();
    const uid = safeUid();
    const wInc = isWin ? 1 : 0;

    db.ref(`players/${uid}`).transaction((curr) => {
      const p = curr || { points: 0, wins: 0, losses: 0, draws: 0, streak: 0, bestStreak: 0 };
      const ns = isWin ? (p.streak || 0) + 1 : 0;
      return {
        ...p,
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

    if (typeof getPeriodKeys === "function") {
      const keys = getPeriodKeys();
      [
        `leaderboards/daily/${keys.daily}/${uid}`,
        `leaderboards/weekly/${keys.weekly}/${uid}`,
        `leaderboards/monthly/${keys.monthly}/${uid}`,
        `gameLeaderboards/mine/all/${uid}`,
        `gameLeaderboards/mine/daily/${keys.daily}/${uid}`,
        `gameLeaderboards/mine/weekly/${keys.weekly}/${uid}`,
        `gameLeaderboards/mine/monthly/${keys.monthly}/${uid}`,
      ].forEach((path) => {
        db.ref(path).transaction((curr) => ({
          name,
          points: ((curr && curr.points) || 0) + pts,
          wins: ((curr && curr.wins) || 0) + wInc,
        }));
      });
    }
  }

  function logMineRecent(modeLabel, p1, p2, resultText) {
    if (typeof db === "undefined") return;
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

  // === ساخت و رندر صفحه ===
  function buildMineBoardDOM() {
    const b = $m("mine-board");
    if (!b) return;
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
    if ($m("mine-mode-pill")) $m("mine-mode-pill").textContent = isFind ? "🎯 شکار بمب" : "🛡️ جنگ بقا";
    if ($m("mine-p1-name")) $m("mine-p1-name").textContent = mineState.p1.name;
    if ($m("mine-p1-score")) $m("mine-p1-score").textContent = isFind ? `${mineState.p1.score} 💣` : mineState.p1.score;
    if ($m("mine-p1-streak")) $m("mine-p1-streak").textContent = !isFind && mineState.p1.streak > 0 ? `🔥 استریک ${mineState.p1.streak}` : "";

    if (mineState.mode === "solo") {
      if ($m("mine-p2-name")) $m("mine-p2-name").textContent = "خونه‌های باقی‌مانده";
      const rem = mineState.opened.filter((v, i) => !mineState.mines[i] && v === 0).length;
      if ($m("mine-p2-score")) $m("mine-p2-score").textContent = rem;
      if ($m("mine-p2-streak")) $m("mine-p2-streak").textContent = "";
      if ($m("mine-center-label")) $m("mine-center-label").textContent = "بمب";
      if ($m("mine-center-val")) $m("mine-center-val").textContent = `${MINE_TOTAL} 💣`;
    } else {
      if ($m("mine-p2-name")) $m("mine-p2-name").textContent = mineState.p2.name;
      if ($m("mine-p2-score")) $m("mine-p2-score").textContent = isFind ? `${mineState.p2.score} 💣` : mineState.p2.score;
      if ($m("mine-p2-streak")) $m("mine-p2-streak").textContent = !isFind && mineState.p2.streak > 0 ? `🔥 استریک ${mineState.p2.streak}` : "";
      if ($m("mine-center-label")) $m("mine-center-label").textContent = "هدف";
      if ($m("mine-center-val")) $m("mine-center-val").textContent = isFind ? "5 💣" : (mineState.targetScore > 0 ? `${mineState.targetScore} ⭐` : "کل صفحه");
    }

    $m("mine-p1-card")?.classList.toggle("active-turn", mineState.status === "playing" && isFind && mineState.turn === 1);
    $m("mine-p2-card")?.classList.toggle("active-turn", mineState.status === "playing" && isFind && mineState.turn === 2);

    const board = $m("mine-board");
    if (board && board.children.length === MINE_CELLS) {
      const cells = board.children;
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
    }

    const statusEl = $m("mine-status");
    if (!statusEl) return;

    if (mineState.status === "waiting") {
      statusEl.textContent = "⏳ منتظر ورود حریف... دکمه 📤 بالا رو بزن!";
    } else if (mineState.status === "playing") {
      if (mineState.mode === "solo") {
        statusEl.textContent = mineState.flagMode ? "🚩 حالت پرچم فعاله — روی بمب‌ها پرچم بذار" : "🏃 خونه‌های امن رو باز کن و استریک بساز!";
      } else if (isFind) {
        if (mineState.myRole === 0) statusEl.textContent = `👁️ نوبت ${mineState.turn === 1 ? mineState.p1.name : mineState.p2.name}`;
        else if (mineState.turn === mineState.myRole) statusEl.textContent = "🟢 نوبت توئه! یه بمب شکار کن 💣";
        else statusEl.textContent = `⏳ نوبت ${mineState.turn === 1 ? mineState.p1.name : mineState.p2.name}...`;
      } else {
        if (mineState.myRole === 0) statusEl.textContent = "👁️ بازیکنان در حال انتخاب مخفیانه...";
        else if (mineState.myPick !== null) statusEl.textContent = "⏳ انتخابت ثبت شد! منتظر انتخاب حریف...";
        else statusEl.textContent = "🏃 یه خونه امن انتخاب کن (همزمان با حریف رو می‌شه!)";
      }
    } else if (mineState.status === "finished") {
      showMineGameOver();
    }
  }

  // === کلیک روی خونه ===
  function handleMineCellClick(idx) {
    if (mineState.status !== "playing" || mineState.myRole === 0 || mineState.aiThinking) return;
    if (mineState.opened[idx] !== 0) return;

    if (mineState.mode === "solo") {
      if (mineState.flagMode) {
        if (mineState.flags.has(idx)) mineState.flags.delete(idx);
        else mineState.flags.add(idx);
        safeTone(420, 0.05, "sine", 0.08);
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
        safeTone(130, 0.25, "sawtooth", 0.18);
        spawnFloatScore(idx, "-15 💥", "neg");
        renderMineUI();
      } else {
        const pts = 10 + mineState.p1.streak;
        mineState.p1.score += pts;
        mineState.p1.streak++;
        const newly = floodOpen(mineState.mines, mineState.opened, idx);
        const rMap = new Map(newly.map((x) => [x.idx, x.dist]));
        safeTone(540, 0.08, "sine", 0.12);
        safeVib("light");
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
        safeTone(460, 0.06, "sine", 0.1);
        safeVib("light");
        renderMineUI();
        mineState.roomRef.child(`picks/p${mineState.myRole}`).set(idx);
      }
    }
  }

  // === هوش مصنوعی (آسان / متوسط / سخت استنتاجی) ===
  function applyFindMoveLocal(role, idx) {
    if (mineState.mines[idx]) {
      mineState.opened[idx] = role === 1 ? 2 : 3;
      const p = role === 1 ? mineState.p1 : mineState.p2;
      p.score++;
      triggerMineShake();
      safeTone(role === 1 ? 660 : 220, 0.16, "triangle", 0.16);
      spawnFloatScore(idx, "+1 💣", role === 1 ? "pos" : "neg");
      if (p.score >= 5) {
        mineState.status = "finished";
        mineState.winner = role;
      }
      renderMineUI();
    } else {
      const newly = floodOpen(mineState.mines, mineState.opened, idx);
      const rMap = new Map(newly.map((x) => [x.idx, x.dist]));
      safeTone(360, 0.07, "sine", 0.1);
      mineState.turn = role === 1 ? 2 : 1;
      renderMineUI(rMap);
    }
  }

  function deduceMineCells() {
    const certainMines = new Set();
    const certainSafes = new Set();
    for (let i = 0; i < MINE_CELLS; i++) {
      if (mineState.opened[i] !== 1) continue;
      const num = countAdjMines(mineState.mines, i);
      const neigh = getNeighbors(i);
      const closed = neigh.filter((n) => mineState.opened[n] === 0);
      const knownMines = neigh.filter((n) => mineState.opened[n] >= 2).length;
      if (closed.length === 0) continue;
      if (num - knownMines === closed.length) closed.forEach((c) => certainMines.add(c));
      if (num - knownMines === 0) closed.forEach((c) => certainSafes.add(c));
    }
    return { certainMines: [...certainMines], certainSafes: [...certainSafes] };
  }

  function pickMineAICell(wantMine) {
    const closed = [];
    for (let i = 0; i < MINE_CELLS; i++) if (mineState.opened[i] === 0) closed.push(i);
    if (!closed.length) return -1;

    const diff = mineState.aiDiff || "medium";
    const { certainMines, certainSafes } = deduceMineCells();

    if (diff === "hard") {
      if (wantMine && certainMines.length) return certainMines[Math.floor(Math.random() * certainMines.length)];
      if (!wantMine && certainSafes.length) return certainSafes[Math.floor(Math.random() * certainSafes.length)];
    }

    const mines = closed.filter((i) => mineState.mines[i]);
    const safes = closed.filter((i) => !mineState.mines[i]);
    const findProb = diff === "hard" ? 0.55 : diff === "medium" ? 0.35 : 0.15;
    const safeProb = diff === "hard" ? 0.92 : diff === "medium" ? 0.8 : 0.65;

    if (wantMine && mines.length && Math.random() < findProb) return mines[Math.floor(Math.random() * mines.length)];
    if (!wantMine && safes.length && Math.random() < safeProb) return safes[Math.floor(Math.random() * safes.length)];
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
    safeTone(shaken ? 140 : 560, 0.14, shaken ? "sawtooth" : "sine", 0.14);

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
    if (typeof db === "undefined") { alert("اتصال به دیتابیس برقرار نیست!"); return null; }
    $m("mine-private-modal")?.classList.add("hidden");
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
      p1: { id: safeUid(), name: safeName(), score: 0, streak: 0 },
      p2: null,
      picks: null,
      fx: null,
      createdAt: Date.now(),
    });
    attachMineRoom(code, 1, true);
    return code;
  }

  async function joinMineRoom(code) {
    if (typeof db === "undefined") { alert("اتصال به دیتابیس برقرار نیست!"); return; }
    const clean = String(code || "").replace(/^MN/i, "").trim();
    if (!/^\d{4}$/.test(clean)) { alert("کد اتاق باید ۴ رقم باشد."); return; }
    const ref = db.ref(`mineRooms/${clean}`);
    const snap = await ref.once("value");
    if (!snap.exists()) { alert("اتاق مین‌روب پیدا نشد!"); return; }
    $m("mine-private-modal")?.classList.add("hidden");
    const d = snap.val();
    const uid = safeUid();
    let role = 0;
    if (d.p1?.id === uid) role = 1;
    else if (d.p2?.id === uid) role = 2;
    else if (!d.p2) {
      role = 2;
      await ref.update({ p2: { id: uid, name: safeName(), score: 0, streak: 0 }, status: "playing" });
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
        $m("mine-over-overlay")?.classList.add("hidden");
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

  // === جستجوی حریف تصادفی ===
  async function startMineQuickMatch() {
    if (typeof db === "undefined") { alert("اتصال به دیتابیس برقرار نیست!"); return; }
    $m("mine-quick-status")?.classList.remove("hidden");
    const uid = safeUid();
    const qRef = db.ref(`mineMatchmaking/${mineState.variant}`);
    const snap = await qRef.once("value");
    const waiting = snap.val();

    if (waiting && waiting.userId !== uid && Date.now() - waiting.ts < 60000) {
      const rSnap = await db.ref(`mineRooms/${waiting.roomCode}`).once("value");
      const rData = rSnap.val();
      await qRef.remove();
      if (rData && rData.status === "waiting" && !rData.p2) {
        $m("mine-quick-status")?.classList.add("hidden");
        await joinMineRoom(waiting.roomCode);
        return;
      }
    }

    const code = await createMineRoom();
    if (!code) return;
    mineState.isQuickHost = true;
    mineState.quickRef = qRef;
    await qRef.set({ roomCode: code, userId: uid, ts: Date.now() });
    qRef.onDisconnect().remove();
    db.ref(`mineRooms/${code}`).onDisconnect().remove();

    db.ref(`mineRooms/${code}/p2`).on("value", (s) => {
      if (s.exists()) {
        $m("mine-quick-status")?.classList.add("hidden");
        mineState.isQuickHost = false;
        qRef.onDisconnect().cancel();
        db.ref(`mineRooms/${code}`).onDisconnect().cancel();
        db.ref(`mineRooms/${code}/p2`).off();
      }
    });
  }

  function cancelMineQuickMatch() {
    if (mineState.isQuickHost) {
      if (mineState.quickRef) {
        mineState.quickRef.onDisconnect().cancel();
        mineState.quickRef.remove();
        mineState.quickRef = null;
      }
      if (mineState.roomCode && mineState.status === "waiting" && typeof db !== "undefined") {
        db.ref(`mineRooms/${mineState.roomCode}`).onDisconnect().cancel();
        db.ref(`mineRooms/${mineState.roomCode}`).remove();
      }
      mineState.isQuickHost = false;
    }
    $m("mine-quick-status")?.classList.add("hidden");
    leaveMineGame();
  }

  // === شروع بازی تک‌نفره و ربات ===
  function startMineSolo() {
    cleanupMineRoom();
    mineState.mode = "solo";
    mineState.variant = "escape";
    mineState.myRole = 1;
    mineState.mines = generateMines();
    mineState.opened = Array(MINE_CELLS).fill(0);
    mineState.flags = new Set();
    mineState.flagMode = false;
    mineState.firstClickDone = false;
    mineState.status = "playing";
    mineState.winner = 0;
    mineState.resultSaved = false;
    mineState.p1 = { name: safeName(), score: 0, streak: 0 };
    mineState.p2 = { name: "باقی‌مانده", score: 0, streak: 0 };
    openMineScreen("🚩 تمرین تک‌نفره", false, true);
  }

  function startMineAI(variant = "find", diff = "medium") {
    cleanupMineRoom();
    mineState.mode = "ai";
    mineState.variant = variant;
    mineState.aiDiff = diff;
    mineState.myRole = 1;
    mineState.mines = generateMines();
    mineState.opened = Array(MINE_CELLS).fill(0);
    mineState.flags = new Set();
    mineState.flagMode = false;
    mineState.turn = 1;
    mineState.myPick = null;
    mineState.aiThinking = false;
    mineState.status = "playing";
    mineState.winner = 0;
    mineState.resultSaved = false;
    const diffLabel = diff === "easy" ? "آسان" : diff === "hard" ? "سخت" : "متوسط";
    mineState.p1 = { name: safeName(), score: 0, streak: 0 };
    mineState.p2 = { name: `ربات ${diffLabel} 🤖`, score: 0, streak: 0 };
    openMineScreen(`🤖 ربات (${diffLabel})`, false, false);
  }

  function openMineScreen(badgeText, showShare, isSolo) {
    document.querySelectorAll(".screen").forEach((s) => s.classList.remove("active"));
    $m("screen-mine")?.classList.add("active");
    if ($m("mine-room-badge")) $m("mine-room-badge").textContent = badgeText;
    $m("btn-share-mine")?.classList.toggle("hidden", !showShare);
    $m("mine-solo-tools")?.classList.toggle("hidden", !isSolo);
    if ($m("btn-mine-flag")) $m("btn-mine-flag").textContent = "🚩 حالت پرچم: خاموش";
    $m("mine-over-overlay")?.classList.add("hidden");
    buildMineBoardDOM();
    renderMineUI();
  }

  function cleanupMineRoom() {
    if (mineState.roomRef) {
      mineState.roomRef.off();
      mineState.roomRef = null;
    }
  }

  function leaveMineGame() {
    cleanupMineRoom();
    $m("screen-mine")?.classList.remove("active");
    $m("mine-over-overlay")?.classList.add("hidden");
    ($m("screen-menu-mine") || $m("screen-lobby"))?.classList.add("active");
  }

  function showMineGameOver() {
    const overlay = $m("mine-over-overlay");
    if (!overlay || !overlay.classList.contains("hidden")) return;
    overlay.classList.remove("hidden");

    let emoji = "🏆", title = "پایان بازی!", sub = "", pts = 0;
    if (mineState.mode === "solo") {
      emoji = "🎉";
      title = "صفحه پاکسازی شد!";
      sub = `امتیاز نهایی: ${mineState.p1.score}`;
      pts = Math.max(3, Math.min(12, Math.floor(mineState.p1.score / 20)));
      recordMinePoints(pts, true, false, false);
      logMineRecent("تک‌نفره", mineState.p1.name, "مین‌روب", `امتیاز: ${mineState.p1.score}`);
      safeWinSound();
      safeConfetti();
    } else if (mineState.winner === 3) {
      emoji = "🤝"; title = "مساوی شد!"; sub = `${mineState.p1.score} - ${mineState.p2.score}`;
      pts = mineState.mode === "online" ? 5 : 2;
      recordMinePoints(pts, false, false, true);
    } else if (mineState.myRole === mineState.winner) {
      emoji = "🏆"; title = "ایول! بردی!"; sub = `${mineState.p1.score} - ${mineState.p2.score}`;
      pts = mineState.mode === "online" ? 15 : 6;
      recordMinePoints(pts, true, false, false);
      safeWinSound(); safeVib("win"); safeConfetti();
    } else {
      const wName = mineState.winner === 1 ? mineState.p1.name : mineState.p2.name;
      emoji = "😅"; title = `${wName} برنده شد!`; sub = `${mineState.p1.score} - ${mineState.p2.score}`;
      pts = mineState.mode === "online" ? 2 : 0;
      recordMinePoints(pts, false, true, false);
      safeVib("error");
    }

    if (mineState.mode !== "solo" && (mineState.mode === "ai" || mineState.myRole === 1)) {
      const resTxt = mineState.winner === 3 ? "مساوی" : `برنده: ${mineState.winner === 1 ? mineState.p1.name : mineState.p2.name}`;
      logMineRecent(mineState.mode === "ai" ? "هوش مصنوعی" : "آنلاین", mineState.p1.name, mineState.p2.name, resTxt);
    }

    if ($m("mine-over-emoji")) $m("mine-over-emoji").textContent = emoji;
    if ($m("mine-over-title")) $m("mine-over-title").textContent = title;
    if ($m("mine-over-sub")) $m("mine-over-sub").textContent = sub;
    if ($m("mine-over-pts")) {
      $m("mine-over-pts").textContent = `+${pts} امتیاز ثبت شد!`;
      $m("mine-over-pts").classList.toggle("hidden", pts <= 0);
    }
  }

  function shareMineRoom() {
    if (!mineState.roomCode) return;
    const baseLink = typeof TELEGRAM_APP_LINK !== "undefined" ? TELEGRAM_APP_LINK : window.location.href;
    const directUrl = `${baseLink}?startapp=MN${mineState.roomCode}`;
    const shareText = `بیا یه دست مین‌روب بزنیم! 💣\nکد اتاق: ${mineState.roomCode}`;
    const tgShare = `https://t.me/share/url?url=${encodeURIComponent(directUrl)}&text=${encodeURIComponent(shareText)}`;
    if (typeof tg !== "undefined" && tg?.openTelegramLink) tg.openTelegramLink(tgShare);
    else { navigator.clipboard?.writeText(directUrl); alert(`لینک اتاق کپی شد:\n${directUrl}`); }
  }

  // اکسپورت توابع لازم برای لینک مستقیم تلگرام (startapp)
  window.joinMineRoom = joinMineRoom;
  window.createMineRoom = createMineRoom;

  function initMineEvents() {
    let pendingAiVariant = "find";

    document.querySelectorAll(".mine-variant-opt").forEach((btn) => {
      btn.addEventListener("click", () => {
        mineState.variant = btn.dataset.variant || "find";
        document.querySelectorAll(".mine-variant-opt").forEach((b) => b.classList.toggle("selected", b === btn));
        $m("mine-target-wrap")?.classList.toggle("hidden", mineState.variant !== "escape");
      });
    });

    document.querySelectorAll(".mine-target-opt").forEach((btn) => {
      btn.addEventListener("click", () => {
        mineState.targetScore = Number(btn.dataset.target || 0);
        document.querySelectorAll(".mine-target-opt").forEach((b) => b.classList.toggle("selected", b === btn));
      });
    });

    $m("btn-mine-private-modal")?.addEventListener("click", () => {
      $m("mine-target-wrap")?.classList.toggle("hidden", mineState.variant !== "escape");
      $m("mine-private-modal")?.classList.remove("hidden");
    });

    $m("btn-mine-solo")?.addEventListener("click", startMineSolo);

    $m("btn-mine-ai-find")?.addEventListener("click", () => {
      pendingAiVariant = "find";
      if ($m("mine-ai-modal-title")) $m("mine-ai-modal-title").textContent = "🤖 ربات: شکار بمب";
      $m("mine-ai-modal")?.classList.remove("hidden");
    });

    $m("btn-mine-ai-escape")?.addEventListener("click", () => {
      pendingAiVariant = "escape";
      if ($m("mine-ai-modal-title")) $m("mine-ai-modal-title").textContent = "🤖 ربات: جنگ بقا";
      $m("mine-ai-modal")?.classList.remove("hidden");
    });

    document.querySelectorAll(".mine-ai-diff-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        $m("mine-ai-modal")?.classList.add("hidden");
        startMineAI(pendingAiVariant, btn.dataset.diff || "medium");
      });
    });

    $m("btn-mine-quick")?.addEventListener("click", startMineQuickMatch);
    $m("btn-mine-cancel-quick")?.addEventListener("click", cancelMineQuickMatch);
    $m("btn-mine-create")?.addEventListener("click", () => createMineRoom());
    $m("btn-mine-join")?.addEventListener("click", () => joinMineRoom($m("mine-code-input")?.value));
    $m("btn-share-mine")?.addEventListener("click", shareMineRoom);
    $m("btn-leave-mine")?.addEventListener("click", leaveMineGame);
    $m("btn-mine-back")?.addEventListener("click", leaveMineGame);

    $m("btn-mine-tour")?.addEventListener("click", () => {
      document.querySelectorAll(".screen").forEach((s) => s.classList.remove("active"));
      $m("screen-mine-tour")?.classList.add("active");
    });
    $m("btn-leave-mintour")?.addEventListener("click", () => {
      $m("screen-mine-tour")?.classList.remove("active");
      $m("screen-menu-mine")?.classList.add("active");
    });

    $m("btn-mine-flag")?.addEventListener("click", () => {
      mineState.flagMode = !mineState.flagMode;
      if ($m("btn-mine-flag")) {
        $m("btn-mine-flag").textContent = mineState.flagMode ? "🚩 حالت پرچم: روشن" : "🚩 حالت پرچم: خاموش";
      }
      renderMineUI();
    });

    $m("btn-mine-rematch")?.addEventListener("click", () => {
      if (mineState.mode === "solo") startMineSolo();
      else if (mineState.mode === "ai") startMineAI(mineState.variant, mineState.aiDiff || "medium");
      else if (mineState.roomRef) {
        mineState.roomRef.update({
          mines: generateMines(),
          opened: Array(MINE_CELLS).fill(0),
          turn: 1,
          status: "playing",
          winner: 0,
          picks: null,
          "p1/score": 0, "p1/streak": 0,
          "p2/score": 0, "p2/streak": 0,
        });
      }
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initMineEvents);
  } else {
    initMineEvents();
  }
})();
