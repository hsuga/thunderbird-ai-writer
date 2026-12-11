import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_GENERATE_SHORTCUT,
  displayShortcut,
  eventToShortcutString,
  isThunderbirdSendConflict,
  matchesShortcut,
  parseShortcut,
} from "../extension/shared/shortcut.js";

test("parseShortcut and displayShortcut handle OS differences and disabled state", () => {
  assert.deepEqual(parseShortcut(DEFAULT_GENERATE_SHORTCUT), {
    ctrl: false,
    alt: true,
    shift: false,
    meta: false,
    key: "Enter",
  });

  assert.equal(displayShortcut("Alt+Enter", false), "Alt + Enter");
  assert.equal(displayShortcut("Alt+Enter", true), "Option + Enter");
  assert.equal(displayShortcut("Meta+Shift+G", true), "Shift + Cmd + G");
  assert.equal(displayShortcut("", false), "無効");
});

test("isThunderbirdSendConflict detects Ctrl+Enter and Cmd+Enter but allows Alt+Enter and Ctrl+Shift+Enter", () => {
  assert.equal(isThunderbirdSendConflict("Ctrl+Enter"), true);
  assert.equal(isThunderbirdSendConflict("Meta+Enter"), true);
  assert.equal(isThunderbirdSendConflict("Alt+Enter"), false);
  assert.equal(isThunderbirdSendConflict("Ctrl+Shift+Enter"), false);
  assert.equal(isThunderbirdSendConflict(""), false);
});

test("eventToShortcutString captures valid shortcuts and ignores plain Enter or bare modifiers", () => {
  assert.equal(
    eventToShortcutString({ key: "Enter", altKey: true, ctrlKey: false, shiftKey: false, metaKey: false }),
    "Alt+Enter"
  );
  assert.equal(
    eventToShortcutString({ key: "Enter", altKey: false, ctrlKey: false, shiftKey: false, metaKey: false }),
    null
  );
  assert.equal(
    eventToShortcutString({ key: "Control", altKey: false, ctrlKey: true, shiftKey: false, metaKey: false }),
    null
  );
  assert.equal(
    eventToShortcutString({ key: "g", altKey: true, ctrlKey: false, shiftKey: true, metaKey: false }),
    "Alt+Shift+G"
  );
});

test("matchesShortcut accurately matches KeyboardEvent against configured shortcut", () => {
  const altEnter = { key: "Enter", altKey: true, ctrlKey: false, shiftKey: false, metaKey: false };
  const ctrlEnter = { key: "Enter", altKey: false, ctrlKey: true, shiftKey: false, metaKey: false };

  assert.equal(matchesShortcut(altEnter, "Alt+Enter"), true);
  assert.equal(matchesShortcut(ctrlEnter, "Alt+Enter"), false);
  assert.equal(matchesShortcut(altEnter, ""), false);
});
