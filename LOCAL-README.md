# 本地部署版（不使用 Firebase / Vercel）

需求：Node.js 22.5 以上（使用內建 node:sqlite，不必安裝資料庫軟體）。

    npm install
    npm run build
    npm start -- -p 3033        # 或開發模式：npm run dev

- 資料庫：`data/scrum.db`（SQLite）。附件：`data/uploads/`。**備份只要複製整個 `data/` 資料夾**。
- 登入：Email + 密碼，網站上可自行「建立帳號」。session 金鑰自動產生在 `data/.auth-secret`，也可用環境變數 `AUTH_SECRET` 指定。
- 可用環境變數：`DATA_DIR`（資料夾位置）、`AUTH_SECRET`、`BLUEPRINT_*`、`LINE_*`、`CRON_SECRET`、`GEMINI/OPENAI` 金鑰（沿用原有 `.env.local`）。
- 舊資料匯入：`node scripts/import-firestore.mjs <Firestore 匯出資料夾> [uid=email:密碼:名稱 ...]`
  （本包已附匯入完成的 `data/scrum.db`，可直接使用。）
- 舊帳號：sprint 的擁有者以舊 Firebase uid 為準，匯入時已建立對應本地帳號。
  Email 由編輯紀錄推測的帳號預設密碼 `ChangeMe123`；其餘為 `old-xxxx@local.invalid` 占位帳號。
  請重新指定：`node scripts/import-firestore.mjs <資料夾> <uid>=<email>:<密碼>:<名稱>`（可重複執行，不會重複資料）。
- 與雲端版差異：即時同步改為每 3 秒輪詢；LINE 推播、AI 功能仍需伺服器能連外網。
