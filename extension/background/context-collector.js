import { htmlToPlainText } from "../shared/prompt-builder.js";

/**
 * Extracts plain text body from a Thunderbird MessagePart tree.
 */
function extractTextFromMessagePart(part) {
  if (!part) return "";

  let plainParts = [];
  let htmlParts = [];

  function walk(node) {
    if (!node) return;
    const contentType = (node.contentType || "").toLowerCase();
    if (node.body) {
      if (contentType.startsWith("text/plain")) {
        plainParts.push(node.body);
      } else if (contentType.startsWith("text/html")) {
        htmlParts.push(node.body);
      }
    }
    if (Array.isArray(node.parts)) {
      for (const child of node.parts) {
        walk(child);
      }
    }
  }

  walk(part);

  if (plainParts.length > 0) {
    return plainParts.join("\n").replace(/\r\n/g, "\n").trim();
  }
  if (htmlParts.length > 0) {
    return htmlToPlainText(htmlParts.join("\n"));
  }
  return "";
}

/**
 * Parses Message-IDs from References / In-Reply-To header arrays.
 */
function parseHeaderMessageIds(headers = {}) {
  const rawValues = [
    ...(headers.references || []),
    ...(headers["in-reply-to"] || []),
  ];
  const ids = [];
  const seen = new Set();

  for (const val of rawValues) {
    const matches = String(val).matchAll(/<([^>\s]+)>/g);
    for (const m of matches) {
      const id = m[1].trim();
      if (id && !seen.has(id)) {
        seen.add(id);
        ids.push(id);
      }
    }
  }
  return ids;
}

function formatDate(dateVal) {
  if (!dateVal) return "";
  try {
    const d = dateVal instanceof Date ? dateVal : new Date(dateVal);
    if (Number.isNaN(d.getTime())) return String(dateVal);
    return d.toLocaleString("ja-JP", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return String(dateVal);
  }
}

async function fetchMessageSummary(messageId) {
  const [header, full] = await Promise.all([
    browser.messages.get(messageId).catch(() => null),
    browser.messages.getFull(messageId).catch(() => null),
  ]);
  if (!full && !header) return null;

  const headers = full?.headers || {};
  const body = extractTextFromMessagePart(full);
  const dateRaw = header?.date || headers.date?.[0] || "";

  return {
    id: messageId,
    headerMessageId: header?.headerMessageId || (headers["message-id"]?.[0] || "").replace(/[<>]/g, ""),
    date: formatDate(dateRaw),
    timestamp: header?.date ? new Date(header.date).getTime() : 0,
    author: header?.author || headers.from?.[0] || "",
    recipients: (header?.recipients || headers.to || []).join(", "),
    subject: header?.subject || headers.subject?.[0] || "",
    body,
    referenceIds: parseHeaderMessageIds(headers),
  };
}

/**
 * Collects compose metadata, sender identity, and past thread messages for replies/forwards.
 */
export async function collectComposeContext(tabId, options = {}) {
  const maxThreadMessages = Math.max(1, Number(options.maxThreadMessages) || 5);
  const includeThreadHistory = options.includeThreadHistory !== false;

  const details = await browser.compose.getComposeDetails(tabId);
  let senderName = "";
  let senderEmail = "";

  if (details.identityId && browser.identities?.get) {
    try {
      const identity = await browser.identities.get(details.identityId);
      senderName = identity?.name || "";
      senderEmail = identity?.email || "";
    } catch {
      // ignore if identity lookup fails
    }
  }

  const normalizeRecipients = (list) => {
    if (!Array.isArray(list)) return [];
    return list.map((item) => (typeof item === "string" ? item : item?.email || String(item))).filter(Boolean);
  };

  const quotedText = details.isPlainText
    ? details.plainTextBody || ""
    : htmlToPlainText(details.body || "");

  const context = {
    composeType: details.type || "new",
    isPlainText: Boolean(details.isPlainText),
    to: normalizeRecipients(details.to),
    cc: normalizeRecipients(details.cc),
    subject: details.subject || "",
    senderName,
    senderEmail,
    relatedMessageId: details.relatedMessageId || null,
    quotedText,
    threadMessages: [],
  };

  if (!includeThreadHistory || !details.relatedMessageId) {
    return context;
  }

  try {
    const related = await fetchMessageSummary(details.relatedMessageId);
    if (!related) return context;

    const collected = new Map();
    collected.set(related.id, related);

    // Walk up References / In-Reply-To to collect earlier messages in the thread
    const refIds = related.referenceIds.slice(-(maxThreadMessages - 1));
    for (const refHeaderId of refIds) {
      if (collected.size >= maxThreadMessages) break;
      try {
        const queryResult = await browser.messages.query({ headerMessageId: refHeaderId });
        const matched = queryResult?.messages?.[0];
        if (matched && !collected.has(matched.id)) {
          const summary = await fetchMessageSummary(matched.id);
          if (summary) {
            collected.set(summary.id, summary);
          }
        }
      } catch {
        // Some older Thunderbird builds or folders may not match every reference
      }
    }

    const sorted = Array.from(collected.values()).sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
    context.threadMessages = sorted.slice(-maxThreadMessages);
  } catch (err) {
    console.warn("[Local AI Mail Writer] Failed to collect thread history:", err);
  }

  return context;
}

/**
 * Collects metadata and plain text body for the currently displayed message in a tab.
 */
export async function collectDisplayedMessage(tabId, fallbackBody = "") {
  const cleanFallback = String(fallbackBody || "").replace(/\r\n/g, "\n").trim();

  if (tabId != null && browser.messageDisplay) {
    try {
      let displayed = null;
      if (typeof browser.messageDisplay.getDisplayedMessage === "function") {
        displayed = await browser.messageDisplay.getDisplayedMessage(tabId);
      } else if (typeof browser.messageDisplay.getDisplayedMessages === "function") {
        const res = await browser.messageDisplay.getDisplayedMessages(tabId);
        if (Array.isArray(res)) {
          displayed = res[0] || null;
        } else if (Array.isArray(res?.messages)) {
          displayed = res.messages[0] || null;
        }
      }

      if (displayed?.id != null) {
        const summary = await fetchMessageSummary(displayed.id);
        if (summary) {
          return {
            ...summary,
            body: summary.body || cleanFallback,
          };
        }
      }
    } catch (err) {
      console.warn("[Local AI Mail Writer] Failed to collect displayed message:", err);
    }
  }

  return {
    id: null,
    headerMessageId: "",
    date: "",
    timestamp: 0,
    author: "",
    recipients: "",
    subject: "",
    body: cleanFallback,
    referenceIds: [],
  };
}
