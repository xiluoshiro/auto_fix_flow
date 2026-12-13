# AutoFixFlow 内网部署与快速上手指南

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
