# Thunderbird Local AI Mail Writer

ローカルの AI CLI（**Claude Code** / **OpenAI Codex** / **Antigravity (`agy`)**）を使って、Thunderbird のメール作成画面で Gmail の「文書作成サポート」のようにメールを作成・返信・推敲できる拡張機能です。API キー不要で、**Windows / macOS** の両方に対応しています。

## 主な機能

- **Gmail 風フローティング AI バー**: 作成画面下部にプロンプト入力欄を表示し、生成中アニメーション・停止ボタン・推敲（より丁寧に／カジュアルに／簡潔に／詳しく）・追加修正・元に戻す（Undo）・再生成に対応。
- **受信メールのワンタップ翻訳・要約**: 受信メール画面上部に「翻訳」「要約」のワンタップボタンを表示。設定画面で翻訳時・要約時それぞれの出力言語（日本語・英語・中国語・韓国語など／自由入力、要約は「元のメールと同じ言語」も選択可能）を設定でき、結果のコピー・再生成・折りたたみ・停止に対応。
- **ローカル CLI 切替**: バー上または設定画面から `Claude` / `Codex` / `Antigravity` をいつでも切り替え可能。
- **返信時の過去スレッド考慮**: 返信・転送時に元メールと過去のやり取り（`References` / `In-Reply-To` から辿れるスレッド履歴）を自動取得して AI に渡し、既存の引用文や署名を壊さずその上に返信文を挿入。
- **送信時クリーンアップ**: AI バーは Shadow DOM で `<body>` 外に隔離され、送信前フックでも二重で除去するため、送信メールに UI が混入しません。

## 前提条件

- Thunderbird 115 以降（128 ESR / 136+ 対応）
- Node.js 18 以降
- 利用したいローカル CLI のいずれか 1 つ以上がインストール・ログイン済みであること：
  - `claude` (Claude Code CLI)
  - `codex` (OpenAI Codex CLI)
  - `agy` (Antigravity CLI)

## セットアップ手順

### 1. Native Messaging Host の登録（初回のみ）

#### Windows (PowerShell)
```powershell
powershell -ExecutionPolicy Bypass -File .\install\install-windows.ps1
```

#### macOS (Terminal)
```bash
chmod +x ./install/install-macos.sh
./install/install-macos.sh
```

### 2. Thunderbird への拡張機能インストール

1. パッケージをビルドします（既に `dist/thunderbird-local-ai-writer.xpi` がある場合はスキップ可能）：
   ```bash
   node scripts/build-xpi.mjs
   ```
2. Thunderbird を開き、**アドオンとテーマ** → 右上の歯車アイコン → **ファイルからアドオンをインストール** を選択します。
3. `dist/thunderbird-local-ai-writer.xpi` を選択してインストールします。
   - ※開発・デバッグ時は「アドオンをデバッグ」→「一時的なアドオンを読み込む」から `extension/manifest.json` を直接読み込むこともできます。

### 3. 動作確認

1. Thunderbird のアドオン設定画面（**Local AI Mail Writer** の「設定」）を開きます。
2. **「接続＆CLI検出テストを実行」** をクリックし、Native Host との接続と各 CLI の検出状況を確認します。
3. メール作成画面（新規作成または返信）を開き、下部のバーに指示を入力して `Alt+Enter`（Mac は `Option+Enter`、設定画面で自由に変更可能）または ↑ ボタンで生成します。

## テストとビルド

```bash
npm test
npm run build
```

## アンインストール

- Windows: `powershell -ExecutionPolicy Bypass -File .\install\uninstall-windows.ps1`
- macOS: `./install/uninstall-macos.sh`
