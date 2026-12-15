export const NATIVE_HOST_NAME = "com.tb_local_ai_writer.host";

export const PROVIDERS = [
  { id: "claude", label: "Claude", commandHint: "claude" },
  { id: "codex", label: "Codex", commandHint: "codex" },
  { id: "antigravity", label: "Antigravity", commandHint: "agy" },
];

export const OUTPUT_LANGUAGES = [
  { id: "ja", label: "日本語", promptName: "日本語" },
  { id: "en", label: "English（英語）", promptName: "English" },
  { id: "zh-CN", label: "中文（簡体字）", promptName: "Simplified Chinese (简体中文)" },
  { id: "zh-TW", label: "中文（繁体字）", promptName: "Traditional Chinese (繁體中文)" },
  { id: "ko", label: "한국어（韓国語）", promptName: "Korean (한국어)" },
  { id: "fr", label: "Français（フランス語）", promptName: "French (Français)" },
  { id: "de", label: "Deutsch（ドイツ語）", promptName: "German (Deutsch)" },
  { id: "es", label: "Español（スペイン語）", promptName: "Spanish (Español)" },
  { id: "custom", label: "その他（自由入力）", promptName: "" },
];

export const DEFAULT_SETTINGS = {
  provider: "claude",
  autoShowBar: true,
  autoShowReaderBar: true,
  generateShortcut: "Alt+Enter",
  defaultTone: "business", // business | polite | casual
  generateSubjectWhenEmpty: false,
  includeThreadHistory: true,
  maxThreadMessages: 5,
  maxContextChars: 6000,
  translateTargetLang: "ja",
  translateCustomLang: "",
  summarizeTargetLang: "ja", // "auto" or OUTPUT_LANGUAGES id
  summarizeCustomLang: "",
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
