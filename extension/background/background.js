import { NATIVE_HOST_NAME, mergeSettings } from "../shared/defaults.js";
import {
  buildEmailPrompt,
  buildSummarizePrompt,
  buildTranslatePrompt,
  parseGeneratedOutput,
  resolveOutputLanguage,
} from "../shared/prompt-builder.js";
import { collectComposeContext, collectDisplayedMessage } from "./context-collector.js";

let nativePort = null;
const pendingRequests = new Map();

async function getSettings() {
  const stored = await browser.storage.local.get("settings");
  return mergeSettings(stored.settings || {});
}

async function saveSettings(partial) {
  const current = await getSettings();
  const next = mergeSettings({ ...current, ...partial });
  await browser.storage.local.set({ settings: next });
  return next;
}

function ensureNativePort() {
  if (nativePort) return nativePort;

  nativePort = browser.runtime.connectNative(NATIVE_HOST_NAME);

  nativePort.onMessage.addListener((msg) => {
    const reqId = msg?.requestId;
    if (!reqId) return;

    const entry = pendingRequests.get(reqId);
    if (!entry) return;
    pendingRequests.delete(reqId);

    if (msg.type === "health_check_result") {
      entry.resolve(msg);
    } else if (msg.type === "generate_result") {
      entry.resolve(msg);
    } else if (msg.type === "cancelled") {
      entry.reject(new Error("CANCELLED"));
    } else {
      entry.reject(new Error(msg.error || "Native Host でエラーが発生しました。"));
    }
  });

  nativePort.onDisconnect.addListener((port) => {
    const disconnectError =
      port?.error?.message ||
      browser.runtime.lastError?.message ||
      "Native Messaging Host との接続が切断されました。インストーラーを実行済みか確認してください。";
    nativePort = null;

    for (const [, entry] of pendingRequests.entries()) {
      entry.reject(new Error(disconnectError));
    }
    pendingRequests.clear();
  });

  return nativePort;
}

function sendNativeRequest(payload) {
  return new Promise((resolve, reject) => {
    let port;
    try {
      port = ensureNativePort();
    } catch (err) {
      reject(
        new Error(
          `Native Host に接続できませんでした。インストーラーを実行してください。(${err.message})`
        )
      );
      return;
    }

    pendingRequests.set(payload.requestId, { resolve, reject });
    try {
      port.postMessage(payload);
    } catch (err) {
      pendingRequests.delete(payload.requestId);
      reject(new Error(`Native Host への送信に失敗しました: ${err.message}`));
    }
  });
}

function cancelNativeRequest(requestId) {
  if (!nativePort || !requestId) return;
  try {
    nativePort.postMessage({ action: "cancel", requestId });
  } catch {
    // ignore
  }
}

// Register compose script for all newly opened compose windows
async function registerComposeScripts() {
  try {
    await browser.composeScripts.register({
      css: [{ file: "/compose/compose-bar.css" }],
      js: [{ file: "/compose/compose-bar.js" }],
    });
  } catch (err) {
    console.error("[Local AI Mail Writer] Failed to register composeScripts:", err);
  }
}

registerComposeScripts();

// Register message display script for received emails (3-pane preview & message tabs)
async function registerMessageDisplayScripts() {
  if (!browser.messageDisplayScripts?.register) return;
  try {
    await browser.messageDisplayScripts.register({
      css: [{ file: "/reader/message-bar.css" }],
      js: [{ file: "/reader/message-bar.js" }],
    });
  } catch (err) {
    console.error("[Local AI Mail Writer] Failed to register messageDisplayScripts:", err);
  }
}

registerMessageDisplayScripts();

// Toggle AI reader bar when message header toolbar button is clicked
if (browser.messageDisplayAction?.onClicked) {
  browser.messageDisplayAction.onClicked.addListener(async (tab) => {
    try {
      await browser.tabs.sendMessage(tab.id, { type: "TOGGLE_READER_BAR" });
    } catch {
      try {
        await browser.tabs.insertCSS(tab.id, { file: "/reader/message-bar.css" });
        await browser.tabs.executeScript(tab.id, { file: "/reader/message-bar.js" });
      } catch (injectErr) {
        console.error("[Local AI Mail Writer] Failed to inject reader bar:", injectErr);
      }
    }
  });
}

// Toggle AI bar when toolbar button is clicked
browser.composeAction.onClicked.addListener(async (tab) => {
  try {
    await browser.tabs.sendMessage(tab.id, { type: "TOGGLE_BAR" });
  } catch {
    // If compose script wasn't injected yet (e.g. tab opened before extension load), inject now
    try {
      await browser.tabs.insertCSS(tab.id, { file: "/compose/compose-bar.css" });
      await browser.tabs.executeScript(tab.id, { file: "/compose/compose-bar.js" });
    } catch (injectErr) {
      console.error("[Local AI Mail Writer] Failed to inject compose bar:", injectErr);
    }
  }
});

// Safety guard: ensure our floating UI element is NEVER included in outgoing email body
browser.compose.onBeforeSend.addListener(async (tab, details) => {
  try {
    await browser.tabs.sendMessage(tab.id, { type: "REMOVE_UI_FOR_SEND" });
  } catch {
    // ignore if tab has no script
  }

  if (!details.isPlainText && details.body && details.body.includes("tb-ai-writer-root")) {
    const sanitized = details.body.replace(
      /<div[^>]*id=["']tb-ai-writer-root["'][^>]*>[\s\S]*?<\/div>/gi,
      ""
    );
    return { details: { body: sanitized } };
  }
  return {};
});

// Message router for compose scripts and options page
browser.runtime.onMessage.addListener((message, sender) => {
  if (!message || typeof message !== "object") return undefined;

  if (message.type === "GET_INIT_STATE") {
    return (async () => {
      const settings = await getSettings();
      let contextMeta = { composeType: "new", threadCount: 0, hasRelated: false };
      if (sender.tab?.id) {
        try {
          const ctx = await collectComposeContext(sender.tab.id, {
            includeThreadHistory: settings.includeThreadHistory,
            maxThreadMessages: settings.maxThreadMessages,
          });
          contextMeta = {
            composeType: ctx.composeType,
            threadCount: ctx.threadMessages.length,
            hasRelated: Boolean(ctx.relatedMessageId || ctx.composeType === "reply"),
          };
        } catch {
          // ignore
        }
      }
      return { settings, contextMeta };
    })();
  }

  if (message.type === "GET_READER_INIT_STATE") {
    return (async () => {
      const settings = await getSettings();
      return { settings };
    })();
  }

  if (message.type === "OPEN_OPTIONS") {
    if (browser.runtime?.openOptionsPage) {
      return browser.runtime.openOptionsPage().then(() => ({ ok: true }));
    }
    return Promise.resolve({ ok: false });
  }

  if (message.type === "ANALYZE_MESSAGE") {
    return (async () => {
      const action = message.action === "summarize" ? "summarize" : "translate";
      const tabId = sender.tab?.id;
      const settings = await getSettings();
      const provider = message.provider || settings.provider || "claude";

      const msgData = await collectDisplayedMessage(tabId, message.fallbackBody || "");
      if (!msgData.body && !msgData.subject) {
        return {
          ok: false,
          error: "受信メールの本文を取得できませんでした。",
        };
      }

      const prompt =
        action === "summarize"
          ? buildSummarizePrompt({ message: msgData, settings })
          : buildTranslatePrompt({ message: msgData, settings });

      const resolvedLang =
        action === "summarize"
          ? resolveOutputLanguage(settings.summarizeTargetLang, settings.summarizeCustomLang, {
              allowAuto: true,
            })
          : resolveOutputLanguage(settings.translateTargetLang, settings.translateCustomLang, {
              allowAuto: false,
            });

      const cliConfig = settings.cliConfigs?.[provider] || {};
      const requestId = message.requestId || `${action}-${Date.now()}`;

      const result = await sendNativeRequest({
        action: "generate",
        requestId,
        provider,
        prompt,
        config: cliConfig,
        timeoutMs: (Number(settings.timeoutSec) || 120) * 1000,
      });

      return {
        ok: true,
        action,
        text: String(result.text || "").trim(),
        provider: result.provider,
        targetLanguage: resolvedLang.label,
      };
    })();
  }

  if (message.type === "SET_PROVIDER") {
    return saveSettings({ provider: message.provider });
  }

  if (message.type === "HEALTH_CHECK") {
    return (async () => {
      const settings = await getSettings();
      const customPaths = message.customPaths || {
        claude: settings.cliConfigs.claude.customPath,
        codex: settings.cliConfigs.codex.customPath,
        antigravity: settings.cliConfigs.antigravity.customPath,
      };
      const requestId = `hc-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      return await sendNativeRequest({
        action: "health_check",
        requestId,
        customPaths,
      });
    })();
  }

  if (message.type === "CANCEL_GENERATE") {
    cancelNativeRequest(message.requestId);
    return Promise.resolve({ ok: true });
  }

  if (message.type === "GENERATE_EMAIL") {
    return (async () => {
      const tabId = sender.tab?.id;
      const settings = await getSettings();
      const provider = message.provider || settings.provider || "claude";
      const includeThread =
        typeof message.includeThread === "boolean"
          ? message.includeThread
          : settings.includeThreadHistory;

      const composeContext = tabId
        ? await collectComposeContext(tabId, {
            includeThreadHistory: includeThread,
            maxThreadMessages: settings.maxThreadMessages,
          })
        : { composeType: "new", threadMessages: [] };

      const effectiveSettings = {
        ...settings,
        includeThreadHistory: includeThread,
      };

      const prompt = buildEmailPrompt({
        mode: message.mode || "generate",
        instruction: message.instruction || "",
        refinePreset: message.refinePreset || "",
        currentDraft: message.currentDraft || "",
        composeContext,
        settings: effectiveSettings,
      });

      const expectSubject =
        Boolean(effectiveSettings.generateSubjectWhenEmpty) &&
        !composeContext.subject?.trim() &&
        composeContext.composeType === "new" &&
        (message.mode || "generate") === "generate";

      const cliConfig = settings.cliConfigs?.[provider] || {};
      const requestId = message.requestId || `gen-${Date.now()}`;

      const result = await sendNativeRequest({
        action: "generate",
        requestId,
        provider,
        prompt,
        config: cliConfig,
        timeoutMs: (Number(settings.timeoutSec) || 120) * 1000,
      });

      const parsed = parseGeneratedOutput(result.text, expectSubject);

      // Update subject via compose API if requested and empty
      if (tabId && parsed.subject && !composeContext.subject?.trim()) {
        try {
          await browser.compose.setComposeDetails(tabId, { subject: parsed.subject });
        } catch (err) {
          console.warn("[Local AI Mail Writer] Failed to set subject:", err);
        }
      }

      return {
        ok: true,
        text: parsed.body,
        subject: parsed.subject,
        provider: result.provider,
        threadCount: composeContext.threadMessages.length,
      };
    })();
  }

  return undefined;
});
