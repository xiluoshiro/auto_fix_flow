import { Check, Copy, Search, Terminal } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { LogLine } from '../types/pipeline';

interface LogViewerProps {
  logs: LogLine[];
  stageTitle: string;
}

const LEVEL_FILTERS: Array<'ALL' | LogLine['level']> = [
  'ALL',
  'ERROR',
  'GDB',
  'MAKE',
  'CI',
  'HUMAN',
];

const LEVEL_COLOR: Record<LogLine['level'], string> = {
  INFO: 'text-zinc-200',
  WARN: 'text-amber-300',
  ERROR: 'text-rose-400 font-semibold',
  GDB: 'text-cyan-300',
  MAKE: 'text-emerald-300',
  CI: 'text-sky-300',
  HUMAN: 'text-amber-200 bg-amber-950/60 px-1 rounded',
};

export function LogViewer({ logs, stageTitle }: LogViewerProps) {
  const [filterLevel, setFilterLevel] = useState<'ALL' | LogLine['level']>('ALL');
  const [search, setSearch] = useState('');
  const [autoScroll, setAutoScroll] = useState(true);
  const [copied, setCopied] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((line) => {
      if (filterLevel !== 'ALL' && line.level !== filterLevel) return false;
      if (q && !line.text.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [logs, filterLevel, search]);

  useEffect(() => {
    if (autoScroll) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [filtered.length, autoScroll]);

  const handleCopy = async () => {
    const text = filtered.map((l) => `${l.ts} [${l.level}] ${l.text}`).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard may be blocked in insecure context
    }
  };

  return (
    <div className="flex flex-col overflow-hidden rounded-lg border border-zinc-800 bg-zinc-950 text-zinc-100">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 bg-zinc-900 px-3 py-2">
        <div className="flex items-center gap-2 text-xs font-medium text-zinc-300">
          <Terminal className="h-3.5 w-3.5 text-zinc-400" />
          <span>执行日志 · {stageTitle}</span>
          <span className="font-mono text-[11px] text-zinc-500 tabular-nums">
            ({filtered.length})
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-0.5 rounded-md bg-zinc-800 p-0.5">
            {LEVEL_FILTERS.map((lv) => (
              <button
                key={lv}
                type="button"
                onClick={() => setFilterLevel(lv)}
                className={`rounded px-2 py-0.5 text-[11px] font-medium transition ${
                  filterLevel === lv
                    ? 'bg-zinc-600 text-white'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {lv === 'ALL' ? '全部' : lv}
              </button>
            ))}
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="过滤关键字..."
              className="w-36 rounded-md border border-zinc-700 bg-zinc-800 py-1 pl-7 pr-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-zinc-500 focus:outline-none"
            />
          </div>

          <label className="flex cursor-pointer items-center gap-1 text-[11px] text-zinc-400">
            <input
              type="checkbox"
              checked={autoScroll}
              onChange={(e) => setAutoScroll(e.target.checked)}
              className="rounded border-zinc-600 bg-zinc-800 text-zinc-400"
            />
            <span>自动滚动</span>
          </label>

          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2 py-1 text-[11px] text-zinc-300 hover:bg-zinc-700"
          >
            {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
            <span>{copied ? '已复制' : '复制'}</span>
          </button>
        </div>
      </div>

      <div className="max-h-[460px] min-h-[260px] overflow-y-auto p-3 font-mono text-xs leading-6 tabular-nums">
        {filtered.length === 0 ? (
          <div className="py-12 text-center text-zinc-500">暂无匹配日志</div>
        ) : (
          filtered.map((line, i) => (
            <div key={line.id} className="flex gap-3 rounded px-1.5 hover:bg-zinc-900">
              <span className="w-7 shrink-0 select-none text-right text-zinc-600">{i + 1}</span>
              <span className="shrink-0 text-zinc-500">{line.ts}</span>
              <span className="w-14 shrink-0 text-zinc-400">[{line.level}]</span>
              <span className={`break-all ${LEVEL_COLOR[line.level]}`}>{line.text}</span>
            </div>
          ))
        )}
        <div ref={bottomRef} />
      </div>
    </div>
  );
}
