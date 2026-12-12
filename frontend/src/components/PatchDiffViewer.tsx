import { ChevronDown, ChevronRight, FileCode2, Play, Upload, Wrench } from 'lucide-react';
import { useMemo, useState } from 'react';
import { detectCmakeRequirement } from '../utils/cmakeDetector';

interface PatchDiffViewerProps {
  patchContent?: string;
  isColdBuild?: boolean;
  canOverride: boolean;
  onSubmitOverride: (patch: string, comment: string) => void;
}

interface ParsedHunkLine {
  type: 'hunk' | 'add' | 'del' | 'ctx';
  text: string;
}

interface FileDiffSection {
  path: string;
  status: 'M' | 'A' | 'D' | 'R';
  additions: number;
  deletions: number;
  lines: ParsedHunkLine[];
}

function parseMultiFileDiff(patchText: string): FileDiffSection[] {
  if (!patchText.trim()) return [];
  const rawLines = patchText.split(/\r?\n/);
  const sections: FileDiffSection[] = [];
  let current: FileDiffSection | null = null;

  const pushCurrent = () => {
    if (current) sections.push(current);
    current = null;
  };

  for (const line of rawLines) {
    const diffMatch = /^diff --git a\/(.+?) b\/(.+)$/.exec(line);
    if (diffMatch) {
      pushCurrent();
      current = {
        path: diffMatch[2],
        status: 'M',
        additions: 0,
        deletions: 0,
        lines: [],
      };
      continue;
    }

    if (!current) {
      current = {
        path: 'patch.diff',
        status: 'M',
        additions: 0,
        deletions: 0,
        lines: [],
      };
    }

    if (line.startsWith('new file mode')) {
      current.status = 'A';
      continue;
    }
    if (line.startsWith('deleted file mode')) {
      current.status = 'D';
      continue;
    }
    if (line.startsWith('rename from') || line.startsWith('rename to')) {
      current.status = 'R';
      continue;
    }
    if (line.startsWith('index ') || line.startsWith('--- ') || line.startsWith('+++ ')) {
      continue;
    }

    if (line.startsWith('@@')) {
      current.lines.push({ type: 'hunk', text: line });
    } else if (line.startsWith('+')) {
      current.additions += 1;
      current.lines.push({ type: 'add', text: line });
    } else if (line.startsWith('-')) {
      current.deletions += 1;
      current.lines.push({ type: 'del', text: line });
    } else {
      current.lines.push({ type: 'ctx', text: line });
    }
  }

  pushCurrent();
  return sections;
}

export function PatchDiffViewer({
  patchContent,
  isColdBuild,
  canOverride,
  onSubmitOverride,
}: PatchDiffViewerProps) {
  const [editing, setEditing] = useState(false);
  const [draftPatch, setDraftPatch] = useState(patchContent ?? '');
  const [comment, setComment] = useState('人工微调修复逻辑并触发编译复核');
  const [collapsedFiles, setCollapsedFiles] = useState<Record<string, boolean>>({});

  const activeText = editing ? draftPatch : (patchContent ?? '');
  const cmakeDecision = useMemo(
    () => detectCmakeRequirement(activeText, { isColdBuild: editing ? false : isColdBuild }),
    [activeText, editing, isColdBuild],
  );

  const fileSections = useMemo(() => parseMultiFileDiff(activeText), [activeText]);
  const totalStats = useMemo(
    () =>
      fileSections.reduce(
        (acc, sec) => ({
          adds: acc.adds + sec.additions,
          dels: acc.dels + sec.deletions,
        }),
        { adds: 0, dels: 0 },
      ),
    [fileSections],
  );

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setDraftPatch(reader.result);
      }
    };
    reader.readAsText(file);
  };

  const toggleCollapse = (path: string) => {
    setCollapsedFiles((prev) => ({ ...prev, [path]: !prev[path] }));
  };

  const scrollToFile = (path: string) => {
    setCollapsedFiles((prev) => ({ ...prev, [path]: false }));
    const el = document.getElementById(`diff-file-${encodeURIComponent(path)}`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  if (!patchContent && !editing) {
    return (
      <div className="rounded-lg border border-dashed border-zinc-300 bg-white p-10 text-center">
        <FileCode2 className="mx-auto h-7 w-7 text-zinc-300" />
        <p className="mt-2 text-xs font-medium text-zinc-600">当前步骤暂无代码补丁</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Top Toolbar: Summary + CMake chip + Edit button */}
      <div className="overflow-hidden rounded-lg border border-zinc-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 bg-zinc-50 px-3.5 py-2">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <FileCode2 className="h-3.5 w-3.5 text-zinc-500" />
            <span className="font-mono font-medium text-zinc-800">
              {editing ? '编辑补丁' : `变更文件 (${fileSections.length})`}
            </span>
            {!editing && (
              <span className="font-mono text-[11px] tabular-nums">
                <span className="text-emerald-700">+{totalStats.adds}</span>{' '}
                <span className="text-rose-700">-{totalStats.dels}</span>
              </span>
            )}
            <span
              title={cmakeDecision.reason}
              className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${
                cmakeDecision.needCmake
                  ? 'bg-amber-100/80 text-amber-800'
                  : 'bg-emerald-100/80 text-emerald-800'
              }`}
            >
              {cmakeDecision.needCmake
                ? `重跑 CMake · ~${cmakeDecision.estimatedMinutes}m`
                : `增量 Make · ~${cmakeDecision.estimatedMinutes}m`}
            </span>
          </div>

          {canOverride && (
            <div className="flex items-center gap-2">
              {!editing ? (
                <button
                  type="button"
                  onClick={() => {
                    setDraftPatch(patchContent ?? '');
                    setEditing(true);
                  }}
                  className="inline-flex items-center gap-1 rounded-md border border-zinc-300 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
                >
                  <Wrench className="h-3 w-3" />
                  <span>编辑补丁</span>
                </button>
              ) : (
                <>
                  <label className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-zinc-300 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50">
                    <Upload className="h-3 w-3" />
                    <span>导入 .patch</span>
                    <input
                      type="file"
                      accept=".patch,.diff,.txt"
                      onChange={handleFileUpload}
                      className="hidden"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => setEditing(false)}
                    className="rounded-md px-2.5 py-1 text-xs text-zinc-500 hover:bg-zinc-200/60"
                  >
                    取消
                  </button>
                </>
              )}
            </div>
          )}
        </div>

        {/* Multi-file quick jump index */}
        {!editing && fileSections.length > 1 && (
          <div className="flex flex-wrap items-center gap-1.5 border-t border-zinc-200 bg-white px-3.5 py-2">
            {fileSections.map((sec) => (
              <button
                key={sec.path}
                type="button"
                onClick={() => scrollToFile(sec.path)}
                className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-zinc-50 px-2 py-1 font-mono text-[11px] text-zinc-700 transition hover:border-zinc-300 hover:bg-zinc-100"
              >
                <span className="font-semibold text-zinc-500">{sec.status}</span>
                <span>{sec.path}</span>
                <span className="text-emerald-700 tabular-nums">+{sec.additions}</span>
                <span className="text-rose-700 tabular-nums">-{sec.deletions}</span>
              </button>
            ))}
          </div>
        )}

        {editing && (
          <div className="space-y-3 border-t border-zinc-200 p-3.5">
            <p className="text-[11px] text-zinc-500">{cmakeDecision.reason}</p>
            <textarea
              value={draftPatch}
              onChange={(e) => setDraftPatch(e.target.value)}
              rows={14}
              spellCheck={false}
              className="w-full rounded-md border border-zinc-300 bg-zinc-950 p-3 font-mono text-xs leading-5 text-zinc-100 focus:border-zinc-900 focus:outline-none"
              placeholder="粘贴 Unified Diff (.patch) 内容..."
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <input
                type="text"
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="填写修改说明..."
                className="min-w-[240px] flex-1 rounded-md border border-zinc-300 px-3 py-1.5 text-xs focus:border-zinc-900 focus:outline-none"
              />
              <button
                type="button"
                disabled={!draftPatch.trim()}
                onClick={() => {
                  onSubmitOverride(draftPatch, comment);
                  setEditing(false);
                }}
                className="inline-flex items-center gap-1.5 rounded-md bg-zinc-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5" />
                <span>应用并重新编译验证</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Per-File Diff Cards */}
      {!editing &&
        fileSections.map((sec) => {
          const isCollapsed = Boolean(collapsedFiles[sec.path]);
          return (
            <div
              key={sec.path}
              id={`diff-file-${encodeURIComponent(sec.path)}`}
              className="overflow-hidden rounded-lg border border-zinc-200 bg-white"
            >
              <button
                type="button"
                onClick={() => toggleCollapse(sec.path)}
                className="flex w-full items-center justify-between gap-2 border-b border-zinc-200 bg-zinc-50/90 px-3.5 py-2 text-left text-xs hover:bg-zinc-100/80"
              >
                <div className="flex items-center gap-2 font-mono">
                  {isCollapsed ? (
                    <ChevronRight className="h-3.5 w-3.5 text-zinc-400" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5 text-zinc-400" />
                  )}
                  <span className="rounded bg-zinc-200/80 px-1.5 py-0.5 text-[10px] font-semibold text-zinc-700">
                    {sec.status}
                  </span>
                  <span className="font-medium text-zinc-900">{sec.path}</span>
                </div>

                <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
                  <span className="text-emerald-700">+{sec.additions}</span>
                  <span className="text-rose-700">-{sec.deletions}</span>
                </div>
              </button>

              {!isCollapsed && (
                <div className="overflow-x-auto bg-white font-mono text-xs leading-6 tabular-nums">
                  {sec.lines.map((item, idx) => {
                    let rowClass = 'text-zinc-700';
                    if (item.type === 'hunk') rowClass = 'bg-sky-50/70 text-sky-700';
                    else if (item.type === 'add') rowClass = 'bg-emerald-50/90 text-emerald-950';
                    else if (item.type === 'del') rowClass = 'bg-rose-50/90 text-rose-950';

                    return (
                      <div key={idx} className={`flex border-b border-zinc-100/70 px-3 ${rowClass}`}>
                        <span className="w-8 shrink-0 select-none pr-3 text-right text-zinc-400">
                          {idx + 1}
                        </span>
                        <span className="whitespace-pre">{item.text || ' '}</span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
    </div>
  );
}
