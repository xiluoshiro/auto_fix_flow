# AutoFixFlow 内网部署、构建与二次开发指南

> **适用环境**：定制 CentOS 7（`glibc 2.28`）、**Docker 18.x**、**docker-compose v1**、纯 CPU 云主机（如 16 核 `Xeon Gold 6151`）、完全离线内网（无外网源与外网 CDN）。

---

## 一、 总体部署拓扑与端口规划

系统采用**「控制面集中 + 执行节点弹性拉取（Celery + Valkey）」**架构：

```text
   ┌────────────────────────────────────────────────────────────┐
   │ 机器 1（控制面：Docker Compose）                             │
   │  • frontend (Nginx + 静态页 + /api 反代)   :24180 -> :80    │
   │  • backend  (FastAPI 状态机 / 硬门禁 / SSE) :24800 -> :24800 │
   │  • valkey   (Celery 任务队列 Broker, BSD-3) :24379 -> :6379  │
   │  • postgres (持久化数据库)                   内部网络        │
   └─────────────────────────▲──────────────────────────────────┘
                             │ 单向出站连接（无需机器1反向连节点）
       ┌─────────────────────┴─────────────────────┐
       │                                           │
┌──────┴────────────────────┐       ┌──────────────┴────────────┐
│ 机器 2（弹性执行节点）      │       │ 机器 3 / N（随时加机器）    │
│ • autofixflow-worker      │       │ • autofixflow-worker      │
│ • 挂 /var/run/docker.sock │       │ • 改 3 行 .env.runner     │
│ • ccache + 增量 build 卷   │       │ • docker-compose up -d    │
│ • 零 Git/CI 写凭证          │       │ • 自动心跳注册上线         │
└───────────────────────────┘       └───────────────────────────┘
```

| 端口 | 所属服务 | 用途说明 |
| --- | --- | --- |
| `24180` | `frontend` (Nginx) | Web 控制台入口与 `/api/v1`、SSE 反代 |
| `24800` | `backend` (FastAPI) | 控制面 REST API、SSE 与 Worker 心跳接口 `/api/v1/nodes/heartbeat` |
| `24379` | `valkey` | 供机器 2/3/N 的 Celery Worker 连接拉取复现/编译任务（建议防火墙仅对内网节点 IP 放行） |

---

## 二、 外网导出与内网离线导入

### 1. 外网环境一键导出离线包

在能访问外网的打包机（已安装 Docker）执行：

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\export_offline_bundle.ps1
```

脚本会关闭 BuildKit（确保兼容 Docker 18）、构建并保存以下镜像到 `offline_bundle/`，并附带 `SHA256SUMS.txt`、Compose 模板、胶水脚本与**不含 `node_modules` 的干净 `frontend/` 源码**：
* `autofixflow-images.tar`：包含运行时 5 个镜像（`autofixflow-frontend:latest`、`autofixflow-backend:latest`、`autofixflow-worker:latest`、`postgres:15-bullseye`、`valkey/valkey:7.2`）
* `autofixflow-frontend-builder.tar`：包含已预装 Linux x64 依赖的 **`autofixflow-frontend-builder:latest`** 构建镜像（用于内网离线改前端页面）

### 2. 内网每台机器导入镜像

将 `offline_bundle/` 拷贝至**机器 1** 及**机器 2/3/N**，分别执行：

```bash
cd offline_bundle
bash import_offline_bundle.sh
```

---

## 三、 机器 1（控制面）首次启动

1. **准备配置**：
   ```bash
   cp .env.prod.example .env
   vi .env
   ```
   首次建议先确认以下关键项：
   * `POSTGRES_PASSWORD` 与 `RUNNER_TOKEN` 改为内网随机强密码/密钥；
   * 首次联调跨机调度时可先保持 `ADAPTER_MODE=mock`、`SANDBOX_DISPATCH_MODE=celery`；
   * 确认 `FIXED_REPO_URL`、`FIXED_FORK_REPO_URL`、`DEFAULT_BASE_BRANCH` 为内网真实仓库。

2. **检查前端生产配置 [config.prod.js](file:///d:/Code/PythonCode/10%20AutoFixFlow/frontend/config.prod.js)**：
   * 默认已设置 `dataSource: 'api'`、`enableMockTrigger: false`、`enableMockRoleSwitch: false`；
   * 如需修改 `gitWebBaseUrl` / `jenkinsWebBaseUrl` 为内网域名，直接编辑该文件即可，**无需重新打包前端镜像**。

3. **启动控制面**：
   ```bash
   docker-compose -f docker-compose.prod.yml up -d
   ```

4. **验证健康状态**：
   ```bash
   curl -s http://127.0.0.1:24800/healthz
   # 期望返回: {"status":"ok","adapterMode":"...","dbConnected":true}
   ```
   浏览器访问 `http://<机器1_IP>:24180` 即可打开控制台。

5. **（可选）对接内网统一网关与 SSO**：
   * 若机器 1 前面还有内网主 Nginx/网关，务必为 `/api/v1/stream` 与 `/api/v1/runs/*/stream` 配置 **`proxy_buffering off;`** 与 **`proxy_read_timeout 3600s;`**，否则实时日志会被缓冲卡住；
   * 网关透传 SSO 请求头 `X-Remote-User`、`X-Remote-User-Name`、`X-Remote-User-Role`（`viewer` / `reviewer` / `admin`）即可完成身份映射。

---

## 四、 机器 2 / 机器 3（弹性执行节点）3 分钟一键扩容

无论扩第 2 台还是第 3、第 4 台编译机，**机器 1 无需任何配置修改或重启**。在新机器导入镜像后执行：

1. **准备宿主机缓存目录（持久化 `ccache` 与增量编译目录）**：
   ```bash
   mkdir -p /var/lib/autofix/ccache /var/lib/autofix/workspaces
   ```

2. **填写节点配置 `.env.runner`**：
   ```bash
   cp .env.runner.example .env.runner
   vi .env.runner
   ```
   只需重点修改以下 4 项：
   ```ini
   CONTROL_PLANE_URL=http://<机器1_IP>:24800
   VALKEY_URL=redis://<机器1_IP>:24379/0
   CELERY_RESULT_BACKEND=redis://<机器1_IP>:24379/0
   RUNNER_TOKEN=<与机器1 .env 完全一致的 RUNNER_TOKEN>

   # 每台机器保证唯一节点名
   RUNNER_NODE_ID=node-build-03
   RUNNER_HOSTNAME=builder-xeon-03.internal
   ```

3. **启动 Worker**：
   ```bash
   docker-compose -f docker-compose.runner.yml up -d
   ```

4. **确认上线**：等待约 5~15 秒，刷新 Web 控制台「构建节点」页面，即可看到 `node-build-03` 自动注册上线。

---

## 五、 内网真实数据对接四步清单（推荐灰度顺序）

推荐按 **「先跑通跨机链路 → 再逐个填装 `prod/` 适配器 → 最后切生产模式」** 的顺序推进：

### 阶段 A：模拟模式验证跨机基础设施（0 风险）
保持机器 1 `ADAPTER_MODE=mock`、`SANDBOX_DISPATCH_MODE=celery`，机器 2/3 保持 `WORKER_EXECUTION_MODE=mock`，在 Web 端新建一个测试任务，确认：
* 任务日志通过 SSE 实时刷出；
* 第 2/3/4 阶段日志中出现 `[worker:node-build-03]`，证明 Celery + Valkey 跨机路由与结果回传畅通。

### 阶段 B：填装真实内网适配器与胶水脚本
**不需要改动 `frontend/` 与 `backend/app/core/**`**，按顺序实现 `backend/app/adapters/prod/` 下的 4 个文件：

1. **Git 与 Jenkins（[git_ci.py](file:///d:/Code/PythonCode/10%20AutoFixFlow/backend/app/adapters/prod/git_ci.py)）**
   * `ProdGitAdapter`：用 `httpx` 调用内部 GitHub 风格 REST API（推送 `ai-check/` / `ai-fix/` 分支、创建 Draft PR）。
   * `ProdJenkinsAdapter`：用 `httpx` 触发通用 Jenkins 全量回归（传 `repo_url` + `branch`），低频轮询并拉取对比结果。
2. **FastGPT 与 IM Bot（[fastgpt.py](file:///d:/Code/PythonCode/10%20AutoFixFlow/backend/app/adapters/prod/fastgpt.py)）**
   * `ProdFastGPTAdapter`：对接 `KB-1`（历史案例检索与合入回流）和 `KB-2`（Jenkins 误报归因）。
   * `ProdNotifierAdapter`：把 `WAITING_HUMAN` 确认卡片和最终 MR 链接推到内网聊天机器人。
3. **AI 编码 CLI（[coding_agent.py](file:///d:/Code/PythonCode/10%20AutoFixFlow/backend/app/adapters/prod/coding_agent.py) / [opencode.py](file:///d:/Code/PythonCode/10%20AutoFixFlow/backend/app/adapters/opencode.py)）**
   * 若内网使用无头 OpenCode，可直接设置 `CODING_AGENT_MODE=opencode`（自动携带 `--format json --auto --dir` 且剥离控制面密钥）；若是自定义混合 CLI，在 `ProdCodingAgentAdapter` 中封装命令调用并返回 `git diff`。
4. **T 版本工具、`gdb-cli` 与 `make ***check`（[worker/app/executors.py](file:///d:/Code/PythonCode/10%20AutoFixFlow/worker/app/executors.py)）**
   * 将机器 2/3 的 `.env.runner` 中 `WORKER_EXECUTION_MODE` 改为 `docker`，填入内网 `T_REPRO_IMAGE` 与 `CPP_BUILD_IMAGE`；
   * 在既有 C/C++ 容器内挂载并调用零依赖胶水脚本：
     * [cmake_build.py](file:///d:/Code/PythonCode/10%20AutoFixFlow/scripts/intranet_glue/cmake_build.py)（兼容 Python 3.7.9：仅改 `.cpp/.h` 跳过 `cmake` 走增量 `make`，改 `CMakeLists.txt` 或增删文件自动重跑 `cmake`）；
     * [gdb_snapshot.sh](file:///d:/Code/PythonCode/10%20AutoFixFlow/scripts/intranet_glue/gdb_snapshot.sh)（在节点本地抓取栈帧并截断为 `<= 32KB` 文本回传，严禁跨机传输数 GB core dump）。

### 阶段 C：切换全生产参数
在机器 1 `.env` 中设置并重启 `backend`：
```ini
ADAPTER_MODE=prod
SEED_DEMO_DATA=false
ENABLE_MOCK_TRIGGER=false
ENABLE_MOCK_ROLE_SWITCH=false
```
```bash
docker-compose -f docker-compose.prod.yml up -d backend
```

---

## 六、 16 核共享主机保护与常见排障

| 常见问题 | 原因与处理方式 |
| --- | --- |
| **编译抢占机器日常开发算力** | 保持 `.env.runner` 默认 `RUNNER_CONCURRENCY=1`、`MAKE_JOBS_CAP=4`、`CONTAINER_CPUS=4`、`CONTAINER_MEMORY=8g`，单机同时只跑 1 个编译容器。 |
| **Docker 18 报 API 版本不兼容** | 确认 `.env.runner` 与 `worker/Dockerfile` 中已保留 `DOCKER_API_VERSION=1.39`。 |
| **前端页面收不到实时日志** | 检查上游网关/Nginx 是否对 `/api/v1/stream` 与 `/api/v1/runs/*/stream` 开启了 `proxy_buffering off;`。 |
| **Worker 启动后「构建节点」页看不到** | 在机器 2 执行 `docker logs <worker容器>`，排查机器 2 能否连通 `CONTROL_PLANE_URL` 的 `24800` 端口及 `RUNNER_TOKEN` 是否一致。 |
| **增量编译偶发找不到新加文件** | [cmake_build.py](file:///d:/Code/PythonCode/10%20AutoFixFlow/scripts/intranet_glue/cmake_build.py) 会在 `A/D/R` 或 `CMakeLists.txt` 变更及缓存报错时自动兜底重跑 `cmake`；也可在详情页勾选「保留现场」登录节点检查 `/var/lib/autofix/workspaces/<run_id>`。 |

---

## 七、 内网离线修改与重打包前端（方案 A）

> **注意**：切勿将 Windows 外网机的 `frontend/node_modules/` 拷入 CentOS 7（含跨平台原生二进制）。内网请直接使用随包导出的 **`autofixflow-frontend-builder:latest`** Linux 构建镜像，**完全无需宿主机安装 Node/npm、无需联网**。

1. **修改前端源码**：直接编辑 `offline_bundle/frontend/src/` 下的页面、样式或组件代码。
2. **一键离线编译并重打静态镜像**：
   ```bash
   cd offline_bundle
   bash rebuild_frontend_offline.sh --pack-image
   ```
   该脚本会挂载 `frontend/src`、`public`、`index.html`、`dist` 与配置文件到 `autofixflow-frontend-builder:latest` 执行 `npm run build`，再基于本地 `autofixflow-frontend:latest` 零联网更新静态产物。
3. **重启生效**：
   ```bash
   docker-compose -f docker-compose.prod.yml up -d frontend
   ```
   *(若不想重打镜像，也可只运行 `bash rebuild_frontend_offline.sh` 产出新 `frontend/dist/`，并在 `docker-compose.prod.yml` 的 `frontend.volumes` 中新增挂载 `- ./frontend/dist:/usr/share/nginx/html:ro`；注意此方式需把 `config.prod.js` 放在 `dist/config.js` 或继续保留其单独挂载行。)*
4. **约束提醒**：
   * 仅改业务代码/样式/交互时上述流程 100% 离线可用；若需**新增第三方 npm 包**，需连接内网 npm 私服或由外网重新导出 `autofixflow-frontend-builder.tar`。
   * 新增前端展示字段或操作时，请保持与 [pipeline.ts](file:///d:/Code/PythonCode/10%20AutoFixFlow/frontend/src/types/pipeline.ts)、[schemas.py](file:///d:/Code/PythonCode/10%20AutoFixFlow/backend/app/schemas.py) 及 [openapi.yaml](file:///d:/Code/PythonCode/10%20AutoFixFlow/contracts/openapi.yaml) 一致，且不要引入外网 CDN 链接。

---

## 八、 内网离线构建与二次开发指南

本章面向需要在内网环境修改适配逻辑、扩展流程阶段或调整控制台 UI 的研发人员。

### 8.1 源码目录与二次开发职责边界

| 目录 / 文件 | 核心职责 | 内网二次开发建议 | 已内置核心依赖 |
| --- | --- | --- | --- |
| `backend/app/adapters/prod/` | 对接内网 Git、Jenkins、FastGPT、IM Bot、OpenCode CLI | **主要开发区域**：填装内网 REST API 与 CLI 调用 | `httpx`、`pyyaml`、Python 3.12 标准库 |
| `worker/app/` | 机器 2/3/N 本地拉起 T 版本容器、C++ 编译、`gdb-cli`、`make ***check` | **主要开发区域**：填装 `executors.py` 内网镜像与命令 | `celery[redis]`、`redis`、`httpx`、`git`、`docker` CLI |
| `scripts/intranet_glue/` | 在既有 C/C++ 容器内运行的胶水脚本 | **按需调整**：严格保持 **Python 3.7.9 标准库或 Bash（零第三方依赖）** | 零第三方依赖 |
| `frontend/src/` | React + TypeScript 流水线控制台 UI | **按需扩展**：修改后通过 `rebuild_frontend_offline.sh` 离线构建 | React 19、Vite 6、Tailwind 3、`@git-diff-view/react`、`lucide-react` |
| `backend/app/core/` | 7+2 阶段状态机、硬门禁 `gate_validator`、SSE 总线、数据库 ORM | **谨慎修改**：V1 主流程已固化；仅在新增阶段/字段或 V2 `owner` 权限时扩展 | FastAPI、SQLAlchemy 2.0、Pydantic v2、`psycopg2-binary` |
| `backend/app/api/` | REST 路由、SSE 流、RBAC 与 SSO 请求头映射 | **按需调整**：如对接不同 SSO 头名称或扩展权限逻辑 | FastAPI |
| `contracts/openapi.yaml` | 前后端共享接口契约 | 新增/修改 API 字段时同步更新 | — |

---

### 8.2 后端与 Worker 的内网零联网构建与热调试

> **注意**：`backend/Dockerfile` 与 `worker/Dockerfile` 中包含 `pip install` / `apt-get`（用于外网打包），**内网断网环境不要直接对原 Dockerfile 执行 `docker build`**。请以导入的 `autofixflow-backend:latest` / `autofixflow-worker:latest` 作为基镜像做**零联网增量覆盖**。

#### 1. 零联网增量重打镜像（推荐用于内网发版）

```bash
# 1) 备份当前运行镜像，便于随时回滚
docker tag autofixflow-backend:latest autofixflow-backend:bak-$(date +%Y%m%d)

# 2) 编写 2 行离线 Dockerfile（零联网，BuildKit 关闭兼容 Docker 18）
cat > backend/Dockerfile.offline <<'EOF'
FROM autofixflow-backend:latest
COPY app /app/app
EOF

DOCKER_BUILDKIT=0 docker build -f backend/Dockerfile.offline -t autofixflow-backend:latest ./backend
rm -f backend/Dockerfile.offline

# 3) 重启控制面后端
docker-compose -f docker-compose.prod.yml up -d backend
```

更新 `worker/` 同样方式，重打后可将新镜像同步给机器 2/3/N：

```bash
docker tag autofixflow-worker:latest autofixflow-worker:bak-$(date +%Y%m%d)

cat > worker/Dockerfile.offline <<'EOF'
FROM autofixflow-worker:latest
COPY app /worker/app
EOF

DOCKER_BUILDKIT=0 docker build -f worker/Dockerfile.offline -t autofixflow-worker:latest ./worker
rm -f worker/Dockerfile.offline

# 导出增量镜像并分发给机器 2/3/N 执行 docker load 后重启
docker save -o autofixflow-worker-update.tar autofixflow-worker:latest
```

#### 2. 开发期代码热挂载调试（免重打镜像）

在内网联调 `backend/app/adapters/prod/` 或 `worker/app/` 时，可直接通过 Compose volume 挂载源码目录，改完代码只需重启容器（秒级生效）：

* **控制面 `backend`**：在 `docker-compose.prod.yml` 的 `backend.volumes` 中临时添加：
  ```yaml
  - ./backend/app:/app/app:ro
  ```
  改完执行 `docker-compose -f docker-compose.prod.yml restart backend`。
* **执行节点 `runner-worker`**：在 `docker-compose.runner.yml` 的 `runner-worker.volumes` 中临时添加：
  ```yaml
  - ./worker/app:/worker/app:ro
  ```
  改完执行 `docker-compose -f docker-compose.runner.yml restart runner-worker`。

#### 3. 确需新增 Python 第三方依赖包时

* **优先复用已内置库**：发起 HTTP 调用直接用已安装的 `httpx`（标准 REST JSON），解析 YAML 用 `pyyaml`，**不要引入不必要的重型 SDK**。
* **若必须新增包**：
  * 有内网 PyPI 私服：在离线 Dockerfile 中执行 `pip install --no-cache-dir -i <内网PyPI地址> --trusted-host <域名> <pkg>`；
  * 无内网私服：在外网同架构 Linux 环境用 `pip download` 下载适配 `manylinux2014_x86_64` + Python 3.12 的 `.whl` 离线包拷入内网，再用 `pip install --no-index --find-links=/tmp/wheels <pkg>` 打入镜像。

---

### 8.3 高频二次开发扩展点实操

#### 扩展点 A：填装 `backend/app/adapters/prod/` 对接内网平台

所有接口协议定义在 [interfaces.py](file:///d:/Code/PythonCode/10%20AutoFixFlow/backend/app/adapters/interfaces.py)，日志统一返回 `LogSpec(level, text)`（`level` 可选 `INFO` / `WARN` / `ERROR` / `GDB` / `MAKE` / `CI` / `HUMAN`）：

| 文件 | 类名 | 核心方法与内网实现要点 |
| --- | --- | --- |
| [git_ci.py](file:///d:/Code/PythonCode/10%20AutoFixFlow/backend/app/adapters/prod/git_ci.py) | `ProdGitAdapter` | `push_branch` / `create_draft_mr`：用服务账号 PAT 推 `ai-check/`、`ai-fix/` 分支并调 GitHub 风格 REST API 创建 **Draft PR**（`draft: true`，严禁自动合入） |
| [git_ci.py](file:///d:/Code/PythonCode/10%20AutoFixFlow/backend/app/adapters/prod/git_ci.py) | `ProdJenkinsAdapter` | `trigger_full_ci` / `poll_ci_status` / `fetch_diff_cases`：触发通用 Jenkins 传 `repo_url` + `branch`，每 10~20 分钟低频轮询，结束后对比基线与 MR 用例差异 |
| [fastgpt.py](file:///d:/Code/PythonCode/10%20AutoFixFlow/backend/app/adapters/prod/fastgpt.py) | `ProdFastGPTAdapter` | `analyze_intake`（查 `KB-1`）、`triage_ci_diffs`（对照 `KB-2` 区分 `FLAKY` 与 `CODE_REGRESSION`）、`ingest_post_merge_kb`（合入回流 `KB-1`） |
| [fastgpt.py](file:///d:/Code/PythonCode/10%20AutoFixFlow/backend/app/adapters/prod/fastgpt.py) | `ProdNotifierAdapter` | `notify_waiting_human` / `notify_stage_auto_passed` / `notify_run_finished`：向内网 IM 群推送审批卡片与结果通知 |
| [coding_agent.py](file:///d:/Code/PythonCode/10%20AutoFixFlow/backend/app/adapters/prod/coding_agent.py) | `ProdCodingAgentAdapter` | 若直接用无头 OpenCode，可设 `CODING_AGENT_MODE=opencode` 复用 [opencode.py](file:///d:/Code/PythonCode/10%20AutoFixFlow/backend/app/adapters/opencode.py)；若是定制混合 CLI，需确保关闭交互式询问并在子进程环境变量中剥离控制面密钥 |
| [sandbox.py](file:///d:/Code/PythonCode/10%20AutoFixFlow/backend/app/adapters/prod/sandbox.py) | `ProdSandboxAdapter` | 推荐保持 `SANDBOX_DISPATCH_MODE=celery` 由 [celery_sandbox.py](file:///d:/Code/PythonCode/10%20AutoFixFlow/backend/app/adapters/celery_sandbox.py) 路由到机器 2/3/N 的 `worker/` 执行 |

#### 扩展点 B：在 `worker/app/executors.py` 对接内网真实容器与脚本

当机器 2/3/N 设置 `WORKER_EXECUTION_MODE=docker` 时，[executors.py](file:///d:/Code/PythonCode/10%20AutoFixFlow/worker/app/executors.py) 的三个执行函数需严格遵循以下容器资源与数据边界：

1. **资源隔离**：所有 `docker run` 必须保留 `--cpus ${CONTAINER_CPUS}`、`--memory ${CONTAINER_MEMORY}` 与 `-e MAKE_JOBS=${MAKE_JOBS_CAP}`。
2. **阶段 2（`execute_t_version_repro`）**：拉起对应 `t_version` 的 3 分钟快速部署容器并执行复现脚本；在节点本地挂载执行 [gdb_snapshot.sh](file:///d:/Code/PythonCode/10%20AutoFixFlow/scripts/intranet_glue/gdb_snapshot.sh) 截取 `<= 32KB` 堆栈/变量文本，解析填充 `gdbSnapshot` 返回。
3. **阶段 3（`execute_build_and_verify`）**：挂载宿主机 `${CCACHE_DIR}` 与持久化工作区 `${WORKSPACES_DIR}/<run_id>`，容器内调用 [cmake_build.py](file:///d:/Code/PythonCode/10%20AutoFixFlow/scripts/intranet_glue/cmake_build.py) 自动判定走冷构建、纯增量 `make` 还是重跑 `cmake`，随后执行原复现验证脚本确认 `exit_code=0`。
4. **阶段 4（`execute_targeted_check`）**：结合 `deployment_topology`、`build_mode` 与缺陷描述筛选强相关测试子目录，在已有 `build` 目录内直接执行 `make ***check`，返回 `command` 与 `cases` 结果列表。

#### 扩展点 C：前后端协同新增字段、扩展阶段或人工动作

按以下 4 步顺序开发可避免接口对齐出错：

1. **契约与 Schema**：更新 [openapi.yaml](file:///d:/Code/PythonCode/10%20AutoFixFlow/contracts/openapi.yaml) 与 [schemas.py](file:///d:/Code/PythonCode/10%20AutoFixFlow/backend/app/schemas.py)。注意后端所有模型继承 `CamelModel`，Python 侧写 `snake_case`（如 `owner_id`）会自动序列化为前端约定的 `camelCase`（`ownerId`）。
2. **持久化与状态机**：
   * 若扩展 [models.py](file:///d:/Code/PythonCode/10%20AutoFixFlow/backend/app/core/models.py) 表列：PostgreSQL 已有库不会由 `create_all` 自动 `ALTER TABLE`，需手动执行迁移 SQL 或清理重建开发库；若只是阶段产物扩展，优先放进已有的 `JSON` 列（如 `judge_json`、`stages_state_json`）即可零停机兼容。
   * 扩展阶段 8（`ai_code_review`）与阶段 9（`ticket_auto_fill`）已在 `ALL_STAGE_ORDER` 与 [orchestrator.py](file:///d:/Code/PythonCode/10%20AutoFixFlow/backend/app/core/orchestrator.py) 预留分支，直接填充对应适配器调用即可。
3. **前端同步**：在 [pipeline.ts](file:///d:/Code/PythonCode/10%20AutoFixFlow/frontend/src/types/pipeline.ts) 增加类型定义并更新对应组件（如 `StageContextPanel.tsx` / `CheckpointBar.tsx`），随后执行 `bash rebuild_frontend_offline.sh --pack-image`。
4. **集群升级类流程变体**：若后续需支持双版本滚动升级复现，建议在 `CreateRunPayload` 中增加 `workflowType` 字段并在 `orchestrator.py` 根据类型选择不同的阶段序列，避免破坏单版本主流程。

#### 扩展点 D：V2 演进预留入口（用户隔离与外部表单）

* **多用户登录与 `owner` 权限隔离**：
  * [deps.py](file:///d:/Code/PythonCode/10%20AutoFixFlow/backend/app/api/deps.py) 已支持读取网关透传的 `X-Remote-User` / `X-Remote-User-Name` / `X-Remote-User-Role`；
  * `PipelineRunORM` 已落库 `creator_id` 字段，[interfaces.py](file:///d:/Code/PythonCode/10%20AutoFixFlow/backend/app/adapters/interfaces.py) 与 `CodingAgentAdapter` 已预留 `UserContext(employee_no, user_name, git_token, intranet_token)`；后续只需在权限校验中对比 `user.id == run.creator_id` 并由凭证提供者注入对应用户的 Git Token 即可。
* **外部问题单表单 Webhook**：
  * 后端已就绪 `POST /api/v1/webhooks/form`（[routes.py](file:///d:/Code/PythonCode/10%20AutoFixFlow/backend/app/api/routes.py)），在 `.env` 配置 `WEBHOOK_TOKEN` 后，外部表单系统按 `WebhookFormPayload` 结构推送即可自动建单启动流水线。

---

### 8.4 内网二次开发上线前检查与备份回滚

1. **上线前备份数据库**：
   ```bash
   docker exec $(docker-compose -f docker-compose.prod.yml ps -q postgres) \
     pg_dump -U autofix autofixflow > backup_$(date +%Y%m%d_%H%M%S).sql
   ```
2. **上线前必检 3 项**：
   * `curl -s http://127.0.0.1:24800/healthz` 返回 `dbConnected: true` 且 `adapterMode: "prod"`；
   * 浏览器 F12 Network 面板确认无任何发往外网域名的请求，且 `/api/v1/stream` 处于活跃 SSE `EventStream` 状态；
   * 触发一次 `OVERRIDE_PATCH` 提交包含测试文件路径（如 `tests/foo_test.cpp`）的补丁，确认控制面仍返回 `HTTP 422` 拦截（硬门禁未被绕过）。
3. **一键回滚**：
   ```bash
   docker tag autofixflow-backend:bak-<日期> autofixflow-backend:latest
   docker-compose -f docker-compose.prod.yml up -d backend
   ```
