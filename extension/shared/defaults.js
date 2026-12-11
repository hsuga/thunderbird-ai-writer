export const NATIVE_HOST_NAME = "com.tb_local_ai_writer.host";

export const PROVIDERS = [
  { id: "claude", label: "Claude", commandHint: "claude" },
  { id: "codex", label: "Codex", commandHint: "codex" },
  { id: "antigravity", label: "Antigravity", commandHint: "agy" },
];

export const DEFAULT_SETTINGS = {
  provider: "claude",
  autoShowBar: true,
  generateShortcut: "Alt+Enter",
  defaultTone: "business", // business | polite | casual
  generateSubjectWhenEmpty: false,
  includeThreadHistory: true,
  maxThreadMessages: 5,
  maxContextChars: 6000,
  timeoutSec: 120,
  senderNameHint: "",
  customSystemPrompt: "",
  cliConfigs: {
    claude: { customPath: "", model: "", extraArgs: "" },
    codex: { customPath: "", model: "", extraArgs: "" },
    antigravity: { customPath: "", model: "", extraArgs: "" },
  },
};

export function mergeSettings(stored = {}) {
  return {
    ...DEFAULT_SETTINGS,
    ...stored,
    cliConfigs: {
      claude: { ...DEFAULT_SETTINGS.cliConfigs.claude, ...(stored.cliConfigs?.claude || {}) },
      codex: { ...DEFAULT_SETTINGS.cliConfigs.codex, ...(stored.cliConfigs?.codex || {}) },
      antigravity: {
        ...DEFAULT_SETTINGS.cliConfigs.antigravity,
        ...(stored.cliConfigs?.antigravity || {}),
      },
    },
  };
}
