import test from "node:test";
import assert from "node:assert/strict";
import { encodeNativeMessage, NativeMessageDecoder } from "../native-host/protocol.mjs";

test("encodeNativeMessage and NativeMessageDecoder round-trip Japanese UTF-8 payloads", () => {
  const original = {
    action: "generate",
    requestId: "req-1",
    prompt: "こんにちは。よろしくお願いします。\n私はてすとたろうです。",
  };

  const frame = encodeNativeMessage(original);
  const declaredLen = frame.readUInt32LE(0);
  assert.equal(declaredLen, frame.length - 4);

  const received = [];
  const decoder = new NativeMessageDecoder((msg) => received.push(msg));
  decoder.push(frame);

  assert.equal(received.length, 1);
  assert.deepEqual(received[0], original);
});

test("NativeMessageDecoder handles split chunks and multiple frames in one buffer", () => {
  const msg1 = { type: "ping", n: 1 };
  const msg2 = { type: "pong", text: "マルチバイト文字列テスト🎉" };
  const combined = Buffer.concat([encodeNativeMessage(msg1), encodeNativeMessage(msg2)]);

  const received = [];
  const decoder = new NativeMessageDecoder((msg) => received.push(msg));

  // Feed 3 bytes at a time to verify partial header/body buffering
  for (let i = 0; i < combined.length; i += 3) {
    decoder.push(combined.subarray(i, i + 3));
  }

  assert.equal(received.length, 2);
  assert.deepEqual(received[0], msg1);
  assert.deepEqual(received[1], msg2);
});
