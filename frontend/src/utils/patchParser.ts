import { diffLines } from 'diff';

export interface ParsedDiffFile {
  path: string;
  oldPath: string;
  status: 'M' | 'A' | 'D' | 'R';
  lang: string;
  rawHunks: string[];
  additions: number;
  deletions: number;
}

export interface TreeFolderNode {
  kind: 'folder';
  name: string;
  fullPath: string;
  children: TreeNode[];
}

export interface TreeFileNode {
  kind: 'file';
  name: string;
  fullPath: string;
  file: ParsedDiffFile;
}

export type TreeNode = TreeFolderNode | TreeFileNode;

const EXT_TO_LANG: Record<string, string> = {
  c: 'c',
  h: 'cpp',
  cc: 'cpp',
  cpp: 'cpp',
  cxx: 'cpp',
  hpp: 'cpp',
  hh: 'cpp',
  hxx: 'cpp',
  inl: 'cpp',
  cmake: 'cmake',
  py: 'python',
  ts: 'typescript',
  tsx: 'tsx',
  js: 'javascript',
  jsx: 'jsx',
  json: 'json',
  sh: 'bash',
  bash: 'bash',
  yaml: 'yaml',
  yml: 'yaml',
  md: 'markdown',
};

export function inferFileLang(filePath: string): string {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('cmakelists.txt')) return 'cmake';
  const dot = lower.lastIndexOf('.');
  if (dot === -1) return 'plaintext';
  const ext = lower.slice(dot + 1);
  return EXT_TO_LANG[ext] ?? 'plaintext';
}

export function parseUnifiedPatch(patchText: string): ParsedDiffFile[] {
  if (!patchText.trim()) return [];
  const rawLines = patchText.split(/\r?\n/);
  const files: ParsedDiffFile[] = [];

  let current: ParsedDiffFile | null = null;
  let currentHunkLines: string[] | null = null;

  const flushHunk = () => {
    if (current && currentHunkLines && currentHunkLines.length > 0) {
      current.rawHunks.push(currentHunkLines.join('\n'));
    }
    currentHunkLines = null;
  };

  const flushFile = () => {
    flushHunk();
    if (current) {
      files.push(current);
    }
    current = null;
  };

  for (const line of rawLines) {
    const diffMatch = /^diff --git a\/(.+?) b\/(.+)$/.exec(line);
    if (diffMatch) {
      flushFile();
      const oldPath = diffMatch[1];
      const path = diffMatch[2];
      current = {
        path,
        oldPath,
        status: 'M',
        lang: inferFileLang(path),
        rawHunks: [],
        additions: 0,
        deletions: 0,
      };
      continue;
    }

    if (!current) {
      if (line.startsWith('@@')) {
        current = {
          path: 'patch.diff',
          oldPath: 'patch.diff',
          status: 'M',
          lang: 'plaintext',
          rawHunks: [],
          additions: 0,
          deletions: 0,
        };
      } else {
        continue;
      }
    }

    if (!currentHunkLines) {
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
    }

    if (line.startsWith('@@')) {
      flushHunk();
      currentHunkLines = [line];
      continue;
    }

    if (currentHunkLines) {
      if (line.startsWith('+')) {
        current.additions += 1;
        currentHunkLines.push(line);
      } else if (line.startsWith('-')) {
        current.deletions += 1;
        currentHunkLines.push(line);
      } else if (line.startsWith(' ') || line === '') {
        currentHunkLines.push(line.startsWith(' ') ? line : ' ');
      } else if (line.startsWith('\\')) {
        currentHunkLines.push(line);
      }
    }
  }

  flushFile();
  return files;
}

/**
 * Recompute hunk lines ignoring leading/trailing & repeated inline whitespace.
 * Drops hunks whose net changes are purely whitespace.
 */
export function applyIgnoreWhitespaceToHunks(rawHunks: string[]): {
  hunks: string[];
  additions: number;
  deletions: number;
} {
  const resultHunks: string[] = [];
  let totalAdds = 0;
  let totalDels = 0;

  for (const rawHunk of rawHunks) {
    const lines = rawHunk.split('\n');
    const header = lines[0];
    const headerMatch = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(.*)$/.exec(header);
    if (!headerMatch) {
      resultHunks.push(rawHunk);
      continue;
    }

    const oldStart = Number(headerMatch[1]);
    const newStart = Number(headerMatch[3]);
    const suffix = headerMatch[5] ?? '';

    const oldLines: string[] = [];
    const newLines: string[] = [];

    for (let i = 1; i < lines.length; i++) {
      const l = lines[i];
      if (l.startsWith('-')) {
        oldLines.push(l.slice(1));
      } else if (l.startsWith('+')) {
        newLines.push(l.slice(1));
      } else if (l.startsWith(' ')) {
        const content = l.slice(1);
        oldLines.push(content);
        newLines.push(content);
      }
    }

    const oldText = oldLines.join('\n') + (oldLines.length ? '\n' : '');
    const newText = newLines.join('\n') + (newLines.length ? '\n' : '');

    const parts = diffLines(oldText, newText, { ignoreWhitespace: true });
    const recomputedBody: string[] = [];
    let hasNetChange = false;
    let oldCount = 0;
    let newCount = 0;

    for (const part of parts) {
      const partLines = part.value.replace(/\n$/, '').split('\n');
      if (part.value === '') continue;

      if (part.added) {
        hasNetChange = true;
        for (const pl of partLines) {
          recomputedBody.push(`+${pl}`);
          newCount += 1;
          totalAdds += 1;
        }
      } else if (part.removed) {
        hasNetChange = true;
        for (const pl of partLines) {
          recomputedBody.push(`-${pl}`);
          oldCount += 1;
          totalDels += 1;
        }
      } else {
        for (const pl of partLines) {
          recomputedBody.push(` ${pl}`);
          oldCount += 1;
          newCount += 1;
        }
      }
    }

    if (hasNetChange) {
      resultHunks.push(`@@ -${oldStart},${oldCount} +${newStart},${newCount} @@${suffix}\n${recomputedBody.join('\n')}`);
    }
  }

  return {
    hunks: resultHunks,
    additions: totalAdds,
    deletions: totalDels,
  };
}

export function buildDiffFileTree(files: ParsedDiffFile[]): TreeNode[] {
  const rootChildren: TreeNode[] = [];

  for (const file of files) {
    const parts = file.path.split('/').filter(Boolean);
    let currentLevel = rootChildren;
    let accumPath = '';

    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      accumPath = accumPath ? `${accumPath}/${part}` : part;
      const isLeaf = i === parts.length - 1;

      if (isLeaf) {
        currentLevel.push({
          kind: 'file',
          name: part,
          fullPath: file.path,
          file,
        });
      } else {
        let folder = currentLevel.find(
          (n): n is TreeFolderNode => n.kind === 'folder' && n.name === part,
        );
        if (!folder) {
          folder = {
            kind: 'folder',
            name: part,
            fullPath: accumPath,
            children: [],
          };
          currentLevel.push(folder);
        }
        currentLevel = folder.children;
      }
    }
  }

  const sortNodes = (nodes: TreeNode[]): TreeNode[] =>
    nodes
      .map((n) => (n.kind === 'folder' ? { ...n, children: sortNodes(n.children) } : n))
      .sort((a, b) => {
        if (a.kind !== b.kind) return a.kind === 'folder' ? -1 : 1;
        return a.name.localeCompare(b.name);
      });

  return sortNodes(rootChildren);
}
