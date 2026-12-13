import { DiffModeEnum, DiffView } from '@git-diff-view/react';
import '@git-diff-view/react/styles/diff-view-pure.css';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Columns2,
  Copy,
  FileCode2,
  FileText,
  Folder,
  FolderOpen,
  PanelLeft,
  Play,
  Rows2,
  Search,
  Upload,
  Wrench,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { detectCmakeRequirement } from '../utils/cmakeDetector';
import {
  applyIgnoreWhitespaceToHunks,
  buildDiffFileTree,
  parseUnifiedPatch,
  type ParsedDiffFile,
  type TreeNode,
} from '../utils/patchParser';

interface PatchDiffViewerProps {
  patchContent?: string;
  isColdBuild?: boolean;
  canOverride: boolean;
  onSubmitOverride: (patch: string, comment: string) => void;
}

interface ProcessedFile extends ParsedDiffFile {
  displayHunks: string[];
  displayAdditions: number;
  displayDeletions: number;
}

function ChangeSquares({ adds, dels }: { adds: number; dels: number }) {
  const total = adds + dels;
  if (total === 0) {
    return (
      <span className="inline-flex items-center gap-0.5">
        {Array.from({ length: 5 }).map((_, i) => (
          <span key={i} className="h-2 w-2 rounded-[1px] bg-zinc-200" />
        ))}
      </span>
    );
  }
  const greenCount = Math.min(5, Math.round((adds / total) * 5));
  const redCount = Math.min(5 - greenCount, Math.round((dels / total) * 5));
  return (
    <span className="inline-flex items-center gap-0.5">
      {Array.from({ length: 5 }).map((_, i) => {
        const cls =
          i < greenCount
            ? 'bg-emerald-600'
            : i < greenCount + redCount
              ? 'bg-rose-600'
              : 'bg-zinc-200';
        return <span key={i} className={`h-2 w-2 rounded-[1px] ${cls}`} />;
      })}
    </span>
  );
}

function FileTreeBranch({
  nodes,
  depth,
  activeFilePath,
  collapsedFolders,
  processedMap,
  onToggleFolder,
  onSelectFile,
}: {
  nodes: TreeNode[];
  depth: number;
  activeFilePath: string | null;
  collapsedFolders: Record<string, boolean>;
  processedMap: Map<string, ProcessedFile>;
  onToggleFolder: (path: string) => void;
  onSelectFile: (path: string) => void;
}) {
  return (
    <div className="space-y-0.5">
      {nodes.map((node) => {
        if (node.kind === 'folder') {
          const isCollapsed = Boolean(collapsedFolders[node.fullPath]);
          return (
            <div key={node.fullPath}>
              <button
                type="button"
                onClick={() => onToggleFolder(node.fullPath)}
                style={{ paddingLeft: `${depth * 12 + 6}px` }}
                className="flex w-full items-center gap-1.5 rounded py-1 pr-2 text-left text-xs text-zinc-700 hover:bg-zinc-100"
              >
                {isCollapsed ? (
                  <ChevronRight className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                )}
                {isCollapsed ? (
                  <Folder className="h-3.5 w-3.5 shrink-0 text-sky-600/80" />
                ) : (
                  <FolderOpen className="h-3.5 w-3.5 shrink-0 text-sky-600/80" />
                )}
                <span className="truncate font-medium">{node.name}</span>
              </button>
              {!isCollapsed && (
                <FileTreeBranch
                  nodes={node.children}
                  depth={depth + 1}
                  activeFilePath={activeFilePath}
                  collapsedFolders={collapsedFolders}
                  processedMap={processedMap}
                  onToggleFolder={onToggleFolder}
                  onSelectFile={onSelectFile}
                />
              )}
            </div>
          );
        }

        const proc = processedMap.get(node.fullPath);
        const isActive = activeFilePath === node.fullPath;
        const statusColor =
          node.file.status === 'A'
            ? 'text-emerald-700'
            : node.file.status === 'D'
              ? 'text-rose-700'
              : 'text-amber-600';

        return (
          <button
            key={node.fullPath}
            type="button"
            onClick={() => onSelectFile(node.fullPath)}
            style={{ paddingLeft: `${depth * 12 + 22}px` }}
            className={`flex w-full items-center justify-between gap-2 rounded py-1 pr-2 text-left text-xs transition ${
              isActive
                ? 'bg-zinc-200/75 font-medium text-zinc-950'
                : 'text-zinc-700 hover:bg-zinc-100'
            }`}
          >
            <span className="flex min-w-0 items-center gap-1.5">
              <FileText className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
              <span className="truncate font-mono text-[11px]">{node.name}</span>
            </span>
            <span className="flex shrink-0 items-center gap-1.5 font-mono text-[10px] tabular-nums">
              {proc && (proc.displayAdditions > 0 || proc.displayDeletions > 0) ? (
                <span className="text-zinc-400">
                  +{proc.displayAdditions}/-{proc.displayDeletions}
                </span>
              ) : null}
              <span className={`font-semibold ${statusColor}`}>{node.file.status}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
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

  const [viewMode, setViewMode] = useState<'split' | 'unified'>('split');
  const [ignoreWhitespace, setIgnoreWhitespace] = useState(false);
  const [showTree, setShowTree] = useState(true);
  const [fileFilter, setFileFilter] = useState('');
  const [codeQuery, setCodeQuery] = useState('');
  const [activeFilePath, setActiveFilePath] = useState<string | null>(null);
  const [collapsedFiles, setCollapsedFiles] = useState<Record<string, boolean>>({});
  const [collapsedFolders, setCollapsedFolders] = useState<Record<string, boolean>>({});
  const [copiedPath, setCopiedPath] = useState<string | null>(null);

  const activeText = editing ? draftPatch : (patchContent ?? '');
  const cmakeDecision = useMemo(
    () => detectCmakeRequirement(activeText, { isColdBuild: editing ? false : isColdBuild }),
    [activeText, editing, isColdBuild],
  );

  const parsedFiles = useMemo(() => parseUnifiedPatch(activeText), [activeText]);

  const processedFiles: ProcessedFile[] = useMemo(() => {
    return parsedFiles.map((file) => {
      if (!ignoreWhitespace) {
        return {
          ...file,
          displayHunks: file.rawHunks,
          displayAdditions: file.additions,
          displayDeletions: file.deletions,
        };
      }
      const recomputed = applyIgnoreWhitespaceToHunks(file.rawHunks);
      return {
        ...file,
        displayHunks: recomputed.hunks,
        displayAdditions: recomputed.additions,
        displayDeletions: recomputed.deletions,
      };
    });
  }, [parsedFiles, ignoreWhitespace]);

  const processedMap = useMemo(() => {
    const map = new Map<string, ProcessedFile>();
    for (const f of processedFiles) map.set(f.path, f);
    return map;
  }, [processedFiles]);

  const filteredTreeFiles = useMemo(() => {
    const fq = fileFilter.trim().toLowerCase();
    const cq = codeQuery.trim().toLowerCase();
    return processedFiles.filter((f) => {
      if (fq && !f.path.toLowerCase().includes(fq)) return false;
      if (cq && !f.displayHunks.some((h) => h.toLowerCase().includes(cq))) return false;
      return true;
    });
  }, [processedFiles, fileFilter, codeQuery]);

  const fileTree = useMemo(() => buildDiffFileTree(filteredTreeFiles), [filteredTreeFiles]);

  const totalStats = useMemo(
    () =>
      filteredTreeFiles.reduce(
        (acc, f) => ({ adds: acc.adds + f.displayAdditions, dels: acc.dels + f.displayDeletions }),
        { adds: 0, dels: 0 },
      ),
    [filteredTreeFiles],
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

  const handleSelectFile = (path: string) => {
    setActiveFilePath(path);
    setCollapsedFiles((prev) => ({ ...prev, [path]: false }));
    const el = document.getElementById(`gh-diff-file-${encodeURIComponent(path)}`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleCopyPath = async (path: string) => {
    try {
      await navigator.clipboard.writeText(path);
      setCopiedPath(path);
      window.setTimeout(() => setCopiedPath(null), 1200);
    } catch {
      // Clipboard blocked
    }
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
      {/* Top GitHub-Style Diff Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-200 bg-white px-3 py-2">
        <div className="flex flex-wrap items-center gap-2">
          {!editing && (
            <>
              <button
                type="button"
                title={showTree ? '隐藏文件树' : '显示文件树'}
                onClick={() => setShowTree(!showTree)}
                className={`inline-flex h-7 w-7 items-center justify-center rounded-md border text-zinc-600 transition ${
                  showTree
                    ? 'border-zinc-300 bg-zinc-100 text-zinc-900'
                    : 'border-zinc-200 bg-white hover:bg-zinc-50'
                }`}
              >
                <PanelLeft className="h-3.5 w-3.5" />
              </button>

              <div className="relative">
                <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
                <input
                  type="text"
                  value={codeQuery}
                  onChange={(e) => setCodeQuery(e.target.value)}
                  placeholder="在变更代码中搜索..."
                  className="h-7 w-44 rounded-md border border-zinc-200 bg-zinc-50 pl-7 pr-2 text-xs text-zinc-800 placeholder:text-zinc-400 focus:border-zinc-900 focus:bg-white focus:outline-none"
                />
              </div>

              {/* Split / Unified View Toggle */}
              <div className="inline-flex h-7 items-center rounded-md border border-zinc-200 bg-zinc-50 p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setViewMode('split')}
                  className={`inline-flex h-full items-center gap-1 rounded px-2 font-medium transition ${
                    viewMode === 'split'
                      ? 'bg-white text-zinc-950 shadow-sm'
                      : 'text-zinc-500 hover:text-zinc-800'
                  }`}
                >
                  <Columns2 className="h-3 w-3" />
                  <span>左右对比</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('unified')}
                  className={`inline-flex h-full items-center gap-1 rounded px-2 font-medium transition ${
                    viewMode === 'unified'
                      ? 'bg-white text-zinc-950 shadow-sm'
                      : 'text-zinc-500 hover:text-zinc-800'
                  }`}
                >
                  <Rows2 className="h-3 w-3" />
                  <span>上下视图</span>
                </button>
              </div>

              {/* Ignore Whitespace Toggle */}
              <label className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-2.5 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50">
                <input
                  type="checkbox"
                  checked={ignoreWhitespace}
                  onChange={(e) => setIgnoreWhitespace(e.target.checked)}
                  className="rounded border-zinc-300 text-zinc-900"
                />
                <span>忽略空格</span>
              </label>
            </>
          )}

          <span
            title={cmakeDecision.reason}
            className={`inline-flex h-7 items-center rounded-md px-2 text-[11px] font-medium ${
              cmakeDecision.needCmake
                ? 'bg-amber-100/80 text-amber-800'
                : 'bg-emerald-100/80 text-emerald-800'
            }`}
          >
            {cmakeDecision.needCmake ? '重跑 CMake' : '增量 Make'}
          </span>
        </div>

        <div className="flex items-center gap-2.5">
          {!editing && (
            <span className="font-mono text-xs text-zinc-500 tabular-nums">
              {filteredTreeFiles.length} 文件 ·{' '}
              <span className="text-emerald-700">+{totalStats.adds}</span>{' '}
              <span className="text-rose-700">-{totalStats.dels}</span>
            </span>
          )}

          {canOverride && (
            <>
              {!editing ? (
                <button
                  type="button"
                  onClick={() => {
                    setDraftPatch(patchContent ?? '');
                    setEditing(true);
                  }}
                  className="inline-flex h-7 items-center gap-1 rounded-md border border-zinc-300 bg-white px-2.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
                >
                  <Wrench className="h-3 w-3" />
                  <span>编辑补丁</span>
                </button>
              ) : (
                <>
                  <label className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-zinc-300 bg-white px-2.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50">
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
                    className="h-7 rounded-md px-2.5 text-xs text-zinc-500 hover:bg-zinc-100"
                  >
                    取消
                  </button>
                </>
              )}
            </>
          )}
        </div>
      </div>

      {/* Edit Mode vs GitHub 2-Pane Diff Viewer */}
      {editing ? (
        <div className="space-y-3 rounded-lg border border-zinc-200 bg-white p-4">
          <p className="text-[11px] text-zinc-500">{cmakeDecision.reason}</p>
          <textarea
            value={draftPatch}
            onChange={(e) => setDraftPatch(e.target.value)}
            rows={15}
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
        <div className="flex flex-col gap-3 md:flex-row md:items-start">
          {/* Left GitHub-Style File Tree Sidebar */}
          {showTree && (
            <aside className="w-full shrink-0 rounded-lg border border-zinc-200 bg-white p-2.5 md:sticky md:top-16 md:w-56">
              <div className="relative mb-2">
                <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
                <input
                  type="text"
                  value={fileFilter}
                  onChange={(e) => setFileFilter(e.target.value)}
                  placeholder="过滤文件..."
                  className="h-7 w-full rounded-md border border-zinc-200 bg-zinc-50 pl-7 pr-2 text-xs text-zinc-800 placeholder:text-zinc-400 focus:border-zinc-900 focus:bg-white focus:outline-none"
                />
              </div>

              {fileTree.length === 0 ? (
                <div className="py-6 text-center text-xs text-zinc-400">无匹配文件</div>
              ) : (
                <div className="max-h-[520px] overflow-y-auto">
                  <FileTreeBranch
                    nodes={fileTree}
                    depth={0}
                    activeFilePath={activeFilePath ?? filteredTreeFiles[0]?.path ?? null}
                    collapsedFolders={collapsedFolders}
                    processedMap={processedMap}
                    onToggleFolder={(fp) =>
                      setCollapsedFolders((prev) => ({ ...prev, [fp]: !prev[fp] }))
                    }
                    onSelectFile={handleSelectFile}
                  />
                </div>
              )}
            </aside>
          )}

          {/* Right Diff Cards */}
          <div className="min-w-0 flex-1 space-y-3">
            {filteredTreeFiles.length === 0 && (
              <div className="rounded-lg border border-dashed border-zinc-300 bg-white p-8 text-center text-xs text-zinc-500">
                没有匹配当前过滤条件的变更文件
              </div>
            )}

            {filteredTreeFiles.map((file) => {
              const isCollapsed = Boolean(collapsedFiles[file.path]);
              return (
                <div
                  key={file.path}
                  id={`gh-diff-file-${encodeURIComponent(file.path)}`}
                  className="overflow-hidden rounded-lg border border-zinc-200 bg-white"
                >
                  {/* File Card Header (entire bar clickable to collapse/expand) */}
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() =>
                      setCollapsedFiles((prev) => ({ ...prev, [file.path]: !prev[file.path] }))
                    }
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setCollapsedFiles((prev) => ({ ...prev, [file.path]: !prev[file.path] }));
                      }
                    }}
                    className={`flex cursor-pointer select-none flex-wrap items-center justify-between gap-2 bg-zinc-50 px-3 py-2 text-xs transition hover:bg-zinc-100/80 ${
                      !isCollapsed ? 'border-b border-zinc-200' : ''
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className="rounded p-0.5 text-zinc-500">
                        {isCollapsed ? (
                          <ChevronRight className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5" />
                        )}
                      </span>

                      <span className="truncate font-mono font-medium text-zinc-900">
                        {file.path}
                      </span>

                      <button
                        type="button"
                        title="复制文件路径"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleCopyPath(file.path);
                        }}
                        className="rounded p-1 text-zinc-400 hover:bg-zinc-200/70 hover:text-zinc-700"
                      >
                        {copiedPath === file.path ? (
                          <Check className="h-3 w-3 text-emerald-600" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                      </button>
                    </div>

                    <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
                      <span className="text-emerald-700">+{file.displayAdditions}</span>
                      <span className="text-rose-700">-{file.displayDeletions}</span>
                      <ChangeSquares adds={file.displayAdditions} dels={file.displayDeletions} />
                    </div>
                  </div>

                  {/* Diff Content via @git-diff-view/react */}
                  {!isCollapsed && (
                    <div className="overflow-x-auto bg-white">
                      {file.displayHunks.length === 0 ? (
                        <div className="px-4 py-6 text-center text-xs text-zinc-400">
                          此文件仅包含空格或缩进变化（已开启忽略空格）
                        </div>
                      ) : (
                        <DiffView
                          key={`${file.path}-${ignoreWhitespace ? 'iw' : 'raw'}`}
                          data={{
                            oldFile: { fileName: file.oldPath, fileLang: file.lang },
                            newFile: { fileName: file.path, fileLang: file.lang },
                            hunks: [
                              `--- a/${file.oldPath}\n+++ b/${file.path}\n${file.displayHunks.join('\n')}`,
                            ],
                          }}
                          diffViewMode={
                            viewMode === 'split' ? DiffModeEnum.Split : DiffModeEnum.Unified
                          }
                          diffViewTheme="light"
                          diffViewHighlight={true}
                          diffViewFontSize={12}
                          diffViewWrap={false}
                        />
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
