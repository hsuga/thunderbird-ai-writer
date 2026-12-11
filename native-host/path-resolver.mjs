import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const CLI_DEFS = {
  claude: {
    names: ["claude"],
    windowsPaths: (home, env) => [
      path.join(home, ".local", "bin", "claude.exe"),
      path.join(home, ".local", "bin", "claude.cmd"),
      path.join(env.APPDATA || "", "npm", "claude.cmd"),
      path.join(env.LOCALAPPDATA || "", "Programs", "claude", "claude.exe"),
    ],
    macPaths: (home) => [
      path.join(home, ".local", "bin", "claude"),
      "/opt/homebrew/bin/claude",
      "/usr/local/bin/claude",
      path.join(home, ".npm-global", "bin", "claude"),
    ],
  },
  codex: {
    names: ["codex"],
    windowsPaths: (home, env) => [
      path.join(env.LOCALAPPDATA || "", "OpenAI", "Codex", "codex.exe"),
      path.join(env.APPDATA || "", "npm", "codex.cmd"),
      path.join(home, ".local", "bin", "codex.exe"),
      path.join(home, ".local", "bin", "codex.cmd"),
    ],
    macPaths: (home) => [
      "/opt/homebrew/bin/codex",
      "/usr/local/bin/codex",
      path.join(home, ".local", "bin", "codex"),
      path.join(home, ".npm-global", "bin", "codex"),
    ],
  },
  antigravity: {
    names: ["agy"],
    windowsPaths: (home, env) => [
      path.join(env.LOCALAPPDATA || "", "agy", "bin", "agy.exe"),
      path.join(env.LOCALAPPDATA || "", "Programs", "antigravity", "bin", "agy.exe"),
      path.join(home, ".local", "bin", "agy.exe"),
      path.join(env.APPDATA || "", "npm", "agy.cmd"),
    ],
    macPaths: (home) => [
      "/opt/homebrew/bin/agy",
      "/usr/local/bin/agy",
      path.join(home, ".local", "bin", "agy"),
      "/Applications/Antigravity.app/Contents/Resources/app/bin/agy",
    ],
  },
};

function isExecutableFile(filePath, platform = process.platform) {
  if (!filePath) return false;
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile()) return false;
    if (platform === "win32") {
      return true;
    }
    fs.accessSync(filePath, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function getNvmBinDirs(home, platform = process.platform) {
  const dirs = [];
  if (platform !== "win32") {
    const nvmVersions = path.join(home, ".nvm", "versions", "node");
    try {
      const entries = fs.readdirSync(nvmVersions).sort().reverse();
      for (const entry of entries) {
        dirs.push(path.join(nvmVersions, entry, "bin"));
      }
    } catch {
      // ignore
    }
  }
  return dirs;
}

export function getAugmentedSearchDirs(platform = process.platform, env = process.env, home = os.homedir()) {
  const delimiter = platform === "win32" ? ";" : ":";
  const pathEnv = env.PATH || env.Path || "";
  const rawDirs = pathEnv.split(delimiter).filter(Boolean);

  const extraDirs =
    platform === "win32"
      ? [
          path.join(home, ".local", "bin"),
          path.join(env.LOCALAPPDATA || "", "agy", "bin"),
          path.join(env.LOCALAPPDATA || "", "OpenAI", "Codex"),
          path.join(env.APPDATA || "", "npm"),
          "C:\\nvm4w\\nodejs",
          "C:\\Program Files\\nodejs",
        ]
      : [
          "/opt/homebrew/bin",
          "/usr/local/bin",
          path.join(home, ".local", "bin"),
          path.join(home, ".npm-global", "bin"),
          path.join(home, ".volta", "bin"),
          path.join(home, ".asdf", "shims"),
          ...getNvmBinDirs(home, platform),
          "/usr/bin",
          "/bin",
        ];

  const seen = new Set();
  const result = [];
  for (const dir of [...rawDirs, ...extraDirs]) {
    if (!dir) continue;
    const normalized = platform === "win32" ? dir.toLowerCase() : dir;
    if (!seen.has(normalized)) {
      seen.add(normalized);
      result.push(dir);
    }
  }
  return result;
}

export function buildAugmentedEnv(platform = process.platform, env = process.env, home = os.homedir()) {
  const delimiter = platform === "win32" ? ";" : ":";
  const dirs = getAugmentedSearchDirs(platform, env, home);
  const nextEnv = { ...env };
  const pathKey = platform === "win32" && "Path" in nextEnv && !("PATH" in nextEnv) ? "Path" : "PATH";
  nextEnv[pathKey] = dirs.join(delimiter);
  return nextEnv;
}

/**
 * Resolves the executable path for a provider ('claude' | 'codex' | 'antigravity').
 */
export function resolveCliPath(provider, customPath = "", options = {}) {
  const platform = options.platform || process.platform;
  const env = options.env || process.env;
  const home = options.home || os.homedir();

  if (customPath && customPath.trim()) {
    const trimmed = customPath.trim().replace(/^["']|["']$/g, "");
    const expanded = trimmed.startsWith("~/") ? path.join(home, trimmed.slice(2)) : trimmed;
    if (isExecutableFile(expanded, platform)) {
      return { found: true, path: expanded, source: "custom" };
    }
    return {
      found: false,
      path: expanded,
      source: "custom",
      error: `指定されたパスが見つからないか実行できません: ${expanded}`,
    };
  }

  const def = CLI_DEFS[provider];
  if (!def) {
    return { found: false, path: null, source: "unknown", error: `未対応のプロバイダです: ${provider}` };
  }

  // 1. Check known OS-specific installation paths first
  const knownPaths = platform === "win32" ? def.windowsPaths(home, env) : def.macPaths(home);
  for (const candidate of knownPaths) {
    if (isExecutableFile(candidate, platform)) {
      return { found: true, path: candidate, source: "known" };
    }
  }

  // 2. Search augmented PATH directories
  const searchDirs = getAugmentedSearchDirs(platform, env, home);
  const exts = platform === "win32" ? [".exe", ".cmd", ".bat", ""] : [""];
  for (const dir of searchDirs) {
    for (const name of def.names) {
      for (const ext of exts) {
        const candidate = path.join(dir, name + ext);
        if (isExecutableFile(candidate, platform)) {
          return { found: true, path: candidate, source: "path" };
        }
      }
    }
  }

  return {
    found: false,
    path: null,
    source: "none",
    error: `${provider} の CLI (${def.names.join(" / ")}) が見つかりませんでした。設定画面でパスを指定するか、CLIをインストールしてください。`,
  };
}

export function detectAllClis(customPaths = {}, options = {}) {
  return {
    claude: resolveCliPath("claude", customPaths.claude || "", options),
    codex: resolveCliPath("codex", customPaths.codex || "", options),
    antigravity: resolveCliPath("antigravity", customPaths.antigravity || "", options),
  };
}
