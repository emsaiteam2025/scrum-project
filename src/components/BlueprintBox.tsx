"use client";
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Network, X, Plus, ExternalLink, ChevronDown, Loader2, Search, AlertTriangle } from 'lucide-react';
import type { BlueprintRef } from '@/lib/taskTypes';
import { auth } from '@/lib/firebase';

// 藍圖節點的網頁位置。點過去是「在藍圖裡開啟」，走的是使用者自己的工作手冊登入，
// 跟卡片內嵌預覽（伺服器端金鑰）是兩條不同的路——預覽讀不到時連結仍然有效。
const WEB_BASE = process.env.NEXT_PUBLIC_BLUEPRINT_WEB_URL || '';
const nodeUrl = (nodeId: string) => (WEB_BASE ? `${WEB_BASE.replace(/\/+$/, '')}/blueprint#${encodeURIComponent(nodeId)}` : '');

const KIND_LABEL: Record<string, string> = {
  system: '系統', module: '模組', feature: '功能', detail: '細節',
};

const BLOCK_LABEL: Record<string, string> = {
  text: '文字說明', mermaid: '流程圖／架構圖', matrix: '使用者故事矩陣',
  todo: '待辦事項', done: '已完成',
};

async function authHeader(): Promise<Record<string, string>> {
  try {
    const token = await auth.currentUser?.getIdToken();
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch {
    return {};
  }
}

interface NodeSummary {
  id: string; kind: string; title: string; path: string[]; blockCount: number;
}
interface NodeDetail {
  id: string; kind: string; title: string; phase: string; path: string[];
  blocks: { type: string; content: string }[]; updatedAt: string;
}

// 節點清單整個應用共用一份：同一頁上有幾十張卡片，各自去抓等於把藍圖打爆。
// 也刻意不放進 React state——挑選器是開啟時才掛載的，放模組層才活得比元件久。
let treeCache: { at: number; nodes: NodeSummary[] } | null = null;
let treeInflight: Promise<NodeSummary[]> | null = null;
const TREE_TTL = 5 * 60 * 1000;

async function loadTree(): Promise<NodeSummary[]> {
  if (treeCache && Date.now() - treeCache.at < TREE_TTL) return treeCache.nodes;
  if (treeInflight) return treeInflight;
  treeInflight = (async () => {
    const res = await fetch('/api/blueprint/tree', { headers: await authHeader() });
    if (!res.ok) {
      const body = await res.json().catch(() => null);
      throw new Error(body?.error || '讀取系統藍圖失敗');
    }
    const data = await res.json();
    treeCache = { at: Date.now(), nodes: data.nodes || [] };
    return treeCache.nodes;
  })();
  try {
    return await treeInflight;
  } finally {
    treeInflight = null;
  }
}

// Markdown 只在真的要顯示內容時才載入，不讓它進到首屏 bundle。
let mdInstance: { render: (s: string) => string } | null = null;
async function renderMarkdown(src: string): Promise<string> {
  if (!mdInstance) {
    const MarkdownIt = (await import('markdown-it')).default;
    // html:false —— 內容雖然來自公司內部藍圖，仍然不讓原始 HTML 直接進 DOM
    mdInstance = new MarkdownIt({ html: false, linkify: true, breaks: true });
  }
  return mdInstance.render(src || '');
}

/* ------------------------------------------------------------------ */
/* 挑選器                                                              */
/* ------------------------------------------------------------------ */

function NodePicker({ chosen, onPick, onClose }: {
  chosen: string[];
  onPick: (n: NodeSummary) => void;
  onClose: () => void;
}) {
  const [nodes, setNodes] = useState<NodeSummary[] | null>(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [mounted, setMounted] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    let alive = true;
    loadTree()
      .then(ns => { if (alive) setNodes(ns); })
      .catch(e => { if (alive) setError(e.message || '讀取失敗'); });
    inputRef.current?.focus();
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // 搜尋比對整條路徑而不只是標題：「排路線」在好幾個系統底下都可能存在，
  // 打「RWS 排路線」要找得到才有用。
  const filtered = useMemo(() => {
    if (!nodes) return [];
    const terms = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (terms.length === 0) return nodes;
    return nodes.filter(n => {
      const hay = [...n.path, KIND_LABEL[n.kind] || n.kind].join(' ').toLowerCase();
      return terms.every(t => hay.includes(t));
    });
  }, [nodes, q]);

  if (!mounted) return null;

  // 必須 portal 到 body：任務卡有 hover:-translate-y-[1px]，而任何非 none 的
  // transform 都會成為 position:fixed 子元素的定位基準——挑選器會被縮進卡片框內，
  // 只剩卡片那麼寬、露出兩三筆就被切掉（AttachmentViewer 踩過同一個坑）。
  return createPortal(
    <div
      className="fixed inset-0 z-[100] bg-black/40 flex items-start justify-center p-4 pt-[8vh]"
      onClick={onClose}
      onDragStart={e => e.stopPropagation()}
    >
      <div
        className="bg-white border border-[#E9E5DA] rounded-xl shadow-2xl w-full max-w-2xl h-[min(560px,80vh)] flex flex-col overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 px-4 py-3 border-b border-[#E9E5DA] bg-[#F6F3EB]">
          <Network size={15} strokeWidth={1.75} className="text-[#467386]" />
          <span className="text-sm font-semibold text-[#1F1D17]">從系統藍圖挑選</span>
          <button onClick={onClose} className="ml-auto text-[#8B887E] hover:text-[#1F1D17] p-1 rounded-md hover:bg-[#E9E5DA]">
            <X size={14} strokeWidth={1.75} />
          </button>
        </div>

        <div className="px-4 py-2 border-b border-[#E9E5DA]">
          <div className="flex items-center gap-2 bg-[#F6F3EB] border border-[#E9E5DA] rounded-lg px-2.5 py-1.5">
            <Search size={13} strokeWidth={1.75} className="text-[#8B887E] flex-shrink-0" />
            <input
              ref={inputRef}
              value={q}
              onChange={e => setQ(e.target.value)}
              placeholder="搜尋系統／模組／功能名稱…"
              className="bg-transparent text-sm text-[#1F1D17] flex-1 outline-none placeholder:text-[#B5B2A6]"
            />
          </div>
        </div>

        <div className="overflow-y-auto flex-1">
          {error && (
            <div className="p-4 text-xs text-[#B8543C] flex items-start gap-2">
              <AlertTriangle size={14} strokeWidth={1.75} className="flex-shrink-0 mt-0.5" />
              <div>
                {error}
                <div className="text-[#8B887E] mt-1">系統藍圖可能未啟動或不在連線範圍內，稍後再試。</div>
              </div>
            </div>
          )}
          {!error && nodes === null && (
            <div className="p-6 flex items-center justify-center text-[#8B887E] text-xs gap-2">
              <Loader2 size={14} className="animate-spin" /> 載入藍圖目錄…
            </div>
          )}
          {nodes !== null && filtered.length === 0 && (
            <div className="p-6 text-center text-xs text-[#8B887E]">沒有符合的節點</div>
          )}
          {filtered.map(n => {
            const already = chosen.includes(n.id);
            // 沒在搜尋時按層級縮排，讓這份扁平清單讀起來仍像藍圖的目錄。
            // 搜尋時不縮排：結果本來就跨層，縮排只會讓長短不一的路徑更難掃。
            const indent = q.trim() ? 0 : Math.max(0, n.path.length - 1) * 14;
            return (
              <button
                key={n.id}
                disabled={already}
                onClick={() => { onPick(n); onClose(); }}
                style={{ paddingLeft: 16 + indent }}
                className={`w-full text-left pr-4 py-2.5 border-b border-[#F1EEE6] transition-colors ${
                  already ? 'opacity-40 cursor-default' : 'hover:bg-[#F6F3EB]'
                }`}
              >
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#E4EAEE] text-[#467386] flex-shrink-0">
                    {KIND_LABEL[n.kind] || n.kind}
                  </span>
                  <span className="text-sm text-[#1F1D17] font-medium break-words">{n.title}</span>
                  {n.blockCount === 0 && (
                    <span className="text-[10px] text-[#B8893A] bg-[#F0E4C9] px-1.5 py-0.5 rounded flex-shrink-0">尚無內容</span>
                  )}
                  {already && <span className="text-[10px] text-[#8B887E] ml-auto flex-shrink-0">已加入</span>}
                </div>
                {n.path.length > 1 && (
                  <div className="text-[11px] text-[#8B887E] mt-0.5 break-words">{n.path.slice(0, -1).join(' › ')}</div>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </div>,
    document.body
  );
}

/* ------------------------------------------------------------------ */
/* 單一節點的內容預覽                                                   */
/* ------------------------------------------------------------------ */

function NodeContent({ detail }: { detail: NodeDetail }) {
  const [html, setHtml] = useState<{ type: string; body: string }[] | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      const out: { type: string; body: string }[] = [];
      for (const b of detail.blocks) {
        // 流程圖不在這裡畫：mermaid 是個大套件，為了 Sprint 卡片上的預覽把它整包
        // 拉進 scrum 不划算。顯示成程式碼並提示到藍圖看圖即可。
        out.push({ type: b.type, body: b.type === 'mermaid' ? '' : await renderMarkdown(b.content) });
      }
      if (alive) setHtml(out);
    })();
    return () => { alive = false; };
  }, [detail]);

  if (detail.blocks.length === 0) {
    return <div className="text-xs text-[#8B887E] px-3 py-2">這個節點在藍圖裡還沒有內容。</div>;
  }
  if (!html) {
    return <div className="text-xs text-[#8B887E] px-3 py-2 flex items-center gap-2"><Loader2 size={12} className="animate-spin" /> 載入中…</div>;
  }

  return (
    <div className="flex flex-col gap-2 px-3 pb-3">
      {detail.blocks.map((b, i) => (
        <div key={i} className="bg-[#FBFAF6] border border-[#E9E5DA] rounded-lg p-3">
          <div className="text-[10px] font-semibold text-[#8B887E] mb-1.5">{BLOCK_LABEL[b.type] || b.type}</div>
          {b.type === 'mermaid' ? (
            <div className="text-xs text-[#8B887E]">
              這是一張流程圖／架構圖，請
              {nodeUrl(detail.id) ? (
                <a href={nodeUrl(detail.id)} target="_blank" rel="noopener noreferrer" className="text-[#467386] underline mx-1">在藍圖開啟</a>
              ) : <span className="mx-1">到系統藍圖</span>}
              檢視。
            </div>
          ) : (
            <div
              className="bp-md text-xs text-[#1F1D17] leading-relaxed break-words"
              dangerouslySetInnerHTML={{ __html: html[i]?.body || '' }}
            />
          )}
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 主元件                                                              */
/* ------------------------------------------------------------------ */

export interface BlueprintBoxProps {
  refs: BlueprintRef[];
  addedBy: string;
  onChange: (next: BlueprintRef[]) => void;
  readOnly?: boolean;
  /** 緊湊模式：用於子任務列 */
  compact?: boolean;
}

export default function BlueprintBox({ refs, addedBy, onChange, readOnly, compact }: BlueprintBoxProps) {
  const list = refs || [];
  const [picking, setPicking] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [details, setDetails] = useState<Record<string, NodeDetail>>({});
  const [missing, setMissing] = useState<string[]>([]);
  const [loadErr, setLoadErr] = useState('');
  const [loadingId, setLoadingId] = useState<string | null>(null);

  // 內容只在使用者真的展開時才抓。一個 Sprint 上百張卡片，開頁就全抓等於
  // 每次進 backlog 都對藍圖打幾百個請求，而多數卡片根本不會被展開。
  const fetchDetail = useCallback(async (nodeId: string) => {
    if (details[nodeId]) return;
    setLoadingId(nodeId);
    setLoadErr('');
    try {
      const res = await fetch('/api/blueprint/nodes', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(await authHeader()) },
        body: JSON.stringify({ ids: [nodeId] }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.error || '讀取失敗');
      const got: NodeDetail[] = body?.nodes || [];
      if (got.length > 0) {
        setDetails(prev => ({ ...prev, [got[0].id]: got[0] }));
      }
      if ((body?.missing || []).includes(nodeId)) {
        setMissing(prev => (prev.includes(nodeId) ? prev : [...prev, nodeId]));
      }
    } catch (e) {
      setLoadErr(e instanceof Error ? e.message : '讀取失敗');
    } finally {
      setLoadingId(null);
    }
  }, [details]);

  const toggle = (nodeId: string) => {
    if (expanded === nodeId) { setExpanded(null); return; }
    setExpanded(nodeId);
    fetchDetail(nodeId);
  };

  const add = (n: NodeSummary) => {
    onChange([...list, {
      nodeId: n.id, title: n.title, path: n.path, kind: n.kind,
      addedBy, addedAt: Date.now(),
    }]);
  };

  const remove = (nodeId: string) => {
    onChange(list.filter(r => r.nodeId !== nodeId));
    if (expanded === nodeId) setExpanded(null);
  };

  if (readOnly && list.length === 0) return null;

  return (
    <div className={compact ? 'mt-1' : 'mt-2'} onDragStart={e => e.stopPropagation()}>
      <div className="flex items-center gap-1.5 flex-wrap">
        {list.length > 0 && (
          <span className="text-[10px] text-[#8B887E] flex items-center gap-1">
            <Network size={11} strokeWidth={1.75} className="text-[#467386]" />
            系統藍圖
          </span>
        )}
        {!readOnly && (
          <button
            onClick={() => setPicking(true)}
            className="text-[10px] text-[#467386] hover:text-[#1F1D17] border border-[#D8E0E5] hover:border-[#467386] bg-[#F4F7F9] px-1.5 py-0.5 rounded-md flex items-center gap-1 transition-colors"
            title="把這張卡片的執行細節連到系統藍圖的節點"
          >
            <Plus size={10} strokeWidth={2} />
            {list.length === 0 ? '連結系統藍圖' : '再連一個'}
          </button>
        )}
      </div>

      {list.length > 0 && (
        <div className="mt-1 flex flex-col gap-1">
          {list.map(r => {
            const gone = missing.includes(r.nodeId);
            const detail = details[r.nodeId];
            const open = expanded === r.nodeId;
            const url = nodeUrl(r.nodeId);
            return (
              <div key={r.nodeId} className="border border-[#E4EAEE] bg-[#F9FBFC] rounded-lg overflow-hidden">
                <div className="flex items-start gap-1.5 px-2 py-1.5">
                  <button
                    onClick={() => toggle(r.nodeId)}
                    className="flex-1 min-w-0 text-left flex items-start gap-1.5 group"
                    title="展開看藍圖裡寫的細節"
                  >
                    <ChevronDown
                      size={12}
                      strokeWidth={2}
                      className={`text-[#8B887E] flex-shrink-0 mt-0.5 transition-transform ${open ? 'rotate-0' : '-rotate-90'}`}
                    />
                    <span className="min-w-0">
                      <span className="text-xs font-medium text-[#1F1D17] group-hover:text-[#467386] break-words">
                        {(detail?.title) || r.title}
                      </span>
                      {gone && (
                        <span className="text-[10px] text-[#B8543C] bg-[#F0DDD3] px-1 py-0.5 rounded ml-1">節點已不存在</span>
                      )}
                      <span className="block text-[10px] text-[#8B887E] break-words">
                        {((detail?.path) || r.path || []).slice(0, -1).join(' › ') || (KIND_LABEL[r.kind || ''] || '')}
                      </span>
                    </span>
                  </button>
                  {url && (
                    <a
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={e => e.stopPropagation()}
                      className="text-[#8B887E] hover:text-[#467386] p-1 rounded-md hover:bg-[#E4EAEE] flex-shrink-0"
                      title="在系統藍圖開啟"
                    >
                      <ExternalLink size={12} strokeWidth={1.75} />
                    </a>
                  )}
                  {!readOnly && (
                    <button
                      onClick={() => remove(r.nodeId)}
                      className="text-[#8B887E] hover:text-[#B8543C] p-1 rounded-md hover:bg-[#F0DDD3] flex-shrink-0"
                      title="移除這個連結（只解除關聯，不會動到藍圖內容）"
                    >
                      <X size={12} strokeWidth={1.75} />
                    </button>
                  )}
                </div>

                {open && (
                  <div className="border-t border-[#E4EAEE]">
                    {loadingId === r.nodeId && (
                      <div className="text-xs text-[#8B887E] px-3 py-2 flex items-center gap-2">
                        <Loader2 size={12} className="animate-spin" /> 讀取藍圖內容…
                      </div>
                    )}
                    {loadErr && loadingId !== r.nodeId && !detail && (
                      <div className="text-xs text-[#B8543C] px-3 py-2">
                        {loadErr}
                        {url && <>（可先<a href={url} target="_blank" rel="noopener noreferrer" className="underline mx-1">直接到藍圖看</a>）</>}
                      </div>
                    )}
                    {gone && !detail && (
                      <div className="text-xs text-[#8B887E] px-3 py-2">
                        這個節點在藍圖裡已被刪除或搬走，請移除連結後重新挑一個。
                      </div>
                    )}
                    {detail && (
                      <>
                        <NodeContent detail={detail} />
                        {detail.updatedAt && (
                          <div className="text-[10px] text-[#B5B2A6] px-3 pb-2">
                            藍圖最後更新：{detail.updatedAt.slice(0, 10)}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {picking && (
        <NodePicker
          chosen={list.map(r => r.nodeId)}
          onPick={add}
          onClose={() => setPicking(false)}
        />
      )}
    </div>
  );
}
