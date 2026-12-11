import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  buildCliInvocation,
  cleanGeneratedEmail,
  parseExtraArgs,
} from "../native-host/cli-adapters.mjs";
import { encodeNativeMessage, NativeMessageDecoder } from "../native-host/protocol.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const hostScript = path.resolve(__dirname, "../native-host/host.mjs");

test("parseExtraArgs handles quoted arguments", () => {
  assert.deepEqual(parseExtraArgs('--effort low --label "hello world"'), [
    "--effort",
    "low",
    "--label",
    "hello world",
  ]);
});

test("cleanGeneratedEmail strips markdown code fences", () => {
  const raw = "```text\nお世話になっております。\nテスト太郎です。\n```";
  assert.equal(cleanGeneratedEmail(raw), "お世話になっております。\nテスト太郎です。");
});

test("buildCliInvocation builds safe non-interactive flags for claude, codex, and antigravity", () => {
  const claude = buildCliInvocation("claude", "/usr/bin/claude", "本文を作って", {
    model: "sonnet",
  });
  assert.deepEqual(claude.args, ["-p", "--output-format", "text", "--tools", "", "--model", "sonnet"]);
  assert.equal(claude.stdinText, "本文を作って");

  const codex = buildCliInvocation("codex", "/usr/bin/codex", "本文を作って", {
    model: "gpt-5",
  });
  assert.equal(codex.args[0], "exec");
  assert.equal(codex.args[1], "-");
  assert.ok(codex.args.includes("--sandbox"));
  assert.ok(codex.args.includes("read-only"));
  assert.ok(codex.args.includes("-m"));
  assert.ok(codex.outputFile);
  assert.equal(codex.stdinText, "本文を作って");

  const agy = buildCliInvocation("antigravity", "/usr/bin/agy", "本文を作って", {
    extraArgs: "--quiet",
  });
  assert.deepEqual(agy.args, ["-p", "本文を作って", "--output-format", "text", "--quiet"]);
  assert.equal(agy.stdinText, null);
});

test("host.mjs responds to health_check over Native Messaging stdio", async () => {
  const child = spawn(process.execPath, [hostScript], {
    stdio: ["pipe", "pipe", "pipe"],
  });

  const response = await new Promise((resolve, reject) => {
    const decoder = new NativeMessageDecoder(
      (msg) => resolve(msg),
      (err) => reject(err)
    );
    child.stdout.on("data", (chunk) => decoder.push(chunk));
    child.on("error", reject);

    child.stdin.write(
      encodeNativeMessage({
        action: "health_check",
        requestId: "hc-test-1",
      })
    );
    child.stdin.end();
  });

  assert.equal(response.type, "health_check_result");
  assert.equal(response.requestId, "hc-test-1");
  assert.equal(response.ok, true);
  assert.ok(response.clis);
  assert.ok("claude" in response.clis);
  assert.ok("codex" in response.clis);
  assert.ok("antigravity" in response.clis);
});
