import test from "node:test";
import assert from "node:assert/strict";
import {
  buildEmailPrompt,
  buildSummarizePrompt,
  buildTranslatePrompt,
  formatThreadHistory,
  htmlToPlainText,
  parseGeneratedOutput,
  resolveOutputLanguage,
} from "../extension/shared/prompt-builder.js";
import { DEFAULT_SETTINGS, mergeSettings } from "../extension/shared/defaults.js";

test("htmlToPlainText converts HTML email body to readable plain text", () => {
  const html = "<div>お世話になっております。<br>来週の件ですが、&lt;月曜&gt;で問題ありません。</div>";
  assert.equal(
    htmlToPlainText(html),
    "お世話になっております。\n来週の件ですが、<月曜>で問題ありません。"
  );
});

test("formatThreadHistory keeps newest messages when exceeding maxChars", () => {
  const messages = [
    { date: "2026/12/01", author: "a@example.com", subject: "相談", body: "A".repeat(400) },
    { date: "2026/12/02", author: "b@example.com", subject: "Re: 相談", body: "最新の重要な返信内容です。" },
  ];
  const formatted = formatThreadHistory(messages, 260);
  assert.ok(formatted.includes("最新の重要な返信内容です。"));
  assert.ok(!formatted.includes("A".repeat(400)));
});

test("buildEmailPrompt includes past thread history on reply", () => {
  const prompt = buildEmailPrompt({
    mode: "generate",
    instruction: "日程OKと伝えて",
    composeContext: {
      composeType: "reply",
      to: ["tanaka@example.com"],
      subject: "Re: 打ち合わせ日程について",
      senderName: "テスト太郎",
      threadMessages: [
        {
          date: "2026/12/10 10:00",
          author: "tanaka@example.com",
          subject: "打ち合わせ日程について",
          body: "来週火曜日の14時はいかがでしょうか？",
        },
      ],
    },
    settings: {
      defaultTone: "business",
      includeThreadHistory: true,
      maxContextChars: 6000,
    },
  });

  assert.ok(prompt.includes("作成種別: 返信"));
  assert.ok(prompt.includes("過去のやり取り（古い順）"));
  assert.ok(prompt.includes("来週火曜日の14時はいかがでしょうか？"));
  assert.ok(prompt.includes("日程OKと伝えて"));
});

test("buildEmailPrompt supports refine preset and parseGeneratedOutput extracts subject", () => {
  const prompt = buildEmailPrompt({
    mode: "refine",
    refinePreset: "shorter",
    currentDraft: "お世話になっております。長文の下書きです。",
    composeContext: { composeType: "new" },
    settings: { defaultTone: "business" },
  });
  assert.ok(prompt.includes("現在のメール下書き"));
  assert.ok(prompt.includes("簡潔で短いメール文"));

  const parsed = parseGeneratedOutput("SUBJECT: 打ち合わせのお礼\n\n本日はありがとうございました。", true);
  assert.equal(parsed.subject, "打ち合わせのお礼");
  assert.equal(parsed.body, "本日はありがとうございました。");
});

test("resolveOutputLanguage resolves presets, auto, custom, and fallbacks", () => {
  assert.equal(resolveOutputLanguage("ja").promptName, "日本語");
  assert.equal(resolveOutputLanguage("en").promptName, "English");
  assert.equal(resolveOutputLanguage("zh-CN").promptName, "Simplified Chinese (简体中文)");
  assert.equal(resolveOutputLanguage("auto", "", { allowAuto: true }).code, "auto");
  assert.equal(resolveOutputLanguage("auto", "", { allowAuto: false }).code, "ja");
  assert.equal(resolveOutputLanguage("custom", "Italian").promptName, "Italian");
  assert.equal(resolveOutputLanguage("custom", "   ").code, "ja");
  assert.equal(resolveOutputLanguage("unknown-code").code, "ja");
});

test("buildTranslatePrompt formats received message and target language", () => {
  const prompt = buildTranslatePrompt({
    message: {
      date: "2026/12/15 09:00",
      author: "alice@example.com",
      subject: "Q4 Project Update",
      body: "Hello team, please review the attached milestone report by Friday.",
    },
    settings: {
      translateTargetLang: "ja",
      translateCustomLang: "",
    },
  });

  assert.ok(prompt.includes("「日本語」に翻訳してください"));
  assert.ok(prompt.includes("件名: Q4 Project Update"));
  assert.ok(prompt.includes("Hello team, please review the attached milestone report by Friday."));
  assert.ok(prompt.includes("1行目に翻訳した件名"));
});

test("buildTranslatePrompt supports custom output language and clips very long bodies", () => {
  const longBody = "X".repeat(15000);
  const prompt = buildTranslatePrompt({
    message: {
      subject: "",
      body: longBody,
    },
    settings: {
      translateTargetLang: "custom",
      translateCustomLang: "Vietnamese",
      maxContextChars: 6000,
    },
  });

  assert.ok(prompt.includes("「Vietnamese」に翻訳してください"));
  assert.ok(prompt.includes("...(以下省略)"));
  assert.ok(!prompt.includes(longBody));
});

test("buildSummarizePrompt supports explicit language and auto original-language mode", () => {
  const enPrompt = buildSummarizePrompt({
    message: {
      author: "bob@example.com",
      subject: "仕様変更のご相談",
      body: "来週リリース予定の機能について、仕様を一部変更したいです。明日までにご確認をお願いします。",
    },
    settings: {
      summarizeTargetLang: "en",
    },
  });

  assert.ok(enPrompt.includes("出力はすべて「English」で記述してください"));
  assert.ok(enPrompt.includes("主なポイント"));
  assert.ok(enPrompt.includes("仕様変更のご相談"));

  const autoPrompt = buildSummarizePrompt({
    message: {
      subject: "Weekly Sync",
      body: "Let's meet on Thursday at 3 PM.",
    },
    settings: {
      summarizeTargetLang: "auto",
    },
  });

  assert.ok(autoPrompt.includes("元のメールと同じ言語で要約を出力してください"));
});

test("mergeSettings populates new reader translation/summarization defaults for existing configs", () => {
  const merged = mergeSettings({ provider: "codex" });
  assert.equal(merged.provider, "codex");
  assert.equal(merged.autoShowReaderBar, DEFAULT_SETTINGS.autoShowReaderBar);
  assert.equal(merged.translateTargetLang, "ja");
  assert.equal(merged.translateCustomLang, "");
  assert.equal(merged.summarizeTargetLang, "ja");
  assert.equal(merged.summarizeCustomLang, "");

  const overridden = mergeSettings({
    autoShowReaderBar: false,
    translateTargetLang: "en",
    summarizeTargetLang: "custom",
    summarizeCustomLang: "Thai",
  });
  assert.equal(overridden.autoShowReaderBar, false);
  assert.equal(overridden.translateTargetLang, "en");
  assert.equal(overridden.summarizeTargetLang, "custom");
  assert.equal(overridden.summarizeCustomLang, "Thai");
});
