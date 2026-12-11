import test from "node:test";
import assert from "node:assert/strict";
import {
  buildEmailPrompt,
  formatThreadHistory,
  htmlToPlainText,
  parseGeneratedOutput,
} from "../extension/shared/prompt-builder.js";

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
