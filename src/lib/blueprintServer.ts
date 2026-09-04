// 呼叫系統藍圖（blueprint）整合口的共用部分。
//
// 為什麼要有伺服器端這一層、而不是讓瀏覽器直接打藍圖：
//   1. 金鑰不能出現在瀏覽器。整合金鑰是機器身分，放進前端等於公開。
//   2. 藍圖的 API 綁工作手冊 cookie，跨網域帶不過去；整合口才是給機器用的入口。
//   3. 這一層先驗 Firebase 登入，等於「要先是 scrum 的使用者」才讀得到藍圖內容。
//
// 藍圖跑在公司內網，對外靠 Tailscale Funnel（8443）。它掛掉、換網路、DNS 被下架
// 都是實際發生過的情況，所以這裡一律短逾時 + 明確錯誤，讓卡片能優雅降級成
// 「只顯示連結、暫時讀不到內容」，而不是整張卡片轉圈圈。

const TIMEOUT_MS = 8000;

export interface BlueprintNodeSummary {
  id: string;
  kind: string;
  title: string;
  path: string[];
  blockCount: number;
}

export interface BlueprintBlock {
  type: string;
  content: string;
}

export interface BlueprintNodeDetail {
  id: string;
  kind: string;
  title: string;
  phase: string;
  path: string[];
  blocks: BlueprintBlock[];
  updatedAt: string;
}

export class BlueprintUnavailable extends Error {}

function config() {
  const base = (process.env.BLUEPRINT_BASE_URL || '').replace(/\/+$/, '');
  const key = process.env.BLUEPRINT_INTEGRATION_KEY || '';
  return { base, key, configured: Boolean(base && key) };
}

export async function callBlueprint<T>(path: string, init?: RequestInit): Promise<T> {
  const { base, key, configured } = config();
  if (!configured) {
    throw new BlueprintUnavailable('尚未設定 BLUEPRINT_BASE_URL / BLUEPRINT_INTEGRATION_KEY');
  }
  let res: Response;
  try {
    res = await fetch(`${base}/blueprint/integration${path}`, {
      ...init,
      headers: {
        ...(init?.headers || {}),
        'x-blueprint-key': key,
      },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: 'no-store',
    });
  } catch {
    throw new BlueprintUnavailable('連不上系統藍圖');
  }
  if (res.status === 401 || res.status === 503) {
    // 這兩個是「設定問題」不是「使用者問題」：金鑰不一致，或藍圖那邊沒開整合口
    throw new BlueprintUnavailable('系統藍圖整合金鑰不正確或整合口未啟用');
  }
  if (!res.ok) {
    throw new BlueprintUnavailable(`系統藍圖回應 ${res.status}`);
  }
  return res.json() as Promise<T>;
}
