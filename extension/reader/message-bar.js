(function () {
  if (window.__tbAiReaderLoaded) return;
  window.__tbAiReaderLoaded = true;

  const ROOT_ID = "tb-ai-reader-root";
  const SVG_NS = "http://www.w3.org/2000/svg";

  const PROVIDERS = [
    { id: "claude", label: "Claude" },
    { id: "codex", label: "Codex" },
    { id: "antigravity", label: "Antigravity" },
  ];

  const LANG_LABELS = {
    ja: "日本語",
    en: "English",
    "zh-CN": "中文(簡体)",
    "zh-TW": "中文(繁体)",
    ko: "한국어",
    fr: "Français",
    de: "Deutsch",
    es: "Español",
    auto: "原文と同じ言語",
  };

  function resolveLangLabel(code, custom, allowAuto) {
    if (allowAuto && code === "auto") return LANG_LABELS.auto;
    if (code === "custom") {
      const trimmed = String(custom || "").trim();
      return trimmed || LANG_LABELS.ja;
    }
    return LANG_LABELS[code] || LANG_LABELS.ja;
  }

  function langSignature(code, custom) {
    return `${code || "ja"}::${String(custom || "").trim()}`;
  }

  const state = {
    visible: true,
    provider: "claude",
    translateTargetLang: "ja",
    translateCustomLang: "",
    summarizeTargetLang: "ja",
    summarizeCustomLang: "",
    activeAction: null, // "translate" | "summarize" | null
    drawerOpen: false,
    loadingAction: null, // "translate" | "summarize" | null
    activeRequestId: null,
    results: {
      translate: null, // { text, provider, targetLanguage, langSig }
      summarize: null,
    },
    errorText: "",
    toastText: "",
  };

  let hostEl = null;
  let shadow = null;
  let toastTimer = null;

  function showToast(text) {
    state.toastText = text;
    if (toastTimer) clearTimeout(toastTimer);
    render();
    toastTimer = setTimeout(() => {
      state.toastText = "";
      render();
    }, 2400);
  }

  function extractFallbackBodyText() {
    if (!document.body) return "";
    return (document.body.innerText || document.body.textContent || "").trim();
  }

  async function copyToClipboard(text) {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        showToast("クリップボードにコピーしました");
        return;
      }
    } catch {
      // fallback below
    }

    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.documentElement.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
      showToast("クリップボードにコピーしました");
    } catch {
      showToast("コピーに失敗しました");
    }
  }

  // ---------------------------------------------------------------------------
  // Shadow DOM UI (pure DOM API, zero innerHTML)
  // ---------------------------------------------------------------------------
  const STYLES = `
    :host {
      all: initial;
      position: fixed;
      top: 8px;
      left: 50%;
      transform: translateX(-50%);
      width: min(760px, calc(100vw - 24px));
      z-index: 2147483647;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Hiragino Sans", "Meiryo", sans-serif;
      color: #1f2937;
      pointer-events: auto;
    }

    * {
      box-sizing: border-box;
    }

    .wrapper {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .card-shell {
      border-radius: 18px;
      padding: 2px;
      background: #dbe4f0;
      box-shadow: 0 6px 20px rgba(15, 23, 42, 0.13), 0 1px 4px rgba(15, 23, 42, 0.08);
      transition: background 0.25s ease;
    }

    .card-shell.generating {
      background: linear-gradient(90deg, #3b82f6, #8b5cf6, #06b6d4, #3b82f6);
      background-size: 240% 100%;
      animation: aiBorderFlow 1.8s linear infinite;
    }

    @keyframes aiBorderFlow {
      0% { background-position: 0% 50%; }
      100% { background-position: 240% 50%; }
    }

    .card {
      background: #f0f4f9;
      border-radius: 16px;
      padding: 7px 10px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }

    .bar-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
    }

    .left-group,
    .right-group {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }

    .lead-icon {
      width: 26px;
      height: 26px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      color: #1a73e8;
      flex-shrink: 0;
    }

    .tap-btn {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      background: #ffffff;
      border: 1px solid #cbd5e1;
      border-radius: 999px;
      padding: 5px 12px;
      font-size: 12.5px;
      font-weight: 600;
      color: #1e293b;
      cursor: pointer;
      transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease;
    }

    .tap-btn:hover:not(:disabled) {
      background: #e8f0fe;
      border-color: #93c5fd;
      color: #1a56db;
    }

    .tap-btn.active {
      background: #1a73e8;
      border-color: #1a73e8;
      color: #ffffff;
    }

    .tap-btn.active:hover:not(:disabled) {
      background: #1557b0;
      border-color: #1557b0;
      color: #ffffff;
    }

    .tap-btn:disabled {
      opacity: 0.55;
      cursor: default;
    }

    .lang-pill {
      font-size: 10.5px;
      font-weight: 500;
      padding: 1px 6px;
      border-radius: 999px;
      background: rgba(15, 23, 42, 0.07);
      color: #475569;
    }

    .tap-btn.active .lang-pill {
      background: rgba(255, 255, 255, 0.22);
      color: #ffffff;
    }

    .provider-select {
      appearance: none;
      background: #ffffff;
      border: 1px solid #d1d5db;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 500;
      color: #374151;
      padding: 4px 24px 4px 10px;
      cursor: pointer;
      background-image: linear-gradient(45deg, transparent 50%, #6b7280 50%),
        linear-gradient(135deg, #6b7280 50%, transparent 50%);
      background-position: calc(100% - 11px) 50%, calc(100% - 6px) 50%;
      background-size: 5px 5px, 5px 5px;
      background-repeat: no-repeat;
    }

    .provider-select:hover:not(:disabled) {
      border-color: #9ca3af;
    }

    .provider-select:disabled {
      opacity: 0.55;
      cursor: default;
    }

    .icon-btn {
      width: 28px;
      height: 28px;
      border-radius: 50%;
      border: none;
      background: transparent;
      color: #4b5563;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 0;
    }

    .icon-btn:hover:not(:disabled) {
      background: rgba(0, 0, 0, 0.07);
      color: #111827;
    }

    .icon-btn:disabled {
      opacity: 0.35;
      cursor: default;
    }

    .status-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      background: #ffffff;
      border: 1px solid #dbeafe;
      border-radius: 12px;
      padding: 8px 12px;
    }

    .generating-label {
      font-size: 13px;
      color: #1e3a8a;
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .pulse-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: #2563eb;
      animation: aiPulse 1.1s ease-in-out infinite;
    }

    @keyframes aiPulse {
      0%, 100% { opacity: 0.3; transform: scale(0.85); }
      50% { opacity: 1; transform: scale(1.15); }
    }

    .stop-btn {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      background: #dbeafe;
      color: #1e3a8a;
      border: none;
      border-radius: 999px;
      padding: 4px 10px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }

    .stop-btn:hover {
      background: #bfdbfe;
    }

    .result-panel {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      display: flex;
      flex-direction: column;
      overflow: hidden;
    }

    .result-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 7px 12px;
      background: #f8fafc;
      border-bottom: 1px solid #e2e8f0;
      flex-wrap: wrap;
    }

    .result-meta {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 12px;
      font-weight: 600;
      color: #334155;
    }

    .result-badge {
      background: #e8f0fe;
      color: #1a56db;
      padding: 2px 8px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 600;
    }

    .result-provider {
      font-size: 11px;
      font-weight: 500;
      color: #64748b;
    }

    .result-actions {
      display: flex;
      align-items: center;
      gap: 4px;
    }

    .mini-btn {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      background: #ffffff;
      border: 1px solid #cbd5e1;
      border-radius: 999px;
      padding: 3px 9px;
      font-size: 11.5px;
      font-weight: 500;
      color: #334155;
      cursor: pointer;
    }

    .mini-btn:hover {
      background: #f1f5f9;
      border-color: #94a3b8;
    }

    .result-body {
      padding: 12px 14px;
      font-size: 13.5px;
      line-height: 1.65;
      color: #111827;
      white-space: pre-wrap;
      word-break: break-word;
      max-height: 55vh;
      overflow-y: auto;
      user-select: text;
    }

    .error-banner {
      background: #fef2f2;
      border: 1px solid #fecaca;
      color: #991b1b;
      font-size: 12px;
      line-height: 1.45;
      padding: 8px 12px;
      border-radius: 12px;
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 8px;
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.08);
      white-space: pre-wrap;
    }

    .error-close {
      background: none;
      border: none;
      color: #991b1b;
      cursor: pointer;
      font-size: 14px;
      padding: 0 4px;
      line-height: 1;
    }

    .toast {
      align-self: flex-start;
      background: #1f2937;
      color: #ffffff;
      font-size: 12px;
      padding: 5px 12px;
      border-radius: 999px;
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.16);
    }
  `;

  function el(tag, attrs = {}, children = []) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === "className") node.className = v;
      else if (k === "textContent") node.textContent = v;
      else if (k === "disabled") node.disabled = Boolean(v);
      else if (k === "selected") node.selected = Boolean(v);
      else node.setAttribute(k, String(v));
    }
    for (const child of children) {
      if (child) node.appendChild(typeof child === "string" ? document.createTextNode(child) : child);
    }
    return node;
  }

  function svgEl(tag, attrs = {}) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      node.setAttribute(k, String(v));
    }
    return node;
  }

  function createSvgIcon(type) {
    if (type === "sparkle") {
      const svg = svgEl("svg", { width: 17, height: 17, viewBox: "0 0 24 24", fill: "currentColor" });
      svg.appendChild(
        svgEl("path", { d: "M12 2l2.1 6.2L20 10l-5.9 1.8L12 18l-2.1-6.2L4 10l5.9-1.8L12 2z" })
      );
      return svg;
    }
    if (type === "translate") {
      const svg = svgEl("svg", {
        width: 14,
        height: 14,
        viewBox: "0 0 24 24",
        fill: "none",
        stroke: "currentColor",
        "stroke-width": 2,
        "stroke-linecap": "round",
        "stroke-linejoin": "round",
      });
      svg.appendChild(svgEl("path", { d: "m5 8 6 6" }));
      svg.appendChild(svgEl("path", { d: "m4 14 6-6 2-3" }));
      svg.appendChild(svgEl("path", { d: "M2 5h12" }));
      svg.appendChild(svgEl("path", { d: "M7 2h1" }));
      svg.appendChild(svgEl("path", { d: "m22 22-5-10-5 10" }));
      svg.appendChild(svgEl("path", { d: "M14 18h6" }));
      return svg;
    }
    if (type === "summarize") {
      const svg = svgEl("svg", {
        width: 14,
        height: 14,
        viewBox: "0 0 24 24",
        fill: "none",
        stroke: "currentColor",
        "stroke-width": 2,
        "stroke-linecap": "round",
        "stroke-linejoin": "round",
      });
      svg.appendChild(svgEl("path", { d: "M4 6h16" }));
      svg.appendChild(svgEl("path", { d: "M4 12h12" }));
      svg.appendChild(svgEl("path", { d: "M4 18h8" }));
      return svg;
    }
    if (type === "copy") {
      const svg = svgEl("svg", {
        width: 13,
        height: 13,
        viewBox: "0 0 24 24",
        fill: "none",
        stroke: "currentColor",
        "stroke-width": 2,
        "stroke-linecap": "round",
        "stroke-linejoin": "round",
      });
      svg.appendChild(svgEl("rect", { x: 9, y: 9, width: 13, height: 13, rx: 2 }));
      svg.appendChild(svgEl("path", { d: "M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" }));
      return svg;
    }
    if (type === "refresh") {
      const svg = svgEl("svg", {
        width: 13,
        height: 13,
        viewBox: "0 0 24 24",
        fill: "none",
        stroke: "currentColor",
        "stroke-width": 2,
        "stroke-linecap": "round",
        "stroke-linejoin": "round",
      });
      svg.appendChild(svgEl("path", { d: "M21 12a9 9 0 1 1-2.64-6.36" }));
      svg.appendChild(svgEl("path", { d: "M21 3v6h-6" }));
      return svg;
    }
    if (type === "stop") {
      const svg = svgEl("svg", { width: 12, height: 12, viewBox: "0 0 24 24", fill: "currentColor" });
      svg.appendChild(svgEl("rect", { x: 5, y: 5, width: 14, height: 14, rx: 2.5 }));
      return svg;
    }
    if (type === "settings") {
      const svg = svgEl("svg", {
        width: 15,
        height: 15,
        viewBox: "0 0 24 24",
        fill: "none",
        stroke: "currentColor",
        "stroke-width": 2,
        "stroke-linecap": "round",
        "stroke-linejoin": "round",
      });
      svg.appendChild(svgEl("circle", { cx: 12, cy: 12, r: 3 }));
      svg.appendChild(
        svgEl("path", {
          d: "M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z",
        })
      );
      return svg;
    }
    if (type === "chevron-up") {
      const svg = svgEl("svg", {
        width: 14,
        height: 14,
        viewBox: "0 0 24 24",
        fill: "none",
        stroke: "currentColor",
        "stroke-width": 2,
        "stroke-linecap": "round",
        "stroke-linejoin": "round",
      });
      svg.appendChild(svgEl("path", { d: "m18 15-6-6-6 6" }));
      return svg;
    }
    const svg = svgEl("svg", {
      width: 15,
      height: 15,
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": 2,
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
    });
    svg.appendChild(svgEl("path", { d: "M18 6 6 18" }));
    svg.appendChild(svgEl("path", { d: "m6 6 12 12" }));
    return svg;
  }

  function ensureHost() {
    if (hostEl && document.documentElement.contains(hostEl)) return;

    hostEl = document.createElement("div");
    hostEl.id = ROOT_ID;
    hostEl.setAttribute("data-tb-ai-reader-ui", "true");
    shadow = hostEl.attachShadow({ mode: "open" });
    document.documentElement.appendChild(hostEl);
  }

  function removeHost() {
    if (hostEl && hostEl.parentNode) {
      hostEl.parentNode.removeChild(hostEl);
    }
    hostEl = null;
    shadow = null;
    document.documentElement.classList.remove("tb-ai-reader-open");
  }

  function getCurrentLangSig(action) {
    if (action === "summarize") {
      return langSignature(state.summarizeTargetLang, state.summarizeCustomLang);
    }
    return langSignature(state.translateTargetLang, state.translateCustomLang);
  }

  async function runAction(action, { force = false } = {}) {
    if (state.loadingAction) return;

    const currentSig = getCurrentLangSig(action);
    const cached = state.results[action];

    // If cached for the same output language and not forcing regeneration, toggle/show immediately
    if (!force && cached && cached.langSig === currentSig) {
      if (state.activeAction === action && state.drawerOpen) {
        state.drawerOpen = false;
      } else {
        state.activeAction = action;
        state.drawerOpen = true;
      }
      state.errorText = "";
      render();
      return;
    }

    state.errorText = "";
    state.activeAction = action;
    state.loadingAction = action;
    state.drawerOpen = true;

    const requestId = `reader-${action}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    state.activeRequestId = requestId;
    render();

    try {
      const response = await browser.runtime.sendMessage({
        type: "ANALYZE_MESSAGE",
        action,
        requestId,
        provider: state.provider,
        fallbackBody: extractFallbackBodyText(),
      });

      if (state.activeRequestId !== requestId) return;
      state.activeRequestId = null;
      state.loadingAction = null;

      if (response && response.ok && response.text) {
        state.results[action] = {
          text: response.text,
          provider: response.provider || state.provider,
          targetLanguage: response.targetLanguage || "",
          langSig: currentSig,
        };
        state.activeAction = action;
        state.drawerOpen = true;
      } else {
        state.errorText = response?.error || "処理に失敗しました。";
      }
    } catch (err) {
      if (state.activeRequestId !== requestId) return;
      state.activeRequestId = null;
      state.loadingAction = null;
      const msg = err?.message || String(err);
      if (msg === "CANCELLED") {
        showToast("処理をキャンセルしました");
      } else {
        state.errorText = msg;
      }
    }

    render();
  }

  function cancelAction() {
    if (!state.activeRequestId) return;
    const reqId = state.activeRequestId;
    state.activeRequestId = null;
    state.loadingAction = null;
    browser.runtime.sendMessage({ type: "CANCEL_GENERATE", requestId: reqId }).catch(() => {});
    showToast("処理を停止しました");
    render();
  }

  function render() {
    if (!state.visible) {
      removeHost();
      return;
    }

    ensureHost();
    document.documentElement.classList.add("tb-ai-reader-open");

    const isLoading = Boolean(state.loadingAction);
    const translateLangLabel = resolveLangLabel(
      state.translateTargetLang,
      state.translateCustomLang,
      false
    );
    const summarizeLangLabel = resolveLangLabel(
      state.summarizeTargetLang,
      state.summarizeCustomLang,
      true
    );

    const styleEl = el("style", { textContent: STYLES });
    const wrapper = el("div", { className: "wrapper" });

    // One-tap buttons
    const translateActive = state.drawerOpen && state.activeAction === "translate";
    const summarizeActive = state.drawerOpen && state.activeAction === "summarize";

    const translateBtn = el(
      "button",
      {
        type: "button",
        className: `tap-btn ${translateActive ? "active" : ""}`,
        title: `このメールを「${translateLangLabel}」に翻訳`,
        disabled: isLoading,
      },
      [
        createSvgIcon("translate"),
        el("span", { textContent: "翻訳" }),
        el("span", { className: "lang-pill", textContent: translateLangLabel }),
      ]
    );
    translateBtn.addEventListener("click", () => runAction("translate"));

    const summarizeBtn = el(
      "button",
      {
        type: "button",
        className: `tap-btn ${summarizeActive ? "active" : ""}`,
        title: `このメールを「${summarizeLangLabel}」で要約`,
        disabled: isLoading,
      },
      [
        createSvgIcon("summarize"),
        el("span", { textContent: "要約" }),
        el("span", { className: "lang-pill", textContent: summarizeLangLabel }),
      ]
    );
    summarizeBtn.addEventListener("click", () => runAction("summarize"));

    const leftGroup = el("div", { className: "left-group" }, [
      el("div", { className: "lead-icon", title: "Local AI Mail Writer" }, [createSvgIcon("sparkle")]),
      translateBtn,
      summarizeBtn,
    ]);

    // Right controls
    const providerSelect = el(
      "select",
      { className: "provider-select", title: "使用するローカルAI CLI", disabled: isLoading },
      PROVIDERS.map((p) =>
        el("option", { value: p.id, selected: p.id === state.provider, textContent: p.label })
      )
    );
    providerSelect.addEventListener("change", (e) => {
      state.provider = e.target.value;
      browser.runtime.sendMessage({ type: "SET_PROVIDER", provider: state.provider }).catch(() => {});
    });

    const settingsBtn = el(
      "button",
      {
        type: "button",
        className: "icon-btn",
        title: "出力言語などの設定を開く",
      },
      [createSvgIcon("settings")]
    );
    settingsBtn.addEventListener("click", () => {
      browser.runtime.sendMessage({ type: "OPEN_OPTIONS" }).catch(() => {});
    });

    const hideBtn = el(
      "button",
      {
        type: "button",
        className: "icon-btn",
        title: "バーを閉じる（メッセージツールバーのアイコンで再表示）",
      },
      [createSvgIcon("close")]
    );
    hideBtn.addEventListener("click", () => {
      state.visible = false;
      render();
    });

    const rightGroup = el("div", { className: "right-group" }, [
      providerSelect,
      settingsBtn,
      hideBtn,
    ]);

    const cardChildren = [el("div", { className: "bar-row" }, [leftGroup, rightGroup])];

    // Loading indicator row
    if (isLoading) {
      const actionLabel = state.loadingAction === "summarize" ? "要約" : "翻訳";
      const stopBtn = el(
        "button",
        { type: "button", className: "stop-btn", title: "処理を停止" },
        [createSvgIcon("stop"), el("span", { textContent: "停止" })]
      );
      stopBtn.addEventListener("click", cancelAction);

      cardChildren.push(
        el("div", { className: "status-row" }, [
          el("div", { className: "generating-label" }, [
            el("span", { className: "pulse-dot" }),
            el("span", { textContent: `${actionLabel}しています... (${state.provider})` }),
          ]),
          stopBtn,
        ])
      );
    }

    // Result panel
    const activeResult =
      !isLoading && state.drawerOpen && state.activeAction ? state.results[state.activeAction] : null;
    if (activeResult) {
      const actionTitle = state.activeAction === "summarize" ? "要約" : "翻訳";
      const badgeLabel = activeResult.targetLanguage
        ? `${actionTitle} · ${activeResult.targetLanguage}`
        : actionTitle;

      const copyBtn = el(
        "button",
        { type: "button", className: "mini-btn", title: "結果をコピー" },
        [createSvgIcon("copy"), el("span", { textContent: "コピー" })]
      );
      copyBtn.addEventListener("click", () => copyToClipboard(activeResult.text));

      const regenBtn = el(
        "button",
        { type: "button", className: "mini-btn", title: "もう一度生成する" },
        [createSvgIcon("refresh"), el("span", { textContent: "再生成" })]
      );
      regenBtn.addEventListener("click", () => runAction(state.activeAction, { force: true }));

      const collapseBtn = el(
        "button",
        { type: "button", className: "icon-btn", title: "結果を折りたたむ" },
        [createSvgIcon("chevron-up")]
      );
      collapseBtn.addEventListener("click", () => {
        state.drawerOpen = false;
        render();
      });

      const resultPanel = el("div", { className: "result-panel" }, [
        el("div", { className: "result-header" }, [
          el("div", { className: "result-meta" }, [
            el("span", { className: "result-badge", textContent: badgeLabel }),
            el("span", { className: "result-provider", textContent: activeResult.provider }),
          ]),
          el("div", { className: "result-actions" }, [copyBtn, regenBtn, collapseBtn]),
        ]),
        el("div", { className: "result-body", textContent: activeResult.text }),
      ]);

      cardChildren.push(resultPanel);
    }

    const card = el("div", { className: "card" }, cardChildren);
    const cardShell = el("div", { className: `card-shell ${isLoading ? "generating" : ""}` }, [
      card,
    ]);
    wrapper.appendChild(cardShell);

    if (state.errorText) {
      const closeErrBtn = el("button", {
        type: "button",
        className: "error-close",
        title: "閉じる",
        textContent: "×",
      });
      closeErrBtn.addEventListener("click", () => {
        state.errorText = "";
        render();
      });
      wrapper.appendChild(
        el("div", { className: "error-banner" }, [
          el("span", { textContent: state.errorText }),
          closeErrBtn,
        ])
      );
    }

    if (state.toastText) {
      wrapper.appendChild(el("div", { className: "toast", textContent: state.toastText }));
    }

    shadow.replaceChildren(styleEl, wrapper);
  }

  function applySettings(settings) {
    if (!settings) return;
    if (settings.provider) state.provider = settings.provider;
    if (typeof settings.translateTargetLang === "string") {
      state.translateTargetLang = settings.translateTargetLang;
    }
    if (typeof settings.translateCustomLang === "string") {
      state.translateCustomLang = settings.translateCustomLang;
    }
    if (typeof settings.summarizeTargetLang === "string") {
      state.summarizeTargetLang = settings.summarizeTargetLang;
    }
    if (typeof settings.summarizeCustomLang === "string") {
      state.summarizeCustomLang = settings.summarizeCustomLang;
    }
  }

  // Listen to toggle commands from messageDisplayAction
  browser.runtime.onMessage.addListener((msg) => {
    if (!msg || typeof msg !== "object") return;
    if (msg.type === "TOGGLE_READER_BAR") {
      state.visible = !state.visible;
      render();
    }
  });

  // Sync settings live (e.g. output language changed in options tab)
  if (browser.storage?.onChanged) {
    browser.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== "local" || !changes.settings?.newValue) return;
      applySettings(changes.settings.newValue);
      render();
    });
  }

  // Initialize from extension settings
  (async function init() {
    try {
      const initData = await browser.runtime.sendMessage({ type: "GET_READER_INIT_STATE" });
      if (initData?.settings) {
        applySettings(initData.settings);
        state.visible = initData.settings.autoShowReaderBar !== false;
      }
    } catch {
      // fallback to defaults
    }
    render();
  })();
})();
