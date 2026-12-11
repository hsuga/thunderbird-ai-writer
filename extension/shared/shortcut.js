export const DEFAULT_GENERATE_SHORTCUT = "Alt+Enter";

/**
 * Normalizes a KeyboardEvent or shortcut string into a canonical descriptor.
 * Format examples: "Alt+Enter", "Ctrl+Shift+Enter", "Meta+Shift+G", "" (disabled)
 */
export function parseShortcut(shortcutStr) {
  if (!shortcutStr || typeof shortcutStr !== "string" || !shortcutStr.trim()) {
    return null;
  }

  const parts = shortcutStr
    .split("+")
    .map((p) => p.trim())
    .filter(Boolean);

  if (parts.length === 0) return null;

  const spec = {
    ctrl: false,
    alt: false,
    shift: false,
    meta: false,
    key: "",
  };

  for (const part of parts) {
    const lower = part.toLowerCase();
    if (lower === "ctrl" || lower === "control") {
      spec.ctrl = true;
    } else if (lower === "alt" || lower === "option" || lower === "opt") {
      spec.alt = true;
    } else if (lower === "shift") {
      spec.shift = true;
    } else if (lower === "meta" || lower === "cmd" || lower === "command" || lower === "super") {
      spec.meta = true;
    } else {
      spec.key = part.length === 1 ? part.toUpperCase() : part;
    }
  }

  if (!spec.key) return null;
  return spec;
}

export function formatShortcut(spec, isMac = false) {
  if (!spec || !spec.key) return "";
  const parts = [];
  if (spec.ctrl) parts.push("Ctrl");
  if (spec.alt) parts.push(isMac ? "Option" : "Alt");
  if (spec.shift) parts.push("Shift");
  if (spec.meta) parts.push(isMac ? "Cmd" : "Meta");
  parts.push(spec.key);
  return parts.join("+");
}

/**
 * Converts a canonical shortcut string into a human-friendly label for the current OS.
 */
export function displayShortcut(shortcutStr, isMac = false) {
  const spec = parseShortcut(shortcutStr);
  if (!spec) return "無効";
  return formatShortcut(spec, isMac).replace(/\+/g, " + ");
}

/**
 * Captures a KeyboardEvent into a canonical shortcut string (stored OS-agnostically as Alt/Ctrl/Shift/Meta+Key).
 * Returns null if only modifier keys were pressed.
 */
export function eventToShortcutString(e) {
  const ignoredKeys = new Set(["Control", "Alt", "Shift", "Meta", "OS", "Process", "Dead"]);
  if (!e || ignoredKeys.has(e.key)) {
    return null;
  }

  let key = e.key;
  if (key === " ") key = "Space";
  else if (key.length === 1) key = key.toUpperCase();

  // Require at least one modifier for printable keys or Enter so normal typing isn't hijacked
  const hasModifier = Boolean(e.ctrlKey || e.altKey || e.metaKey || e.shiftKey);
  if (!hasModifier && (key.length === 1 || key === "Enter" || key === "Space" || key === "Backspace" || key === "Tab")) {
    return null;
  }

  const parts = [];
  if (e.ctrlKey) parts.push("Ctrl");
  if (e.altKey) parts.push("Alt");
  if (e.shiftKey) parts.push("Shift");
  if (e.metaKey) parts.push("Meta");
  parts.push(key);
  return parts.join("+");
}

/**
 * Returns true if the shortcut may conflict with Thunderbird's built-in "Send Now" shortcut.
 */
export function isThunderbirdSendConflict(shortcutStr) {
  const spec = parseShortcut(shortcutStr);
  if (!spec) return false;
  if (spec.key.toLowerCase() !== "enter") return false;
  // Ctrl+Enter (Windows/Linux) or Cmd+Enter (macOS), without Alt/Shift
  return (spec.ctrl || spec.meta) && !spec.alt && !spec.shift;
}

/**
 * Checks whether a KeyboardEvent matches the configured shortcut string.
 */
export function matchesShortcut(e, shortcutStr) {
  const spec = parseShortcut(shortcutStr);
  if (!spec || !e) return false;

  const eventKey = e.key === " " ? "Space" : e.key.length === 1 ? e.key.toUpperCase() : e.key;
  return (
    Boolean(e.ctrlKey) === spec.ctrl &&
    Boolean(e.altKey) === spec.alt &&
    Boolean(e.shiftKey) === spec.shift &&
    Boolean(e.metaKey) === spec.meta &&
    eventKey.toLowerCase() === spec.key.toLowerCase()
  );
}
