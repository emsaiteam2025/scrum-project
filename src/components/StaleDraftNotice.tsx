"use client";
import { StaleDraftInfo } from '@/hooks/useAutoSave';

// 本機有一份沒存進雲端的草稿，但雲端在那之後又被寫過——套用它會蓋掉別人的成果，
// 所以直接忽略。使用者需要知道這件事，否則只會覺得「我上次改的又不見了」。
export default function StaleDraftNotice({
  info,
  onDismiss,
}: {
  info: StaleDraftInfo | null;
  onDismiss: () => void;
}) {
  if (!info) return null;

  const when = info.savedAt
    ? new Date(info.savedAt).toLocaleString('zh-TW', {
        month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit',
      })
    : '先前';

  return (
    <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[9999] max-w-[92vw] w-[min(560px,92vw)]">
      <div className="flex items-start gap-3 rounded-xl border border-[#d8c9a3] bg-[#fdf8ec] px-4 py-3 shadow-lg">
        <span className="text-lg leading-none mt-0.5">⚠️</span>
        <div className="flex-1 text-sm text-[#5A574E] leading-relaxed">
          <p className="font-bold text-[#8a6d3b]">已忽略一份過期的未儲存草稿</p>
          <p className="mt-1">
            這台裝置留有{when}沒儲存成功的變更，但雲端在那之後已被其他人更新。
            為避免蓋掉他人的內容，這份草稿沒有套用，畫面顯示的是雲端最新資料。
          </p>
        </div>
        <button
          onClick={onDismiss}
          className="text-[#b5a695] hover:text-[#5A574E] text-lg leading-none px-1"
          aria-label="關閉提示"
        >
          ×
        </button>
      </div>
    </div>
  );
}
