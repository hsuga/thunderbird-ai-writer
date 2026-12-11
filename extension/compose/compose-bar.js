(function () {
  if (window.__tbAiWriterLoaded) return;
  window.__tbAiWriterLoaded = true;

  const ROOT_ID = "tb-ai-writer-root";
  const SVG_NS = "http://www.w3.org/2000/svg";
  const PROVIDERS = [
    { id: "claude", label: "Claude" },
    { id: "codex", label: "Codex" },
    { id: "antigravity", label: "Antigravity" },
  ];

  const REFINE_ITEMS = [
    { id: "formal", label: "より丁寧に", desc: "ビジネス敬語に整える" },
    { id: "casual", label: "カジュアルに", desc: "柔らかな表現にする" },
    { id: "shorter", label: "簡潔に", desc: "短く要点をまとめる" },
    { id: "elaborate", label: "詳しく", desc: "丁寧な説明を補う" },
  ];

  const IS_MAC = /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent || "");

  function parseShortcut(shortcutStr) {
    if (!shortcutStr || typeof shortcutStr !== "string" || !shortcutStr.trim()) return null;
    const spec = { ctrl: false, alt: false, shift: false, meta: false, key: "" };
    for (const raw of shortcutStr.split("+").map((p) => p.trim()).filter(Boolean)) {
      const lower = raw.toLowerCase();
      if (lower === "ctrl" || lower === "control") spec.ctrl = true;
      else if (lower === "alt" || lower === "option" || lower === "opt") spec.alt = true;
      else if (lower === "shift") spec.shift = true;
      else if (lower === "meta" || lower === "cmd" || lower === "command" || lower === "super") spec.meta = true;
      else spec.key = raw.length === 1 ? raw.toUpperCase() : raw;
    }
    return spec.key ? spec : null;
  }

  function displayShortcut(shortcutStr) {
    const spec = parseShortcut(shortcutStr);
    if (!spec) return "";
    const parts = [];
    if (spec.ctrl) parts.push("Ctrl");
    if (spec.alt) parts.push(IS_MAC ? "Option" : "Alt");
    if (spec.shift) parts.push("Shift");
    if (spec.meta) parts.push(IS_MAC ? "Cmd" : "Meta");
    parts.push(spec.key);
    return parts.join(" + ");
  }

  function matchesShortcut(e, shortcutStr) {
    const spec = parseShortcut(shortcutStr);
    if (!spec || !e) return false;
    const eventKey = e.key === " " ? "Space" : e.key.length === 1 ? e.key.toUpperCase() : e.key;
    return (
      Boolean(e.ctrlKey) === spec.ctrl &&
      Boolean(e.altKey) === spec.alt &&
      Boolean(e.shiftKey) === spec.shift &&
      Boolean(e.metaKey) === spec.meta &&
      eventKey.toLowerCase() === spec.key.toLowerCase()
    );
  }

  const state = {
    visible: true,
    phase: "input", // "input" | "generating" | "review"
    provider: "claude",
    generateShortcut: "Alt+Enter",
    includeThread: true,
    contextMeta: { composeType: "new", threadCount: 0, hasRelated: false },
    activeRequestId: null,
    lastInstruction: "",
    lastGeneratedText: "",
    historyStack: [],
    errorText: "",
    toastText: "",
    refineMenuOpen: false,
  };

  let hostEl = null;
  let shadow = null;
  let toastTimer = null;

  // ---------------------------------------------------------------------------
  // Editor body manipulation (preserves reply quotes & signatures without innerHTML)
  // ---------------------------------------------------------------------------
  function plainTextToEmailFragment(text) {
    const frag = document.createDocumentFragment();
    const lines = String(text || "").replace(/\r\n/g, "\n").split("\n");
    for (let i = 0; i < lines.length; i++) {
      const div = document.createElement("div");
      if (lines[i].length === 0) {
        div.appendChild(document.createElement("br"));
      } else {
        div.textContent = lines[i];
      }
      frag.appendChild(div);
    }
    return frag;
  }

  function findPreservedBoundaryNode(body) {
    if (!body) return null;
    const children = Array.from(body.childNodes);
    for (const node of children) {
      if (node.nodeType === Node.ELEMENT_NODE) {
        const el = /** @type {HTMLElement} */ (node);
        if (
          el.classList?.contains("moz-cite-prefix") ||
          el.classList?.contains("moz-signature") ||
          el.classList?.contains("moz-forward-container") ||
          (el.tagName === "BLOCKQUOTE" && el.getAttribute("type") === "cite")
        ) {
          return el;
        }
      }
    }
    return null;
  }

  function getCurrentEditableDraftText() {
    const body = document.body;
    if (!body) return "";
    const boundary = findPreservedBoundaryNode(body);
    if (!boundary) {
      return (body.innerText || body.textContent || "").trim();
    }
    const parts = [];
    for (const node of Array.from(body.childNodes)) {
      if (node === boundary) break;
      parts.push(node.innerText ?? node.textContent ?? "");
    }
    return parts.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  }

  function applyGeneratedBody(generatedText) {
    const body = document.body;
    if (!body) return;

    // Save deep-cloned child nodes for Undo without using innerHTML
    const snapshot = Array.from(body.childNodes).map((node) => node.cloneNode(true));
    state.historyStack.push(snapshot);
    if (state.historyStack.length > 20) {
      state.historyStack.shift();
    }

    const boundary = findPreservedBoundaryNode(body);
    const fragment = plainTextToEmailFragment(generatedText);

    if (boundary) {
      while (body.firstChild && body.firstChild !== boundary) {
        body.removeChild(body.firstChild);
      }
      const spacer = document.createElement("div");
      spacer.appendChild(document.createElement("br"));
      fragment.appendChild(spacer);
      body.insertBefore(fragment, boundary);
    } else {
      body.replaceChildren(fragment);
    }

    body.dispatchEvent(new Event("input", { bubbles: true }));
  }

  function undoBody() {
    if (state.historyStack.length === 0 || !document.body) return;
    const prevNodes = state.historyStack.pop();
    document.body.replaceChildren(...prevNodes);
    document.body.dispatchEvent(new Event("input", { bubbles: true }));
    if (state.historyStack.length === 0) {
      state.phase = "input";
    }
    showToast("元に戻しました");
    render();
  }

  function showToast(text) {
    state.toastText = text;
    if (toastTimer) clearTimeout(toastTimer);
    render();
    toastTimer = setTimeout(() => {
      state.toastText = "";
      render();
    }, 2600);
  }

  // ---------------------------------------------------------------------------
  // Shadow DOM UI (pure DOM API, zero innerHTML)
  // ---------------------------------------------------------------------------
  const STYLES = `
    :host {
      all: initial;
      position: fixed;
      left: 50%;
      bottom: 14px;
      transform: translateX(-50%);
      width: min(720px, calc(100vw - 28px));
      z-index: 2147483647;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Hiragino Sans", "Meiryo", sans-serif;
      color: #1f2937;
      pointer-events: auto;
    }

    * {
      box-sizing: border-box;
    }

    .wrapper {
      position: relative;
      display: flex;
      flex-direction: column;
      gap: 6px;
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

    .card-shell {
      position: relative;
      border-radius: 22px;
      padding: 2px;
      background: #dbe4f0;
      box-shadow: 0 6px 24px rgba(15, 23, 42, 0.14), 0 1px 4px rgba(15, 23, 42, 0.08);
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
      border-radius: 20px;
      padding: 10px 12px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }

    .input-row {
      display: flex;
      align-items: flex-end;
      gap: 8px;
    }

    .lead-icon {
      width: 28px;
      height: 28px;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      color: #1a73e8;
      margin-bottom: 2px;
    }

    .prompt-input {
      flex: 1;
      border: none;
      outline: none;
      background: transparent;
      resize: none;
      font-family: inherit;
      font-size: 14px;
      line-height: 1.5;
      color: #111827;
      min-height: 24px;
      max-height: 140px;
      padding: 4px 2px;
      overflow-y: auto;
    }

    .prompt-input::placeholder {
      color: #6b7280;
    }

    .generating-label {
      flex: 1;
      font-size: 14px;
      color: #374151;
      padding: 5px 2px;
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

    .action-btn {
      width: 34px;
      height: 34px;
      border-radius: 50%;
      border: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      flex-shrink: 0;
      transition: background 0.15s ease, transform 0.1s ease;
    }

    .send-btn {
      background: #c2e7ff;
      color: #001d35;
    }

    .send-btn:hover:not(:disabled) {
      background: #a8d8ff;
    }

    .send-btn.ready {
      background: #1a73e8;
      color: #ffffff;
    }

    .send-btn.ready:hover:not(:disabled) {
      background: #1557b0;
    }

    .send-btn:disabled {
      opacity: 0.5;
      cursor: default;
    }

    .stop-btn {
      background: #dbeafe;
      color: #1e3a8a;
    }

    .stop-btn:hover {
      background: #bfdbfe;
    }

    .toolbar-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
      padding-top: 2px;
    }

    .left-controls,
    .right-controls {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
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

    .provider-select:hover {
      border-color: #9ca3af;
    }

    .chip-btn {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      background: #ffffff;
      border: 1px solid #d1d5db;
      border-radius: 999px;
      padding: 4px 10px;
      font-size: 12px;
      color: #374151;
      cursor: pointer;
      transition: background 0.15s ease, border-color 0.15s ease;
    }

    .chip-btn:hover:not(:disabled) {
      background: #f9fafb;
      border-color: #9ca3af;
    }

    .chip-btn.active {
      background: #e8f0fe;
      border-color: #93c5fd;
      color: #1a56db;
    }

    .chip-btn:disabled {
      opacity: 0.45;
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
      font-size: 14px;
    }

    .icon-btn:hover:not(:disabled) {
      background: rgba(0, 0, 0, 0.07);
      color: #111827;
    }

    .icon-btn:disabled {
      opacity: 0.35;
      cursor: default;
    }

    .hint-text {
      font-size: 11px;
      color: #6b7280;
    }

    .refine-wrap {
      position: relative;
    }

    .refine-menu {
      position: absolute;
      bottom: calc(100% + 8px);
      right: 0;
      width: 210px;
      background: #ffffff;
      border: 1px solid #e5e7eb;
      border-radius: 14px;
      box-shadow: 0 10px 28px rgba(15, 23, 42, 0.18);
      padding: 6px;
      display: flex;
      flex-direction: column;
      gap: 2px;
      z-index: 10;
    }

    .refine-item {
      border: none;
      background: transparent;
      text-align: left;
      padding: 7px 10px;
      border-radius: 8px;
      cursor: pointer;
      display: flex;
      flex-direction: column;
      gap: 1px;
    }

    .refine-item:hover {
      background: #f3f4f6;
    }

    .refine-item-title {
      font-size: 13px;
      font-weight: 500;
      color: #111827;
    }

    .refine-item-desc {
      font-size: 11px;
      color: #6b7280;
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
    if (type === "pen") {
      const svg = svgEl("svg", {
        width: 18,
        height: 18,
        viewBox: "0 0 24 24",
        fill: "none",
        stroke: "currentColor",
        "stroke-width": 2,
        "stroke-linecap": "round",
        "stroke-linejoin": "round",
      });
      svg.appendChild(svgEl("path", { d: "M12 20h9" }));
      svg.appendChild(svgEl("path", { d: "M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z" }));
      svg.appendChild(
        svgEl("path", { d: "M4 4l1 2 2 1-2 1-1 2-1-2-2-1 2-1Z", fill: "currentColor", stroke: "none" })
      );
      return svg;
    }
    if (type === "arrow-up") {
      const svg = svgEl("svg", {
        width: 17,
        height: 17,
        viewBox: "0 0 24 24",
        fill: "none",
        stroke: "currentColor",
        "stroke-width": 2.4,
        "stroke-linecap": "round",
        "stroke-linejoin": "round",
      });
      svg.appendChild(svgEl("path", { d: "M12 19V5" }));
      svg.appendChild(svgEl("path", { d: "m5 12 7-7 7 7" }));
      return svg;
    }
    if (type === "stop") {
      const svg = svgEl("svg", { width: 14, height: 14, viewBox: "0 0 24 24", fill: "currentColor" });
      svg.appendChild(svgEl("rect", { x: 5, y: 5, width: 14, height: 14, rx: 2.5 }));
      return svg;
    }
    if (type === "sparkle") {
      const svg = svgEl("svg", { width: 14, height: 14, viewBox: "0 0 24 24", fill: "currentColor" });
      svg.appendChild(svgEl("path", { d: "M12 2l2.1 6.2L20 10l-5.9 1.8L12 18l-2.1-6.2L4 10l5.9-1.8L12 2z" }));
      return svg;
    }
    if (type === "undo") {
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
      svg.appendChild(svgEl("path", { d: "M3 7v6h6" }));
      svg.appendChild(svgEl("path", { d: "M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13" }));
      return svg;
    }
    if (type === "refresh") {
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
      svg.appendChild(svgEl("path", { d: "M21 12a9 9 0 1 1-2.64-6.36" }));
      svg.appendChild(svgEl("path", { d: "M21 3v6h-6" }));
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
    hostEl.setAttribute("data-tb-ai-writer-ui", "true");
    hostEl.setAttribute("contenteditable", "false");
    shadow = hostEl.attachShadow({ mode: "open" });

    // Mount outside <body> so Thunderbird's body serializer doesn't capture it
    document.documentElement.appendChild(hostEl);
  }

  function removeHost() {
    if (hostEl && hostEl.parentNode) {
      hostEl.parentNode.removeChild(hostEl);
    }
    hostEl = null;
    shadow = null;
    document.documentElement.classList.remove("tb-ai-writer-open");
  }

  function autoResizeTextarea(textarea) {
    if (!textarea) return;
    textarea.style.height = "auto";
    textarea.style.height = Math.min(textarea.scrollHeight, 140) + "px";
  }

  async function triggerGenerate({ mode, instruction, refinePreset = "" }) {
    if (state.phase === "generating") return;
    const trimmed = (instruction || "").trim();
    if (mode === "generate" && !trimmed) return;
    if (mode === "refine" && !trimmed && !refinePreset) return;

    state.errorText = "";
    state.refineMenuOpen = false;
    state.phase = "generating";
    if (mode === "generate") {
      state.lastInstruction = trimmed;
    }

    const requestId = `req-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    state.activeRequestId = requestId;
    render();

    try {
      const currentDraft = mode === "refine" ? getCurrentEditableDraftText() || state.lastGeneratedText : "";
      const response = await browser.runtime.sendMessage({
        type: "GENERATE_EMAIL",
        requestId,
        mode,
        provider: state.provider,
        instruction: trimmed,
        refinePreset,
        currentDraft,
        includeThread: state.includeThread,
      });

      if (state.activeRequestId !== requestId) return;

      state.activeRequestId = null;
      if (response && response.ok && response.text) {
        state.lastGeneratedText = response.text;
        applyGeneratedBody(response.text);
        state.phase = "review";
        if (response.subject) {
          showToast(`本文と件名を生成しました (${response.provider})`);
        } else {
          showToast(`生成完了 (${response.provider})`);
        }
      } else {
        state.phase = state.lastGeneratedText ? "review" : "input";
        state.errorText = response?.error || "メールの生成に失敗しました。";
      }
    } catch (err) {
      if (state.activeRequestId !== requestId) return;
      state.activeRequestId = null;
      const msg = err?.message || String(err);
      if (msg === "CANCELLED") {
        state.phase = state.lastGeneratedText ? "review" : "input";
        showToast("生成をキャンセルしました");
      } else {
        state.phase = state.lastGeneratedText ? "review" : "input";
        state.errorText = msg;
      }
    }
    render();
  }

  function cancelGeneration() {
    if (!state.activeRequestId) return;
    const reqId = state.activeRequestId;
    state.activeRequestId = null;
    state.phase = state.lastGeneratedText ? "review" : "input";
    browser.runtime.sendMessage({ type: "CANCEL_GENERATE", requestId: reqId }).catch(() => {});
    showToast("生成を停止しました");
    render();
  }

  function render() {
    if (!state.visible) {
      removeHost();
      return;
    }

    ensureHost();
    document.documentElement.classList.add("tb-ai-writer-open");

    const prevTextarea = shadow.querySelector(".prompt-input");
    const preservedValue = prevTextarea ? prevTextarea.value : "";
    const hadFocus = shadow.activeElement === prevTextarea;

    const isReply = state.contextMeta.hasRelated || state.contextMeta.composeType === "reply";
    const threadLabel =
      state.contextMeta.threadCount > 0
        ? `過去${state.contextMeta.threadCount}通を参照`
        : "返信元を参照";

    const isGenerating = state.phase === "generating";
    const isReview = state.phase === "review";
    const placeholder = isReview
      ? "変更内容を記述します（例：日程を来週水曜に変更して）"
      : "メールの内容を説明してください";

    const shortcutLabel = displayShortcut(state.generateShortcut);
    const sendTooltip = shortcutLabel ? `生成 (${shortcutLabel})` : "生成";
    const hintLabel = isGenerating
      ? "停止ボタンでキャンセル"
      : shortcutLabel
        ? `${shortcutLabel} で実行`
        : "↑ボタンで実行";

    const styleEl = el("style", { textContent: STYLES });
    const wrapper = el("div", { className: "wrapper" });

    if (state.toastText) {
      wrapper.appendChild(el("div", { className: "toast", textContent: state.toastText }));
    }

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

    // Input row
    const inputRow = el("div", { className: "input-row" }, [
      el("div", { className: "lead-icon" }, [createSvgIcon("pen")]),
    ]);

    let textarea = null;
    if (isGenerating) {
      inputRow.appendChild(
        el("div", { className: "generating-label" }, [
          el("span", { className: "pulse-dot" }),
          el("span", { textContent: `生成しています... (${state.provider})` }),
        ])
      );
      const stopBtn = el(
        "button",
        { type: "button", className: "action-btn stop-btn", title: "生成を停止" },
        [createSvgIcon("stop")]
      );
      stopBtn.addEventListener("click", cancelGeneration);
      inputRow.appendChild(stopBtn);
    } else {
      textarea = el("textarea", {
        className: "prompt-input",
        rows: 1,
        placeholder,
      });
      textarea.value = preservedValue;

      const sendBtn = el(
        "button",
        {
          type: "button",
          className: `action-btn send-btn ${preservedValue.trim() ? "ready" : ""}`,
          title: sendTooltip,
          disabled: !preservedValue.trim(),
        },
        [createSvgIcon("arrow-up")]
      );

      textarea.addEventListener("input", () => {
        autoResizeTextarea(textarea);
        const hasText = Boolean(textarea.value.trim());
        sendBtn.disabled = !hasText;
        sendBtn.classList.toggle("ready", hasText);
      });

      textarea.addEventListener("keydown", (e) => {
        if (e.isComposing || e.keyCode === 229) return;
        if (matchesShortcut(e, state.generateShortcut)) {
          e.preventDefault();
          e.stopPropagation();
          const val = textarea.value.trim();
          if (val) {
            textarea.value = "";
            triggerGenerate({
              mode: state.phase === "review" ? "refine" : "generate",
              instruction: val,
            });
          }
        }
      });

      sendBtn.addEventListener("click", () => {
        const val = textarea.value.trim();
        if (!val) return;
        textarea.value = "";
        triggerGenerate({
          mode: state.phase === "review" ? "refine" : "generate",
          instruction: val,
        });
      });

      inputRow.appendChild(textarea);
      inputRow.appendChild(sendBtn);
    }

    // Left controls
    const providerSelect = el(
      "select",
      { className: "provider-select", title: "使用するローカルAI CLI", disabled: isGenerating },
      PROVIDERS.map((p) =>
        el("option", { value: p.id, selected: p.id === state.provider, textContent: p.label })
      )
    );
    providerSelect.addEventListener("change", (e) => {
      state.provider = e.target.value;
      browser.runtime.sendMessage({ type: "SET_PROVIDER", provider: state.provider }).catch(() => {});
    });

    const leftControls = el("div", { className: "left-controls" }, [providerSelect]);
    if (isReply) {
      const threadToggle = el("button", {
        type: "button",
        className: `chip-btn thread-toggle ${state.includeThread ? "active" : ""}`,
        title: "返信時の過去スレッド参照を切り替え",
        disabled: isGenerating,
        textContent: threadLabel,
      });
      threadToggle.addEventListener("click", () => {
        state.includeThread = !state.includeThread;
        render();
      });
      leftControls.appendChild(threadToggle);
    }
    leftControls.appendChild(el("span", { className: "hint-text", textContent: hintLabel }));

    // Right controls
    const rightControls = el("div", { className: "right-controls" });
    if (isReview) {
      const refineWrap = el("div", { className: "refine-wrap" });
      if (state.refineMenuOpen) {
        const menu = el("div", { className: "refine-menu" });
        for (const item of REFINE_ITEMS) {
          const itemBtn = el("button", { type: "button", className: "refine-item" }, [
            el("span", { className: "refine-item-title", textContent: item.label }),
            el("span", { className: "refine-item-desc", textContent: item.desc }),
          ]);
          itemBtn.addEventListener("click", () => {
            triggerGenerate({ mode: "refine", instruction: "", refinePreset: item.id });
          });
          menu.appendChild(itemBtn);
        }
        refineWrap.appendChild(menu);
      }

      const refineBtn = el(
        "button",
        { type: "button", className: "chip-btn refine-btn", title: "文章を推敲" },
        [createSvgIcon("sparkle"), el("span", { textContent: "推敲" })]
      );
      refineBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        state.refineMenuOpen = !state.refineMenuOpen;
        render();
      });
      refineWrap.appendChild(refineBtn);
      rightControls.appendChild(refineWrap);

      const undoBtn = el(
        "button",
        {
          type: "button",
          className: "icon-btn undo-btn",
          title: "元に戻す",
          disabled: state.historyStack.length === 0,
        },
        [createSvgIcon("undo")]
      );
      undoBtn.addEventListener("click", undoBody);
      rightControls.appendChild(undoBtn);

      const regenBtn = el(
        "button",
        {
          type: "button",
          className: "icon-btn regen-btn",
          title: "同じ指示で再生成",
          disabled: !state.lastInstruction,
        },
        [createSvgIcon("refresh")]
      );
      regenBtn.addEventListener("click", () => {
        if (!state.lastInstruction) return;
        triggerGenerate({ mode: "generate", instruction: state.lastInstruction });
      });
      rightControls.appendChild(regenBtn);
    }

    const hideBtn = el(
      "button",
      {
        type: "button",
        className: "icon-btn hide-btn",
        title: "バーを閉じる（ツールバーのアイコンで再表示）",
      },
      [createSvgIcon("close")]
    );
    hideBtn.addEventListener("click", () => {
      state.visible = false;
      render();
    });
    rightControls.appendChild(hideBtn);

    const card = el("div", { className: "card" }, [
      inputRow,
      el("div", { className: "toolbar-row" }, [leftControls, rightControls]),
    ]);
    const cardShell = el("div", { className: `card-shell ${isGenerating ? "generating" : ""}` }, [
      card,
    ]);
    wrapper.appendChild(cardShell);

    shadow.replaceChildren(styleEl, wrapper);

    if (textarea) {
      autoResizeTextarea(textarea);
      if (hadFocus) textarea.focus();
    }
  }

  // Listen to commands from background script
  browser.runtime.onMessage.addListener((msg) => {
    if (!msg || typeof msg !== "object") return;
    if (msg.type === "TOGGLE_BAR") {
      state.visible = !state.visible;
      render();
    } else if (msg.type === "REMOVE_UI_FOR_SEND") {
      removeHost();
    }
  });

  // Sync settings updates live (e.g. shortcut key changed in options tab)
  if (browser.storage?.onChanged) {
    browser.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== "local" || !changes.settings?.newValue) return;
      const next = changes.settings.newValue;
      if (typeof next.generateShortcut === "string") {
        state.generateShortcut = next.generateShortcut;
      }
      if (next.provider) {
        state.provider = next.provider;
      }
      render();
    });
  }

  // Initialize from extension settings & compose context
  (async function init() {
    try {
      const initData = await browser.runtime.sendMessage({ type: "GET_INIT_STATE" });
      if (initData?.settings) {
        state.provider = initData.settings.provider || "claude";
        state.generateShortcut =
          typeof initData.settings.generateShortcut === "string"
            ? initData.settings.generateShortcut
            : "Alt+Enter";
        state.includeThread = initData.settings.includeThreadHistory !== false;
        state.visible = initData.settings.autoShowBar !== false;
      }
      if (initData?.contextMeta) {
        state.contextMeta = initData.contextMeta;
      }
    } catch {
      // fallback to defaults
    }
    render();
  })();
})();
