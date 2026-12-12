import type { CMakeDecision, ChangedFileEntry } from '../types/pipeline';

const SOURCE_ONLY_EXT = /\.(cpp|cc|cxx|c|h|hpp|hh|hxx|inl)$/i;
const CMAKE_TRIGGER_FILE = /(^|\/)(CMakeLists\.txt|[^/]+\.cmake|[^/]+\.in)$/i;

/**
 * 确定性 CMake vs 增量 Make 判定（对应需求文档 3.2 节）：
 * 1. 首轮冷构建（无 CMakeCache.txt）：必须全量 cmake + make -j4 + make install (~30 min)
 * 2. 仅修改(M)既有 .cpp/.c/.h/.hpp：跳过 cmake，直接增量 make (~5 min)
 * 3. 修改 CMakeLists.txt / *.cmake / *.in，或发生增删改名(A/D/R)：重跑 cmake + make (+5 min, ccache 加持约 10 min)
 */
export function detectCmakeRequirement(
  patchText: string,
  options: { isColdBuild?: boolean } = {},
): CMakeDecision {
  const changedFiles = parseChangedFilesFromPatch(patchText);

  if (options.isColdBuild) {
    return {
      needCmake: true,
      reason: '首次拉取分支并建立编译目录（无 CMakeCache.txt），需执行完整 cmake + make -j4',
      estimatedMinutes: 30,
      changedFiles,
    };
  }

  if (changedFiles.length === 0) {
    return {
      needCmake: false,
      reason: '未解析到新增或构建配置文件变更，默认采用增量 make 快速验证',
      estimatedMinutes: 5,
      changedFiles,
    };
  }

  const structuralChanges = changedFiles.filter(
    (entry) =>
      entry.status === 'A' ||
      entry.status === 'D' ||
      entry.status === 'R' ||
      CMAKE_TRIGGER_FILE.test(entry.path),
  );

  if (structuralChanges.length > 0) {
    const names = structuralChanges.map((f) => `${f.status} ${f.path}`).join(', ');
    return {
      needCmake: true,
      reason: `检测到构建脚本或文件增删重命名 (${names})，将重新运行 cmake 并结合 ccache 增量编译`,
      estimatedMinutes: 10,
      changedFiles,
    };
  }

  const allSourceOnly = changedFiles.every(
    (entry) => entry.status === 'M' && SOURCE_ONLY_EXT.test(entry.path),
  );

  if (allSourceOnly) {
    return {
      needCmake: false,
      reason: '仅修改既有 C/C++ 源码与头文件 (.cpp/.h)，跳过 cmake，直接执行增量 make',
      estimatedMinutes: 5,
      changedFiles,
    };
  }

  return {
    needCmake: true,
    reason: '存在非纯 C/C++ 源码文件改动，为保证构建产物一致将重新执行 cmake',
    estimatedMinutes: 10,
    changedFiles,
  };
}

export function parseChangedFilesFromPatch(patchText: string): ChangedFileEntry[] {
  const lines = patchText.split(/\r?\n/);
  const entries: ChangedFileEntry[] = [];
  let current: ChangedFileEntry | null = null;

  const flush = () => {
    if (current && !entries.some((item) => item.path === current!.path)) {
      entries.push(current);
    }
    current = null;
  };

  for (const line of lines) {
    const diffMatch = /^diff --git a\/(.+?) b\/(.+)$/.exec(line);
    if (diffMatch) {
      flush();
      current = { status: 'M', path: diffMatch[2] };
      continue;
    }

    if (!current) {
      const plusMatch = /^\+\+\+ b\/(.+)$/.exec(line);
      if (plusMatch && plusMatch[1] !== '/dev/null') {
        entries.push({ status: 'M', path: plusMatch[1] });
      }
      continue;
    }

    if (line.startsWith('new file mode')) {
      current.status = 'A';
    } else if (line.startsWith('deleted file mode')) {
      current.status = 'D';
    } else if (line.startsWith('rename from') || line.startsWith('rename to')) {
      current.status = 'R';
    }
  }

  flush();
  return entries;
}
