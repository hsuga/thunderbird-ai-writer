/**
 * Mozilla / Thunderbird Native Messaging protocol utilities.
 * Each message is serialized as UTF-8 JSON prefixed with a 32-bit unsigned
 * little-endian integer indicating the byte length of the payload.
 */

const MAX_OUTBOUND_BYTES = 950 * 1024; // Stay safely under Firefox/Thunderbird's 1 MiB host->extension limit

export function encodeNativeMessage(message) {
  let json = JSON.stringify(message);
  let payload = Buffer.from(json, "utf8");

  if (payload.length > MAX_OUTBOUND_BYTES) {
    const truncated = {
      ...message,
      error: message.error ? String(message.error).slice(0, 4000) : undefined,
      text: message.text ? String(message.text).slice(0, 200000) : undefined,
      truncated: true,
    };
    json = JSON.stringify(truncated);
    payload = Buffer.from(json, "utf8");
  }

  const header = Buffer.allocUnsafe(4);
  header.writeUInt32LE(payload.length, 0);
  return Buffer.concat([header, payload]);
}

/**
 * Stateful stream decoder for Native Messaging frames.
 */
export class NativeMessageDecoder {
  constructor(onMessage, onError = () => {}) {
    this.buffer = Buffer.alloc(0);
    this.onMessage = onMessage;
    this.onError = onError;
  }

  push(chunk) {
    if (!chunk || chunk.length === 0) return;
    this.buffer = this.buffer.length === 0 ? Buffer.from(chunk) : Buffer.concat([this.buffer, chunk]);

    while (this.buffer.length >= 4) {
      const msgLen = this.buffer.readUInt32LE(0);
      if (msgLen > 16 * 1024 * 1024) {
        this.onError(new Error(`Incoming native message too large: ${msgLen} bytes`));
        this.buffer = Buffer.alloc(0);
        return;
      }
      if (this.buffer.length < 4 + msgLen) {
        return;
      }

      const payload = this.buffer.subarray(4, 4 + msgLen);
      this.buffer = this.buffer.subarray(4 + msgLen);

      try {
        const parsed = JSON.parse(payload.toString("utf8"));
        this.onMessage(parsed);
      } catch (err) {
        this.onError(new Error(`Invalid JSON in native message: ${err.message}`));
      }
    }
  }
}

export function writeNativeMessage(stream, message) {
  const frame = encodeNativeMessage(message);
  stream.write(frame);
}
