import { mergeSettings } from "../shared/defaults.js";
import {
  DEFAULT_GENERATE_SHORTCUT,
  displayShortcut,
  eventToShortcutString,
  isThunderbirdSendConflict,
} from "../shared/shortcut.js";

const $ = (id) => document.getElementById(id);
const IS_MAC = /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent || "");

let currentShortcut = DEFAULT_GENERATE_SHORTCUT;

function updateShortcutUi(shortcutStr) {
  currentShortcut = typeof shortcutStr === "string" ? shortcutStr : DEFAULT_GENERATE_SHORTCUT;
  const inputEl = $("generateShortcutDisplay");
  const warnEl = $("shortcut-warning");
  inputEl.value = displayShortcut(currentShortcut, IS_MAC);

  if (isThunderbirdSendConflict(currentShortcut)) {
    warnEl.textContent =
      "⚠ Ctrl + Enter / Cmd + Enter は Thunderbird のメール送信ショートカットと競合し、誤送信する可能性があります。Alt + Enter などの別キーを推奨します。";
    warnEl.hidden = false;
  } else {
    warnEl.textContent = "";
    warnEl.hidden = true;
  }
}

function updateCustomLangVisibility() {
  $("translateCustomLang").hidden = $("translateTargetLang").value !== "custom";
  $("summarizeCustomLang").hidden = $("summarizeTargetLang").value !== "custom";
}

function fillForm(settings) {
  $("provider").value = settings.provider;
  $("defaultTone").value = settings.defaultTone;
  $("senderNameHint").value = settings.senderNameHint || "";
  updateShortcutUi(
    typeof settings.generateShortcut === "string"
      ? settings.generateShortcut
      : DEFAULT_GENERATE_SHORTCUT
  );
  $("autoShowBar").checked = settings.autoShowBar !== false;
  $("autoShowReaderBar").checked = settings.autoShowReaderBar !== false;
  $("generateSubjectWhenEmpty").checked = Boolean(settings.generateSubjectWhenEmpty);
  $("translateTargetLang").value = settings.translateTargetLang || "ja";
  $("translateCustomLang").value = settings.translateCustomLang || "";
  $("summarizeTargetLang").value = settings.summarizeTargetLang || "ja";
  $("summarizeCustomLang").value = settings.summarizeCustomLang || "";
  updateCustomLangVisibility();
  $("includeThreadHistory").checked = settings.includeThreadHistory !== false;
  $("maxThreadMessages").value = settings.maxThreadMessages;
  $("maxContextChars").value = settings.maxContextChars;
  $("timeoutSec").value = settings.timeoutSec;
  $("customSystemPrompt").value = settings.customSystemPrompt || "";

  for (const key of ["claude", "codex", "antigravity"]) {
    $(`${key}-path`).value = settings.cliConfigs[key]?.customPath || "";
    $(`${key}-model`).value = settings.cliConfigs[key]?.model || "";
    $(`${key}-args`).value = settings.cliConfigs[key]?.extraArgs || "";
  }
}

function readForm() {
  return mergeSettings({
    provider: $("provider").value,
    defaultTone: $("defaultTone").value,
    senderNameHint: $("senderNameHint").value.trim(),
    generateShortcut: currentShortcut,
    autoShowBar: $("autoShowBar").checked,
    autoShowReaderBar: $("autoShowReaderBar").checked,
    generateSubjectWhenEmpty: $("generateSubjectWhenEmpty").checked,
    translateTargetLang: $("translateTargetLang").value,
    translateCustomLang: $("translateCustomLang").value.trim(),
    summarizeTargetLang: $("summarizeTargetLang").value,
    summarizeCustomLang: $("summarizeCustomLang").value.trim(),
    includeThreadHistory: $("includeThreadHistory").checked,
    maxThreadMessages: Math.max(1, Number($("maxThreadMessages").value) || 5),
    maxContextChars: Math.max(1000, Number($("maxContextChars").value) || 6000),
    timeoutSec: Math.max(15, Number($("timeoutSec").value) || 120),
    customSystemPrompt: $("customSystemPrompt").value,
    cliConfigs: {
      claude: {
        customPath: $("claude-path").value.trim(),
        model: $("claude-model").value.trim(),
        extraArgs: $("claude-args").value.trim(),
      },
      codex: {
        customPath: $("codex-path").value.trim(),
        model: $("codex-model").value.trim(),
        extraArgs: $("codex-args").value.trim(),
      },
      antigravity: {
        customPath: $("antigravity-path").value.trim(),
        model: $("antigravity-model").value.trim(),
        extraArgs: $("antigravity-args").value.trim(),
      },
    },
  });
}

async function loadSettings() {
  const stored = await browser.storage.local.get("settings");
  fillForm(mergeSettings(stored.settings || {}));
}

async function runHealthCheck() {
  const statusEl = $("health-status");
  const listEl = $("cli-status-list");
  statusEl.className = "status-text";
  statusEl.textContent = "テスト中...";
  listEl.replaceChildren();

  const formSettings = readForm();
  try {
    const res = await browser.runtime.sendMessage({
      type: "HEALTH_CHECK",
      customPaths: {
        claude: formSettings.cliConfigs.claude.customPath,
        codex: formSettings.cliConfigs.codex.customPath,
        antigravity: formSettings.cliConfigs.antigravity.customPath,
      },
    });

    statusEl.className = "status-text ok";
    statusEl.textContent = `Native Host 接続成功 (v${res.hostVersion} / Node ${res.nodeVersion} / ${res.platform})`;

    const labels = {
      claude: "Claude Code (claude)",
      codex: "OpenAI Codex (codex)",
      antigravity: "Antigravity (agy)",
    };

    for (const key of ["claude", "codex", "antigravity"]) {
      const info = res.clis?.[key];
      const item = document.createElement("div");
      item.className = "cli-status-item";

      const left = document.createElement("div");
      const title = document.createElement("div");
      const strong = document.createElement("strong");
      strong.textContent = labels[key];
      title.appendChild(strong);
      const pathDiv = document.createElement("div");
      pathDiv.className = "path";
      pathDiv.textContent = info?.found ? info.path : info?.error || "未検出";
      left.appendChild(title);
      left.appendChild(pathDiv);

      const badge = document.createElement("span");
      badge.className = info?.found ? "badge-ok" : "badge-ng";
      badge.textContent = info?.found ? "利用可能" : "未検出";

      item.appendChild(left);
      item.appendChild(badge);
      listEl.appendChild(item);
    }
  } catch (err) {
    statusEl.className = "status-text err";
    statusEl.textContent = `接続エラー: ${err?.message || String(err)}`;
  }
}

$("settings-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const next = readForm();
  await browser.storage.local.set({ settings: next });
  const saveEl = $("save-status");
  saveEl.className = "status-text ok";
  saveEl.textContent = "設定を保存しました。";
  setTimeout(() => {
    saveEl.textContent = "";
  }, 2500);
});

$("btn-health-check").addEventListener("click", runHealthCheck);

const shortcutInput = $("generateShortcutDisplay");
shortcutInput.addEventListener("focus", () => {
  shortcutInput.classList.add("recording");
  shortcutInput.value = "キーを押してください...";
});
shortcutInput.addEventListener("blur", () => {
  shortcutInput.classList.remove("recording");
  updateShortcutUi(currentShortcut);
});
shortcutInput.addEventListener("keydown", (e) => {
  if (e.isComposing || e.keyCode === 229) return;
  if (e.key === "Escape") {
    e.preventDefault();
    shortcutInput.blur();
    return;
  }
  e.preventDefault();
  e.stopPropagation();
  const captured = eventToShortcutString(e);
  if (captured) {
    shortcutInput.classList.remove("recording");
    updateShortcutUi(captured);
    shortcutInput.blur();
  }
});

$("btn-shortcut-reset").addEventListener("click", () => {
  updateShortcutUi(DEFAULT_GENERATE_SHORTCUT);
});

$("btn-shortcut-clear").addEventListener("click", () => {
  updateShortcutUi("");
});

$("translateTargetLang").addEventListener("change", updateCustomLangVisibility);
$("summarizeTargetLang").addEventListener("change", updateCustomLangVisibility);

loadSettings();
