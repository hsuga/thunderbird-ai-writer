import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { buildAugmentedEnv, resolveCliPath } from "./path-resolver.mjs";

/**
 * Splits a user-supplied extra arguments string into an argv array,
 * supporting simple single and double quotes.
 */
export function parseExtraArgs(raw = "") {
  if (!raw || !raw.trim()) return [];
  const args = [];
  let current = "";
  let quote = null;

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (/\s/.test(ch)) {
      if (current.length > 0) {
        args.push(current);
        current = "";
      }
    } else {
      current += ch;
    }
  }
  if (current.length > 0) {
    args.push(current);
  }
  return args;
}

/**
 * Cleans up common markdown fences or conversational wrappers that some models
 * may emit despite prompt instructions.
 */
export function cleanGeneratedEmail(rawText) {
  if (!rawText) return "";
  let text = String(rawText).replace(/\r\n/g, "\n").trim();

  // Strip surrounding ```...``` fence if the entire response is wrapped in one
  const fenceMatch = text.match(/^```(?:text|txt|mail|email|markdown)?\n([\s\S]*?)\n```$/i);
  if (fenceMatch) {
    text = fenceMatch[1].trim();
  }

  return text;
}

/**
 * Builds invocation specification for each supported local AI CLI.
 */
export function buildCliInvocation(provider, executablePath, prompt, config = {}) {
  const model = (config.model || "").trim();
  const extraArgs = parseExtraArgs(config.extraArgs || "");

  if (provider === "claude") {
    const args = ["-p", "--output-format", "text", "--tools", ""];
    if (model) {
      args.push("--model", model);
    }
    args.push(...extraArgs);
    return {
      command: executablePath,
      args,
      stdinText: prompt,
      outputFile: null,
    };
  }

  if (provider === "codex") {
    const tmpFile = path.join(
      os.tmpdir(),
      `tb-ai-codex-${Date.now()}-${crypto.randomBytes(4).toString("hex")}.txt`
    );
    const args = [
      "exec",
      "-",
      "--skip-git-repo-check",
      "--sandbox",
      "read-only",
      "-o",
      tmpFile,
    ];
    if (model) {
      args.push("-m", model);
    }
    args.push(...extraArgs);
    return {
      command: executablePath,
      args,
      stdinText: prompt,
      outputFile: tmpFile,
    };
  }

  if (provider === "antigravity") {
    const args = ["-p", prompt, "--output-format", "text"];
    if (model) {
      args.push("--model", model);
    }
    args.push(...extraArgs);
    return {
      command: executablePath,
      args,
      stdinText: null,
      outputFile: null,
    };
  }

  throw new Error(`未対応のCLIプロバイダです: ${provider}`);
}

/**
 * Terminates a child process cleanly on both Windows and macOS/Linux.
 */
export function terminateChildProcess(child, platform = process.platform) {
  if (!child || child.killed || child.exitCode !== null) return;
  try {
    if (platform === "win32" && child.pid) {
      spawn("taskkill", ["/PID", String(child.pid), "/T", "/F"], {
        stdio: "ignore",
        windowsHide: true,
      });
    } else if (child.pid) {
      try {
        process.kill(-child.pid, "SIGTERM");
      } catch {
        child.kill("SIGTERM");
      }
    } else {
      child.kill("SIGTERM");
    }
  } catch {
    // ignore cleanup errors
  }
}

/**
 * Executes a local AI CLI and returns a handle with `promise` and `cancel()`.
 */
export function runCliGeneration({
  provider,
  prompt,
  config = {},
  timeoutMs = 120000,
  spawnFn = spawn,
  platform = process.platform,
  env = process.env,
}) {
  const resolved = resolveCliPath(provider, config.customPath || "", { platform, env });
  if (!resolved.found) {
    return {
      cancel: () => {},
      promise: Promise.reject(new Error(resolved.error || `${provider} CLI が見つかりません。`)),
    };
  }

  const invocation = buildCliInvocation(provider, resolved.path, prompt, config);
  const augmentedEnv = buildAugmentedEnv(platform, env);
  const isWindowsBatch =
    platform === "win32" && /\.(cmd|bat)$/i.test(invocation.command);

  let child = null;
  let cancelled = false;
  let timedOut = false;
  let timer = null;

  const cleanupTmpFile = () => {
    if (invocation.outputFile) {
      try {
        fs.unlinkSync(invocation.outputFile);
      } catch {
        // ignore
      }
    }
  };

  const promise = new Promise((resolve, reject) => {
    try {
      const spawnOpts = {
        cwd: os.tmpdir(),
        env: augmentedEnv,
        stdio: ["pipe", "pipe", "pipe"],
        windowsHide: true,
        shell: isWindowsBatch,
        detached: platform !== "win32",
      };

      child = spawnFn(invocation.command, invocation.args, spawnOpts);
    } catch (err) {
      cleanupTmpFile();
      reject(new Error(`CLIの起動に失敗しました (${resolved.path}): ${err.message}`));
      return;
    }

    let stdout = "";
    let stderr = "";

    child.stdout?.on("data", (chunk) => {
      stdout += chunk.toString("utf8");
    });

    child.stderr?.on("data", (chunk) => {
      stderr += chunk.toString("utf8");
    });

    child.on("error", (err) => {
      if (timer) clearTimeout(timer);
      cleanupTmpFile();
      reject(new Error(`CLI実行エラー (${provider}): ${err.message}`));
    });

    child.on("close", (code) => {
      if (timer) clearTimeout(timer);

      if (cancelled) {
        cleanupTmpFile();
        reject(new Error("CANCELLED"));
        return;
      }

      if (timedOut) {
        cleanupTmpFile();
        reject(new Error(`CLIの応答がタイムアウトしました (${Math.round(timeoutMs / 1000)}秒)。`));
        return;
      }

      let outputText = stdout;
      if (invocation.outputFile) {
        try {
          if (fs.existsSync(invocation.outputFile)) {
            const fileContent = fs.readFileSync(invocation.outputFile, "utf8");
            if (fileContent && fileContent.trim()) {
              outputText = fileContent;
            }
          }
        } catch {
          // fall back to stdout
        }
      }
      cleanupTmpFile();

      const cleaned = cleanGeneratedEmail(outputText);
      if (code !== 0) {
        const detail = (stderr || stdout || "").trim().slice(0, 1000);
        reject(
          new Error(
            `${provider} CLI がエラー終了しました (exit ${code})${detail ? `: ${detail}` : ""}`
          )
        );
        return;
      }

      if (!cleaned) {
        const detail = stderr.trim().slice(0, 500);
        reject(
          new Error(
            `${provider} CLI から生成結果が返されませんでした。ログイン状態を確認してください。${detail ? `\n${detail}` : ""}`
          )
        );
        return;
      }

      resolve({
        text: cleaned,
        provider,
        executablePath: resolved.path,
      });
    });

    if (invocation.stdinText !== null && child.stdin) {
      child.stdin.write(invocation.stdinText, "utf8");
      child.stdin.end();
    } else if (child.stdin) {
      child.stdin.end();
    }

    if (timeoutMs > 0) {
      timer = setTimeout(() => {
        timedOut = true;
        terminateChildProcess(child, platform);
      }, timeoutMs);
    }
  });

  return {
    promise,
    cancel: () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      terminateChildProcess(child, platform);
    },
  };
}
