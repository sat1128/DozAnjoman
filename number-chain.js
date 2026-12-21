/**
 * Number Chain (زنجیره عدد) - Telegram Mini App Game Module
 * Self-contained: injects neon/interactive CSS, UI screens, hub card, AI solver,
 * Solo, VS AI, Online 1v1 Duel, and 3-Player Relay Group Mode (Firebase RTDB).
 */
(function () {
  'use strict';

  if (window.__NUMBER_CHAIN_LOADED__) return;
  window.__NUMBER_CHAIN_LOADED__ = true;

  // =========================================================================
  // 1. CONSTANTS & HELPERS
  // =========================================================================
  const DIGITS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];
  const OPS = ['+', '−', '×', '÷'];
  const OP_TO_JS = { '+': '+', '−': '-', '×': '*', '÷': '/' };
  const TEAM_COLORS = [
    { id: 0, name: 'تیم آلفا', color: '#00f2fe', bg: 'rgba(0,242,254,0.14)' },
    { id: 1, name: 'تیم بتا', color: '#ff4ecd', bg: 'rgba(255,78,205,0.14)' },
    { id: 2, name: 'تیم گاما', color: '#f9d423', bg: 'rgba(249,212,35,0.14)' },
    { id: 3, name: 'تیم دلتا', color: '#38ef7d', bg: 'rgba(56,239,125,0.14)' },
  ];
  const TIMEOUT_PENALTY = 10;
  const MAX_STRIKES = 3;

  const tg = (window.Telegram && window.Telegram.WebApp) ? window.Telegram.WebApp : null;

  function haptic(type, val) {
    try {
      if (!tg || !tg.HapticFeedback) return;
      if (type === 'impact') tg.HapticFeedback.impactOccurred(val || 'light');
      else if (type === 'notify') tg.HapticFeedback.notificationOccurred(val || 'success');
      else if (type === 'select') tg.HapticFeedback.selectionChanged();
    } catch (_) {}
  }

  function getDB() {
    try {
      if (window.db && typeof window.db.ref === 'function') return window.db;
      if (window.firebase && typeof window.firebase.database === 'function') {
        return window.firebase.database();
      }
    } catch (_) {}
    return null;
  }

  function getCurrentUser() {
    if (tg && tg.initDataUnsafe && tg.initDataUnsafe.user) {
      const u = tg.initDataUnsafe.user;
      const fullName = [u.first_name, u.last_name].filter(Boolean).join(' ').trim() || u.username || 'بازیکن';
      return { id: String(u.id), name: fullName };
    }
    let gid = localStorage.getItem('nc_guest_id');
    if (!gid) {
      gid = 'g_' + Math.random().toString(36).slice(2, 9);
      localStorage.setItem('nc_guest_id', gid);
    }
    const savedName = localStorage.getItem('nc_guest_name') || localStorage.getItem('playerName') || 'بازیکن مهمان';
    return { id: gid, name: savedName };
  }

  function toFaNum(n) {
    const map = '۰۱۲۳۴۵۶۷۸۹';
    return String(n).replace(/\d/g, d => map[d]);
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // Safe mathematical evaluator with standard precedence (* and / before + and -)
  // Intermediate decimals are allowed. No eval().
  function evaluateTokens(tokens) {
    if (!Array.isArray(tokens) || tokens.length < 3 || tokens.length % 2 === 0) {
      return { valid: false, value: NaN };
    }
    const seen = new Set();
    const nums = [];
    const ops = [];

    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i];
      if (seen.has(t)) return { valid: false, value: NaN };
      seen.add(t);
      if (i % 2 === 0) {
        if (!DIGITS.includes(t)) return { valid: false, value: NaN };
        nums.push(Number(t));
      } else {
        if (!OPS.includes(t)) return { valid: false, value: NaN };
        ops.push(t);
      }
    }

    // Pass 1: × and ÷
    const reducedNums = [nums[0]];
    const reducedOps = [];
    for (let i = 0; i < ops.length; i++) {
      const op = ops[i];
      const nextNum = nums[i + 1];
      if (op === '×') {
        reducedNums[reducedNums.length - 1] *= nextNum;
      } else if (op === '÷') {
        if (nextNum === 0) return { valid: false, value: NaN };
        reducedNums[reducedNums.length - 1] /= nextNum;
      } else {
        reducedOps.push(op);
        reducedNums.push(nextNum);
      }
    }

    // Pass 2: + and −
    let result = reducedNums[0];
    for (let i = 0; i < reducedOps.length; i++) {
      if (reducedOps[i] === '+') result += reducedNums[i + 1];
      else result -= reducedNums[i + 1];
    }

    if (!Number.isFinite(result)) return { valid: false, value: NaN };
    return { valid: true, value: result };
  }

  function isCorrectForTarget(tokens, target) {
    const res = evaluateTokens(tokens);
    return res.valid && Math.abs(res.value - target) < 1e-9;
  }

  // Generate random valid target (1..79) without repeating previous targets in the same match
  function generateTarget(usedList) {
    const used = new Set(Array.isArray(usedList) ? usedList : (usedList ? Array.from(usedList) : []));
    const pool = [];
    for (let n = 1; n <= 79; n++) {
      if (!used.has(n)) pool.push(n);
    }
    if (pool.length === 0) {
      return Math.floor(Math.random() * 79) + 1;
    }
    return pool[Math.floor(Math.random() * pool.length)];
  }

  // AI Expression Solver: finds real valid non-repeating expressions of desired length (3, 5, 7, or 9)
  function solveForTarget(target, minLen, maxLen) {
    const targetLengths = [];
    for (let l = maxLen; l >= minLen; l -= 2) targetLengths.push(l);

    for (const desiredLen of targetLengths) {
      const numDigits = (desiredLen + 1) / 2;
      const numOps = (desiredLen - 1) / 2;

      // Randomized heuristic search (fast & non-blocking on mobile)
      const attempts = desiredLen >= 7 ? 2400 : 1200;
      for (let a = 0; a < attempts; a++) {
        // Pick numDigits distinct digits
        const dPool = DIGITS.slice();
        const chosenD = [];
        for (let i = 0; i < numDigits; i++) {
          const idx = Math.floor(Math.random() * dPool.length);
          chosenD.push(dPool.splice(idx, 1)[0]);
        }
        // Pick numOps distinct ops
        const oPool = OPS.slice();
        const chosenO = [];
        for (let i = 0; i < numOps; i++) {
          const idx = Math.floor(Math.random() * oPool.length);
          chosenO.push(oPool.splice(idx, 1)[0]);
        }
        const expr = [];
        for (let i = 0; i < numDigits; i++) {
          expr.push(chosenD[i]);
          if (i < numOps) expr.push(chosenO[i]);
        }
        if (isCorrectForTarget(expr, target)) return expr;
      }
    }

    // Fallback: deterministic quick search for length 3 or 5
    for (let a = 0; a < 10; a++) {
      for (let b = 0; b < 10; b++) {
        if (a === b) continue;
        for (const op of OPS) {
          const e3 = [String(a), op, String(b)];
          if (isCorrectForTarget(e3, target)) return e3;
        }
      }
    }
    for (let a = 9; a >= 1; a--) {
      for (let b = 9; b >= 1; b--) {
        if (a === b) continue;
        const prod = a * b;
        const diff = target - prod;
        if (diff >= 0 && diff <= 9 && diff !== a && diff !== b) {
          return [String(a), '×', String(b), '+', String(diff)];
        }
        const sub = prod - target;
        if (sub >= 0 && sub <= 9 && sub !== a && sub !== b) {
          return [String(a), '×', String(b), '−', String(sub)];
        }
      }
    }
    return ['9', '×', '9', '+', '1'];
  }

  function makeWrongExpression(target, len) {
    const numDigits = (len + 1) / 2;
    const numOps = (len - 1) / 2;
    for (let tries = 0; tries < 50; tries++) {
      const dPool = DIGITS.slice();
      const oPool = OPS.slice();
      const expr = [];
      for (let i = 0; i < numDigits; i++) {
        expr.push(dPool.splice(Math.floor(Math.random() * dPool.length), 1)[0]);
        if (i < numOps) {
          expr.push(oPool.splice(Math.floor(Math.random() * oPool.length), 1)[0]);
        }
      }
      const res = evaluateTokens(expr);
      if (res.valid && Math.abs(res.value - target) > 0.5) return expr;
    }
    return ['7', '×', '6', '+', '3'];
  }

  // =========================================================================
  // 2. INJECT MODERN NEON / INTERACTIVE CSS
  // =========================================================================
  function injectStyles() {
    if (document.getElementById('nc-styles')) return;
    const style = document.createElement('style');
    style.id = 'nc-styles';
    style.textContent = `
      /* Root Overlay Container */
      #nc-root {
        position: fixed;
        inset: 0;
        z-index: 9500;
        background: var(--bg, #0d0f1a);
        color: var(--text, #f3f6ff);
        font-family: inherit;
        direction: rtl;
        display: none;
        flex-direction: column;
        overflow: hidden;
        user-select: none;
        -webkit-user-select: none;
      }
      #nc-root.active { display: flex; }

      .nc-screen {
        display: none;
        flex-direction: column;
        width: 100%;
        height: 100%;
        overflow-y: auto;
        padding: 14px 14px 22px;
        box-sizing: border-box;
      }
      .nc-screen.active { display: flex; }

      /* Top Navigation Bar */
      .nc-topbar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        margin-bottom: 14px;
        flex-shrink: 0;
      }
      .nc-back-btn, .nc-icon-btn {
        background: var(--surface-2, rgba(255,255,255,0.08));
        color: var(--text, #fff);
        border: 1px solid var(--border, rgba(255,255,255,0.14));
        border-radius: 12px;
        padding: 8px 13px;
        font-size: 14px;
        font-weight: 700;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: 6px;
        transition: transform 0.14s ease, background 0.2s;
      }
      .nc-back-btn:active, .nc-icon-btn:active { transform: scale(0.94); }

      .nc-icon-sq {
        width: 42px;
        height: 42px;
        border-radius: 14px;
        background: var(--surface-2, rgba(255,255,255,0.08));
        color: var(--text, #fff);
        border: 1px solid var(--border, rgba(255,255,255,0.14));
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        transition: transform 0.14s ease;
        flex-shrink: 0;
      }
      .nc-icon-sq:active { transform: scale(0.92); }
      .nc-pill-title {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 8px 18px;
        border-radius: 999px;
        background: var(--surface, rgba(255,255,255,0.08));
        border: 1px solid var(--border, rgba(255,255,255,0.15));
        font-size: 15px;
        font-weight: 900;
        color: var(--text, #fff);
      }


      .nc-title-wrap { text-align: center; flex: 1; }
      .nc-title {
        font-size: 19px;
        font-weight: 900;
        background: linear-gradient(135deg, #00f2fe, #a855f7, #ff4ecd);
        -webkit-background-clip: text;
        -webkit-text-fill-color: transparent;
        margin: 0;
      }
      .nc-subtitle {
        font-size: 12px;
        opacity: 0.72;
        margin-top: 2px;
      }

      /* Menu Hero & Mode Cards */
      .nc-hero {
        background: linear-gradient(145deg, rgba(0,242,254,0.12), rgba(168,85,247,0.16));
        border: 1px solid rgba(0,242,254,0.28);
        border-radius: 20px;
        padding: 16px;
        text-align: center;
        margin-bottom: 14px;
        position: relative;
        overflow: hidden;
      }
      .nc-hero-badge {
        display: inline-block;
        padding: 4px 12px;
        border-radius: 999px;
        font-size: 11px;
        font-weight: 800;
        background: rgba(0,242,254,0.18);
        color: #5ef2ff;
        margin-bottom: 8px;
      }
      .nc-hero p {
        margin: 0;
        font-size: 13px;
        line-height: 1.7;
        opacity: 0.9;
      }
      .nc-best-row {
        display: flex;
        justify-content: center;
        gap: 12px;
        margin-top: 10px;
        font-size: 12px;
        font-weight: 700;
        color: #f9d423;
      }

      .nc-mode-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 10px;
        margin-bottom: 14px;
      }
      .nc-mode-card {
        background: var(--surface, rgba(255,255,255,0.06));
        border: 1px solid var(--border, rgba(255,255,255,0.12));
        border-radius: 18px;
        padding: 15px 12px;
        text-align: center;
        cursor: pointer;
        transition: transform 0.15s ease, border-color 0.2s, box-shadow 0.2s;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 6px;
        color: var(--text, #fff);
      }
      .nc-mode-card:active { transform: scale(0.95); }
      .nc-mode-card.featured {
        grid-column: 1 / -1;
        background: linear-gradient(135deg, rgba(168,85,247,0.22), rgba(0,242,254,0.16));
        border-color: rgba(168,85,247,0.5);
        box-shadow: 0 8px 24px rgba(168,85,247,0.18);
      }
      .nc-mode-icon { font-size: 28px; line-height: 1; }
      .nc-mode-name { font-size: 15px; font-weight: 800; }
      .nc-mode-desc { font-size: 11px; opacity: 0.72; line-height: 1.45; }

      /* Config Pills & Inputs */
      .nc-card {
        background: var(--surface, rgba(255,255,255,0.06));
        border: 1px solid var(--border, rgba(255,255,255,0.12));
        border-radius: 18px;
        padding: 14px;
        margin-bottom: 12px;
      }
      .nc-label {
        font-size: 12px;
        font-weight: 800;
        opacity: 0.85;
        margin-bottom: 8px;
        display: block;
      }
      .nc-chips {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        margin-bottom: 10px;
      }
      .nc-chip {
        flex: 1;
        min-width: 72px;
        padding: 9px 10px;
        border-radius: 12px;
        background: var(--surface-2, rgba(255,255,255,0.07));
        border: 1px solid var(--border, rgba(255,255,255,0.14));
        color: var(--text, #fff);
        font-size: 13px;
        font-weight: 700;
        cursor: pointer;
        text-align: center;
        transition: all 0.16s ease;
      }
      .nc-chip.active {
        background: linear-gradient(135deg, #00f2fe, #4facfe);
        color: #07131e;
        border-color: transparent;
        box-shadow: 0 0 14px rgba(0,242,254,0.4);
      }

      .nc-btn-primary {
        width: 100%;
        padding: 13px 16px;
        border-radius: 15px;
        border: none;
        background: linear-gradient(135deg, #00f2fe, #7c3aed);
        color: #fff;
        font-size: 15px;
        font-weight: 900;
        cursor: pointer;
        box-shadow: 0 8px 22px rgba(124,58,237,0.35);
        transition: transform 0.15s ease, opacity 0.2s;
      }
      .nc-btn-primary:active { transform: scale(0.97); }
      .nc-btn-primary:disabled { opacity: 0.45; cursor: not-allowed; }

      .nc-btn-secondary {
        width: 100%;
        padding: 11px 14px;
        border-radius: 14px;
        border: 1px solid var(--border, rgba(255,255,255,0.18));
        background: var(--surface-2, rgba(255,255,255,0.08));
        color: var(--text, #fff);
        font-size: 14px;
        font-weight: 800;
        cursor: pointer;
      }

      .nc-input {
        width: 100%;
        box-sizing: border-box;
        padding: 11px 14px;
        border-radius: 12px;
        border: 1px solid var(--border, rgba(255,255,255,0.2));
        background: rgba(0,0,0,0.25);
        color: var(--text, #fff);
        font-size: 15px;
        font-weight: 700;
        text-align: center;
        letter-spacing: 3px;
        outline: none;
      }
      .nc-input:focus { border-color: #00f2fe; }

      /* =====================================================================
         GAMEPLAY SCREEN (HUD + ANSWER ZONE + NEON DIVIDER + TILE POOL)
         ===================================================================== */
      #nc-game-screen {
        padding: 10px 12px 14px;
        overflow: hidden;
        justify-content: space-between;
      }

      /* Top Corners: Timer & Score + Opponent Strip */
      .nc-hud-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        flex-shrink: 0;
      }
      .nc-hud-box {
        background: var(--surface, rgba(255,255,255,0.07));
        border: 1px solid var(--border, rgba(255,255,255,0.14));
        border-radius: 14px;
        padding: 6px 11px;
        min-width: 78px;
        text-align: center;
      }
      .nc-hud-label { font-size: 10px; opacity: 0.7; display: block; }
      .nc-hud-val { font-size: 16px; font-weight: 900; }
      .nc-hud-val.timer { color: #00f2fe; }
      .nc-hud-val.timer.danger { color: #ff4e6a; animation: ncPulse 0.6s infinite; }
      .nc-hud-val.score { color: #38ef7d; }

      .nc-target-badge {
        position: relative;
        background: radial-gradient(circle at 30% 20%, rgba(0,242,254,0.32), rgba(124,58,237,0.35));
        border: 2px solid #00f2fe;
        box-shadow: 0 0 22px rgba(0,242,254,0.35), inset 0 0 12px rgba(255,255,255,0.15);
        border-radius: 18px;
        padding: 6px 20px;
        text-align: center;
        min-width: 96px;
      }
      .nc-target-label { font-size: 10px; font-weight: 800; color: #b9f6ff; display: block; }
      .nc-target-num {
        font-size: 30px;
        font-weight: 900;
        line-height: 1.1;
        color: #ffffff;
        text-shadow: 0 0 12px rgba(0,242,254,0.8);
      }

      /* Opponent / Other Teams Bar (Names + Scores only, NO expressions!) */
      .nc-teams-bar {
        display: flex;
        align-items: center;
        justify-content: center;
        flex-wrap: wrap;
        gap: 6px;
        margin: 6px 0;
        flex-shrink: 0;
      }
      .nc-team-pill {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 4px 10px;
        border-radius: 999px;
        font-size: 11px;
        font-weight: 800;
        background: var(--surface, rgba(255,255,255,0.07));
        border: 1px solid var(--border, rgba(255,255,255,0.14));
      }
      .nc-team-pill.mine {
        border-color: #00f2fe;
        box-shadow: 0 0 10px rgba(0,242,254,0.25);
      }
      .nc-team-pill.eliminated {
        opacity: 0.45;
        text-decoration: line-through;
      }
      .nc-strikes {
        font-size: 11px;
        letter-spacing: 1px;
      }

      /* Relay Turn Indicator */
      .nc-turn-banner {
        text-align: center;
        font-size: 12px;
        font-weight: 800;
        padding: 5px 10px;
        border-radius: 10px;
        background: rgba(168,85,247,0.16);
        border: 1px solid rgba(168,85,247,0.35);
        margin-bottom: 6px;
        flex-shrink: 0;
      }
      .nc-turn-banner.my-turn {
        background: rgba(56,239,125,0.16);
        border-color: rgba(56,239,125,0.5);
        color: #7dffb3;
      }

      /* UPPER HALF: Answer Zone */
      .nc-answer-zone {
        flex: 1;
        min-height: 92px;
        background: rgba(0,0,0,0.24);
        border: 1.5px dashed rgba(0,242,254,0.35);
        border-radius: 20px;
        padding: 12px 10px;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        position: relative;
        overflow: hidden;
      }
      .nc-answer-slots {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: center;
        gap: 7px;
        direction: ltr; /* Math reads Left-to-Right */
        width: 100%;
      }
      .nc-answer-placeholder {
        font-size: 13px;
        opacity: 0.55;
        direction: rtl;
        text-align: center;
      }
      .nc-answer-meta {
        position: absolute;
        bottom: 6px;
        left: 12px;
        right: 12px;
        display: flex;
        justify-content: space-between;
        font-size: 11px;
        opacity: 0.72;
      }

      /* Placed Tile in Answer Zone */
      .nc-placed-tile {
        width: 42px;
        height: 46px;
        border-radius: 13px;
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 20px;
        font-weight: 900;
        color: #fff;
        box-shadow: 0 4px 14px rgba(0,0,0,0.35);
        animation: ncPopIn 0.24s cubic-bezier(0.175, 0.885, 0.32, 1.275);
      }
      .nc-placed-tile.digit {
        background: linear-gradient(145deg, #0ea5e9, #2563eb);
        border: 1px solid rgba(125,211,252,0.5);
      }
      .nc-placed-tile.op {
        background: linear-gradient(145deg, #ec4899, #8b5cf6);
        border: 1px solid rgba(244,114,182,0.55);
      }

      /* =====================================================================
         NEON ANIMATED MATH SYMBOLS DIVIDER
         ===================================================================== */
      .nc-math-divider {
        position: relative;
        height: 30px;
        margin: 8px -12px;
        overflow: hidden;
        display: flex;
        align-items: center;
        flex-shrink: 0;
        background: linear-gradient(90deg, rgba(0,242,254,0.06), rgba(168,85,247,0.22), rgba(255,78,205,0.14), rgba(0,242,254,0.06));
        border-top: 1px solid rgba(0,242,254,0.38);
        border-bottom: 1px solid rgba(255,78,205,0.38);
        box-shadow: 0 0 18px rgba(168,85,247,0.28);
      }
      .nc-math-track {
        display: flex;
        white-space: nowrap;
        gap: 22px;
        font-size: 16px;
        font-weight: 800;
        color: #a5f3fc;
        text-shadow: 0 0 10px rgba(0,242,254,0.85), 0 0 18px rgba(168,85,247,0.7);
        animation: ncMarquee 16s linear infinite;
        direction: ltr;
      }
      @keyframes ncMarquee {
        0% { transform: translateX(0); }
        100% { transform: translateX(-50%); }
      }

      /* =====================================================================
         LOWER HALF: 14 TILES POOL (Disappear when clicked!)
         ===================================================================== */
      .nc-pool-wrap {
        flex-shrink: 0;
        display: flex;
        flex-direction: column;
        gap: 9px;
      }
      .nc-digits-grid {
        display: grid;
        grid-template-columns: repeat(5, 1fr);
        gap: 8px;
        direction: ltr;
      }
      .nc-ops-grid {
        display: grid;
        grid-template-columns: repeat(4, 1fr);
        gap: 8px;
        direction: ltr;
      }

      .nc-tile {
        height: 48px;
        border-radius: 14px;
        border: none;
        font-size: 20px;
        font-weight: 900;
        color: #fff;
        cursor: pointer;
        position: relative;
        display: flex;
        align-items: center;
        justify-content: center;
        transition: transform 0.14s ease, opacity 0.22s ease, box-shadow 0.2s;
      }
      .nc-tile.digit {
        background: linear-gradient(160deg, #1e293b, #0f172a);
        border: 1.5px solid rgba(56,189,248,0.45);
        box-shadow: 0 4px 0 rgba(14,165,233,0.45), 0 6px 14px rgba(0,0,0,0.35);
        color: #e0f2fe;
      }
      .nc-tile.op {
        background: linear-gradient(160deg, #3b0764, #1e1b4b);
        border: 1.5px solid rgba(232,121,249,0.55);
        box-shadow: 0 4px 0 rgba(192,38,211,0.5), 0 6px 14px rgba(0,0,0,0.35);
        color: #fae8ff;
        font-size: 24px;
      }
      .nc-tile.expected {
        box-shadow: 0 4px 0 rgba(0,242,254,0.65), 0 0 14px rgba(0,242,254,0.35);
      }
      .nc-tile.op.expected {
        box-shadow: 0 4px 0 rgba(255,78,205,0.65), 0 0 14px rgba(255,78,205,0.4);
      }
      .nc-tile:active { transform: translateY(3px) scale(0.95); }

      /* Used tile: completely vanishes from bottom! */
      .nc-tile.used {
        opacity: 0 !important;
        transform: scale(0.2) !important;
        pointer-events: none !important;
        visibility: hidden;
      }
      .nc-tile.dimmed {
        opacity: 0.42;
      }

      /* Flying Tile Clone Animation */
      .nc-flying-tile {
        position: fixed;
        z-index: 9999;
        pointer-events: none;
        border-radius: 13px;
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 21px;
        font-weight: 900;
        color: #fff;
        box-shadow: 0 0 22px rgba(0,242,254,0.8);
        transition: all 0.28s cubic-bezier(0.22, 1, 0.36, 1);
      }

      /* Action Row: Bell + Reset */
      .nc-actions-row {
        display: grid;
        grid-template-columns: 1fr 2fr;
        gap: 10px;
        margin-top: 4px;
      }
      .nc-reset-btn {
        height: 52px;
        border-radius: 15px;
        border: 1.5px solid rgba(255,107,107,0.45);
        background: rgba(255,107,107,0.14);
        color: #ff9e9e;
        font-size: 13px;
        font-weight: 800;
        cursor: pointer;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        line-height: 1.2;
      }
      .nc-reset-btn:disabled { opacity: 0.35; cursor: not-allowed; }
      .nc-reset-btn:active:not(:disabled) { transform: scale(0.96); }

      .nc-bell-btn {
        height: 52px;
        border-radius: 15px;
        border: none;
        background: linear-gradient(135deg, #f59e0b, #ef4444);
        color: #fff;
        font-size: 17px;
        font-weight: 900;
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
        box-shadow: 0 6px 20px rgba(245,158,11,0.4);
        transition: transform 0.14s ease, opacity 0.2s;
      }
      .nc-bell-btn.ready {
        background: linear-gradient(135deg, #10b981, #06b6d4);
        box-shadow: 0 0 22px rgba(16,185,129,0.6);
        animation: ncBellGlow 1.3s infinite;
      }
      .nc-bell-btn:disabled {
        opacity: 0.38;
        box-shadow: none;
        animation: none;
        cursor: not-allowed;
      }
      .nc-bell-btn:active:not(:disabled) { transform: scale(0.96); }

      /* =====================================================================
         BELL VERIFICATION OVERLAY (Black Scanner Line -> Green Win / Red Lose)
         ===================================================================== */
      .nc-modal-backdrop {
        position: fixed;
        inset: 0;
        z-index: 9800;
        background: rgba(6,8,18,0.84);
        backdrop-filter: blur(8px);
        display: none;
        align-items: center;
        justify-content: center;
        padding: 18px;
      }
      .nc-modal-backdrop.active { display: flex; }

      .nc-verify-card {
        width: 100%;
        max-width: 390px;
        background: var(--surface, #16192c);
        border: 1.5px solid rgba(255,255,255,0.18);
        border-radius: 24px;
        padding: 20px 16px;
        text-align: center;
        box-shadow: 0 20px 50px rgba(0,0,0,0.6);
        position: relative;
        overflow: hidden;
      }
      .nc-verify-team {
        font-size: 18px;
        font-weight: 900;
        margin-bottom: 4px;
      }
      .nc-verify-sub {
        font-size: 12px;
        opacity: 0.72;
        margin-bottom: 16px;
      }
      .nc-verify-expr-wrap {
        position: relative;
        background: rgba(0,0,0,0.32);
        border-radius: 16px;
        padding: 16px 10px 22px;
        margin-bottom: 14px;
        direction: ltr;
      }
      .nc-verify-tiles {
        display: flex;
        flex-wrap: wrap;
        justify-content: center;
        gap: 6px;
      }
      .nc-v-tile {
        width: 38px;
        height: 42px;
        border-radius: 11px;
        background: rgba(255,255,255,0.1);
        border: 1.5px solid rgba(255,255,255,0.2);
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 19px;
        font-weight: 900;
        color: #fff;
        transition: all 0.22s ease;
      }
      .nc-v-tile.ok {
        background: linear-gradient(145deg, #10b981, #059669);
        border-color: #6ee7b7;
        box-shadow: 0 0 14px rgba(16,185,129,0.75);
        transform: scale(1.08);
      }
      .nc-v-tile.fail {
        background: linear-gradient(145deg, #ef4444, #b91c1c);
        border-color: #fca5a5;
        box-shadow: 0 0 14px rgba(239,68,68,0.8);
      }

      /* The Black Progress Line requested by user */
      .nc-scan-track {
        position: absolute;
        left: 12px;
        right: 12px;
        bottom: 8px;
        height: 6px;
        background: rgba(255,255,255,0.16);
        border-radius: 99px;
        overflow: hidden;
      }
      .nc-scan-line {
        height: 100%;
        width: 0%;
        background: #0b0d14;
        border-right: 3px solid #00f2fe;
        box-shadow: 0 0 10px rgba(0,0,0,0.9);
        transition: width 0.2s linear;
      }

      .nc-verify-result {
        font-size: 17px;
        font-weight: 900;
        min-height: 28px;
      }
      .nc-verify-result.win { color: #38ef7d; }
      .nc-verify-result.lose { color: #ff5b73; }
      .nc-verify-score-pop {
        font-size: 24px;
        font-weight: 900;
        margin-top: 4px;
      }

      /* Lobby Teams Grid */
      .nc-lobby-code {
        font-size: 28px;
        font-weight: 900;
        letter-spacing: 6px;
        color: #00f2fe;
        text-shadow: 0 0 14px rgba(0,242,254,0.5);
        text-align: center;
        margin: 4px 0 8px;
      }
      .nc-lobby-teams {
        display: grid;
        grid-template-columns: 1fr;
        gap: 10px;
        margin-bottom: 12px;
      }
      .nc-lobby-team-card {
        background: var(--surface, rgba(255,255,255,0.06));
        border: 1.5px solid var(--border, rgba(255,255,255,0.14));
        border-radius: 16px;
        padding: 11px 12px;
      }
      .nc-lobby-team-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-bottom: 8px;
        font-size: 13px;
        font-weight: 900;
      }
      .nc-member-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 7px 9px;
        border-radius: 11px;
        background: rgba(0,0,0,0.22);
        margin-bottom: 6px;
        font-size: 13px;
      }
      .nc-vote-btn {
        padding: 4px 8px;
        border-radius: 8px;
        border: 1px solid rgba(249,212,35,0.45);
        background: rgba(249,212,35,0.12);
        color: #fde047;
        font-size: 11px;
        font-weight: 800;
        cursor: pointer;
      }
      .nc-vote-btn.voted {
        background: #facc15;
        color: #111827;
      }

      /* Confetti Particle */
      .nc-confetti {
        position: fixed;
        width: 9px;
        height: 9px;
        border-radius: 2px;
        z-index: 9999;
        pointer-events: none;
        animation: ncFall 1.3s ease-out forwards;
      }

      @keyframes ncFall {
        0% { transform: translate(0, 0) rotate(0deg); opacity: 1; }
        100% { transform: translate(var(--dx), var(--dy)) rotate(540deg); opacity: 0; }
      }
      @keyframes ncPopIn {
        0% { transform: scale(0.4); opacity: 0; }
        100% { transform: scale(1); opacity: 1; }
      }
      @keyframes ncPulse {
        0%, 100% { transform: scale(1); }
        50% { transform: scale(1.08); }
      }
      @keyframes ncBellGlow {
        0%, 100% { box-shadow: 0 0 16px rgba(16,185,129,0.5); }
        50% { box-shadow: 0 0 28px rgba(6,182,212,0.9); }
      }
      @keyframes ncShake {
        0%, 100% { transform: translateX(0); }
        20% { transform: translateX(-7px); }
        40% { transform: translateX(7px); }
        60% { transform: translateX(-5px); }
        80% { transform: translateX(5px); }
      }
      .nc-shake { animation: ncShake 0.36s ease; }

      
      .nc-prev-grid {
        display: grid;
        grid-template-columns: repeat(2, 1fr);
        gap: 5px;
        padding: 7px;
        width: 100%;
        height: 100%;
        box-sizing: border-box;
        align-items: center;
        justify-items: center;
        direction: ltr;
      }
      .nc-prev-tile {
        width: 24px;
        height: 24px;
        border-radius: 7px;
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 13px;
        font-weight: 900;
        color: #fff;
        animation: ncPrevFloat 2.4s ease-in-out infinite;
      }
      .nc-prev-tile:nth-child(2) { animation-delay: 0.3s; }
      .nc-prev-tile:nth-child(3) { animation-delay: 0.6s; }
      .nc-prev-tile:nth-child(4) { animation-delay: 0.9s; }
      @keyframes ncPrevFloat {
        0%, 100% { transform: translateY(0) scale(1); }
        50% { transform: translateY(-2.5px) scale(1.06); }
      }

      /* Auto-injected Hub Card Styling */
      .nc-hub-card-fallback {
        position: fixed;
        bottom: 16px;
        left: 16px;
        z-index: 1200;
        padding: 11px 16px;
        border-radius: 16px;
        border: 1.5px solid rgba(0,242,254,0.55);
        background: linear-gradient(135deg, #0f172a, #3b0764);
        color: #fff;
        font-weight: 900;
        font-size: 14px;
        box-shadow: 0 8px 24px rgba(0,242,254,0.3);
        cursor: pointer;
        display: flex;
        align-items: center;
        gap: 8px;
      }
    `;
    document.head.appendChild(style);
  }

  // =========================================================================
  // 3. BUILD DOM STRUCTURE
  // =========================================================================
  function buildRootDOM() {
    if (document.getElementById('nc-root')) return;
    const root = document.createElement('div');
    root.id = 'nc-root';
    root.innerHTML = `
      <!-- SCREEN 1: MAIN MENU -->
      <div id="nc-menu-screen" class="nc-screen active">
        <div class="nc-topbar">
          <button class="nc-icon-sq" id="nc-exit-hub" title="بازگشت"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 14 4 9 9 4"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/></svg></button>
          <span class="nc-pill-title">⛓️ زنجیره عدد</span>
          <button class="nc-icon-sq" id="nc-open-guide" title="راهنما"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg></button>
        </div>

        <div class="nc-hero">
          <span class="nc-hero-badge">بدون تکرار • ۰ تا ۹ • چهار عمل اصلی</span>
          <p>عدد هدف (۱ تا ۷۹) رو با <b>بیشترین تعداد خونه</b> و <b>کمترین زمان</b> بساز و زنگ رو بزن! امتیاز = زمان باقی‌مانده × تعداد خونه.</p>
          <div class="nc-best-row">
            <span>🏆 رکورد تک‌نفره: <b id="nc-best-score">۰</b></span>
          </div>
        </div>

        <div class="nc-mode-grid">
          <button class="nc-mode-card featured" data-nc-mode="group">
            <span class="nc-mode-icon">👥</span>
            <span class="nc-mode-name">مسابقه گروهی (۱ تا ۴ تیم سه‌نفره)</span>
            <span class="nc-mode-desc">حرکت رله‌ای نوبتی • رأی‌گیری کاپیتان 👑 • زنگ سرعتی</span>
          </button>

          <button class="nc-mode-card" data-nc-mode="duel">
            <span class="nc-mode-icon">⚔️</span>
            <span class="nc-mode-name">دوئل آنلاین (۱ به ۱)</span>
            <span class="nc-mode-desc">اتاق دو نفره با کد و رقابت لحظه‌ای</span>
          </button>

          <button class="nc-mode-card" data-nc-mode="ai">
            <span class="nc-mode-icon">🤖</span>
            <span class="nc-mode-name">بازی با هوش مصنوعی</span>
            <span class="nc-mode-desc">آسان • متوسط • سخت</span>
          </button>

          <button class="nc-mode-card" data-nc-mode="solo" style="grid-column:1/-1;">
            <span class="nc-mode-icon">🎯</span>
            <span class="nc-mode-name">تمرین و رکوردزنی تک‌نفره</span>
            <span class="nc-mode-desc">حالت زمانی یا دستی • ثبت بهترین امتیاز</span>
          </button>
        </div>
      </div>

      <!-- SCREEN 2: CONFIG / SETUP (Solo, AI, Online Create/Join) -->
      <div id="nc-setup-screen" class="nc-screen">
        <div class="nc-topbar">
          <button class="nc-icon-sq" id="nc-setup-back" title="بازگشت"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 14 4 9 9 4"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/></svg></button>
          <span class="nc-pill-title" id="nc-setup-title">تنظیمات بازی</span>
          <div style="width:42px;"></div>
        </div>

        <div id="nc-setup-body"></div>
      </div>

      <!-- SCREEN 3: ONLINE WAITING LOBBY (Duel & Group Relay) -->
      <div id="nc-lobby-screen" class="nc-screen">
        <div class="nc-topbar">
          <button class="nc-icon-sq" id="nc-lobby-leave" title="خروج"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 14 4 9 9 4"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/></svg></button>
          <span class="nc-pill-title" id="nc-lobby-title">اتاق انتظار</span>
          <button class="nc-icon-btn" id="nc-lobby-copy">📋 کد</button>
        </div>

        <div class="nc-card" style="text-align:center;">
          <div class="nc-label">کد اتاق (برای دوستانت بفرست)</div>
          <div class="nc-lobby-code" id="nc-lobby-code-text">----</div>
          <div id="nc-lobby-meta" style="font-size:12px; opacity:0.78;"></div>
        </div>

        <div id="nc-lobby-teams-wrap" class="nc-lobby-teams"></div>

        <div style="margin-top:auto; display:flex; flex-direction:column; gap:8px;">
          <button class="nc-btn-primary" id="nc-ready-btn">✅ آماده‌ام</button>
          <div id="nc-lobby-status" style="text-align:center; font-size:12px; opacity:0.8;"></div>
        </div>
      </div>

      <!-- SCREEN 4: ACTIVE GAMEPLAY -->
      <div id="nc-game-screen" class="nc-screen">
        <div class="nc-hud-top">
          <div class="nc-hud-box">
            <span class="nc-hud-label" id="nc-timer-label">زمان دست</span>
            <span class="nc-hud-val timer" id="nc-round-timer">۴۵</span>
          </div>

          <div class="nc-target-badge">
            <span class="nc-target-label" id="nc-round-info">دست ۱</span>
            <div class="nc-target-num" id="nc-target-num">۶۸</div>
          </div>

          <div class="nc-hud-box">
            <span class="nc-hud-label" id="nc-score-label">امتیاز</span>
            <span class="nc-hud-val score" id="nc-my-score">۰</span>
          </div>
        </div>

        <div class="nc-teams-bar" id="nc-teams-bar"></div>
        <div class="nc-turn-banner" id="nc-turn-banner" style="display:none;"></div>

        <!-- UPPER HALF: Answer Zone -->
        <div class="nc-answer-zone" id="nc-answer-zone">
          <div class="nc-answer-slots" id="nc-answer-slots">
            <div class="nc-answer-placeholder">روی اعداد و عملگرهای پایین بزن تا بیان بالا ✨</div>
          </div>
          <div class="nc-answer-meta">
            <span id="nc-match-clock"></span>
            <span id="nc-tile-counter">خونه‌ها: ۰ / ۹</span>
          </div>
        </div>

        <!-- MIDDLE: Neon Animated Math Symbols Divider -->
        <div class="nc-math-divider" aria-hidden="true">
          <div class="nc-math-track">
            <span>+ &nbsp; − &nbsp; × &nbsp; ÷ &nbsp; √ &nbsp; π &nbsp; φ &nbsp; ∞ &nbsp; ∑ &nbsp; ∫ &nbsp; Δ &nbsp; ≈ &nbsp; θ &nbsp; λ &nbsp; Ω &nbsp; ≠ &nbsp; %</span>
            <span>+ &nbsp; − &nbsp; × &nbsp; ÷ &nbsp; √ &nbsp; π &nbsp; φ &nbsp; ∞ &nbsp; ∑ &nbsp; ∫ &nbsp; Δ &nbsp; ≈ &nbsp; θ &nbsp; λ &nbsp; Ω &nbsp; ≠ &nbsp; %</span>
          </div>
        </div>

        <!-- LOWER HALF: 14 Tiles Pool + Actions -->
        <div class="nc-pool-wrap">
          <div class="nc-digits-grid" id="nc-digits-grid"></div>
          <div class="nc-ops-grid" id="nc-ops-grid"></div>

          <div class="nc-actions-row">
            <button class="nc-reset-btn" id="nc-reset-btn" disabled>
              <span>↺ ریست</span>
              <span style="font-size:10px; opacity:0.85;" id="nc-reset-cost">۰ امتیاز</span>
            </button>
            <button class="nc-bell-btn" id="nc-bell-btn" disabled>
              <span>🔔 زنگ! (پایان)</span>
            </button>
          </div>
        </div>
      </div>

      <!-- MODAL: BELL VERIFICATION -->
      <div class="nc-modal-backdrop" id="nc-verify-modal">
        <div class="nc-verify-card" id="nc-verify-card">
          <div class="nc-verify-team" id="nc-verify-team">نام تیم</div>
          <div class="nc-verify-sub" id="nc-verify-sub">در حال بررسی زنجیره عدد...</div>
          <div class="nc-verify-expr-wrap">
            <div class="nc-verify-tiles" id="nc-verify-tiles"></div>
            <div class="nc-scan-track">
              <div class="nc-scan-line" id="nc-scan-line"></div>
            </div>
          </div>
          <div class="nc-verify-result" id="nc-verify-result"></div>
          <div class="nc-verify-score-pop" id="nc-verify-score-pop"></div>
        </div>
      </div>

      <!-- MODAL: GAME OVER -->
      <div class="nc-modal-backdrop" id="nc-gameover-modal">
        <div class="nc-verify-card">
          <div style="font-size:40px; margin-bottom:4px;">🏆</div>
          <div class="nc-verify-team" id="nc-over-title">پایان بازی!</div>
          <div class="nc-verify-sub" id="nc-over-sub">نتیجه نهایی</div>
          <div id="nc-over-board" style="text-align:right; margin:12px 0 16px;"></div>
          <button class="nc-btn-primary" id="nc-over-home">بازگشت به منوی بازی</button>
        </div>
      </div>

      <!-- MODAL: RULE GUIDE -->
      <div class="nc-modal-backdrop" id="nc-guide-modal">
        <div class="nc-verify-card" style="text-align:right; max-height:84vh; overflow-y:auto;">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
            <b style="font-size:16px;">📖 قوانین زنجیره عدد</b>
            <button class="nc-icon-btn" id="nc-close-guide" style="padding:4px 10px;">✕</button>
          </div>
          <div style="font-size:13px; line-height:1.8; opacity:0.92;">
            <p>• عدد هدف بین <b>۱ تا ۷۹</b> نمایش داده می‌شه.</p>
            <p>• فقط اعداد تک‌رقمی <b>۰ تا ۹</b> و چهار عمل <b>+ − × ÷</b> بدون تکرار مجازن.</p>
            <p>• هر خونه رو بزنی می‌پره بالا و از پایین محو می‌شه. حداقل <b>۳ خونه</b> (حداکثر ۹ خونه) برای زنگ لازمه.</p>
            <p>• اولویت ریاضی (ضرب و تقسیم قبل از جمع و تفریق) رعایت می‌شه؛ اعشار میانی مجازه.</p>
            <p>• <b>امتیاز درست:</b> <code>+(زمان باقی‌مانده × تعداد خونه)</code></p>
            <p>• <b>زنگ غلط:</b> <code>−(زمان باقی‌مانده × تعداد خونه)</code> + یک اخطار (۳ اخطار = حذف!).</p>
            <p>• <b>ریست کلی:</b> به اندازه خونه‌های چیده‌شده امتیاز منفی کم می‌کنه.</p>
            <p>• <b>حالت گروهی:</b> تیم‌های ۳ نفره به صورت <b>رله‌ای نوبتی</b> خونه می‌چینن و فقط <b>کاپیتان 👑</b> (منتخب با رأی‌گیری) دکمه زنگ و ریست رو می‌زنه.</p>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(root);
  }

  // =========================================================================
  // 4. GAME STATE
  // =========================================================================
  const state = {
    mode: 'solo', // 'solo' | 'ai' | 'duel' | 'group'
    matchType: 'rounds', // 'rounds' | 'timed'
    totalRounds: 5,
    totalMatchSec: 180,
    roundSec: 45,
    aiDiff: 'medium',
    teamCount: 2,

    // Live match state
    active: false,
    verifying: false,
    roundIndex: 1,
    target: 46,
    usedTargets: [],
    roundLeft: 45,
    matchLeft: 180,
    tokens: [],
    usedSet: new Set(),

    // Participants (Solo / AI)
    players: [], // { id, name, score, strikes, eliminated, isAI }
    myEntityId: null,

    // Online Firebase
    roomCode: null,
    isHost: false,
    roomRef: null,
    roomListener: null,
    myTeamIdx: 0,
    roomData: null,

    // Timers
    tickInterval: null,
    aiTimeout: null,
    lastProcessedBellId: null,
  };

  function $(id) { return document.getElementById(id); }

  function showScreen(id) {
    document.querySelectorAll('#nc-root .nc-screen').forEach(el => el.classList.remove('active'));
    const target = $(id);
    if (target) target.classList.add('active');
  }

  function clearTimers() {
    if (state.tickInterval) { clearInterval(state.tickInterval); state.tickInterval = null; }
    if (state.aiTimeout) { clearTimeout(state.aiTimeout); state.aiTimeout = null; }
  }

  function detachRoom() {
    if (state.roomRef && state.roomListener) {
      try { state.roomRef.off('value', state.roomListener); } catch (_) {}
    }
    state.roomRef = null;
    state.roomListener = null;
    state.roomCode = null;
    state.roomData = null;
    state.isHost = false;
  }

  function updateBestScoreDisplay() {
    const best = Number(localStorage.getItem('nc_best_solo') || 0);
    const el = $('nc-best-score');
    if (el) el.textContent = toFaNum(best);
  }

  // =========================================================================
  // 5. SETUP SCREENS FOR EACH MODE
  // =========================================================================
  function openSetup(mode) {
    state.mode = mode;
    haptic('select');
    const titleMap = {
      solo: '🎯 تنظیمات تک‌نفره',
      ai: '🤖 تنظیمات بازی با ربات',
      duel: '⚔️ دوئل آنلاین (۱ به ۱)',
      group: '👥 مسابقه گروهی سه‌نفره',
    };
    $('nc-setup-title').textContent = titleMap[mode] || 'تنظیمات';
    renderSetupBody();
    showScreen('nc-setup-screen');
  }

  function renderSetupBody() {
    const body = $('nc-setup-body');
    const isOnline = state.mode === 'duel' || state.mode === 'group';
    const hasDB = !!getDB();

    let html = '';

    if (isOnline && !hasDB) {
      html += `
        <div class="nc-card" style="border-color:rgba(255,91,115,0.5); text-align:center;">
          <b>⚠️ اتصال دیتابیس (Firebase) پیدا نشد!</b>
          <p style="font-size:12px; opacity:0.8; margin-top:6px;">مطمئن شو فایل <code>firebase-config.js</code> قبل از <code>number-chain.js</code> لود شده باشه.</p>
        </div>
      `;
    }

    if (isOnline) {
      html += `
        <div class="nc-card">
          <span class="nc-label">ورود به اتاق دوستان (کد ۴ رقمی)</span>
          <div style="display:flex; gap:8px;">
            <input id="nc-join-input" class="nc-input" type="tel" maxlength="4" placeholder="مثلاً ۴۸۲۱" />
            <button class="nc-btn-primary" id="nc-join-room-btn" style="width:120px;">ورود</button>
          </div>
        </div>
        <div style="text-align:center; font-size:12px; opacity:0.65; margin:8px 0;">— یا اتاق جدید بساز —</div>
      `;
    }

    html += `<div class="nc-card">`;

    if (state.mode === 'ai') {
      html += `
        <span class="nc-label">سطح هوش مصنوعی</span>
        <div class="nc-chips" data-group="aiDiff">
          <button class="nc-chip ${state.aiDiff === 'easy' ? 'active' : ''}" data-val="easy">😊 آسان</button>
          <button class="nc-chip ${state.aiDiff === 'medium' ? 'active' : ''}" data-val="medium">🧠 متوسط</button>
          <button class="nc-chip ${state.aiDiff === 'hard' ? 'active' : ''}" data-val="hard">🔥 سخت</button>
        </div>
      `;
    }

    if (state.mode === 'group') {
      html += `
        <span class="nc-label">تعداد تیم‌ها (هر تیم دقیقاً ۳ نفر)</span>
        <div class="nc-chips" data-group="teamCount">
          ${[1, 2, 3, 4].map(n => `<button class="nc-chip ${state.teamCount === n ? 'active' : ''}" data-val="${n}">${toFaNum(n)} تیم</button>`).join('')}
        </div>
      `;
    }

    html += `
      <span class="nc-label">مدل بازی</span>
      <div class="nc-chips" data-group="matchType">
        <button class="nc-chip ${state.matchType === 'rounds' ? 'active' : ''}" data-val="rounds">🎲 دستی (تعداد دست)</button>
        <button class="nc-chip ${state.matchType === 'timed' ? 'active' : ''}" data-val="timed">⏱️ زمانی (زمان کل)</button>
      </div>
    `;

    if (state.matchType === 'rounds') {
      html += `
        <span class="nc-label">تعداد دست‌ها</span>
        <div class="nc-chips" data-group="totalRounds">
          ${[3, 5, 10].map(n => `<button class="nc-chip ${state.totalRounds === n ? 'active' : ''}" data-val="${n}">${toFaNum(n)} دست</button>`).join('')}
        </div>
      `;
    } else {
      html += `
        <span class="nc-label">زمان کل مسابقه</span>
        <div class="nc-chips" data-group="totalMatchSec">
          ${[120, 180, 300].map(s => `<button class="nc-chip ${state.totalMatchSec === s ? 'active' : ''}" data-val="${s}">${toFaNum(s / 60)} دقیقه</button>`).join('')}
        </div>
      `;
    }

    html += `
      <span class="nc-label">زمان هر دست</span>
      <div class="nc-chips" data-group="roundSec">
        ${[30, 45, 60].map(s => `<button class="nc-chip ${state.roundSec === s ? 'active' : ''}" data-val="${s}">${toFaNum(s)} ثانیه</button>`).join('')}
      </div>
    </div>`;

    html += `<button class="nc-btn-primary" id="nc-start-action-btn">${isOnline ? '🚀 ساخت اتاق جدید' : '🎮 شروع بازی'}</button>`;

    body.innerHTML = html;

    // Bind chip clicks
    body.querySelectorAll('.nc-chips').forEach(groupEl => {
      const key = groupEl.dataset.group;
      groupEl.querySelectorAll('.nc-chip').forEach(btn => {
        btn.addEventListener('click', () => {
          haptic('select');
          const raw = btn.dataset.val;
          if (key === 'totalRounds' || key === 'totalMatchSec' || key === 'roundSec' || key === 'teamCount') {
            state[key] = Number(raw);
          } else {
            state[key] = raw;
          }
          renderSetupBody();
        });
      });
    });

    const startBtn = $('nc-start-action-btn');
    if (startBtn) {
      startBtn.addEventListener('click', () => {
        haptic('impact', 'medium');
        if (state.mode === 'solo' || state.mode === 'ai') startLocalMatch();
        else createOnlineRoom();
      });
    }

    const joinBtn = $('nc-join-room-btn');
    if (joinBtn) {
      joinBtn.addEventListener('click', () => {
        const code = ($('nc-join-input').value || '').trim().replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d));
        if (code.length === 4) joinOnlineRoom(code);
        else alert('لطفاً کد ۴ رقمی معتبر وارد کن.');
      });
    }
  }

  // =========================================================================
  // 6. LOCAL MATCH (SOLO & VS AI)
  // =========================================================================
  function startLocalMatch() {
    clearTimers();
    detachRoom();
    const user = getCurrentUser();
    state.active = true;
    state.verifying = false;
    state.roundIndex = 1;
    state.usedTargets = [];
    state.matchLeft = state.totalMatchSec;
    state.myEntityId = user.id;

    state.players = [
      { id: user.id, name: user.name, score: 0, strikes: 0, eliminated: false, isAI: false }
    ];
    if (state.mode === 'ai') {
      const aiLabel = { easy: 'ربات آسان 😊', medium: 'ربات متوسط 🧠', hard: 'ربات سخت 🔥' }[state.aiDiff];
      state.players.push({ id: 'ai_bot', name: aiLabel, score: 0, strikes: 0, eliminated: false, isAI: true });
    }

    showScreen('nc-game-screen');
    startLocalRound();
  }

  function startLocalRound() {
    clearTimers();
    state.verifying = false;
    state.target = generateTarget(state.usedTargets);
    state.usedTargets.push(state.target);
    state.roundLeft = state.roundSec;
    state.tokens = [];
    state.usedSet = new Set();

    renderGameBoard();

    state.tickInterval = setInterval(() => {
      if (!state.active || state.verifying) return;
      state.roundLeft = Math.max(0, state.roundLeft - 1);
      if (state.matchType === 'timed') {
        state.matchLeft = Math.max(0, state.matchLeft - 1);
      }
      updateHudNumbers();

      if (state.matchType === 'timed' && state.matchLeft <= 0) {
        finishMatchLocal();
        return;
      }
      if (state.roundLeft <= 0) {
        handleLocalTimeout();
      }
    }, 1000);

    if (state.mode === 'ai') {
      scheduleAIMove();
    }
  }

  function scheduleAIMove() {
    const ai = state.players.find(p => p.isAI);
    if (!ai || ai.eliminated) return;

    const cfg = {
      easy:   { minSec: 18, maxSec: 34, minLen: 3, maxLen: 5, errChance: 0.25 },
      medium: { minSec: 12, maxSec: 25, minLen: 5, maxLen: 7, errChance: 0.12 },
      hard:   { minSec: 7,  maxSec: 17, minLen: 7, maxLen: 9, errChance: 0.04 },
    }[state.aiDiff];

    const delaySec = Math.min(state.roundSec - 2, Math.floor(Math.random() * (cfg.maxSec - cfg.minSec + 1)) + cfg.minSec);
    state.aiTimeout = setTimeout(() => {
      if (!state.active || state.verifying) return;
      const willErr = Math.random() < cfg.errChance;
      const expr = willErr
        ? makeWrongExpression(state.target, cfg.minLen)
        : solveForTarget(state.target, cfg.minLen, cfg.maxLen);
      triggerLocalBell(ai.id, expr);
    }, delaySec * 1000);
  }

  function handleLocalTimeout() {
    clearTimers();
    state.verifying = true;
    haptic('notify', 'warning');
    state.players.forEach(p => {
      if (!p.eliminated) p.score -= TIMEOUT_PENALTY;
    });
    showVerifyModal({
      actorName: '⏰ زمان دست تموم شد!',
      tokens: [],
      isTimeout: true,
      delta: -TIMEOUT_PENALTY,
      onDone: advanceLocalRound
    });
  }

  function triggerLocalBell(actorId, exprTokens) {
    if (state.verifying || !state.active) return;
    clearTimers();
    state.verifying = true;

    const actor = state.players.find(p => p.id === actorId);
    const correct = isCorrectForTarget(exprTokens, state.target);
    const points = Math.max(1, state.roundLeft) * exprTokens.length;
    const delta = correct ? points : -points;

    actor.score += delta;
    if (!correct) {
      actor.strikes += 1;
      if (actor.strikes >= MAX_STRIKES) actor.eliminated = true;
    }

    showVerifyModal({
      actorName: actor.name,
      tokens: exprTokens,
      correct,
      delta,
      strikes: actor.strikes,
      eliminated: actor.eliminated,
      target: state.target,
      onDone: advanceLocalRound
    });
  }

  function advanceLocalRound() {
    const alive = state.players.filter(p => !p.eliminated);
    if (alive.length === 0) {
      finishMatchLocal();
      return;
    }
    if (state.mode === 'ai' && alive.length === 1 && state.players.length > 1) {
      finishMatchLocal();
      return;
    }
    if (state.matchType === 'rounds' && state.roundIndex >= state.totalRounds) {
      finishMatchLocal();
      return;
    }
    if (state.matchType === 'timed' && state.matchLeft <= 0) {
      finishMatchLocal();
      return;
    }
    state.roundIndex += 1;
    startLocalRound();
  }

  function finishMatchLocal() {
    clearTimers();
    state.active = false;
    const sorted = state.players.slice().sort((a, b) => b.score - a.score);

    if (state.mode === 'solo') {
      const myScore = sorted[0].score;
      const prevBest = Number(localStorage.getItem('nc_best_solo') || 0);
      if (myScore > prevBest) localStorage.setItem('nc_best_solo', String(myScore));
      updateBestScoreDisplay();
      const outcome = myScore > 0 ? 'win' : 'loss';
      recordNumberChainResult(outcome, 'تک‌نفره', sorted[0].name, 'رکوردزنی', `امتیاز: ${myScore}`);
    } else if (state.mode === 'ai') {
      const me = state.players.find(p => !p.isAI);
      const ai = state.players.find(p => p.isAI);
      const outcome = me.score > ai.score ? 'win' : me.score === ai.score ? 'draw' : 'loss';
      const resTxt = outcome === 'win' ? `برنده: ${me.name}` : outcome === 'draw' ? 'مساوی' : `برنده: ${ai.name}`;
      recordNumberChainResult(outcome, 'هوش مصنوعی', me.name, ai.name, resTxt);
    }

    showGameOverModal(sorted);
  }

  // =========================================================================
  // 7. ONLINE ROOMS (1v1 DUEL & 3-PLAYER RELAY GROUP MODE)
  // =========================================================================
  function createOnlineRoom() {
    const db = getDB();
    if (!db) return alert('دیتابیس Firebase در دسترس نیست.');

    const user = getCurrentUser();
    const code = String(Math.floor(1000 + Math.random() * 9000));
    const isGroup = state.mode === 'group';
    const numTeams = isGroup ? state.teamCount : 2;
    const teamSize = isGroup ? 3 : 1;

    const teams = {};
    for (let i = 0; i < numTeams; i++) {
      teams[i] = {
        name: isGroup ? TEAM_COLORS[i].name : (i === 0 ? user.name : 'حریف'),
        color: TEAM_COLORS[i].color,
        score: 0,
        strikes: 0,
        eliminated: false,
        captainId: i === 0 ? user.id : null,
        turnIndex: 0,
        tokens: [],
        members: i === 0 ? { [user.id]: { id: user.id, name: user.name, ready: false, voteFor: null, order: 0 } } : {}
      };
    }

    const roomObj = {
      code,
      mode: state.mode,
      hostId: user.id,
      status: 'lobby', // lobby | playing | verifying | finished
      matchType: state.matchType,
      totalRounds: state.totalRounds,
      totalMatchSec: state.totalMatchSec,
      roundSec: state.roundSec,
      teamCount: numTeams,
      teamSize,
      roundIndex: 1,
      target: generateTarget([]),
      usedTargets: [],
      roundEndsAt: 0,
      matchEndsAt: 0,
      lastBell: null,
      teams,
      createdAt: Date.now()
    };

    db.ref('numberChainRooms/' + code).set(roomObj).then(() => {
      state.isHost = true;
      state.myTeamIdx = 0;
      attachToRoom(code);
    }).catch(err => alert('خطا در ساخت اتاق: ' + err.message));
  }

  function joinOnlineRoom(code) {
    const db = getDB();
    if (!db) return alert('دیتابیس Firebase در دسترس نیست.');
    const user = getCurrentUser();

    const ref = db.ref('numberChainRooms/' + code);
    ref.once('value').then(snap => {
      const data = snap.val();
      if (!data) return alert('اتاقی با این کد پیدا نشد!');
      if (data.status !== 'lobby') return alert('این بازی قبلاً شروع شده است.');

      // Find existing team or first team with open slot
      let assigned = -1;
      for (let i = 0; i < data.teamCount; i++) {
        const members = (data.teams && data.teams[i] && data.teams[i].members) || {};
        if (members[user.id]) { assigned = i; break; }
      }
      if (assigned === -1) {
        for (let i = 0; i < data.teamCount; i++) {
          const members = (data.teams && data.teams[i] && data.teams[i].members) || {};
          if (Object.keys(members).length < data.teamSize) {
            assigned = i;
            break;
          }
        }
      }
      if (assigned === -1) return alert('ظرفیت همه تیم‌های این اتاق پر شده است!');

      const existingMembers = (data.teams[assigned] && data.teams[assigned].members) || {};
      const order = Object.keys(existingMembers).length;
      const updates = {};
      updates[`teams/${assigned}/members/${user.id}`] = {
        id: user.id,
        name: user.name,
        ready: false,
        voteFor: null,
        order
      };
      if (data.mode === 'duel') {
        updates[`teams/${assigned}/name`] = user.name;
        updates[`teams/${assigned}/captainId`] = user.id;
      }

      ref.update(updates).then(() => {
        state.mode = data.mode;
        state.isHost = data.hostId === user.id;
        state.myTeamIdx = assigned;
        attachToRoom(code);
      });
    });
  }

  function attachToRoom(code) {
    detachRoom();
    const db = getDB();
    state.roomCode = code;
    state.roomRef = db.ref('numberChainRooms/' + code);
    state.lastProcessedBellId = null;
    state._onlineRecorded = false;

    showScreen('nc-lobby-screen');

    state.roomListener = state.roomRef.on('value', snap => {
      const data = snap.val();
      if (!data) {
        alert('اتاق بسته شد.');
        detachRoom();
        showScreen('nc-menu-screen');
        return;
      }
      state.roomData = data;
      const user = getCurrentUser();
      state.isHost = data.hostId === user.id;
      state.matchType = data.matchType;
      state.totalRounds = data.totalRounds;
      state.roundSec = data.roundSec;

      // Locate myTeamIdx
      for (let i = 0; i < data.teamCount; i++) {
        const m = (data.teams && data.teams[i] && data.teams[i].members) || {};
        if (m[user.id]) { state.myTeamIdx = i; break; }
      }

      if (data.status === 'lobby') {
        renderOnlineLobby(data);
        checkAutoStartLobby(data);
      } else if (data.status === 'playing') {
        syncOnlinePlaying(data);
      } else if (data.status === 'verifying') {
        syncOnlineVerifying(data);
      } else if (data.status === 'finished') {
        clearTimers();
        state.active = false;
        const list = [];
        for (let i = 0; i < data.teamCount; i++) {
          const t = data.teams[i];
          if (t) list.push({ name: t.name, score: t.score || 0, strikes: t.strikes || 0, eliminated: !!t.eliminated });
        }
        list.sort((a, b) => b.score - a.score);
        if (!state._onlineRecorded) {
          state._onlineRecorded = true;
          const myTeam = data.teams[state.myTeamIdx];
          const myScore = (myTeam && myTeam.score) || 0;
          const topScore = list[0] ? list[0].score : 0;
          const tiedTop = list.filter(x => x.score === topScore).length > 1;
          const outcome = (myScore === topScore && !myTeam?.eliminated) ? (tiedTop ? 'draw' : 'win') : 'loss';
          const modeLabel = data.mode === 'group' ? 'گروهی سه‌نفره' : 'دوئل آنلاین';
          const p2Label = data.mode === 'group' ? `${data.teamCount} تیم` : (list.find(x => x.name !== myTeam?.name)?.name || 'حریف');
          const resTxt = tiedTop ? 'مساوی' : `برنده: ${list[0]?.name || ''}`;
          recordNumberChainResult(outcome, modeLabel, myTeam?.name || getGCPlayerName(), p2Label, resTxt);
        }
        showGameOverModal(list);
      }
    });
  }

  function computeCaptainForTeam(team) {
    const members = Object.values(team.members || {});
    if (members.length === 0) return null;
    if (members.length === 1) return members[0].id;
    const counts = {};
    members.forEach(m => {
      if (m.voteFor && team.members[m.voteFor]) {
        counts[m.voteFor] = (counts[m.voteFor] || 0) + 1;
      }
    });
    let maxVotes = 0;
    let leaders = [];
    members.forEach(m => {
      const c = counts[m.id] || 0;
      if (c > maxVotes) { maxVotes = c; leaders = [m.id]; }
      else if (c === maxVotes) { leaders.push(m.id); }
    });
    // If tie (e.g. 1-1-1 or 0-0-0), pick random among leaders
    return leaders[Math.floor(Math.random() * leaders.length)];
  }

  function renderOnlineLobby(data) {
    showScreen('nc-lobby-screen');
    const user = getCurrentUser();
    $('nc-lobby-code-text').textContent = toFaNum(data.code);
    $('nc-lobby-title').textContent = data.mode === 'group' ? 'لابی مسابقه گروهی' : 'لابی دوئل آنلاین';
    const modeDesc = data.matchType === 'rounds'
      ? `${toFaNum(data.totalRounds)} دست • هر دست ${toFaNum(data.roundSec)} ثانیه`
      : `${toFaNum(data.totalMatchSec / 60)} دقیقه کل • هر دست ${toFaNum(data.roundSec)} ثانیه`;
    $('nc-lobby-meta').textContent = modeDesc;

    const wrap = $('nc-lobby-teams-wrap');
    let html = '';
    let myReady = false;

    for (let i = 0; i < data.teamCount; i++) {
      const team = data.teams[i] || { name: TEAM_COLORS[i].name, members: {} };
      const members = Object.values(team.members || {}).sort((a, b) => (a.order || 0) - (b.order || 0));
      const isMyTeam = i === state.myTeamIdx;
      const myMember = isMyTeam && team.members ? team.members[user.id] : null;
      if (myMember) myReady = !!myMember.ready;

      const voteCounts = {};
      members.forEach(m => { if (m.voteFor) voteCounts[m.voteFor] = (voteCounts[m.voteFor] || 0) + 1; });

      html += `
        <div class="nc-lobby-team-card" style="border-color:${team.color || '#00f2fe'}55;">
          <div class="nc-lobby-team-head">
            <span style="color:${team.color || '#00f2fe'};">${escapeHtml(team.name)} (${toFaNum(members.length)}/${toFaNum(data.teamSize)})</span>
            ${!isMyTeam && members.length < data.teamSize
              ? `<button class="nc-vote-btn" data-switch-team="${i}">ورود به این تیم</button>`
              : (isMyTeam ? '<span style="font-size:11px; color:#38ef7d;">تیم شما</span>' : '')}
          </div>
      `;

      if (members.length === 0) {
        html += `<div style="font-size:12px; opacity:0.55; padding:6px;">منتظر بازیکن...</div>`;
      } else {
        members.forEach(m => {
          const votes = voteCounts[m.id] || 0;
          const votedByMe = myMember && myMember.voteFor === m.id;
          html += `
            <div class="nc-member-row">
              <span>${m.ready ? '✅' : '⏳'} ${escapeHtml(m.name)}</span>
              <div style="display:flex; align-items:center; gap:6px;">
                ${data.mode === 'group' && isMyTeam
                  ? `<button class="nc-vote-btn ${votedByMe ? 'voted' : ''}" data-vote-id="${m.id}">👑 کاپیتان (${toFaNum(votes)})</button>`
                  : ''}
              </div>
            </div>
          `;
        });
      }
      html += `</div>`;
    }

    wrap.innerHTML = html;

    // Bind switch team & captain vote
    wrap.querySelectorAll('[data-switch-team]').forEach(btn => {
      btn.addEventListener('click', () => {
        const targetIdx = Number(btn.dataset.switchTeam);
        const updates = {};
        updates[`teams/${state.myTeamIdx}/members/${user.id}`] = null;
        const targetMembers = (data.teams[targetIdx] && data.teams[targetIdx].members) || {};
        updates[`teams/${targetIdx}/members/${user.id}`] = {
          id: user.id, name: user.name, ready: false, voteFor: null, order: Object.keys(targetMembers).length
        };
        state.roomRef.update(updates);
      });
    });

    wrap.querySelectorAll('[data-vote-id]').forEach(btn => {
      btn.addEventListener('click', () => {
        haptic('select');
        const vid = btn.dataset.voteId;
        state.roomRef.child(`teams/${state.myTeamIdx}/members/${user.id}/voteFor`).set(vid);
      });
    });

    const readyBtn = $('nc-ready-btn');
    readyBtn.textContent = myReady ? '⏳ لغو آمادگی' : '✅ آماده‌ام';
    readyBtn.onclick = () => {
      haptic('impact', 'light');
      state.roomRef.child(`teams/${state.myTeamIdx}/members/${user.id}/ready`).set(!myReady);
    };

    // Status message
    let allFull = true;
    let allReady = true;
    let totalPlayers = 0;
    for (let i = 0; i < data.teamCount; i++) {
      const mList = Object.values((data.teams[i] && data.teams[i].members) || {});
      totalPlayers += mList.length;
      if (mList.length !== data.teamSize) allFull = false;
      mList.forEach(m => { if (!m.ready) allReady = false; });
    }
    if (!allFull) {
      $('nc-lobby-status').textContent = `منتظر تکمیل ظرفیت تیم‌ها (${toFaNum(totalPlayers)} / ${toFaNum(data.teamCount * data.teamSize)} نفر)...`;
    } else if (!allReady) {
      $('nc-lobby-status').textContent = 'همه باید تیک «آماده‌ام ✅» بزنند تا بازی خودکار شروع بشه!';
    } else {
      $('nc-lobby-status').textContent = '🚀 همه آماده‌اند! در حال شروع...';
    }
  }

  function checkAutoStartLobby(data) {
    if (!state.isHost) return;
    for (let i = 0; i < data.teamCount; i++) {
      const mList = Object.values((data.teams[i] && data.teams[i].members) || {});
      if (mList.length !== data.teamSize) return;
      if (mList.some(m => !m.ready)) return;
    }

    // All teams are full and everyone is ready -> elect captains & start!
    const now = Date.now();
    const firstTarget = generateTarget([]);
    const updates = {
      status: 'playing',
      roundIndex: 1,
      target: firstTarget,
      usedTargets: [firstTarget],
      roundEndsAt: now + data.roundSec * 1000,
      matchEndsAt: now + data.totalMatchSec * 1000,
      lastBell: null
    };
    for (let i = 0; i < data.teamCount; i++) {
      const team = data.teams[i];
      updates[`teams/${i}/captainId`] = computeCaptainForTeam(team);
      updates[`teams/${i}/tokens`] = [];
      updates[`teams/${i}/turnIndex`] = 0;
    }
    state.roomRef.update(updates);
  }

  function syncOnlinePlaying(data) {
    showScreen('nc-game-screen');
    $('nc-verify-modal').classList.remove('active');
    state.active = true;
    state.verifying = false;
    state.roundIndex = data.roundIndex;
    state.target = data.target;

    const myTeam = data.teams[state.myTeamIdx];
    state.tokens = Array.isArray(myTeam && myTeam.tokens) ? myTeam.tokens.slice() : [];
    state.usedSet = new Set(state.tokens);

    renderGameBoard();

    clearTimers();
    state.tickInterval = setInterval(() => {
      if (!state.roomData || state.roomData.status !== 'playing') return;
      const now = Date.now();
      state.roundLeft = Math.max(0, Math.ceil((state.roomData.roundEndsAt - now) / 1000));
      if (state.roomData.matchType === 'timed') {
        state.matchLeft = Math.max(0, Math.ceil((state.roomData.matchEndsAt - now) / 1000));
      }
      updateHudNumbers();

      if (state.isHost) {
        if (state.roomData.matchType === 'timed' && state.matchLeft <= 0) {
          state.roomRef.child('status').set('finished');
        } else if (state.roundLeft <= 0) {
          triggerOnlineTimeout();
        }
      }
    }, 500);
  }

  function triggerOnlineTimeout() {
    if (!state.roomData || state.roomData.status !== 'playing') return;
    const updates = {
      status: 'verifying',
      lastBell: {
        id: 'to_' + Date.now(),
        isTimeout: true,
        actorName: '⏰ زمان دست تموم شد!',
        tokens: [],
        delta: -TIMEOUT_PENALTY,
        target: state.roomData.target
      }
    };
    for (let i = 0; i < state.roomData.teamCount; i++) {
      const t = state.roomData.teams[i];
      if (t && !t.eliminated) {
        updates[`teams/${i}/score`] = (t.score || 0) - TIMEOUT_PENALTY;
      }
    }
    state.roomRef.update(updates);
  }

  function triggerOnlineBell() {
    if (!state.roomData || state.roomData.status !== 'playing') return;
    const myTeam = state.roomData.teams[state.myTeamIdx];
    const tokens = Array.isArray(myTeam.tokens) ? myTeam.tokens : [];
    if (tokens.length < 3 || tokens.length % 2 === 0) return;

    const remaining = Math.max(1, Math.ceil((state.roomData.roundEndsAt - Date.now()) / 1000));
    const correct = isCorrectForTarget(tokens, state.roomData.target);
    const points = remaining * tokens.length;
    const delta = correct ? points : -points;
    const newStrikes = correct ? (myTeam.strikes || 0) : (myTeam.strikes || 0) + 1;
    const eliminated = newStrikes >= MAX_STRIKES;

    const updates = {
      status: 'verifying',
      lastBell: {
        id: 'bell_' + Date.now(),
        isTimeout: false,
        teamIdx: state.myTeamIdx,
        actorName: myTeam.name,
        tokens,
        correct,
        delta,
        strikes: newStrikes,
        eliminated,
        target: state.roomData.target
      }
    };
    updates[`teams/${state.myTeamIdx}/score`] = (myTeam.score || 0) + delta;
    updates[`teams/${state.myTeamIdx}/strikes`] = newStrikes;
    updates[`teams/${state.myTeamIdx}/eliminated`] = eliminated;

    state.roomRef.update(updates);
  }

  function syncOnlineVerifying(data) {
    clearTimers();
    state.verifying = true;
    const bell = data.lastBell;
    if (!bell || state.lastProcessedBellId === bell.id) return;
    state.lastProcessedBellId = bell.id;

    showVerifyModal({
      actorName: bell.actorName,
      tokens: bell.tokens || [],
      isTimeout: !!bell.isTimeout,
      correct: !!bell.correct,
      delta: bell.delta || 0,
      strikes: bell.strikes || 0,
      eliminated: !!bell.eliminated,
      target: bell.target,
      onDone: () => {
        if (!state.isHost) return;
        const aliveTeams = Object.values(data.teams || {}).filter(t => !t.eliminated);
        const matchEnded =
          aliveTeams.length === 0 ||
          (data.teamCount > 1 && aliveTeams.length === 1 && data.mode === 'duel') ||
          (data.matchType === 'rounds' && data.roundIndex >= data.totalRounds) ||
          (data.matchType === 'timed' && Date.now() >= data.matchEndsAt);

        if (matchEnded) {
          state.roomRef.child('status').set('finished');
          return;
        }
        const now = Date.now();
        const prevUsed = Array.isArray(data.usedTargets) ? data.usedTargets.slice() : (data.target ? [data.target] : []);
        const nextTarget = generateTarget(prevUsed);
        prevUsed.push(nextTarget);
        const updates = {
          status: 'playing',
          roundIndex: data.roundIndex + 1,
          target: nextTarget,
          usedTargets: prevUsed,
          roundEndsAt: now + data.roundSec * 1000,
          lastBell: null
        };
        for (let i = 0; i < data.teamCount; i++) {
          updates[`teams/${i}/tokens`] = [];
          updates[`teams/${i}/turnIndex`] = 0;
        }
        state.roomRef.update(updates);
      }
    });
  }

  // =========================================================================
  // 8. RENDERING GAME BOARD, FLYING TILES & VERIFICATION MODAL
  // =========================================================================
  function getMyRoleInfo() {
    const user = getCurrentUser();
    if (state.mode === 'solo' || state.mode === 'ai') {
      const me = state.players.find(p => p.id === state.myEntityId);
      const canAct = me && !me.eliminated && !state.verifying;
      return { canPlace: canAct, canBellReset: canAct, turnText: null, isMyTurn: true };
    }

    const data = state.roomData;
    if (!data) return { canPlace: false, canBellReset: false, turnText: null, isMyTurn: false };
    const myTeam = data.teams[state.myTeamIdx];
    if (!myTeam || myTeam.eliminated) {
      return { canPlace: false, canBellReset: false, turnText: '❌ تیم شما حذف شده است', isMyTurn: false };
    }

    if (data.mode === 'duel') {
      return { canPlace: !state.verifying, canBellReset: !state.verifying, turnText: null, isMyTurn: true };
    }

    // Group 3-player relay!
    const members = Object.values(myTeam.members || {}).sort((a, b) => (a.order || 0) - (b.order || 0));
    const turnIdx = (myTeam.turnIndex || 0) % Math.max(1, members.length);
    const activePlayer = members[turnIdx];
    const isMyTurn = activePlayer && activePlayer.id === user.id;
    const isCaptain = myTeam.captainId === user.id;
    const capMember = members.find(m => m.id === myTeam.captainId);

    const turnText = isMyTurn
      ? `✨ نوبت توئه! خونه بعدی رو بزن ${isCaptain ? '• 👑 کاپیتان' : ''}`
      : `⏳ نوبت ${activePlayer ? activePlayer.name : '...'} • 👑 کاپیتان: ${capMember ? capMember.name : '...'}`;

    return {
      canPlace: isMyTurn && !state.verifying,
      canBellReset: isCaptain && !state.verifying,
      turnText,
      isMyTurn
    };
  }

  function updateHudNumbers() {
    const tEl = $('nc-round-timer');
    if (tEl) {
      tEl.textContent = toFaNum(state.roundLeft);
      tEl.classList.toggle('danger', state.roundLeft <= 10);
    }
    const clockEl = $('nc-match-clock');
    if (clockEl) {
      if (state.matchType === 'timed') {
        const m = Math.floor(state.matchLeft / 60);
        const s = state.matchLeft % 60;
        clockEl.textContent = `⏱️ کل: ${toFaNum(m)}:${toFaNum(String(s).padStart(2, '0'))}`;
      } else {
        clockEl.textContent = `🎲 دست ${toFaNum(state.roundIndex)} از ${toFaNum(state.totalRounds)}`;
      }
    }
  }

  function renderGameBoard() {
    const role = getMyRoleInfo();

    $('nc-target-num').textContent = toFaNum(state.target);
    $('nc-round-info').textContent = `هدف (دست ${toFaNum(state.roundIndex)})`;
    updateHudNumbers();

    // Score & Teams Bar
    const teamsBar = $('nc-teams-bar');
    if (state.mode === 'solo' || state.mode === 'ai') {
      const me = state.players[0];
      $('nc-my-score').textContent = toFaNum(me.score);
      teamsBar.innerHTML = state.players.map(p => {
        const strikes = '❌'.repeat(p.strikes) + '⚪'.repeat(Math.max(0, MAX_STRIKES - p.strikes));
        return `<div class="nc-team-pill ${p.id === state.myEntityId ? 'mine' : ''} ${p.eliminated ? 'eliminated' : ''}">
          <span>${escapeHtml(p.name)}</span>
          <b style="color:#38ef7d;">${toFaNum(p.score)}</b>
          <span class="nc-strikes">${strikes}</span>
        </div>`;
      }).join('');
    } else if (state.roomData) {
      const myTeam = state.roomData.teams[state.myTeamIdx];
      $('nc-my-score').textContent = toFaNum((myTeam && myTeam.score) || 0);
      let html = '';
      for (let i = 0; i < state.roomData.teamCount; i++) {
        const t = state.roomData.teams[i];
        if (!t) continue;
        const strikes = '❌'.repeat(t.strikes || 0) + '⚪'.repeat(Math.max(0, MAX_STRIKES - (t.strikes || 0)));
        html += `<div class="nc-team-pill ${i === state.myTeamIdx ? 'mine' : ''} ${t.eliminated ? 'eliminated' : ''}" style="border-color:${t.color || '#00f2fe'}66;">
          <span style="color:${t.color || '#fff'};">${escapeHtml(t.name)}</span>
          <b style="color:#38ef7d;">${toFaNum(t.score || 0)}</b>
          <span class="nc-strikes">${strikes}</span>
        </div>`;
      }
      teamsBar.innerHTML = html;
    }

    // Relay turn banner
    const banner = $('nc-turn-banner');
    if (role.turnText) {
      banner.style.display = 'block';
      banner.textContent = role.turnText;
      banner.classList.toggle('my-turn', role.isMyTurn);
    } else {
      banner.style.display = 'none';
    }

    // Answer Zone Slots
    const slotsEl = $('nc-answer-slots');
    if (state.tokens.length === 0) {
      slotsEl.innerHTML = `<div class="nc-answer-placeholder">روی یک عدد از پایین بزن تا زنجیره شروع شه ✨</div>`;
    } else {
      slotsEl.innerHTML = state.tokens.map(tok => {
        const isOp = OPS.includes(tok);
        return `<div class="nc-placed-tile ${isOp ? 'op' : 'digit'}">${tok}</div>`;
      }).join('');
    }
    $('nc-tile-counter').textContent = `خونه‌ها: ${toFaNum(state.tokens.length)} / ۹`;

    // Expected next token type: even index => digit, odd index => operator
    const expectDigit = state.tokens.length % 2 === 0;
    const atMax = state.tokens.length >= 9;

    // 10 Digits Grid
    const dGrid = $('nc-digits-grid');
    dGrid.innerHTML = DIGITS.map(d => {
      const used = state.usedSet.has(d);
      const dimmed = !used && (!expectDigit || atMax || !role.canPlace);
      const expected = !used && expectDigit && !atMax && role.canPlace;
      return `<button class="nc-tile digit ${used ? 'used' : ''} ${dimmed ? 'dimmed' : ''} ${expected ? 'expected' : ''}" data-tok="${d}">${d}</button>`;
    }).join('');

    // 4 Operators Grid
    const oGrid = $('nc-ops-grid');
    oGrid.innerHTML = OPS.map(o => {
      const used = state.usedSet.has(o);
      const dimmed = !used && (expectDigit || atMax || !role.canPlace);
      const expected = !used && !expectDigit && !atMax && role.canPlace;
      return `<button class="nc-tile op ${used ? 'used' : ''} ${dimmed ? 'dimmed' : ''} ${expected ? 'expected' : ''}" data-tok="${o}">${o}</button>`;
    }).join('');

    // Attach tile listeners
    document.querySelectorAll('#nc-game-screen .nc-tile').forEach(btn => {
      btn.addEventListener('click', () => onTileClick(btn.dataset.tok, btn));
    });

    // Bell & Reset Buttons
    const canBell = role.canBellReset && state.tokens.length >= 3 && state.tokens.length % 2 === 1;
    const bellBtn = $('nc-bell-btn');
    bellBtn.disabled = !canBell;
    bellBtn.classList.toggle('ready', canBell);

    const resetBtn = $('nc-reset-btn');
    resetBtn.disabled = !role.canBellReset || state.tokens.length === 0;
    $('nc-reset-cost').textContent = state.tokens.length > 0 ? `−${toFaNum(state.tokens.length)} امتیاز` : '۰ امتیاز';
  }

  function animateFlyToAnswer(sourceEl, tok) {
    try {
      const srcRect = sourceEl.getBoundingClientRect();
      const zoneRect = $('nc-answer-zone').getBoundingClientRect();
      const clone = document.createElement('div');
      const isOp = OPS.includes(tok);
      clone.className = 'nc-flying-tile';
      clone.textContent = tok;
      clone.style.width = srcRect.width + 'px';
      clone.style.height = srcRect.height + 'px';
      clone.style.left = srcRect.left + 'px';
      clone.style.top = srcRect.top + 'px';
      clone.style.background = isOp
        ? 'linear-gradient(145deg, #ec4899, #8b5cf6)'
        : 'linear-gradient(145deg, #0ea5e9, #2563eb)';
      document.body.appendChild(clone);

      requestAnimationFrame(() => {
        clone.style.left = (zoneRect.left + zoneRect.width / 2 - 21) + 'px';
        clone.style.top = (zoneRect.top + zoneRect.height / 2 - 23) + 'px';
        clone.style.width = '42px';
        clone.style.height = '46px';
        clone.style.opacity = '0.2';
      });
      setTimeout(() => clone.remove(), 300);
    } catch (_) {}
  }

  function onTileClick(tok, btnEl) {
    const role = getMyRoleInfo();
    if (!role.canPlace || state.usedSet.has(tok) || state.tokens.length >= 9) {
      haptic('notify', 'error');
      return;
    }

    const expectDigit = state.tokens.length % 2 === 0;
    const isDigit = DIGITS.includes(tok);
    if (expectDigit !== isDigit) {
      haptic('notify', 'warning');
      btnEl.classList.add('nc-shake');
      setTimeout(() => btnEl.classList.remove('nc-shake'), 380);
      return;
    }

    haptic('impact', 'light');
    animateFlyToAnswer(btnEl, tok);

    if (state.mode === 'solo' || state.mode === 'ai') {
      state.tokens.push(tok);
      state.usedSet.add(tok);
      renderGameBoard();
    } else if (state.roomRef && state.roomData) {
      const myTeam = state.roomData.teams[state.myTeamIdx];
      const nextTokens = (Array.isArray(myTeam.tokens) ? myTeam.tokens.slice() : []).concat(tok);
      const updates = {};
      updates[`teams/${state.myTeamIdx}/tokens`] = nextTokens;
      updates[`teams/${state.myTeamIdx}/turnIndex`] = (myTeam.turnIndex || 0) + 1;
      state.roomRef.update(updates);
    }
  }

  function onResetClick() {
    const role = getMyRoleInfo();
    if (!role.canBellReset || state.tokens.length === 0) return;
    haptic('impact', 'medium');
    const penalty = state.tokens.length;

    if (state.mode === 'solo' || state.mode === 'ai') {
      const me = state.players.find(p => p.id === state.myEntityId);
      me.score -= penalty;
      state.tokens = [];
      state.usedSet = new Set();
      renderGameBoard();
    } else if (state.roomRef && state.roomData) {
      const myTeam = state.roomData.teams[state.myTeamIdx];
      const updates = {};
      updates[`teams/${state.myTeamIdx}/score`] = (myTeam.score || 0) - penalty;
      updates[`teams/${state.myTeamIdx}/tokens`] = [];
      state.roomRef.update(updates);
    }
  }

  function onBellClick() {
    const role = getMyRoleInfo();
    if (!role.canBellReset || state.tokens.length < 3 || state.tokens.length % 2 === 0) return;
    haptic('impact', 'heavy');
    if (state.mode === 'solo' || state.mode === 'ai') {
      triggerLocalBell(state.myEntityId, state.tokens.slice());
    } else {
      triggerOnlineBell();
    }
  }

  function spawnConfetti() {
    const colors = ['#00f2fe', '#38ef7d', '#f9d423', '#ff4ecd', '#a855f7'];
    for (let i = 0; i < 34; i++) {
      const c = document.createElement('div');
      c.className = 'nc-confetti';
      c.style.left = '50%';
      c.style.top = '45%';
      c.style.background = colors[i % colors.length];
      c.style.setProperty('--dx', (Math.random() * 320 - 160) + 'px');
      c.style.setProperty('--dy', (Math.random() * 340 - 140) + 'px');
      document.body.appendChild(c);
      setTimeout(() => c.remove(), 1350);
    }
  }

  // Step-by-step Black Scanner Line Verification Modal
  function showVerifyModal({ actorName, tokens, isTimeout, correct, delta, strikes, eliminated, target, onDone }) {
    const modal = $('nc-verify-modal');
    const card = $('nc-verify-card');
    const tilesWrap = $('nc-verify-tiles');
    const scanLine = $('nc-scan-line');
    const resEl = $('nc-verify-result');
    const popEl = $('nc-verify-score-pop');

    $('nc-verify-team').textContent = actorName;
    $('nc-verify-sub').textContent = isTimeout
      ? 'هیچ تیمی در زمان مقرر زنگ نزد'
      : `بررسی عبارت برای عدد هدف ${toFaNum(target)}`;

    resEl.textContent = '';
    resEl.className = 'nc-verify-result';
    popEl.textContent = '';
    scanLine.style.width = '0%';
    card.classList.remove('nc-shake');

    if (isTimeout) {
      tilesWrap.innerHTML = `<div style="font-size:26px;">⌛</div>`;
      modal.classList.add('active');
      resEl.textContent = 'جریمه پایان زمان برای همه!';
      resEl.classList.add('lose');
      popEl.style.color = '#ff5b73';
      popEl.textContent = `−${toFaNum(Math.abs(delta))} امتیاز`;
      setTimeout(() => {
        modal.classList.remove('active');
        if (onDone) onDone();
      }, 2000);
      return;
    }

    tilesWrap.innerHTML = tokens.map((t, idx) => `<div class="nc-v-tile" id="nc-vt-${idx}">${t}</div>`).join('');
    modal.classList.add('active');

    let step = 0;
    const total = tokens.length;
    const stepMs = 230;

    const timer = setInterval(() => {
      if (step < total) {
        const el = $('nc-vt-' + step);
        if (el) el.classList.add('ok');
        scanLine.style.width = Math.round(((step + 1) / total) * 100) + '%';
        haptic('select');
        step++;
      } else {
        clearInterval(timer);
        const evalRes = evaluateTokens(tokens);
        const shownVal = evalRes.valid ? Number(evalRes.value.toFixed(2)) : 'خطا';

        if (correct) {
          haptic('notify', 'success');
          spawnConfetti();
          resEl.textContent = `🎉 دقیقاً ${toFaNum(target)}! آفرین!`;
          resEl.classList.add('win');
          popEl.style.color = '#38ef7d';
          popEl.textContent = `+${toFaNum(delta)} امتیاز`;
        } else {
          haptic('notify', 'error');
          card.classList.add('nc-shake');
          for (let i = 0; i < total; i++) {
            const el = $('nc-vt-' + i);
            if (el) { el.classList.remove('ok'); el.classList.add('fail'); }
          }
          resEl.textContent = eliminated
            ? `❌ اشتباه شد (${toFaNum(shownVal)}) • ۳ اخطار = حذف!`
            : `❌ اشتباه شد (نتیجه: ${toFaNum(shownVal)}) • اخطار ${toFaNum(strikes)} از ۳`;
          resEl.classList.add('lose');
          popEl.style.color = '#ff5b73';
          popEl.textContent = `−${toFaNum(Math.abs(delta))} امتیاز`;
        }

        setTimeout(() => {
          modal.classList.remove('active');
          if (onDone) onDone();
        }, 2300);
      }
    }, stepMs);
  }

  function showGameOverModal(sortedList) {
    $('nc-verify-modal').classList.remove('active');
    const modal = $('nc-gameover-modal');
    const winner = sortedList[0];
    $('nc-over-title').textContent = state.mode === 'solo' ? 'پایان رکوردزنی!' : `🏆 برنده: ${winner ? winner.name : ''}`;
    $('nc-over-sub').textContent = 'جدول امتیازات نهایی';

    $('nc-over-board').innerHTML = sortedList.map((p, idx) => `
      <div class="nc-member-row" style="${idx === 0 ? 'border:1px solid #f9d423;' : ''}">
        <span>${idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : '•'} ${escapeHtml(p.name)} ${p.eliminated ? '(حذف)' : ''}</span>
        <b style="color:${p.score >= 0 ? '#38ef7d' : '#ff5b73'};">${toFaNum(p.score)} امتیاز</b>
      </div>
    `).join('');

    modal.classList.add('active');
    spawnConfetti();
  }


  // =========================================================================
  // 8.5. GAME CENTER INTEGRATION (Profile, Leaderboards, Recent Games)
  // =========================================================================
  function getGCUserId() {
    if (typeof window.USER_ID !== 'undefined' && window.USER_ID) return String(window.USER_ID);
    return getCurrentUser().id;
  }

  function getGCPlayerName() {
    if (typeof window.getPlayerName === 'function') {
      try { return window.getPlayerName(); } catch (_) {}
    }
    return getCurrentUser().name;
  }

  function getGCPeriodKeys() {
    if (typeof window.getPeriodKeys === 'function') {
      try { return window.getPeriodKeys(); } catch (_) {}
    }
    const now = new Date();
    const y = now.getFullYear(), m = String(now.getMonth() + 1).padStart(2, '0'), d = String(now.getDate()).padStart(2, '0');
    const start = new Date(y, 0, 1);
    const week = String(Math.ceil((Math.floor((now - start) / 86400000) + start.getDay() + 1) / 7)).padStart(2, '0');
    return { daily: `${y}-${m}-${d}`, weekly: `${y}-W${week}`, monthly: `${y}-${m}` };
  }

  function recordNumberChainResult(outcome, modeLabel, p1Name, p2Name, resultText) {
    const db = getDB();
    if (!db) return 0;

    const uid = getGCUserId();
    const name = getGCPlayerName();

    let pts = 0;
    if (state.mode === 'group') {
      pts = outcome === 'win' ? 20 : outcome === 'draw' ? 8 : 3;
    } else if (state.mode === 'duel') {
      pts = outcome === 'win' ? 15 : outcome === 'draw' ? 5 : 2;
    } else if (state.mode === 'ai') {
      if (outcome === 'win') pts = state.aiDiff === 'hard' ? 10 : state.aiDiff === 'medium' ? 5 : 3;
      else if (outcome === 'draw') pts = 2;
    } else {
      // Solo
      pts = outcome === 'win' ? 4 : 1;
    }

    const isWin = outcome === 'win' ? 1 : 0;
    const isLoss = outcome === 'loss' ? 1 : 0;
    const isDraw = outcome === 'draw' ? 1 : 0;

    db.ref(`players/${uid}`).transaction((curr) => {
      const p = curr || { points: 0, wins: 0, losses: 0, draws: 0, streak: 0, bestStreak: 0 };
      const newStreak = isWin ? (p.streak || 0) + 1 : 0;
      return {
        ...p,
        name,
        points: (p.points || 0) + pts,
        wins: (p.wins || 0) + isWin,
        losses: (p.losses || 0) + isLoss,
        draws: (p.draws || 0) + isDraw,
        streak: newStreak,
        bestStreak: Math.max(p.bestStreak || 0, newStreak),
        updatedAt: Date.now(),
      };
    });

    if (pts > 0) {
      const keys = getGCPeriodKeys();
      [
        `leaderboards/daily/${keys.daily}/${uid}`,
        `leaderboards/weekly/${keys.weekly}/${uid}`,
        `leaderboards/monthly/${keys.monthly}/${uid}`,
        `gameLeaderboards/numberchain/all/${uid}`,
        `gameLeaderboards/numberchain/daily/${keys.daily}/${uid}`,
        `gameLeaderboards/numberchain/weekly/${keys.weekly}/${uid}`,
        `gameLeaderboards/numberchain/monthly/${keys.monthly}/${uid}`,
      ].forEach((path) => db.ref(path).transaction((curr) => ({
        name,
        points: ((curr && curr.points) || 0) + pts,
        wins: ((curr && curr.wins) || 0) + isWin,
      })));
    }

    db.ref('recentGames').push({
      game: 'numberchain',
      gameTitle: '⛓️ زنجیره عدد',
      mode: modeLabel,
      p1: p1Name,
      p2: p2Name,
      result: resultText,
      uid,
      ts: Date.now(),
    });

    setTimeout(() => {
      if (typeof window.refreshV6Profile === 'function') {
        try { window.refreshV6Profile(); } catch (_) {}
      }
      refreshNCProfileStat();
    }, 500);

    return pts;
  }

  function refreshNCProfileStat() {
    const el = document.getElementById('stat-wins-nc');
    const db = getDB();
    if (!el || !db) return;
    db.ref(`gameLeaderboards/numberchain/all/${getGCUserId()}/wins`).once('value').then((s) => {
      el.textContent = s.val() || 0;
    });
  }

  function integrateGameCenterUI() {
    // 1. Add "⛓️ زنجیره" tab STRICTLY inside #leaderboard-modal
    const lbModal = document.getElementById('leaderboard-modal');
    const lbTabSample = lbModal ? lbModal.querySelector('.lb-game-tab') : null;
    if (lbTabSample && lbTabSample.parentElement && !lbModal.querySelector('[data-game="numberchain"]')) {
      lbTabSample.parentElement.style.flexWrap = 'wrap';
      const btn = lbTabSample.cloneNode(false);
      btn.classList.remove('active');
      btn.dataset.game = 'numberchain';
      btn.textContent = '⛓️ زنجیره';
      btn.addEventListener('click', () => {
        lbModal.querySelectorAll('.lb-game-tab').forEach(t => t.classList.remove('active'));
        btn.classList.add('active');
        if (typeof window.loadLeaderboard === 'function') {
          const period = (window.state && window.state.lbPeriod) || 'daily';
          window.loadLeaderboard(period, 'numberchain');
        }
      });
      lbTabSample.parentElement.appendChild(btn);
    }

    // 2. Add "⛓️ زنجیره" tab STRICTLY inside #recent-modal (no duplicates!)
    const recentModal = document.getElementById('recent-modal');
    const recentTabSample = recentModal ? recentModal.querySelector('.recent-game-tab') : null;
    if (recentTabSample && recentTabSample.parentElement && !recentModal.querySelector('[data-rgame="numberchain"]')) {
      recentTabSample.parentElement.style.flexWrap = 'wrap';
      const btn = recentTabSample.cloneNode(false);
      btn.classList.remove('active');
      btn.dataset.rgame = 'numberchain';
      btn.textContent = '⛓️ زنجیره';
      btn.addEventListener('click', () => {
        recentModal.querySelectorAll('.recent-game-tab').forEach(t => t.classList.remove('active'));
        btn.classList.add('active');
        if (typeof window.loadV6RecentGames === 'function') {
          window.loadV6RecentGames('numberchain');
        }
      });
      recentTabSample.parentElement.appendChild(btn);
    }

    // 2.5. Fix Tournament Back Buttons across Connect4, Math Duel & Minesweeper
    const tourBackSVG = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 14 4 9 9 4"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/></svg>`;
    const tourConfigs = [
      { screenSel: '#screen-tournament', targetMenu: 'screen-menu-connect4' },
      { screenSel: '#screen-math-tournament, #screen-math-tour', targetMenu: 'screen-menu-math' },
      { screenSel: '#screen-mine-tournament, #screen-mine-tour', targetMenu: 'screen-menu-mine' },
    ];
    tourConfigs.forEach(cfg => {
      document.querySelectorAll(cfg.screenSel).forEach(scr => {
        const backBtn = scr.querySelector('.game-topbar .icon-btn, [id*="back"], [id*="leave"]');
        if (backBtn) {
          backBtn.innerHTML = tourBackSVG;
          if (cfg.targetMenu !== 'screen-menu-mine') {
            backBtn.addEventListener('click', () => {
              setTimeout(() => {
                const target = document.getElementById(cfg.targetMenu);
                const lobby = document.getElementById('screen-lobby');
                if (target && lobby && lobby.classList.contains('active')) {
                  lobby.classList.remove('active');
                  target.classList.add('active');
                }
              }, 20);
            });
          }
        }
      });
    });

    // 3. Add "⛓️ برد زنجیره" card to Profile modal (next to برد مین‌روب)
    const mineStatEl = document.getElementById('stat-wins-mine');
    if (mineStatEl && !document.getElementById('stat-wins-nc')) {
      const mineCard = mineStatEl.closest('.stat-box, .stat-card, div');
      if (mineCard && mineCard.parentElement) {
        const ncCard = mineCard.cloneNode(true);
        const valEl = ncCard.querySelector('#stat-wins-mine');
        if (valEl) {
          valEl.id = 'stat-wins-nc';
          valEl.textContent = '0';
        }
        // Replace label text cleanly (handles any nested span/div/small)
        const allNodes = ncCard.querySelectorAll('*');
        let replaced = false;
        allNodes.forEach(n => {
          if (n.id !== 'stat-wins-nc' && n.children.length === 0 && /مین/.test(n.textContent || '')) {
            n.textContent = '⛓️ برد زنجیره';
            replaced = true;
          }
        });
        if (!replaced) {
          ncCard.innerHTML = ncCard.innerHTML.replace(/💣[^<]*مین[^<]*/g, '⛓️ برد زنجیره');
        }
        mineCard.parentElement.appendChild(ncCard);
        // Make grid 2x2 cleanly if it was 3-column
        if (mineCard.parentElement.children.length === 4) {
          mineCard.parentElement.style.gridTemplateColumns = 'repeat(2, 1fr)';
        }
        refreshNCProfileStat();
      }
    }

    // Hook profile open button to refresh NC wins
    const profBtn = document.getElementById('btn-open-profile');
    if (profBtn) {
      profBtn.addEventListener('click', () => setTimeout(refreshNCProfileStat, 150));
    }
  }

  // =========================================================================
  // 9. WIRE EVENTS & AUTO-INTEGRATE INTO GAME CENTER HUB
  // =========================================================================
  function bindGlobalEvents() {
    $('nc-exit-hub').addEventListener('click', closeNumberChain);
    $('nc-open-guide').addEventListener('click', () => $('nc-guide-modal').classList.add('active'));
    $('nc-close-guide').addEventListener('click', () => $('nc-guide-modal').classList.remove('active'));
    $('nc-setup-back').addEventListener('click', () => showScreen('nc-menu-screen'));
    $('nc-reset-btn').addEventListener('click', onResetClick);
    $('nc-bell-btn').addEventListener('click', onBellClick);

    $('nc-lobby-leave').addEventListener('click', () => {
      if (state.roomRef && state.roomData) {
        const user = getCurrentUser();
        state.roomRef.child(`teams/${state.myTeamIdx}/members/${user.id}`).remove();
      }
      detachRoom();
      showScreen('nc-menu-screen');
    });

    $('nc-lobby-copy').addEventListener('click', () => {
      if (!state.roomCode) return;
      try { navigator.clipboard.writeText(state.roomCode); } catch (_) {}
      haptic('notify', 'success');
      $('nc-lobby-copy').textContent = '✅ کپی شد';
      setTimeout(() => { $('nc-lobby-copy').textContent = '📋 کد'; }, 1500);
    });

    $('nc-over-home').addEventListener('click', () => {
      $('nc-gameover-modal').classList.remove('active');
      clearTimers();
      detachRoom();
      showScreen('nc-menu-screen');
    });

    document.querySelectorAll('#nc-menu-screen .nc-mode-card').forEach(card => {
      card.addEventListener('click', () => openSetup(card.dataset.ncMode));
    });
  }

  function openNumberChain() {
    haptic('impact', 'medium');
    updateBestScoreDisplay();
    showScreen('nc-menu-screen');
    $('nc-root').classList.add('active');
  }

  function closeNumberChain() {
    clearTimers();
    detachRoom();
    state.active = false;
    $('nc-root').classList.remove('active');
  }

  window.openNumberChain = openNumberChain;

  // Automatically place or upgrade the "زنجیره عدد" card inside the Game Center hub
  function injectHubEntry() {
    const cardHTML = `
      <div class="game-preview">
        <div class="nc-prev-grid">
          <span class="nc-prev-tile" style="background:linear-gradient(145deg,#0ea5e9,#2563eb); box-shadow:0 0 8px rgba(14,165,233,0.7);">9</span>
          <span class="nc-prev-tile" style="background:linear-gradient(145deg,#ec4899,#8b5cf6); box-shadow:0 0 8px rgba(236,72,153,0.7);">×</span>
          <span class="nc-prev-tile" style="background:linear-gradient(145deg,#0ea5e9,#2563eb);">7</span>
          <span class="nc-prev-tile" style="background:linear-gradient(145deg,#10b981,#06b6d4); box-shadow:0 0 8px rgba(16,185,129,0.7);">🔔</span>
        </div>
      </div>
      <div class="game-hub-info">
        <h3>زنجیره عدد</h3>
        <p>گروهی سه‌نفره، دوئل، ربات و تک‌نفره</p>
      </div>
      <span class="game-hub-arrow">${(document.querySelector('.game-hub-arrow') && document.querySelector('.game-hub-arrow').textContent) || '❮'}</span>
    `;

    const manualBtn = document.getElementById('btn-open-number-chain');
    if (manualBtn) {
      manualBtn.className = 'game-hub-card';
      manualBtn.innerHTML = cardHTML;
      manualBtn.onclick = openNumberChain;
      return;
    }

    const hubCards = document.querySelectorAll('.game-hub-card');
    if (hubCards.length > 0 && !document.getElementById('nc-auto-hub-card')) {
      const lastCard = hubCards[hubCards.length - 1];
      const div = document.createElement('div');
      div.id = 'nc-auto-hub-card';
      div.className = 'game-hub-card';
      div.innerHTML = cardHTML;
      div.addEventListener('click', openNumberChain);
      lastCard.parentElement.appendChild(div);
    }
  }

  function init() {
    injectStyles();
    buildRootDOM();
    bindGlobalEvents();
    injectHubEntry();
    integrateGameCenterUI();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
