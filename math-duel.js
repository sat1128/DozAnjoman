// === بازی دوئل ریاضی (ورژن ۴.۵) ===
const mathState = {
  mode: null, // 'solo' | 'online'
  timed: true,
  roomCode: null,
  myRole: 0,
  roomRef: null,
  round: 1,
  myHearts: 3,
  p1Hearts: 3,
  p2Hearts: 3,
  p1Name: "بازیکن ۱",
  p2Name: "حریف",
  score: 0,
  currentQ: null,
  answered: false,
  timerInterval: null,
  timeLeft: 10,
  maxTime: 10,
  usedQuestions: new Set(),
  history: [],
  tourInfo: null,
  tourCode: null,
  tourRef: null,
  tourSize: 4,
  tourData: null,
  resultSaved: false,
};

// === تولید سوال غیرتکراری با سختی تدریجی ===
function generateMathQuestion(round, usedSet = mathState.usedQuestions) {
  const rand = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;
  let text = "";
  let ans = 0;

  for (let attempt = 0; attempt < 30; attempt++) {
    if (round <= 2) {
      const a = rand(7, 29), b = rand(5, 24);
      if (Math.random() < 0.5) { text = `${a} + ${b}`; ans = a + b; }
      else { const hi = Math.max(a, b), lo = Math.min(a, b); text = `${hi} − ${lo}`; ans = hi - lo; }
    } else if (round <= 4) {
      const t = rand(1, 3);
      if (t === 1) { const a = rand(4, 13), b = rand(3, 12); text = `${a} × ${b}`; ans = a * b; }
      else if (t === 2) { const b = rand(2, 11), q = rand(3, 13); text = `${b * q} ÷ ${b}`; ans = q; }
      else { const a = rand(12, 35), b = rand(8, 25), c = rand(4, 15); text = `${a} + ${b} − ${c}`; ans = a + b - c; }
    } else if (round <= 7) {
      const t = rand(1, 4);
      if (t === 1) { const a = rand(4, 15); text = `${a}²`; ans = a * a; }
      else if (t === 2) { const a = rand(5, 18); text = `√${a * a}`; ans = a; }
      else if (t === 3) { const a = rand(3, 10), b = rand(3, 9), c = rand(4, 18); text = `${a} × ${b} + ${c}`; ans = a * b + c; }
      else { const a = rand(4, 10), b = rand(3, 12); text = `${a}² − ${b}`; ans = a * a - b; }
    } else if (round <= 10) {
      const t = rand(1, 4);
      if (t === 1) { const a = rand(3, 8), b = rand(3, 9), c = rand(2, 6); text = `${a}² + ${b} × ${c}`; ans = a * a + b * c; }
      else if (t === 2) { const a = rand(3, 9), b = rand(4, 10), c = rand(2, 6); text = `(${a} + ${b}) × ${c}`; ans = (a + b) * c; }
      else if (t === 3) { const r = rand(4, 12), b = rand(3, 9); text = `√${r * r} × ${b}`; ans = r * b; }
      else { const a = rand(4, 11), b = rand(2, 6); text = `${a}² + ${b}²`; ans = a * a + b * b; }
    } else {
      const t = rand(1, 4);
      if (t === 1) { const a = rand(5, 12), b = rand(3, 9), c = rand(2, 6); text = `${a} × ${b} − ${c}²`; ans = a * b - c * c; }
      else if (t === 2) { const r = rand(5, 14), b = rand(3, 8), c = rand(5, 19); text = `√${r * r} × ${b} + ${c}`; ans = r * b + c; }
      else if (t === 3) { const a = rand(2, 5), b = rand(4, 12); text = `${a}³ + ${b}`; ans = a * a * a + b; }
      else { const a = rand(6, 14), b = rand(2, 6), c = rand(3, 8); text = `(${a} − ${b}) × ${c} + ${b}²`; ans = (a - b) * c + b * b; }
    }
    if (!usedSet.has(text) && ans >= 0) break;
  }

  usedSet.add(text);

  const opts = new Set([ans]);
  while (opts.size < 4) {
    const step = ans > 40 ? rand(-15, 15) : rand(-8, 8);
    const fake = ans + (step === 0 ? 4 : step);
    if (fake >= 0) opts.add(fake);
  }
  const shuffled = Array.from(opts).sort(() => Math.random() - 0.5);
  const timeLimit = Math.max(4, 11 - Math.floor((round - 1) / 2));

  return { text, ans, options: shuffled, timeLimit };
}

// === ثبت امتیاز در لیدربورد کلی + اختصاصی ریاضی ===
function recordMathPoints(pts, isWin, isLoss) {
  if (mathState.resultSaved || pts <= 0) return;
  mathState.resultSaved = true;
  const name = getPlayerName();
  const winInc = isWin ? 1 : 0;

  db.ref(`players/${USER_ID}`).transaction((curr) => {
    const p = curr || { points: 0, wins: 0, losses: 0, draws: 0, streak: 0, bestStreak: 0 };
    const newStreak = isWin ? (p.streak || 0) + 1 : 0;
    return {
      name,
      points: (p.points || 0) + pts,
      wins: (p.wins || 0) + winInc,
      losses: (p.losses || 0) + (isLoss ? 1 : 0),
      draws: p.draws || 0,
      streak: newStreak,
      bestStreak: Math.max(p.bestStreak || 0, newStreak),
      updatedAt: Date.now(),
    };
  });

  const keys = getPeriodKeys();
  [
    `leaderboards/daily/${keys.daily}/${USER_ID}`,
    `leaderboards/weekly/${keys.weekly}/${USER_ID}`,
    `leaderboards/monthly/${keys.monthly}/${USER_ID}`,
    `gameLeaderboards/math/all/${USER_ID}`,
    `gameLeaderboards/math/daily/${keys.daily}/${USER_ID}`,
    `gameLeaderboards/math/weekly/${keys.weekly}/${USER_ID}`,
    `gameLeaderboards/math/monthly/${keys.monthly}/${USER_ID}`,
  ].forEach((path) => {
    db.ref(path).transaction((curr) => ({
      name,
      points: ((curr && curr.points) || 0) + pts,
      wins: ((curr && curr.wins) || 0) + winInc,
    }));
  });
}

function logMathRecentGame(modeLabel, p1, p2, resultText) {
  db.ref("recentGames").push({
    game: "math",
    gameTitle: "⚡ دوئل ریاضی",
    mode: modeLabel,
    p1,
    p2,
    result: resultText,
    ts: Date.now(),
  });
}

function heartsStr(n) {
  return "❤️".repeat(Math.max(0, n)) + "🖤".repeat(Math.max(0, 3 - n));
}

// === رندر کارنامه پایان بازی ===
function renderMathReview() {
  const box = $("math-review-list");
  if (!mathState.history.length) {
    box.innerHTML = "";
    return;
  }
  box.innerHTML = mathState.history
    .map((h) => {
      const cls = h.status === "ok" ? "ok" : "bad";
      const icon = h.status === "ok" ? "✅" : h.status === "timeout" ? "⏰" : h.status === "opp" ? "⚡" : "❌";
      let detail = "";
      if (h.status === "ok") detail = `پاسخ تو: ${h.userAns}`;
      else if (h.status === "timeout") detail = `وقت تموم شد • درست: ${h.ans}`;
      else if (h.status === "opp") detail = `حریف زودتر زد • درست: ${h.ans}`;
      else detail = `پاسخ تو: ${h.userAns} • درست: ${h.ans}`;
      return `
        <div class="review-row ${cls}">
          <span class="review-q">${h.round}. ${h.text} = ${h.ans}</span>
          <span class="review-ans">${icon} ${detail}</span>
        </div>`;
    })
    .join("");
}

// === حالت تمرین تک‌نفره (زمان‌دار / بدون زمان) ===
function startMathSolo(isTimed = true) {
  cleanupMathRoom();
  mathState.mode = "solo";
  mathState.timed = isTimed;
  mathState.myRole = 1;
  mathState.round = 1;
  mathState.myHearts = 3;
  mathState.score = 0;
  mathState.tourInfo = null;
  mathState.resultSaved = false;
  mathState.usedQuestions = new Set();
  mathState.history = [];

  openMathScreen(isTimed ? "⚡ تمرین زمان‌دار" : "🧘 تمرین بدون زمان", false);
  nextSoloQuestion();
}

function nextSoloQuestion() {
  if (mathState.myHearts <= 0) {
    finishMathSolo();
    return;
  }
  mathState.currentQ = generateMathQuestion(mathState.round);
  mathState.answered = false;
  renderMathQuestion();
  startMathTimer(() => {
    if (mathState.answered) return;
    mathState.answered = true;
    mathState.myHearts--;
    mathState.history.push({
      round: mathState.round,
      text: mathState.currentQ.text,
      ans: mathState.currentQ.ans,
      userAns: null,
      status: "timeout",
    });
    vibrate("error");
    $("math-feedback").textContent = `⏰ وقت تموم شد! جواب: ${mathState.currentQ.ans}`;
    updateMathHUD();
    setTimeout(() => { mathState.round++; nextSoloQuestion(); }, 1050);
  });
}

function finishMathSolo() {
  clearInterval(mathState.timerInterval);
  const pts = Math.min(20, mathState.score * (mathState.timed ? 2 : 1));
  recordMathPoints(pts, mathState.score >= 5, mathState.score < 5);
  if (mathState.score > 0) {
    logMathRecentGame(mathState.timed ? "تمرین زمان‌دار" : "تمرین بدون زمان", getPlayerName(), "رکوردزنی", `${mathState.score} جواب درست`);
  }
  $("math-over-emoji").textContent = mathState.score >= 8 ? "🔥" : "⚡";
  $("math-over-title").textContent = `رکوردت: ${mathState.score} جواب درست!`;
  $("math-over-sub").textContent = `تا راند ${mathState.round} پیش رفتی`;
  $("math-over-pts").textContent = pts > 0 ? `+${pts} امتیاز ثبت شد!` : "";
  $("math-over-pts").classList.toggle("hidden", pts <= 0);
  renderMathReview();
  $("btn-math-rematch").classList.remove("hidden");
  $("math-over-overlay").classList.remove("hidden");
}

// === دوئل آنلاین ۱ به ۱ ===
async function createMathRoom() {
  const code = String(Math.floor(1000 + Math.random() * 9000));
  const timed = $("math-online-timed").checked;
  mathState.tourInfo = null;
  mathState.usedQuestions = new Set();
  const q = generateMathQuestion(1);
  await db.ref(`mathRooms/${code}`).set({
    status: "waiting",
    timed,
    round: 1,
    q,
    usedTexts: [q.text],
    p1: { id: USER_ID, name: getPlayerName(), hearts: 3 },
    p2: null,
    roundEvent: null,
    winner: 0,
    createdAt: Date.now(),
  });
  attachMathRoom(code, 1, true);
}

async function joinMathRoom(code) {
  const clean = String(code).replace(/^M/i, "").trim();
  if (!/^\d{4}$/.test(clean)) { alert("کد اتاق باید ۴ رقم باشد."); return; }
  const ref = db.ref(`mathRooms/${clean}`);
  const snap = await ref.once("value");
  if (!snap.exists()) { alert("اتاق دوئل ریاضی پیدا نشد!"); return; }
  const d = snap.val();
  let role = 0;
  if (d.p1?.id === USER_ID) role = 1;
  else if (d.p2?.id === USER_ID) role = 2;
  else if (!d.p2) {
    role = 2;
    await ref.update({ p2: { id: USER_ID, name: getPlayerName(), hearts: 3 }, status: "playing", roundStartedAt: Date.now() });
  }
  mathState.tourInfo = null;
  attachMathRoom(clean, role, true);
}

async function startMathTourMatch(tourCode, matchId, m) {
  const roomId = `MT_${tourCode}_${matchId}`;
  const ref = db.ref(`mathRooms/${roomId}`);
  const snap = await ref.once("value");
  if (!snap.exists()) {
    const q = generateMathQuestion(1, new Set());
    await ref.set({
      status: "playing",
      timed: true,
      round: 1,
      q,
      usedTexts: [q.text],
      p1: { id: m.p1.id, name: m.p1.name, hearts: 3 },
      p2: { id: m.p2.id, name: m.p2.name, hearts: 3 },
      roundEvent: null,
      winner: 0,
      roundStartedAt: Date.now(),
    });
  }
  const role = m.p1.id === USER_ID ? 1 : m.p2.id === USER_ID ? 2 : 0;
  mathState.tourInfo = { tourCode, matchId };
  $("screen-math-tour").classList.remove("active");
  attachMathRoom(roomId, role, false);
}

function attachMathRoom(code, role, showShare) {
  cleanupMathRoom();
  mathState.mode = "online";
  mathState.roomCode = code;
  mathState.myRole = role;
  mathState.roomRef = db.ref(`mathRooms/${code}`);
  mathState.resultSaved = false;
  mathState.history = [];

  openMathScreen(mathState.tourInfo ? "🏆 دوئل جام" : `اتاق ریاضی: ${code}`, showShare);

  let lastRound = 0;
  let lastLoggedRound = 0;

  mathState.roomRef.on("value", (snap) => {
    const d = snap.val();
    if (!d) return;

    mathState.timed = d.timed !== false;
    mathState.p1Name = d.p1?.name || "بازیکن ۱";
    mathState.p2Name = d.p2?.name || "در انتظار...";
    mathState.p1Hearts = d.p1?.hearts ?? 3;
    mathState.p2Hearts = d.p2?.hearts ?? 3;
    mathState.round = d.round || 1;
    mathState.currentQ = d.q;

    updateMathHUD();

    if (d.status === "waiting") {
      $("math-question-text").textContent = "⏳ منتظر ورود حریف...";
      $("math-options").innerHTML = "";
      $("math-feedback").textContent = "دکمه 📤 بالا رو بزن و دوستت رو دعوت کن!";
      return;
    }

    if (d.roundEvent && d.roundEvent.round === d.round) {
      $("math-feedback").textContent = d.roundEvent.msg;
      mathState.answered = true;
      clearInterval(mathState.timerInterval);

      if (lastLoggedRound !== d.round && d.q) {
        lastLoggedRound = d.round;
        const ev = d.roundEvent;
        let status = "opp";
        let userAns = null;
        if (ev.isTimeout) status = "timeout";
        else if (ev.actorRole === mathState.myRole) {
          status = ev.isCorrect ? "ok" : "bad";
          userAns = ev.val;
        }
        mathState.history.push({ round: d.round, text: d.q.text, ans: d.q.ans, userAns, status });
      }
      if (d.status !== "finished") return;
    }

    if (d.status === "finished") {
      clearInterval(mathState.timerInterval);
      showMathOnlineOver(d.winner);
      return;
    }

    if (d.round !== lastRound) {
      lastRound = d.round;
      mathState.answered = false;
      $("math-feedback").textContent = mathState.timed ? "زودتر از حریف جواب درست رو بزن!" : "🧘 حالت بدون زمان — با دقت و سرعت بزن!";
      renderMathQuestion();
      startMathTimer(() => {
        if (mathState.myRole === 1 && !mathState.answered) {
          resolveOnlineRound(0, false, true, null);
        }
      });
    }
  });
}

async function resolveOnlineRound(actorRole, isCorrect, isTimeout = false, val = null) {
  if (!mathState.roomRef) return;
  const snap = await mathState.roomRef.once("value");
  const d = snap.val();
  if (!d || d.status !== "playing" || (d.roundEvent && d.roundEvent.round === d.round)) return;

  let h1 = d.p1.hearts, h2 = d.p2.hearts, msg = "";
  if (isTimeout) {
    h1--; h2--;
    msg = `⏰ وقت تموم شد! هر دو ۱ قلب از دست دادید (جواب: ${d.q.ans})`;
  } else if (isCorrect) {
    if (actorRole === 1) { h2--; msg = `⚡ ${d.p1.name} زودتر درست زد!`; }
    else { h1--; msg = `⚡ ${d.p2.name} زودتر درست زد!`; }
  } else {
    if (actorRole === 1) { h1--; msg = `❌ ${d.p1.name} اشتباه زد!`; }
    else { h2--; msg = `❌ ${d.p2.name} اشتباه زد!`; }
  }

  await mathState.roomRef.update({
    "p1/hearts": Math.max(0, h1),
    "p2/hearts": Math.max(0, h2),
    roundEvent: { round: d.round, msg, actorRole, isCorrect, isTimeout, val },
  });

  setTimeout(async () => {
    if (h1 <= 0 || h2 <= 0) {
      const winner = h1 > h2 ? 1 : h2 > h1 ? 2 : 3;
      await mathState.roomRef.update({ status: "finished", winner });
      const resTxt = winner === 3 ? "مساوی" : `برنده: ${winner === 1 ? d.p1.name : d.p2.name}`;
      logMathRecentGame(mathState.tourInfo ? "تورنومنت" : "دوئل آنلاین", d.p1.name, d.p2.name, resTxt);
    } else {
      const nextR = d.round + 1;
      const used = new Set(d.usedTexts || []);
      const nextQ = generateMathQuestion(nextR, used);
      await mathState.roomRef.update({
        round: nextR,
        q: nextQ,
        usedTexts: Array.from(used),
        roundEvent: null,
        roundStartedAt: Date.now(),
      });
    }
  }, 1150);
}

function showMathOnlineOver(winner) {
  if (!$("math-over-overlay").classList.contains("hidden")) return;
  $("math-over-overlay").classList.remove("hidden");
  $("btn-math-rematch").classList.add("hidden");

  if (mathState.tourInfo && (winner === 1 || winner === 2)) {
    onMathTourMatchFinished(mathState.tourInfo.tourCode, mathState.tourInfo.matchId, winner);
  }

  let pts = 0;
  if (winner === 3) {
    $("math-over-emoji").textContent = "🤝";
    $("math-over-title").textContent = "مساوی شد!";
    $("math-over-sub").textContent = "هر دو همزمان قلب‌هاتون تموم شد!";
    pts = 5;
    recordMathPoints(pts, false, false);
  } else if (mathState.myRole === winner) {
    $("math-over-emoji").textContent = "🏆";
    $("math-over-title").textContent = "ایول! دوئل رو بردی!";
    $("math-over-sub").textContent = mathState.tourInfo ? "صعود کردی به مرحله بعد! 🔥" : "مغزت مثل ماشین‌حساب کار می‌کنه!";
    pts = mathState.tourInfo ? 25 : 15;
    recordMathPoints(pts, true, false);
    playWinSound(); vibrate("win"); launchConfetti();
  } else {
    const wName = winner === 1 ? mathState.p1Name : mathState.p2Name;
    $("math-over-emoji").textContent = "😅";
    $("math-over-title").textContent = `${wName} برنده شد!`;
    $("math-over-sub").textContent = "دست بعدی سریع‌تر بزن!";
    pts = 2;
    recordMathPoints(pts, false, true);
    vibrate("error");
  }

  $("math-over-pts").textContent = `+${pts} امتیاز ثبت شد!`;
  $("math-over-pts").classList.remove("hidden");
  renderMathReview();
}

// === رندر سوال، گزینه‌ها و تایمر ===
function updateMathHUD() {
  if (mathState.mode === "solo") {
    $("math-p1-name").textContent = getPlayerName();
    $("math-p1-hearts").textContent = heartsStr(mathState.myHearts);
    $("math-p2-name").textContent = "امتیاز";
    $("math-p2-hearts").textContent = `⭐ ${mathState.score}`;
  } else {
    $("math-p1-name").textContent = mathState.p1Name;
    $("math-p1-hearts").textContent = heartsStr(mathState.p1Hearts);
    $("math-p2-name").textContent = mathState.p2Name;
    $("math-p2-hearts").textContent = heartsStr(mathState.p2Hearts);
  }
  $("math-round-pill").textContent = `راند ${mathState.round}`;
}

function renderMathQuestion() {
  updateMathHUD();
  const q = mathState.currentQ;
  if (!q) return;
  $("math-question-text").textContent = `${q.text} = ?`;
  const box = $("math-options");
  box.innerHTML = q.options.map((opt) => `<button class="math-opt-btn" data-val="${opt}">${opt}</button>`).join("");
  box.querySelectorAll(".math-opt-btn").forEach((btn) => {
    btn.addEventListener("click", () => handleMathAnswer(Number(btn.dataset.val), btn));
  });
}

function handleMathAnswer(val, btnEl) {
  if (mathState.answered || mathState.myRole === 0) return;
  mathState.answered = true;
  const isCorrect = val === mathState.currentQ.ans;

  btnEl.classList.add(isCorrect ? "correct" : "wrong");
  playTone(isCorrect ? 620 : 180, 0.12, isCorrect ? "sine" : "sawtooth", 0.14);
  vibrate(isCorrect ? "light" : "error");

  if (mathState.mode === "solo") {
    clearInterval(mathState.timerInterval);
    mathState.history.push({
      round: mathState.round,
      text: mathState.currentQ.text,
      ans: mathState.currentQ.ans,
      userAns: val,
      status: isCorrect ? "ok" : "bad",
    });
    if (isCorrect) {
      mathState.score++;
      $("math-feedback").textContent = "✅ آفرین! درست بود";
    } else {
      mathState.myHearts--;
      $("math-feedback").textContent = `❌ اشتباه! جواب درست: ${mathState.currentQ.ans}`;
    }
    updateMathHUD();
    setTimeout(() => { mathState.round++; nextSoloQuestion(); }, 900);
  } else {
    resolveOnlineRound(mathState.myRole, isCorrect, false, val);
  }
}

function startMathTimer(onTimeout) {
  clearInterval(mathState.timerInterval);
  if (!mathState.timed) {
    $("math-timer-text").textContent = "∞";
    $("math-timer-fill").style.width = "100%";
    return;
  }
  const limit = mathState.currentQ?.timeLimit || 10;
  mathState.maxTime = limit;
  mathState.timeLeft = limit;
  $("math-timer-text").textContent = `${limit}s`;
  $("math-timer-fill").style.width = "100%";

  mathState.timerInterval = setInterval(() => {
    mathState.timeLeft--;
    $("math-timer-text").textContent = `${Math.max(0, mathState.timeLeft)}s`;
    $("math-timer-fill").style.width = `${(Math.max(0, mathState.timeLeft) / mathState.maxTime) * 100}%`;
    if (mathState.timeLeft <= 0) {
      clearInterval(mathState.timerInterval);
      onTimeout();
    }
  }, 1000);
}

// === تورنومنت دوئل ریاضی ===
function openMathTourScreen() {
  els.lobby.classList.remove("active");
  $("screen-math-tour").classList.add("active");
  $("mtour-setup").classList.remove("hidden");
  $("mtour-active").classList.add("hidden");
  $("btn-share-mtour").classList.add("hidden");
}

async function createMathTournament() {
  const code = String(Math.floor(1000 + Math.random() * 9000));
  await db.ref(`mathTournaments/${code}`).set({
    size: mathState.tourSize,
    status: "waiting",
    createdAt: Date.now(),
    players: { [USER_ID]: { id: USER_ID, name: getPlayerName() } },
  });
  attachMathTournament(code);
}

async function joinMathTournament(code) {
  const clean = String(code).replace(/^MT/i, "").trim();
  if (!/^\d{4}$/.test(clean)) { alert("کد تورنومنت ۴ رقم است."); return; }
  const ref = db.ref(`mathTournaments/${clean}`);
  const snap = await ref.once("value");
  if (!snap.exists()) { alert("تورنومنت ریاضی پیدا نشد!"); return; }
  const d = snap.val();
  const players = d.players || {};
  if (!players[USER_ID] && d.status === "waiting" && Object.keys(players).length < d.size) {
    await ref.child(`players/${USER_ID}`).set({ id: USER_ID, name: getPlayerName() });
    if (Object.keys(players).length + 1 === d.size) {
      const updated = (await ref.child("players").once("value")).val();
      await startTournamentBracket(ref, d.size, updated);
    }
  }
  attachMathTournament(clean);
}

function attachMathTournament(code) {
  if (mathState.tourRef) mathState.tourRef.off();
  mathState.tourCode = code;
  mathState.tourRef = db.ref(`mathTournaments/${code}`);
  els.lobby.classList.remove("active");
  $("screen-math-tour").classList.add("active");
  $("mtour-setup").classList.add("hidden");
  $("mtour-active").classList.remove("hidden");
  $("mtour-badge").textContent = `جام ریاضی #${code}`;
  $("btn-share-mtour").classList.remove("hidden");

  mathState.tourRef.on("value", (snap) => {
    if (!snap.exists()) return;
    mathState.tourData = snap.val();
    renderMathTour();
  });
}

function renderMathTour() {
  const d = mathState.tourData;
  const players = Object.values(d.players || {});
  if (d.status === "waiting") {
    $("mtour-status").textContent = `⏳ منتظر تکمیل ظرفیت (${players.length} از ${d.size} نفر)`;
    $("mtour-waiting").classList.remove("hidden");
    $("mtour-bracket-wrap").classList.add("hidden");
    $("mtour-champ").classList.add("hidden");
    $("mtour-players").innerHTML = players.map((p, i) => `<div class="lb-row"><span>${i + 1}. ${escapeHtml(p.name)}</span><span>✅ آماده</span></div>`).join("");
  } else {
    $("mtour-waiting").classList.add("hidden");
    $("mtour-bracket-wrap").classList.remove("hidden");
    if (d.status === "finished" && d.champion) {
      $("mtour-champ").classList.remove("hidden");
      $("mtour-champ-name").textContent = d.champion.name;
      $("mtour-status").textContent = "🎉 تورنومنت ریاضی به پایان رسید!";
    } else {
      $("mtour-champ").classList.add("hidden");
      $("mtour-status").textContent = "⚡ مسابقات در حال برگزاری است!";
    }
    const matches = d.matches || {};
    $("mtour-bracket").innerHTML = Object.keys(matches).sort().map((mId) => {
      const m = matches[mId];
      const wId = m.winner?.id;
      const canPlay = m.p1 && m.p2 && !wId;
      const isMine = canPlay && (m.p1.id === USER_ID || m.p2.id === USER_ID);
      let btn = "";
      if (isMine) btn = `<button class="btn btn-primary tour-play-btn" onclick="enterMathTourMatch('${mId}')">⚡ ورود به دوئل</button>`;
      else if (canPlay) btn = `<button class="btn btn-secondary tour-play-btn" onclick="enterMathTourMatch('${mId}')">👁️ تماشا</button>`;
      else if (wId) btn = `<span class="tour-done-tag">برنده: ${escapeHtml(m.winner.name)} 🏆</span>`;
      return `<div class="match-card ${isMine ? "my-match" : ""}"><div class="match-title">${m.title}</div><div class="match-players"><span class="${wId === m.p1?.id ? "winner-text" : ""}">${m.p1 ? escapeHtml(m.p1.name) : "..."}</span><span class="vs-small">VS</span><span class="${wId === m.p2?.id ? "winner-text" : ""}">${m.p2 ? escapeHtml(m.p2.name) : "..."}</span></div>${btn}</div>`;
    }).join("");
  }
}

window.enterMathTourMatch = function (matchId) {
  const m = mathState.tourData?.matches?.[matchId];
  if (m && m.p1 && m.p2) startMathTourMatch(mathState.tourCode, matchId, m);
};

async function onMathTourMatchFinished(tourCode, matchId, winnerRole) {
  const mRef = db.ref(`mathTournaments/${tourCode}/matches/${matchId}`);
  const m = (await mRef.once("value")).val();
  if (!m || m.winner) return;
  const winner = winnerRole === 1 ? m.p1 : m.p2;
  await mRef.update({ winner });
  if (m.nextMatch === "CHAMPION") await db.ref(`mathTournaments/${tourCode}`).update({ status: "finished", champion: winner });
  else await db.ref(`mathTournaments/${tourCode}/matches/${m.nextMatch}/${m.nextSlot}`).set(winner);
}

// === ناوبری و اشتراک‌گذاری ===
function openMathScreen(badge, showShare) {
  els.lobby.classList.remove("active");
  $("screen-math").classList.add("active");
  $("math-room-badge").textContent = badge;
  $("btn-share-math").classList.toggle("hidden", !showShare);
  $("math-over-overlay").classList.add("hidden");
  $("math-review-list").innerHTML = "";
}

function cleanupMathRoom() {
  clearInterval(mathState.timerInterval);
  if (mathState.roomRef) { mathState.roomRef.off(); mathState.roomRef = null; }
}

function leaveMathScreen() {
  cleanupMathRoom();
  $("screen-math").classList.remove("active");
  $("math-over-overlay").classList.add("hidden");
  if (mathState.tourInfo) { mathState.tourInfo = null; $("screen-math-tour").classList.add("active"); }
  else els.lobby.classList.add("active");
}

function initMathDuel() {
  document.querySelectorAll(".gc-tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      document.querySelectorAll(".gc-tab").forEach((t) => t.classList.remove("active"));
      tab.classList.add("active");
      const g = tab.dataset.game;
      $("panel-connect4").classList.toggle("hidden", g !== "connect4");
      $("panel-math").classList.toggle("hidden", g !== "math");
    });
  });

  $("btn-math-solo").addEventListener("click", () => startMathSolo(true));
  $("btn-math-solo-untimed").addEventListener("click", () => startMathSolo(false));
  $("btn-math-create").addEventListener("click", createMathRoom);
  $("btn-math-join").addEventListener("click", () => joinMathRoom($("math-code-input").value));
  $("btn-math-tour").addEventListener("click", openMathTourScreen);
  $("btn-leave-math").addEventListener("click", leaveMathScreen);
  $("btn-math-back").addEventListener("click", leaveMathScreen);
  $("btn-math-rematch").addEventListener("click", () => startMathSolo(mathState.timed));

  $("btn-leave-mtour").addEventListener("click", () => {
    if (mathState.tourRef) { mathState.tourRef.off(); mathState.tourRef = null; }
    $("screen-math-tour").classList.remove("active");
    els.lobby.classList.add("active");
  });
  $("btn-create-mtour").addEventListener("click", createMathTournament);
  $("btn-join-mtour").addEventListener("click", () => joinMathTournament($("mtour-code-input").value));
  document.querySelectorAll(".mtour-size-btn").forEach((b) => b.addEventListener("click", () => {
    mathState.tourSize = Number(b.dataset.size);
    document.querySelectorAll(".mtour-size-btn").forEach((x) => x.classList.remove("selected"));
    b.classList.add("selected");
  }));

  $("btn-share-math").addEventListener("click", () => {
    if (!mathState.roomCode) return;
    const url = `${TELEGRAM_APP_LINK}?startapp=M${mathState.roomCode}`;
    const txt = `بیا دوئل ریاضی بزنیم! ⚡🧠\nکد اتاق: ${mathState.roomCode}`;
    const share = `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(txt)}`;
    if (tg?.openTelegramLink) tg.openTelegramLink(share); else alert(url);
  });

  $("btn-share-mtour").addEventListener("click", () => {
    if (!mathState.tourCode) return;
    const url = `${TELEGRAM_APP_LINK}?startapp=MT${mathState.tourCode}`;
    const txt = `بیا توی تورنومنت دوئل ریاضی! 🏆⚡\nکد جام: ${mathState.tourCode}`;
    const share = `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(txt)}`;
    if (tg?.openTelegramLink) tg.openTelegramLink(share); else alert(url);
  });

  const sp = tg?.initDataUnsafe?.start_param;
  if (sp) {
    if (/^MT\d{4}$/i.test(sp)) joinMathTournament(sp);
    else if (/^M\d{4}$/i.test(sp)) joinMathRoom(sp);
  }
}

initMathDuel();
// === ورژن ۶.۰: تمرین بدون زمان هدف‌دار با نمره قلب‌ها و کمبو ===
const mathGoalState = {
  active: false,
  goal: 20,
  done: 0,
  hearts: 3,
  combo: 0,
  correct: 0,
  q: null,
};

function genGoalQuestion(step) {
  const ops = step < 10 ? ["+", "-", "×"] : ["+", "-", "×", "÷"];
  const op = ops[Math.floor(Math.random() * ops.length)];
  let a, b, ans;
  if (op === "+") { a = 4 + Math.floor(Math.random() * (15 + step)); b = 3 + Math.floor(Math.random() * (15 + step)); ans = a + b; }
  else if (op === "-") { a = 12 + Math.floor(Math.random() * (20 + step)); b = 2 + Math.floor(Math.random() * a); ans = a - b; }
  else if (op === "×") { a = 2 + Math.floor(Math.random() * 11); b = 2 + Math.floor(Math.random() * 11); ans = a * b; }
  else { b = 2 + Math.floor(Math.random() * 9); ans = 2 + Math.floor(Math.random() * 12); a = b * ans; }

  const opts = new Set([ans]);
  while (opts.size < 4) {
    const delta = (Math.floor(Math.random() * 7) + 1) * (Math.random() < 0.5 ? 1 : -1);
    if (ans + delta >= 0) opts.add(ans + delta);
  }
  return { text: `${a} ${op} ${b} = ?`, ans, opts: [...opts].sort(() => Math.random() - 0.5) };
}

function renderGoalQuestion() {
  mathGoalState.q = genGoalQuestion(mathGoalState.done);
  $("math-round-pill").textContent = `سوال ${mathGoalState.done + 1} از ${mathGoalState.goal}`;
  $("math-p1-hearts").textContent = "❤️".repeat(mathGoalState.hearts) + "🖤".repeat(3 - mathGoalState.hearts);
  $("math-p2-hearts").textContent = `${mathGoalState.done}/${mathGoalState.goal}`;
  $("math-timer-text").textContent = "∞";
  $("math-timer-fill").style.width = `${Math.round((mathGoalState.done / mathGoalState.goal) * 100)}%`;

  const qBox = $("math-question-text");
  qBox.textContent = mathGoalState.q.text;
  qBox.classList.toggle("combo-fire", mathGoalState.combo >= 3);

  const optsEl = $("math-options");
  optsEl.innerHTML = "";
  mathGoalState.q.opts.forEach((val) => {
    const btn = document.createElement("button");
    btn.className = "btn btn-secondary math-opt-btn";
    btn.textContent = val;
    btn.addEventListener("click", () => handleGoalAnswer(val, btn));
    optsEl.appendChild(btn);
  });
}

function handleGoalAnswer(val, btn) {
  if (!mathGoalState.active) return;
  const isRight = val === mathGoalState.q.ans;
  if (isRight) {
    mathGoalState.done++;
    mathGoalState.correct++;
    mathGoalState.combo++;
    btn.style.background = "#16a34a";
    $("math-feedback").textContent = mathGoalState.combo >= 3 ? `🔥 کمبو ${mathGoalState.combo}تایی! عالیه!` : "✅ درست بود!";
    playTone(580, 0.08, "sine", 0.12);
    vibrate("light");
  } else {
    mathGoalState.hearts--;
    mathGoalState.combo = 0;
    btn.style.background = "#dc2626";
    $("math-feedback").textContent = `❌ اشتباه! جواب درست: ${mathGoalState.q.ans}`;
    playTone(170, 0.18, "sawtooth", 0.14);
    vibrate("error");
  }

  setTimeout(() => {
    if (!mathGoalState.active) return;
    if (mathGoalState.hearts <= 0 || mathGoalState.done >= mathGoalState.goal) {
      finishGoalSolo();
    } else {
      renderGoalQuestion();
    }
  }, 420);
}

function finishGoalSolo() {
  mathGoalState.active = false;
  const won = mathGoalState.done >= mathGoalState.goal && mathGoalState.hearts > 0;
  const card = $("math-over-card");
  if (card) {
    card.classList.remove("win-fx", "lose-fx");
    card.classList.add(won ? "win-fx" : "lose-fx");
  }
  $("math-over-overlay").classList.remove("hidden");
  $("math-review-list").innerHTML = "";

  let grade = "نیاز به تمرین بیشتر 💪", stars = "", pts = 0;
  if (won) {
    if (mathGoalState.hearts === 3) { grade = "نمره کامل (۲۰ از ۲۰) ⭐⭐⭐"; pts = Math.min(20, Math.max(6, Math.round(mathGoalState.goal / 3))); }
    else if (mathGoalState.hearts === 2) { grade = "خیلی خوب (۱۸ از ۲۰) ⭐⭐"; pts = Math.min(15, Math.max(4, Math.round(mathGoalState.goal / 4))); }
    else { grade = "قابل قبول (۱۵ از ۲۰) ⭐"; pts = Math.min(10, Math.max(2, Math.round(mathGoalState.goal / 5))); }
    playWinSound(); vibrate("win"); launchConfetti();
  } else {
    vibrate("error");
  }

  $("math-over-emoji").textContent = won ? "🏆" : "💔";
  $("math-over-title").textContent = won ? "موفق شدی!" : "قلب‌هات تموم شد!";
  $("math-over-sub").textContent = `${grade} • ${mathGoalState.done} از ${mathGoalState.goal} سوال`;
  $("math-over-pts").textContent = pts > 0 ? `+${pts} امتیاز ثبت شد!` : "";
  $("math-over-pts").classList.toggle("hidden", pts <= 0);

  if (pts > 0 && typeof db !== "undefined") {
    const name = getPlayerName();
    db.ref(`players/${USER_ID}`).transaction((c) => {
      const p = c || { points: 0, wins: 0, losses: 0, draws: 0, streak: 0, bestStreak: 0 };
      return { ...p, name, points: (p.points || 0) + pts, wins: (p.wins || 0) + 1, updatedAt: Date.now() };
    });
    const keys = getPeriodKeys();
    [`gameLeaderboards/math/all/${USER_ID}`, `leaderboards/daily/${keys.daily}/${USER_ID}`].forEach((path) => {
      db.ref(path).transaction((c) => ({ name, points: ((c && c.points) || 0) + pts, wins: ((c && c.wins) || 0) + 1 }));
    });
    db.ref("recentGames").push({
      game: "math", gameTitle: "⚡ دوئل ریاضی", mode: "تمرین هدف‌دار",
      p1: name, p2: `${mathGoalState.goal} سوال`, result: grade, ts: Date.now(),
    });
  }
}

function startMathGoalSolo(goal) {
  mathGoalState.active = true;
  mathGoalState.goal = Math.max(5, Math.min(200, Number(goal) || 20));
  mathGoalState.done = 0;
  mathGoalState.hearts = 3;
  mathGoalState.combo = 0;
  mathGoalState.correct = 0;

  document.querySelectorAll(".screen").forEach((s) => s.classList.remove("active"));
  $("screen-math").classList.add("active");
  $("math-over-overlay").classList.add("hidden");
  $("btn-share-math").classList.add("hidden");
  $("math-room-badge").textContent = "🎯 تمرین هدف‌دار";
  $("math-p1-name").textContent = getPlayerName();
  $("math-p2-name").textContent = "پیشرفت";
  $("math-feedback").textContent = `هدف: ${mathGoalState.goal} سوال بدون زمان`;
  renderGoalQuestion();
}

(function initMathV6() {
  const oldBtn = $("btn-math-solo-untimed");
  if (oldBtn) {
    const fresh = oldBtn.cloneNode(true);
    oldBtn.replaceWith(fresh);
    fresh.addEventListener("click", () => $("math-goal-modal").classList.remove("hidden"));
  }
  document.querySelectorAll(".math-goal-preset").forEach((b) => {
    b.addEventListener("click", () => {
      document.querySelectorAll(".math-goal-preset").forEach((x) => x.classList.remove("selected"));
      b.classList.add("selected");
      $("math-goal-input").value = b.dataset.goal;
    });
  });
  if ($("btn-math-start-goal")) {
    $("btn-math-start-goal").addEventListener("click", () => {
      $("math-goal-modal").classList.add("hidden");
      startMathGoalSolo($("math-goal-input").value);
    });
  }
  if ($("btn-leave-math")) {
    $("btn-leave-math").addEventListener("click", () => { mathGoalState.active = false; });
  }
})();
