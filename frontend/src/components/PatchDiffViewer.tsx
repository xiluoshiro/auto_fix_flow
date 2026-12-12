import { FileCode2, Play, Upload, Wrench } from 'lucide-react';
import { useMemo, useState } from 'react';
import { detectCmakeRequirement } from '../utils/cmakeDetector';

interface PatchDiffViewerProps {
  patchContent?: string;
  isColdBuild?: boolean;
  canOverride: boolean;
  onSubmitOverride: (patch: string, comment: string) => void;
}

interface ParsedHunkLine {
  type: 'meta' | 'hunk' | 'add' | 'del' | 'ctx';
  text: string;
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

  const activeText = editing ? draftPatch : (patchContent ?? '');
  const cmakeDecision = useMemo(
    () => detectCmakeRequirement(activeText, { isColdBuild: editing ? false : isColdBuild }),
    [activeText, editing, isColdBuild],
  );

  const lines: ParsedHunkLine[] = useMemo(() => {
    if (!activeText.trim()) return [];
    return activeText.split(/\r?\n/).map((line) => {
      if (
        line.startsWith('diff ') ||
        line.startsWith('index ') ||
        line.startsWith('--- ') ||
        line.startsWith('+++ ')
      ) {
        return { type: 'meta', text: line };
      }
      if (line.startsWith('@@')) return { type: 'hunk', text: line };
      if (line.startsWith('+')) return { type: 'add', text: line };
      if (line.startsWith('-')) return { type: 'del', text: line };
      return { type: 'ctx', text: line };
    });
  }, [activeText]);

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

  if (!patchContent && !editing) {
    return (
      <div className="rounded-lg border border-dashed border-zinc-300 bg-white p-10 text-center">
        <FileCode2 className="mx-auto h-7 w-7 text-zinc-300" />
        <p className="mt-2 text-xs font-medium text-zinc-600">当前步骤暂无代码补丁</p>
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-lg border border-zinc-200 bg-white">
      {/* Compact Header with 1-line CMake/Make Hint */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 bg-zinc-50 px-3.5 py-2">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <FileCode2 className="h-3.5 w-3.5 text-zinc-500" />
          <span className="font-mono font-medium text-zinc-800">
            {editing ? '编辑补丁' : 'fix.patch'}
          </span>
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
          {cmakeDecision.changedFiles.map((f) => (
            <span
              key={f.path}
              className="hidden rounded border border-zinc-200 bg-white px-1.5 py-0.5 font-mono text-[11px] text-zinc-600 sm:inline"
            >
              {f.status} {f.path}
            </span>
          ))}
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

      {editing ? (
        <div className="space-y-3 p-3.5">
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
      ) : (
        <div className="max-h-[480px] overflow-auto bg-white font-mono text-xs leading-6 tabular-nums">
          {lines.map((item, idx) => {
            let rowClass = 'text-zinc-700';
            if (item.type === 'meta') rowClass = 'bg-zinc-100/80 font-medium text-zinc-600';
            else if (item.type === 'hunk') rowClass = 'bg-sky-50/70 text-sky-700';
            else if (item.type === 'add') rowClass = 'bg-emerald-50/90 text-emerald-950';
            else if (item.type === 'del') rowClass = 'bg-rose-50/90 text-rose-950';

            return (
              <div key={idx} className={`flex border-b border-zinc-100/70 px-3 ${rowClass}`}>
                <span className="w-9 shrink-0 select-none pr-3 text-right text-zinc-400">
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
}
