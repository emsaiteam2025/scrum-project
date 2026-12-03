// 判斷 API Key 屬於哪一家。
// Gemini 的金鑰格式不只一種（舊版 AIza…、新版 AQ.…），無法靠開頭辨識；
// OpenAI 金鑰則一律是 sk- 開頭（含 sk-proj-），所以反過來判斷：非 sk- 就當 Gemini。
export const isGeminiKey = (key: string) => !key.startsWith('sk-');
