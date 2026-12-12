#!/usr/bin/env node
import process from "node:process";
import { NativeMessageDecoder, writeNativeMessage } from "./protocol.mjs";
import { detectAllClis } from "./path-resolver.mjs";
import { runCliGeneration } from "./cli-adapters.mjs";

const HOST_VERSION = "1.0.0";
const activeJobs = new Map();

function send(msg) {
  try {
    writeNativeMessage(process.stdout, msg);
  } catch {
    // stdout closed
  }
}

function handleMessage(msg) {
  if (!msg || typeof msg !== "object") {
    send({ type: "error", error: "不正なメッセージ形式です。" });
    return;
  }

  const { action, requestId } = msg;

  if (action === "health_check") {
    const customPaths = msg.customPaths || {};
    const clis = detectAllClis(customPaths);
    send({
      type: "health_check_result",
      requestId,
      ok: true,
      hostVersion: HOST_VERSION,
      nodeVersion: process.version,
      platform: process.platform,
      clis,
    });
    return;
  }

  if (action === "cancel") {
    const job = activeJobs.get(requestId);
    if (job) {
      job.cancel();
      activeJobs.delete(requestId);
    }
    send({
      type: "cancelled",
      requestId,
    });
    return;
  }

  if (action === "generate") {
    const { provider, prompt, config = {}, timeoutMs = 120000 } = msg;
    if (!requestId) {
      send({ type: "error", error: "requestId が指定されていません。" });
      return;
    }
    if (!prompt || !String(prompt).trim()) {
      send({ type: "generate_error", requestId, error: "プロンプトが空です。" });
      return;
    }

    const job = runCliGeneration({
      provider,
      prompt: String(prompt),
      config,
      timeoutMs,
    });

    activeJobs.set(requestId, job);

    job.promise
      .then((result) => {
        activeJobs.delete(requestId);
        send({
          type: "generate_result",
          requestId,
          ok: true,
          text: result.text,
          provider: result.provider,
          executablePath: result.executablePath,
        });
      })
      .catch((err) => {
        activeJobs.delete(requestId);
        if (err && err.message === "CANCELLED") {
          send({
            type: "cancelled",
            requestId,
          });
          return;
        }
        send({
          type: "generate_error",
          requestId,
          ok: false,
          error: err?.message || String(err),
        });
      });
    return;
  }

  send({
    type: "error",
    requestId,
    error: `未対応のアクションです: ${action}`,
  });
}

const decoder = new NativeMessageDecoder(handleMessage, (err) => {
  send({ type: "error", error: err.message });
});

process.stdin.on("data", (chunk) => {
  decoder.push(chunk);
});

process.stdin.on("end", () => {
  for (const job of activeJobs.values()) {
    job.cancel();
  }
  activeJobs.clear();
  process.exit(0);
});

process.on("SIGTERM", () => {
  for (const job of activeJobs.values()) {
    job.cancel();
  }
  process.exit(0);
});
