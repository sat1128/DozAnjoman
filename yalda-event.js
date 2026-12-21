/**
 * Yalda Night Special Event Module (یلدا مبارک)
 * Standalone & removable: add <script src="yalda-event.js?v=1"></script> at the end of index.html.
 * To disable after Yalda, simply remove that single script tag from index.html.
 */
(function () {
  'use strict';

  if (window.__YALDA_EVENT_LOADED__) return;
  window.__YALDA_EVENT_LOADED__ = true;

  // =========================================================================
  // 1. EASY ANNUAL CONFIG (Edit here for next year's Yalda!)
  // =========================================================================
  const YALDA_CONFIG = {
    storageKeyWelcome: 'yalda_welcome_seen_2026',
    storageKeyTheme: 'yalda_theme_active_2026',
    featuredCardSelector: '#btn-open-number-chain, #nc-auto-hub-card',
    badgeText: '🍉 یلدا مبارک • بازی اختصاصی انجمن',
    welcomeTitle: '🍉 یلداتون مبارک!',
    welcomeOrg: 'انجمن علمی ریاضی دانشگاه تربیت دبیر شهید رجایی',
    welcomeBody:
      'بلندترین شب سال رو با بازی اختصاصی امشب انجمن و رقابت با بچه‌ها جذاب‌تر کن! می‌تونی تم ویژه شب یلدا رو هم روی کل گیم‌سنتر فعال کنی ✨',
    particleCount: 14,
  };

  const tg = window.Telegram && window.Telegram.WebApp ? window.Telegram.WebApp : null;

  function haptic(type, val) {
    try {
      if (!tg || !tg.HapticFeedback) return;
      if (type === 'impact') tg.HapticFeedback.impactOccurred(val || 'light');
      else if (type === 'notify') tg.HapticFeedback.notificationOccurred(val || 'success');
      else if (type === 'select') tg.HapticFeedback.selectionChanged();
    } catch (_) {}
  }

  // =========================================================================
  // 2. INJECT YALDA THEME, WELCOME MODAL & FEATURED CARD CSS
  // =========================================================================
  function injectYaldaStyles() {
    if (document.getElementById('yalda-event-styles')) return;
    const style = document.createElement('style');
    style.id = 'yalda-event-styles';
    style.textContent = `
      /* --- YALDA GLOBAL THEME OVERRIDES (when active) --- */
      body.yalda-theme-active {
        --bg: #17060d !important;
        --bg-2: #240a15 !important;
        --surface: rgba(54, 14, 29, 0.82) !important;
        --surface-2: rgba(78, 20, 41, 0.72) !important;
        --card-bg: rgba(54, 14, 29, 0.85) !important;
        --border: rgba(251, 191, 36, 0.28) !important;
        --accent: #f43f5e !important;
        --primary: #e11d48 !important;
        --text: #fff7ed !important;
        background: radial-gradient(circle at 18% 12%, #3a0d1f 0%, #19060e 52%, #0c1711 100%) !important;
        background-attachment: fixed !important;
        color: #fff7ed !important;
      }

      body.yalda-theme-active .screen,
      body.yalda-theme-active #nc-root {
        background: radial-gradient(circle at 18% 12%, #3a0d1f 0%, #19060e 55%, #0c1711 100%) !important;
      }

      body.yalda-theme-active .card,
      body.yalda-theme-active .game-hub-card,
      body.yalda-theme-active .hub-action-btn,
      body.yalda-theme-active .mini-profile,
      body.yalda-theme-active .modal-card,
      body.yalda-theme-active .nc-card,
      body.yalda-theme-active .nc-mode-card,
      body.yalda-theme-active .nc-hud-box {
        background: linear-gradient(145deg, rgba(66, 16, 35, 0.86), rgba(34, 10, 20, 0.92)) !important;
        border-color: rgba(251, 191, 36, 0.3) !important;
        box-shadow: 0 6px 20px rgba(0, 0, 0, 0.35), inset 0 1px 0 rgba(255, 215, 130, 0.12) !important;
      }

      body.yalda-theme-active .hub-title,
      body.yalda-theme-active .app-title {
        background: linear-gradient(135deg, #fde047, #fb7185, #4ade80) !important;
        -webkit-background-clip: text !important;
        -webkit-text-fill-color: transparent !important;
      }

      body.yalda-theme-active .btn-primary,
      body.yalda-theme-active .nc-btn-primary {
        background: linear-gradient(135deg, #e11d48, #be123c, #b45309) !important;
        box-shadow: 0 8px 22px rgba(225, 29, 72, 0.4) !important;
      }

      body.yalda-theme-active .hub-footer-btn {
        border-color: rgba(74, 222, 128, 0.32) !important;
        background: rgba(20, 52, 35, 0.55) !important;
      }

      /* --- YALDA THEME TOGGLE BANNER ON HUB --- */
      .yalda-toggle-wrap {
        width: 100%;
        margin: 10px 0 6px;
        box-sizing: border-box;
      }
      .yalda-toggle-btn {
        width: 100%;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 11px 14px;
        border-radius: 16px;
        border: 1.5px solid rgba(251, 113, 133, 0.48);
        background: linear-gradient(135deg, rgba(159, 18, 57, 0.38), rgba(20, 83, 45, 0.34));
        color: #fff7ed;
        font-family: inherit;
        cursor: pointer;
        direction: rtl;
        transition: transform 0.15s ease, box-shadow 0.2s ease, border-color 0.2s ease;
        box-shadow: 0 6px 18px rgba(159, 18, 57, 0.22);
      }
      .yalda-toggle-btn:active { transform: scale(0.98); }
      .yalda-toggle-btn.is-on {
        border-color: #facc15;
        background: linear-gradient(135deg, rgba(225, 29, 72, 0.55), rgba(21, 128, 61, 0.45));
        box-shadow: 0 0 18px rgba(244, 63, 94, 0.42);
      }
      .yalda-toggle-left {
        display: flex;
        align-items: center;
        gap: 9px;
        text-align: right;
      }
      .yalda-toggle-emoji {
        font-size: 22px;
        line-height: 1;
        filter: drop-shadow(0 0 6px rgba(251, 113, 133, 0.6));
      }
      .yalda-toggle-title {
        font-size: 13.5px;
        font-weight: 900;
        display: block;
      }
      .yalda-toggle-sub {
        font-size: 11px;
        opacity: 0.82;
        display: block;
        margin-top: 1px;
      }
      .yalda-toggle-pill {
        padding: 5px 11px;
        border-radius: 999px;
        font-size: 11px;
        font-weight: 900;
        background: rgba(255, 255, 255, 0.14);
        border: 1px solid rgba(255, 255, 255, 0.24);
        white-space: nowrap;
      }
      .yalda-toggle-btn.is-on .yalda-toggle-pill {
        background: #facc15;
        color: #1f0a12;
        border-color: transparent;
      }

      /* --- FEATURED EXCLUSIVE GAME CARD (Promoted to top) --- */
      .yalda-featured-card {
        position: relative !important;
        margin-top: 10px !important;
        margin-bottom: 14px !important;
        padding-top: 26px !important;
        border: 1.8px solid rgba(251, 191, 36, 0.72) !important;
        background: linear-gradient(135deg, rgba(136, 19, 55, 0.42), rgba(30, 14, 38, 0.86), rgba(20, 83, 45, 0.34)) !important;
        box-shadow: 0 10px 26px rgba(225, 29, 72, 0.28), 0 0 18px rgba(251, 191, 36, 0.18) !important;
        overflow: visible !important;
      }
      .yalda-corner-badge {
        position: absolute;
        top: -11px;
        right: 14px;
        z-index: 5;
        display: inline-flex;
        align-items: center;
        gap: 5px;
        padding: 4px 11px;
        border-radius: 999px;
        font-size: 10.5px;
        font-weight: 900;
        color: #1c0710;
        background: linear-gradient(135deg, #fde047, #fb923c, #fb7185);
        box-shadow: 0 4px 12px rgba(244, 63, 94, 0.45);
        letter-spacing: 0.1px;
        pointer-events: none;
        animation: yaldaBadgePulse 2.6s ease-in-out infinite;
      }
      @keyframes yaldaBadgePulse {
        0%, 100% { transform: scale(1); box-shadow: 0 4px 12px rgba(244, 63, 94, 0.45); }
        50% { transform: scale(1.03); box-shadow: 0 4px 18px rgba(251, 191, 36, 0.7); }
      }

      .yalda-other-games-divider {
        display: flex;
        align-items: center;
        gap: 10px;
        margin: 4px 2px 10px;
        font-size: 11px;
        font-weight: 800;
        opacity: 0.68;
      }
      .yalda-other-games-divider::before,
      .yalda-other-games-divider::after {
        content: '';
        flex: 1;
        height: 1px;
        background: linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.25), transparent);
      }

      /* --- FALLING PARTICLES LAYER (Lightweight CSS-only) --- */
      #yalda-particles-layer {
        position: fixed;
        inset: 0;
        z-index: 9000;
        pointer-events: none;
        overflow: hidden;
        display: none;
      }
      body.yalda-theme-active #yalda-particles-layer {
        display: block;
      }
      .yalda-flake {
        position: absolute;
        top: -36px;
        font-size: 16px;
        opacity: 0.62;
        will-change: transform;
        animation: yaldaFall linear infinite;
      }
      @keyframes yaldaFall {
        0% { transform: translate3d(0, -10vh, 0) rotate(0deg); opacity: 0; }
        12% { opacity: 0.65; }
        88% { opacity: 0.55; }
        100% { transform: translate3d(var(--drift, 20px), 110vh, 0) rotate(360deg); opacity: 0; }
      }

      /* --- WELCOME SPLASH MODAL --- */
      #yalda-welcome-overlay {
        position: fixed;
        inset: 0;
        z-index: 9950;
        background: rgba(12, 3, 8, 0.86);
        backdrop-filter: blur(10px);
        -webkit-backdrop-filter: blur(10px);
        display: none;
        align-items: center;
        justify-content: center;
        padding: 18px;
        direction: rtl;
        font-family: inherit;
      }
      #yalda-welcome-overlay.active { display: flex; }

      .yalda-welcome-card {
        width: 100%;
        max-width: 370px;
        border-radius: 26px;
        padding: 24px 18px 20px;
        text-align: center;
        color: #fff7ed;
        background: radial-gradient(circle at top center, #4c0d24 0%, #1f0711 65%, #0e1e15 100%);
        border: 1.5px solid rgba(251, 191, 36, 0.55);
        box-shadow: 0 24px 60px rgba(0, 0, 0, 0.72), 0 0 36px rgba(225, 29, 72, 0.32);
        position: relative;
        overflow: hidden;
        animation: yaldaPopIn 0.35s cubic-bezier(0.175, 0.885, 0.32, 1.275);
      }
      @keyframes yaldaPopIn {
        0% { transform: scale(0.82) translateY(16px); opacity: 0; }
        100% { transform: scale(1) translateY(0); opacity: 1; }
      }
      .yalda-welcome-glow {
        position: absolute;
        top: -40px;
        left: 50%;
        transform: translateX(-50%);
        width: 220px;
        height: 110px;
        background: radial-gradient(circle, rgba(244, 63, 94, 0.45), transparent 70%);
        pointer-events: none;
      }
      .yalda-welcome-icons {
        font-size: 40px;
        line-height: 1;
        margin-bottom: 10px;
        letter-spacing: 6px;
        filter: drop-shadow(0 4px 14px rgba(244, 63, 94, 0.55));
      }
      .yalda-welcome-title {
        font-size: 24px;
        font-weight: 900;
        margin: 0 0 6px;
        background: linear-gradient(135deg, #fde047, #fb7185, #4ade80);
        -webkit-background-clip: text;
        -webkit-text-fill-color: transparent;
      }
      .yalda-welcome-org {
        display: inline-block;
        font-size: 11.5px;
        font-weight: 800;
        color: #fde68a;
        background: rgba(251, 191, 36, 0.14);
        border: 1px solid rgba(251, 191, 36, 0.32);
        border-radius: 999px;
        padding: 4px 12px;
        margin-bottom: 14px;
      }
      .yalda-welcome-text {
        font-size: 13.5px;
        line-height: 1.85;
        opacity: 0.93;
        margin: 0 0 18px;
      }
      .yalda-welcome-primary {
        width: 100%;
        padding: 13px 16px;
        border-radius: 15px;
        border: none;
        background: linear-gradient(135deg, #e11d48, #f43f5e, #d97706);
        color: #fff;
        font-family: inherit;
        font-size: 14.5px;
        font-weight: 900;
        cursor: pointer;
        box-shadow: 0 8px 24px rgba(225, 29, 72, 0.45);
        margin-bottom: 9px;
        transition: transform 0.14s ease;
      }
      .yalda-welcome-primary:active { transform: scale(0.97); }
      .yalda-welcome-secondary {
        width: 100%;
        padding: 10px 14px;
        border-radius: 13px;
        border: 1px solid rgba(255, 255, 255, 0.18);
        background: rgba(255, 255, 255, 0.06);
        color: rgba(255, 247, 237, 0.85);
        font-family: inherit;
        font-size: 13px;
        font-weight: 700;
        cursor: pointer;
      }
    `;
    document.head.appendChild(style);
  }

  // =========================================================================
  // 3. PARTICLES LAYER (🍉 ❄️ ✨)
  // =========================================================================
  function buildParticlesLayer() {
    if (document.getElementById('yalda-particles-layer')) return;
    const layer = document.createElement('div');
    layer.id = 'yalda-particles-layer';
    layer.setAttribute('aria-hidden', 'true');

    const symbols = ['🍉', '❄️', '✨', '🌙', '❤️'];
    let html = '';
    for (let i = 0; i < YALDA_CONFIG.particleCount; i++) {
      const sym = symbols[i % symbols.length];
      const left = Math.round((i / YALDA_CONFIG.particleCount) * 94 + Math.random() * 5);
      const dur = (9 + Math.random() * 8).toFixed(1);
      const delay = (-Math.random() * 12).toFixed(1);
      const size = Math.round(13 + Math.random() * 7);
      const drift = Math.round(Math.random() * 50 - 25);
      html += `<span class="yalda-flake" style="left:${left}%; font-size:${size}px; animation-duration:${dur}s; animation-delay:${delay}s; --drift:${drift}px;">${sym}</span>`;
    }
    layer.innerHTML = html;
    document.body.appendChild(layer);
  }

  // =========================================================================
  // 4. THEME TOGGLE LOGIC
  // =========================================================================
  function isYaldaThemeOn() {
    return localStorage.getItem(YALDA_CONFIG.storageKeyTheme) === 'true';
  }

  function applyYaldaTheme(enable) {
    document.body.classList.toggle('yalda-theme-active', !!enable);
    localStorage.setItem(YALDA_CONFIG.storageKeyTheme, enable ? 'true' : 'false');
    updateToggleButtonUI();
  }

  function updateToggleButtonUI() {
    const btn = document.getElementById('btn-yalda-theme-toggle');
    if (!btn) return;
    const on = isYaldaThemeOn();
    btn.classList.toggle('is-on', on);
    const pill = btn.querySelector('.yalda-toggle-pill');
    const sub = btn.querySelector('.yalda-toggle-sub');
    if (pill) pill.textContent = on ? 'فعال ✅' : 'فعال کن';
    if (sub) sub.textContent = on ? 'تم ویژه شب یلدا روشنه • برای خاموش کردن بزن' : 'انار، هندوانه و رنگ‌بندی ویژه شب یلدا';
  }

  function injectHubToggleButton() {
    if (document.getElementById('btn-yalda-theme-toggle')) return;
    const hub = document.getElementById('screen-lobby');
    if (!hub) return;

    const wrap = document.createElement('div');
    wrap.className = 'yalda-toggle-wrap';
    wrap.innerHTML = `
      <button type="button" id="btn-yalda-theme-toggle" class="yalda-toggle-btn">
        <div class="yalda-toggle-left">
          <span class="yalda-toggle-emoji">🍉</span>
          <div>
            <span class="yalda-toggle-title">تم یلدا مبارک</span>
            <span class="yalda-toggle-sub">انار، هندوانه و رنگ‌بندی ویژه شب یلدا</span>
          </div>
        </div>
        <span class="yalda-toggle-pill">فعال کن</span>
      </button>
    `;

    // Place cleanly right below mini-profile-bar (or above the games list)
    const miniProfile = document.getElementById('mini-profile-bar');
    if (miniProfile && miniProfile.parentElement) {
      miniProfile.insertAdjacentElement('afterend', wrap);
    } else {
      const firstCard = hub.querySelector('.game-hub-card');
      if (firstCard && firstCard.parentElement) {
        firstCard.parentElement.insertBefore(wrap, firstCard);
      } else {
        hub.prepend(wrap);
      }
    }

    document.getElementById('btn-yalda-theme-toggle').addEventListener('click', () => {
      haptic('impact', 'medium');
      applyYaldaTheme(!isYaldaThemeOn());
    });
    updateToggleButtonUI();
  }

  // =========================================================================
  // 5. PROMOTE FEATURED EXCLUSIVE GAME CARD TO TOP WITH YALDA BADGE
  // =========================================================================
  function promoteFeaturedCard() {
    const card = document.querySelector(YALDA_CONFIG.featuredCardSelector);
    if (!card || !card.parentElement) return false;

    const container = card.parentElement;

    // Move featured card to the very top of the games list (above Connect4)
    const firstGameCard = container.querySelector('.game-hub-card');
    if (firstGameCard && firstGameCard !== card) {
      container.insertBefore(card, firstGameCard);
    }

    // Add featured styling
    card.classList.add('yalda-featured-card');

    // Add corner Yalda badge (once)
    if (!card.querySelector('.yalda-corner-badge')) {
      const badge = document.createElement('span');
      badge.className = 'yalda-corner-badge';
      badge.textContent = YALDA_CONFIG.badgeText;
      card.appendChild(badge);
    }

    // Add subtle divider separating exclusive game from the other 3 games (once)
    if (!container.querySelector('.yalda-other-games-divider')) {
      const divider = document.createElement('div');
      divider.className = 'yalda-other-games-divider';
      divider.textContent = 'سایر بازی‌های گیم‌سنتر';
      card.insertAdjacentElement('afterend', divider);
    }

    return true;
  }

  // =========================================================================
  // 6. YALDA WELCOME SPLASH SCREEN (Shown once per user)
  // =========================================================================
  function showYaldaWelcomeIfFirstTime() {
    if (localStorage.getItem(YALDA_CONFIG.storageKeyWelcome) === '1') return;
    if (document.getElementById('yalda-welcome-overlay')) return;

    const overlay = document.createElement('div');
    overlay.id = 'yalda-welcome-overlay';
    overlay.className = 'active';
    overlay.innerHTML = `
      <div class="yalda-welcome-card">
        <div class="yalda-welcome-glow"></div>
        <div class="yalda-welcome-icons">🍉✨🌙</div>
        <h2 class="yalda-welcome-title">${YALDA_CONFIG.welcomeTitle}</h2>
        <div class="yalda-welcome-org">${YALDA_CONFIG.welcomeOrg}</div>
        <p class="yalda-welcome-text">${YALDA_CONFIG.welcomeBody}</p>
        <button type="button" class="yalda-welcome-primary" id="yalda-enter-with-theme">
          🍉 فعال‌سازی تم یلدا و ورود
        </button>
        <button type="button" class="yalda-welcome-secondary" id="yalda-enter-plain">
          ورود با تم فعلی
        </button>
      </div>
    `;
    document.body.appendChild(overlay);

    const dismiss = (enableTheme) => {
      localStorage.setItem(YALDA_CONFIG.storageKeyWelcome, '1');
      if (enableTheme) applyYaldaTheme(true);
      haptic('notify', 'success');
      overlay.classList.remove('active');
      setTimeout(() => overlay.remove(), 220);
    };

    document.getElementById('yalda-enter-with-theme').addEventListener('click', () => dismiss(true));
    document.getElementById('yalda-enter-plain').addEventListener('click', () => dismiss(false));
  }

  // =========================================================================
  // 7. BOOTSTRAP
  // =========================================================================
  function initYaldaEvent() {
    injectYaldaStyles();
    buildParticlesLayer();
    injectHubToggleButton();

    // Restore saved Yalda theme if user previously enabled it
    if (isYaldaThemeOn()) {
      applyYaldaTheme(true);
    }

    // Promote featured game card (retry briefly in case number-chain.js finishes right after)
    if (!promoteFeaturedCard()) {
      let tries = 0;
      const retry = setInterval(() => {
        tries++;
        if (promoteFeaturedCard() || tries >= 15) clearInterval(retry);
      }, 200);
    }

    // Show welcome splash once per user
    showYaldaWelcomeIfFirstTime();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initYaldaEvent);
  } else {
    initYaldaEvent();
  }
})();
