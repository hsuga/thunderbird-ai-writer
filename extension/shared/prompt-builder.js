import { OUTPUT_LANGUAGES } from "./defaults.js";

const TONE_DESCRIPTIONS = {
  business: "日本のビジネスメールとして自然で丁寧な敬語（です・ます調、適切な挨拶・結び）",
  polite: "丁寧で親しみやすい敬語（硬すぎないです・ます調）",
  casual: "親しい同僚・知人向けの自然でカジュアルな文体",
};

export const REFINE_PRESETS = {
  formal: "より丁寧でフォーマルなビジネス敬語に書き直してください。",
  casual: "より親しみやすく柔らかな表現に書き直してください。",
  shorter: "要点を維持しつつ、より簡潔で短いメール文にまとめてください。",
  elaborate: "背景や配慮の言葉を補い、より詳しく丁寧なメール文に膨らませてください。",
};

/**
 * Strips HTML tags and decodes common entities into clean plain text.
 */
export function htmlToPlainText(html) {
  if (!html) return "";
  return String(html)
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h[1-6]|blockquote)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\r\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Trims thread history to stay within maxChars, prioritizing the most recent messages.
 */
export function formatThreadHistory(messages = [], maxChars = 6000) {
  if (!Array.isArray(messages) || messages.length === 0) return "";

  const blocks = [];
  let totalChars = 0;

  // Traverse from newest to oldest so we always keep the latest context
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    const headerLines = [
      `--- メール #${i + 1} ---`,
      m.date ? `日時: ${m.date}` : null,
      m.author ? `差出人: ${m.author}` : null,
      m.recipients ? `宛先: ${m.recipients}` : null,
      m.subject ? `件名: ${m.subject}` : null,
    ].filter(Boolean);

    const bodyText = (m.body || "").trim();
    const headerStr = headerLines.join("\n") + "\n";
    const remaining = maxChars - totalChars - headerStr.length;

    if (remaining <= 80) {
      break;
    }

    const clippedBody =
      bodyText.length > remaining ? bodyText.slice(0, remaining - 20) + "\n...(以下省略)" : bodyText;
    const block = `${headerStr}${clippedBody}`;
    blocks.unshift(block);
    totalChars += block.length + 2;
  }

  return blocks.join("\n\n");
}

/**
 * Builds the full prompt sent to the selected local AI CLI.
 */
export function buildEmailPrompt({
  mode = "generate", // "generate" | "refine"
  instruction = "",
  refinePreset = "",
  currentDraft = "",
  composeContext = {},
  settings = {},
}) {
  const toneDesc = TONE_DESCRIPTIONS[settings.defaultTone] || TONE_DESCRIPTIONS.business;
  const shouldGenerateSubject =
    Boolean(settings.generateSubjectWhenEmpty) &&
    !composeContext.subject?.trim() &&
    composeContext.composeType === "new" &&
    mode === "generate";

  const sections = [];

  sections.push(
    [
      "あなたは優秀なメール作成アシスタントです。",
      "ユーザーの指示に従い、すぐにメール本文として送信できる自然な文章を作成してください。",
      "",
      "【厳守ルール】",
      "- 出力はメール本文のみを返してください。前置き（「承知しました」「以下が案です」等）や後書き、Markdownのコードブロック（```）は一切含めないでください。",
      "- ローカルファイルの読み書きや外部ツールの実行は行わないでください。",
      `- 文体の基準: ${toneDesc}（ユーザー指示で別言語や別トーンが指定された場合はユーザー指示を優先してください）。`,
      "- 返信メールの場合、過去のやり取り（スレッド履歴）の文脈・質問・決定事項を正確に踏まえて回答を作成し、引用文自体は繰り返さないでください。",
      "- 宛先名や情報が不明な箇所は `[送信先相手の名前]` のように分かりやすいプレースホルダーを使ってください。",
      shouldGenerateSubject
        ? "- 件名が未入力のため、1行目に `SUBJECT: <件名>` を出力し、1行空けて2行目以降にメール本文を出力してください。"
        : "- 件名行（Subject: ...）は出力せず、本文のみを出力してください。",
    ].join("\n")
  );

  if (settings.customSystemPrompt && settings.customSystemPrompt.trim()) {
    sections.push(`【ユーザー追加指示】\n${settings.customSystemPrompt.trim()}`);
  }

  // Metadata block
  const metaLines = [];
  if (composeContext.composeType) {
    const typeMap = { new: "新規作成", reply: "返信", forward: "転送", draft: "下書き編集" };
    metaLines.push(`作成種別: ${typeMap[composeContext.composeType] || composeContext.composeType}`);
  }
  const senderDisplay =
    (settings.senderNameHint && settings.senderNameHint.trim()) ||
    composeContext.senderName ||
    composeContext.senderEmail ||
    "";
  if (senderDisplay) metaLines.push(`送信者（自分）: ${senderDisplay}`);
  if (composeContext.to?.length) metaLines.push(`宛先(To): ${composeContext.to.join(", ")}`);
  if (composeContext.cc?.length) metaLines.push(`CC: ${composeContext.cc.join(", ")}`);
  if (composeContext.subject) metaLines.push(`件名: ${composeContext.subject}`);

  if (metaLines.length > 0) {
    sections.push(`【メール情報】\n${metaLines.join("\n")}`);
  }

  // Thread history block (for reply / forward)
  if (
    settings.includeThreadHistory !== false &&
    Array.isArray(composeContext.threadMessages) &&
    composeContext.threadMessages.length > 0
  ) {
    const historyText = formatThreadHistory(
      composeContext.threadMessages,
      settings.maxContextChars || 6000
    );
    if (historyText) {
      sections.push(`【過去のやり取り（古い順）】\n${historyText}`);
    }
  } else if (
    settings.includeThreadHistory !== false &&
    composeContext.quotedText &&
    composeContext.quotedText.trim()
  ) {
    const maxChars = settings.maxContextChars || 6000;
    const clipped = composeContext.quotedText.trim().slice(0, maxChars);
    sections.push(`【返信元・引用文】\n${clipped}`);
  }

  if (mode === "refine") {
    const refineOrder =
      (refinePreset && REFINE_PRESETS[refinePreset]) ||
      instruction.trim() ||
      "文章をより自然で読みやすく推敲してください。";
    sections.push(`【現在のメール下書き】\n${currentDraft.trim()}`);
    sections.push(`【変更・推敲の指示】\n${refineOrder}`);
  } else {
    sections.push(`【ユーザーからの作成指示】\n${instruction.trim()}`);
  }

  return sections.join("\n\n");
}

/**
 * Extracts optional `SUBJECT: ...` header if subject generation was requested.
 */
export function parseGeneratedOutput(text, expectSubject = false) {
  const cleaned = String(text || "").replace(/\r\n/g, "\n").trim();
  if (!expectSubject) {
    return { subject: null, body: cleaned };
  }

  const match = cleaned.match(/^SUBJECT:\s*(.+?)\n+\s*([\s\S]*)$/i);
  if (match) {
    return {
      subject: match[1].trim(),
      body: match[2].trim(),
    };
  }
  return { subject: null, body: cleaned };
}

/**
 * Resolves configured language code & custom input into display label and prompt name.
 */
export function resolveOutputLanguage(langCode = "ja", customLang = "", { allowAuto = false } = {}) {
  if (allowAuto && langCode === "auto") {
    return {
      code: "auto",
      label: "元のメールと同じ言語",
      promptName: "",
    };
  }

  if (langCode === "custom") {
    const trimmed = String(customLang || "").trim();
    if (trimmed) {
      return {
        code: "custom",
        label: trimmed,
        promptName: trimmed,
      };
    }
  }

  const matched = OUTPUT_LANGUAGES.find((item) => item.id === langCode && item.id !== "custom");
  if (matched) {
    return {
      code: matched.id,
      label: matched.label,
      promptName: matched.promptName,
    };
  }

  return {
    code: "ja",
    label: "日本語",
    promptName: "日本語",
  };
}

function formatReceivedMessageBlock(message = {}, maxChars = 12000) {
  const metaLines = [];
  if (message.date) metaLines.push(`日時: ${message.date}`);
  if (message.author) metaLines.push(`差出人: ${message.author}`);
  if (message.recipients) metaLines.push(`宛先: ${message.recipients}`);
  if (message.subject) metaLines.push(`件名: ${message.subject}`);

  const rawBody = String(message.body || "").replace(/\r\n/g, "\n").trim();
  const body =
    rawBody.length > maxChars ? rawBody.slice(0, maxChars - 20) + "\n...(以下省略)" : rawBody;

  const parts = [];
  if (metaLines.length > 0) {
    parts.push(`【受信メール情報】\n${metaLines.join("\n")}`);
  }
  parts.push(`【受信メール本文】\n${body || "（本文なし）"}`);
  return parts.join("\n\n");
}

/**
 * Builds a prompt to translate a received email into the configured target language.
 */
export function buildTranslatePrompt({ message = {}, settings = {} }) {
  const lang = resolveOutputLanguage(settings.translateTargetLang, settings.translateCustomLang, {
    allowAuto: false,
  });
  const maxChars = Math.max(Number(settings.maxContextChars) || 6000, 12000);
  const hasSubject = Boolean(message.subject && String(message.subject).trim());

  const rules = [
    "あなたは正確で自然な翻訳を行うメール翻訳アシスタントです。",
    `以下の受信メールを「${lang.promptName}」に翻訳してください。`,
    "",
    "【厳守ルール】",
    `- 出力はすべて「${lang.promptName}」で返してください。`,
    "- 翻訳結果のみを出力してください。前置き（「承知しました」「以下が翻訳です」等）や後書き、Markdownのコードブロック（```）は一切含めないでください。",
    "- ローカルファイルの読み書きや外部ツールの実行は行わないでください。",
    "- 原文の意味・ニュアンス・段落構成・箇条書き・日時・数値・URL・固有名詞を正確に保持してください。",
    hasSubject
      ? "- 件名がある場合は、1行目に翻訳した件名（例: `件名: ...` や出力言語に応じた自然な件名ラベル）を出力し、1行空けて本文の翻訳を出力してください。"
      : "- 本文の翻訳のみを出力してください。",
  ];

  const sections = [rules.join("\n"), formatReceivedMessageBlock(message, maxChars)];
  return sections.join("\n\n");
}

/**
 * Builds a prompt to summarize a received email in the configured target language.
 */
export function buildSummarizePrompt({ message = {}, settings = {} }) {
  const lang = resolveOutputLanguage(settings.summarizeTargetLang, settings.summarizeCustomLang, {
    allowAuto: true,
  });
  const maxChars = Math.max(Number(settings.maxContextChars) || 6000, 12000);
  const langInstruction =
    lang.code === "auto"
      ? "元のメールと同じ言語で要約を出力してください。"
      : `出力はすべて「${lang.promptName}」で記述してください。`;

  const rules = [
    "あなたはメールの要点を素早く的確に整理する要約アシスタントです。",
    "以下の受信メールを読み、重要なポイントを分かりやすく要約してください。",
    "",
    "【厳守ルール】",
    `- ${langInstruction}`,
    "- 要約結果のみを出力してください。前置き（「承知しました」「以下が要約です」等）や後書き、Markdownのコードブロック（```）は一切含めないでください。",
    "- ローカルファイルの読み書きや外部ツールの実行は行わないでください。",
    "- 以下の構成で簡潔にまとめてください（見出しも出力言語に合わせて自然に表記してください）：",
    "  1. 概要（1〜2文で結論や全体像を簡潔に）",
    "  2. 主なポイント（箇条書きで 3〜5 点）",
    "  3. 必要なアクション・期限（返信・対応・締切などがある場合のみ記載）",
    "- 原文にない推測や補足は加えず、事実ベースで正確にまとめてください。",
  ];

  const sections = [rules.join("\n"), formatReceivedMessageBlock(message, maxChars)];
  return sections.join("\n\n");
}
