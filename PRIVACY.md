# Privacy Policy / プライバシーポリシー

**Local AI Mail Writer** (Thunderbird Extension)

## English

### 1. Overview
Local AI Mail Writer is a Thunderbird extension that assists users in drafting, replying to, and refining emails using **locally installed AI CLI tools** (Claude Code, OpenAI Codex, or Antigravity) via Thunderbird's Native Messaging API.

### 2. Data Accessed and Transmitted
When—and only when—you explicitly trigger email generation or refinement, the extension reads the following data from your current compose window:
- Your prompt/instructions entered in the AI bar
- Current draft text, recipients (`To`, `CC`), subject, and sender display name
- When replying or forwarding (if enabled in settings): the referenced email and recent thread history (`References` / `In-Reply-To`)

This data is passed over local standard I/O (`nativeMessaging`) to the local Native Messaging Host installed on your computer, which invokes the local AI CLI tool you selected.

### 3. External Services
- The extension itself **does not make any network requests**, **does not collect telemetry or analytics**, and **never sends your data to the developer's servers**.
- The local AI CLI tool you choose (`claude`, `codex`, or `agy`) communicates with its respective AI provider according to your own CLI configuration and that provider's privacy policy.

### 4. Local Storage
User preferences (selected CLI, shortcut key, custom CLI paths, prompt preferences) are stored locally in Thunderbird's `browser.storage.local`.

---

## 日本語

### 1. 概要
Local AI Mail Writer は、Thunderbird の Native Messaging 機能を通じて、ユーザーの端末にローカルインストールされた AI CLI ツール（Claude Code / OpenAI Codex / Antigravity）を呼び出し、メールの作成・返信・推敲を支援する拡張機能です。

### 2. 取得・受け渡しするデータ
ユーザーが AI 作成バーから生成・推敲を明示的に実行したときのみ、作成ウィンドウから以下の情報を取得します。
- AI 作成バーに入力した指示文
- 作成中の本文・宛先（To / CC）・件名・送信者名
- 返信・転送時（設定で有効な場合）：元メールおよび過去のやり取り（スレッド履歴）

これらの情報はローカル PC 上の Native Messaging Host に標準入出力経由で渡され、ユーザーが選択したローカル AI CLI ツールの入力として使用されます。

### 3. 外部送信・トラッキング
- 本拡張機能自体は**外部サーバーへの通信やトラッキング、アクセス解析を一切行いません**。開発者のサーバーへメール内容や個人情報が送信されることはありません。
- 選択されたローカル AI CLI（`claude` / `codex` / `agy`）から各 AI プロバイダへの通信は、ユーザーご自身の CLI 設定および各プロバイダのプライバシーポリシーに従って行われます。

### 4. ローカル保存
選択した CLI、ショートカットキー、カスタムパスなどの設定情報は、Thunderbird 内の `browser.storage.local` にのみ保存されます。
