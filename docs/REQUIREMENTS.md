# AI 自动复现与修复流水线（AutoFixFlow）：需求与架构基线文档

> **文档定位**：本文档合并原始交接架构规范与内网环境约束及演进决策（A1–A4、B1–B6、C1–C4），作为后续跨长会话开发、外网联调与内网交付的**唯一需求基线**，防止目标偏移。

---

## 一、 文档定位与项目目标

1. **核心业务闭环**：面向内网 C/C++ 研发团队，打通「人工填单建单 → T 版本快速复现与定位 → 开发分支编译修复与问题复核 → 强相关定向测试（`make ***check`）→ 外部 Jenkins 6 小时全量回归与 Diff 归因 → 提交内部 Git Draft MR → 合入后知识回流」的半自动/可控自动流水线。
2. **外网开发、内网离线交付**：
   * 外网完成前端类流水线控制台、后端确定性编排核心、高保真 Mock 底座及离线镜像打包；
   * 交付内网时**严禁重新构建前端或依赖任何外网 Docker 源 / 外网 CDN**，通过统一脚本执行 `docker save` 导出全部镜像包，内网直接 `docker load` 启动，并仅对接 `backend/adapters/prod/` 内网适配器与环境变量。
3. **核心架构原则 —— 「确定性硬骨架 + 受限 AI 软节点（Harness + Scoped Skills）」**：
   * 凡是能用确定性自动化脚本完成的环节（T 版本部署、代码拉取与编译、`make ***check` 执行、Jenkins 触发与轮询、基线/MR 结果对比文件拉取、Git 推分支与建 Draft MR）**一律由确定性脚本/后端控制面完成，不交给 AI 自由发挥**；
   * AI（内源 OpenCode + `gdb-cli` skill + FastGPT）严格聚焦于**根因定位、源码修复、辅助筛选强相关测试用例、Jenkins Diff 归因（用例抖动 vs MR 回归）以及 MR 说明生成**。

---

## 二、 内网与本地环境约束基线

### 2.1 目标内网环境规格

| 维度 | 内网实际规格 / 约束 |
| --- | --- |
| **操作系统与基础库** | 定制 CentOS 7，`glibc = 2.28` |
| **算力资源** | 纯 CPU 云主机，`Intel(R) Xeon(R) Gold 6151 CPU @ 3.00GHz`；常见 16 核，且可能兼顾日常开发任务，可分配并发有限 |
| **语言运行时** | Node 22 / 24（仅构建期使用，内网运行前端静态镜像无需安装）；宿主机/既有编译镜像为 Python 3.7.9（机器 1 有 3.12）；**采用双轨策略**：框架自身容器内置 **Python 3.12**，宿主机/C++容器胶水脚本兼容 **Python 3.7.9 / Bash** |
| **容器与编排版本** | **Docker 18.x** + **docker-compose v1**（集群/单机通用） |
| **数据库与部署方式** | Compose 随启官方 PostgreSQL 镜像统一管理（外网单元测试可用 SQLite/内存） |
| **内部 Git 与分支模型** | **GitHub 风格（Fork → Upstream PR/MR）**：基线取上游主仓分支，修改后推送到**远端 Fork 仓库分支**；涉编仓库统一参数化为 `repo_url` + `branch` |
| **基础镜像与离线交付** | 内网无通用参考基础镜像，所有运行镜像（Frontend、Backend、PostgreSQL、Valkey/Worker）由外网按 Docker 18 基线构建并通过脚本 `docker save` 导出，内网 `docker load` 即可 |

### 2.2 Python 双轨兼容策略（兼容 Python 3.7.9 与现代生态）

1. **为什么框架容器内使用 Python 3.12**：`mcp` 官方 Python SDK 强依赖 `Python >= 3.10`，现代 FastAPI / Pydantic v2 / SQLAlchemy 2.0 / Celery 5.3+ 最低要求 `Python >= 3.8`；由于控制面与 Worker 均由外网打成容器通过 `docker save` 交付，容器内使用 Python 3.12 **完全隔离于宿主机 Python 版本**，无需改造机器 2/3 环境。
2. **不强依赖 `openai` SDK**：对接 FastGPT / GitHub / Jenkins 全部走标准 HTTP REST JSON，轻量无包袱。
3. **宿主机与既有 C/C++ 编译容器胶水脚本**：凡需直接在宿主机或内部既有 C/C++ 镜像内执行的辅助脚本（调用 T 版本工具、`make ***check`、驱动 `gdb-cli`），严格使用 **Python 3.7.9 标准库或 Bash（零第三方依赖）**，确保最大兼容性。

### 2.3 本地开发机实测环境（外网）

* **已检测工具**：`Python 3.12.3`、`Docker`、`Docker Compose` 已安装；Node / npm 由本地 Volta / NVM 环境提供（后续前端工程将在命令行确认实际 PATH 中的 Node 版本）。
* **前端技术栈与目录**：选用 **React + TypeScript + Vite + Tailwind CSS**（图标与 Diff 查看器全部通过 npm 本地打包进静态产物），项目源码直接建在工作区根目录（`frontend/`、`backend/`、`contracts/`、`docs/` 等）。

### 2.4 Docker 18 与 docker-compose v1 兼容红线

1. **Compose 语法上限锁定 `version: "3.7"`**：禁止使用 Compose v2 专属特性（如 `profiles`、`depends_on.condition: service_healthy` 等）；服务间依赖等待由应用启动重试逻辑自行兜底。
2. **Dockerfile 禁用 BuildKit 专属语法**：禁止使用 `RUN --mount=type=cache`、`COPY --link`、Heredoc（`<<EOF`）等 Docker 18 原生 builder 不支持的语法。
3. **基础镜像与 seccomp 兼容**：Docker 18 默认 seccomp 规则较老，制作离线镜像时需避开依赖较新内核系统调用（如 `clone3`、`faccessat2`）的过新 Debian/Alpine 基础层，确保可在定制 CentOS 7 + Docker 18 上稳定 `docker load` 并运行。
4. **全量镜像离线打包**：提供一键脚本将 Frontend（Nginx + 静态资源）、Backend（FastAPI）、PostgreSQL（以及 Phase 3 的 Redis / Worker）打包为离线 `.tar` 归档，内网 `docker load` 即起。

---

## 三、 系统分层架构与「开源复用 vs 自研」边界

为避免重复造轮子，同时确保最大程度贴合内网零信任与 C/C++ 长编译特征，明确划分 **成熟开源复用** 与 **自研核心** 边界：

| 层次 | 选型策略 | 具体方案与职责 |
| --- | --- | --- |
| **弹性执行节点与任务调度（Phase 3）** | **复用成熟开源：Celery + Valkey** | 原生解决多台执行机动态扩缩容（新增机器 3 只需 `docker load` Worker 镜像并配置 3 行 `.env` 指向机器 1 Valkey 即可上线，控制面零修改/零重启）、按队列标签路由（同时承载 **3 min T 版本复现容器**与 **C/C++ 编译修复容器**）、每台机器强制并发限制（如 16 核机器 `concurrency=1` + `MAKE_JOBS=4` + `--cpus`/`--memory`）、以及 Jenkins 6 小时与 AI 检视 2 小时任务的低频周期轮询。 |
| **数据库与静态网关** | **复用官方容器镜像** | **PostgreSQL**（Compose 随启统一持久化）、**Nginx**（静态资源托管 + `/api` 反代 + 对 SSE 接口强制 `proxy_buffering off;`）。 |
| **编译加速基础设施** | **复用既有 `ccache` + 增量目录** | 内网既有编译镜像已内置 **`ccache`**；从零 `cmake + make -j4 + make install` 约 ~30 min，同任务迭代保留 build 目录**仅增量 `make`（不重跑 `cmake`）预计仅需 ~5 min**，因此 `build_and_fix` 必须保留工作区与 build 目录以支持快速迭代。 |
| **类流水线前端控制台** | **自研（Phase 1 优先）** | 深度贴合 C/C++ 7 阶段真实流转（及阶段 8–9 可选扩展）、T 版本复现证据、人工介入/打偏纠偏、`make ***check` 定向结果、Jenkins 6 小时轮询进度与 Diff 归因卡片。 |
| **确定性控制面后端** | **自研（Phase 2）** | FastAPI 状态机、阶段微状态与 `AUTO`/`MANUAL` 检查点拦截器、人工覆盖补丁复核、SSE 实时事件总线、审计与策略快照持久化。 |
| **内网底座适配层** | **自研六边形 Adapter（Phase 2 抽象 + Phase 4 对接）** | 严格隔离 `mock/` 与 `prod/`：T 版本 3 min 快部署工具、`make ***check` 脚本接口、`gdb-cli` skill（需做宿主机→容器化适配）、GitHub 风格内部 Git API、通用 Jenkins 6h API、FastGPT、内网 IM Bot、**`CodingAgentAdapter`（抽象内部 OpenCode/ClaudeCode 混合 CLI，外网调试对接本机 `opencode`）**。 |

### 3.1 全栈开源协议合规清单

> **合规提示**：Redis 自 7.4 起变更为 **RSALv2 / SSPLv1**（source-available，Redis 8 增加 AGPLv3），存在企业内网合规审查风险；因此本架构直接采用 **Valkey**（Linux Foundation 主导的 Redis 7.2.4 社区分支，协议与 Celery 100% 无缝兼容，采用宽松 **BSD-3-Clause**）。

| 组件 | 开源协议 | 企业内网商用/二次开发合规性 |
| --- | --- | --- |
| React / TypeScript / Vite / Tailwind CSS / FastAPI | MIT / Apache-2.0 | 宽松开源，完全合规 |
| Celery / Valkey | BSD-3-Clause | 宽松开源，完全合规 |
| Nginx | BSD-2-Clause | 宽松开源，完全合规 |
| PostgreSQL | PostgreSQL License (类 BSD/MIT) | 宽松开源，完全合规 |

### 3.2 CMake vs 增量 Make 确定性判定规则（零第三方依赖）

无需引入额外 Python 第三方库或消耗 AI 判断，由一段兼容 Python 3.7.9 标准库 / Bash 的确定性规则完成判定：

1. **首轮冷构建**（工作区无 `CMakeCache.txt`）：必跑完整 `cmake + make -j4 + make install`（约 ~30 min）。
2. **后续迭代重编译**（解析 `git diff --name-status` 或 `.patch` 变更清单）：
   * **仅修改既有源码/头文件**（`M` 状态且文件在 `.cpp` / `.cc` / `.c` / `.h` / `.hpp` 范围内）→ **跳过 `cmake`，直接执行增量 `make`**（约 ~5 min）；
   * **触及构建配置或增删文件**（修改 `CMakeLists.txt`、`*.cmake`、`*.in`，或存在 `A` / `D` / `R` 新增/删除/重命名文件，防 `GLOB` 列表失效）→ **自动重跑 `cmake` 后再 `make`**（依托 `ccache` 仅增加约 +5 min）；
   * **兜底重试**：若增量 `make` 报错提示 CMake 配置过期，自动兜底触发一次 `cmake && make`。

### 3.3 AI Agent 调度落点与本机调试策略

1. **V1 统一派发至框架宿主机**：为降低初期跨机环境适配复杂度，V1 阶段所有 AI 分析/编码任务统一派发至**框架容器所在宿主机**执行（环境确定且可自由调整），通过 `CodingAgentAdapter` 接口隔离内部类似 OpenCode / ClaudeCode 混合形态的具体 CLI 命令；外网后端联调阶段优先对接本机已安装的 `opencode`。
2. **跨机 `gdb-cli` 低带宽调试约束（机器 1 Agent 调试机器 2 容器）**：严禁将数 GB 的 core dump 或带调试符号的二进制文件拉回机器 1；`gdb-cli` 始终在**容器所在的执行节点（机器 2/3）本地就地执行**：
   * **90% 常规场景（批处理快照）**：复现阶段结束由机器 2 本地确定性脚本自动跑批处理（`thread apply all bt`、`info locals`、`info registers`），仅将数 KB 的 `gdb_snapshot.log` 回传给机器 1 AI；
   * **10% 疑难场景（按需文本追问）**：机器 1 的 AI Agent 通过极薄的远端工具代理（HTTP/SSH 调机器 2 Worker）向目标容器/core 发送单条 `gdb-cli` 指令，并截断返回 16~32 KB 纯文本结果，单次通信仅 KB 级开销。
3. **V2 演进预留（低优先级）**：在 `CodingAgentAdapter` 与任务调度上下文中提前预留 `user_context`（工号、内网验证 Token、Git Token），后续可平滑支持按登录用户独立凭证触发，或按需分配至多台执行节点。

---

## 四、 真实 C/C++ 七阶段流水线设计

### 4.1 主干七阶段流水线（P0 核心闭环，直达 Draft MR）

结合原交接规范与内网 C/C++ 实际研发/提单/回归流，核心主干确定为以下 **7 个阶段**：

| 序号 | 阶段标识 (`stage_key`) | 核心执行者 | 耗时特征与执行边界 | 核心输入与动作 | 关键阶段产物 |
| --- | --- | --- | --- | --- | --- |
| **1** | `intake` | 后端控制面（+ 可选 FastGPT） | 秒级 | **V1 以人工填单建单为主**（问题单号、问题版本、责任人、基线分支、部署形态、编包方式、任务标题与缺陷描述）；上游/Fork 仓地址由后端环境固定配置，不在控制台管理；保留 `POST /api/v1/webhooks/form` 接口供后期接入外部表单；可选检索 `KB-1` 历史相似缺陷。 | `issue_spec.json` |
| **2** | `reproduce_t_version` | 弹性节点（3 min T 版本容器）+ `gdb-cli` skill | ~3 min | 本质为 Docker 容器，**同样由弹性节点池调度**：下发脚本与镜像参数拉起对应 T 版本容器并执行自动化复现脚本；调用 **`gdb-cli` skill**（Phase 4 适配容器化/跨容器调试）提取堆栈与进程状态，确认原始问题稳定复现。 | `repro_evidence.json`、`gdb_snapshot.log` |
| **3** | `build_and_fix` | 弹性节点容器（`ccache` + 增量 `make` + OpenCode + `gdb-cli`） | 首次拉码 ~5 min + 从零 cmake/make ~30 min；**迭代仅增量 `make` ~5 min**（快内环） | 在开发分支容器内准备源码与构建（受 16 核单机并发配额保护）→ AI 结合 `gdb-cli` 定位根因并修改源码 → **保留 build 目录增量 `make`** 重编译并验证原始问题已修复 → 支持**人工检查点**确认修复效果是否符合预期。 | `fix.patch`、`fix_verify.log`、`diff_summary.json` |
| **4** | `targeted_check` | 确定性脚本优先 + AI 辅助筛选 | 数分钟 ~ 十数分钟 | 根据当前任务的**部署形态 + 编包方式 + 问题本身**，从用例仓库对应子目录快速识别强相关测试用例（优先 `rg`/目录映射等确定性脚本，辅助 AI 筛选）→ **动态生成命令并在编译目录直接执行 `make ***check`**（不在仓库策略里静态写死）。 | `targeted_check_report.json`、`check_output.log` |
| **5** | `jenkins_full_ci` | 后端推 Fork 分支 + 外部通用 Jenkins + AI Diff 归因 | **~6 小时慢外环**（10~20 min 低频轮询） | 将包含修改的 commit 推送至**远端 Fork 仓库分支**（如 `ai-check/{ticket_id}`）→ 调起通用 Jenkins 全量检查流水线（传参抽象为 `repo_url` + `branch`，其余具体字段留空供内网脚本注入；基线取主仓选定分支）→ **立即释放编译节点槽位**，控制面按 10~20 min 间隔低频查询状态 → 完成后自动对比基线与 MR 用例结果；存在差异时，AI 分析 diffs 判定「用例不稳定（Flaky）」或「MR 引入真实回归（Regression）」，后者支持回退 `build_and_fix` 重修。 | `jenkins_status.json`、`ci_diff_verdict.json` |
| **6** | `create_mr` | 后端控制面（+ 可选 FastGPT） | 秒级 | 校验前置通过（或经人工检查点审批放行）→ 推送正式修复分支 `ai-fix/{ticket_id}` 至 Fork 仓、清理临时分支 → 按 **GitHub 风格 API** 从 Fork 分支向上游主仓提交 **Draft PR/MR**（附复现证据、`make ***check` 摘要与 Jenkins 对比结论），**绝不自动合入**。 | `mr_url`、`mr_description.md` |
| **7** | `post_merge_sync` | 后端控制面 + FastGPT（异步） | 异步触发 | 监听或轮询 Draft PR/MR 合入事件，将人工最终合入的真实 Diff 浓缩回流写入知识库 `KB-1`（外网 Mock 模式在详情页提供「模拟 MR 已合入」按钮触发闭环）。 | 知识库新增条目记录 |

### 4.2 低优先级扩展阶段（预留结构占位，P0 先打通至提交 MR）

在状态机与前端流程模型中预留以下两个可选扩展阶段（默认可折叠/按需开启，不影响阶段 1–6 主干交付进度）：

| 序号 | 阶段标识 (`stage_key`) | 核心执行者 | 耗时特征 | 功能说明 |
| --- | --- | --- | --- | --- |
| **8** | `ai_code_review` | 内网独立 AI 自动检视 skill（异步慢外环） | **~2 小时**（受内部模型 TPS 限制） | 拉取代码仓最新提交 → `cherry-pick` MR 内容 → 按 diffs 逐条检视 → 通过内部 GitHub 风格 Git API 与内网聊天软件 API 推送检视意见。同样采用异步挂起/低频轮询设计，不占用编译容器槽位。 |
| **9** | `ticket_auto_fill` | 后端控制面 + FastGPT（或回写脚本） | 秒级 | 根据本次任务的定位结论、修复补丁与验证结果，自动回填问题单系统的「问题归属」「根因分析」「修改影响」等字段。 |

> **后期流程变体预留（集群升级类问题）**：涉及**集群升级场景**的缺陷，其复现与验证方式（跨版本滚动/双版本数据迁移与兼容性校验）与常规单版本问题差异较大，甚至需要调整编排子步骤，当前 V1 先打通单版本常规修复主路径，升级类场景作为后期专项流程变体扩展。

---

## 五、 检查点机制、人工介入与防跑偏设计

### 5.1 V1 检查点模型（简单清晰，预留扩展）

* **两种模式**：每个阶段支持独立配置为 **`AUTO`（自动放行）** 或 **`MANUAL`（等待人工确认）**，属于**全局默认流程审批策略**（不与特定仓库绑定；而 `make -j` 编译核数与单机并发上限归属**构建节点**自身配置）。V1 **不做**复杂的自动化风险度打分计算；在策略中预留 `risk_evaluator` 扩展钩子，后续可对接知识库实现低风险自动放行。
* **策略快照隔离**：任务创建瞬间从仓库/全局策略拷贝为本次 `pipeline_runs.policy_snapshot_json`，修改默认策略不影响正在运行的任务；但允许在单任务详情页**动态切换尚未执行节点的 `AUTO/MANUAL` 开关**。
* **IM Bot 通知预留接口**：定义 `NotifierAdapter` 接口，后续对接内网聊天工具 Bot，向用户推送：
  1. 节点进入 `WAITING_HUMAN` 时的**确认卡片**；
  2. 节点配置为 `AUTO` 且自动通过时的**进展简报**；
  3. 流水线最终结果（Draft MR 已创建 / 异常中止）。

### 5.2 AI 定位/修改效率差或方向跑偏时的人工介入体系（B4 核心）

为防止 AI 在长耗时编译周期内空转或越改越偏，系统在前端控制台与后端状态机内置 **4 层人工介入手段**：

| 介入动作 | 适用场景 | 系统行为 |
| --- | --- | --- |
| **1. 运行中打断与思路注入（`INTERVENE_STEER`）** | 实时日志显示 AI 排查方向明显跑偏或反复无效编译 | 不必等 3 轮自动重试耗尽，工程师点击「打断并注入提示」，输入根因线索、GDB 观察结论或指定排查文件/函数；系统立即安全终止当前子任务，将人工提示作为**最高优先级约束**注入新一轮上下文（`attempt + 1`）重启定位。 |
| **2. 检查点带意见打回（`REJECT_WITH_FEEDBACK`）** | 节点停在 `WAITING_HUMAN`，审查后认为修法不彻底或边界遗漏 | 记录审阅意见至 `human_feedback`，`attempt + 1` 重新调度当前阶段并强制携带该反馈执行。 |
| **3. 现场保留接管与人工覆盖补丁（`HOLD_WORKSPACE` + `OVERRIDE_PATCH`）** | 问题过于复杂，工程师决定亲自定位或微调两行代码 | 勾选「暂停/失败时保留工作区」，控制台显示执行节点主机名、容器 ID、工作区路径与 `gdb-cli` 快照供手工登录排查；工程师在网页编辑器或上传 `.patch` 覆盖 AI 改动后，系统**自动重新编译并执行原始问题复核**，确认解决后再流转 `targeted_check`。 |
| **4. 人工接管终止（`ABORT`）** | 决定转为完全线下手工处理 | 终止流水线并释放容器/槽位资源，完整保留全部审计日志与已有产物。 |

### 5.3 核心工程不变量（不可突破）

1. **零信任凭证隔离**：编译容器内**严禁放入 Git 写凭证、Jenkins 写 Token 或内部管理密钥**；所有推分支、触发外部流水线、创建 Draft MR 均由控制面后端托管执行。
2. **双校验入口隔离**：外部表单 Hook 暂不强依赖，但状态机与门禁校验在控制面统一执行；人工 `OVERRIDE_PATCH` 后必须经过编译与复现复核方可进入 `targeted_check` 与 `jenkins_full_ci`。
3. **快内环 / 慢外环解耦**：`build_and_fix` 内的编译定位为快内环（自动重试上限硬控 3 次，且受 16 核单机并发配额约束）；`jenkins_full_ci`（~6h）推分支触发后**立刻释放构建机并发槽位**，仅在控制面低频轮询等待。
4. **防自触发与分支命名规范**：所有自动推送分支统一采用 `ai-check/{ticket_id}` 与 `ai-fix/{ticket_id}` 前缀，禁止触发循环流水线。

---

## 六、 身份、权限与 Git 凭证演进路线

| 阶段 | Git 拉取/推送凭证策略 | 权限与角色模型 |
| --- | --- | --- |
| **V1（当前优先跑通全流程）** | 后端统一托管**单一配置工号 + Git Access Token**，用于代码拉取、推临时/修复分支及创建 Draft MR（容器内无写凭证）。 | 提供 3 级基础角色：`viewer`（只读查看）、`reviewer`（审批/打回/介入/覆盖/中止及单任务切换检查点）、`admin`（修改默认策略、管理节点）。外网演示支持在顶部切换角色验证权限效果。 |
| **V2（增量演进）** | 升级为**多用户凭证绑定**（抽象 `CredentialProvider` 与 `user_context` 接口）：支持工号 + Git Access Token + 内网验证 Token 登录并加密存储，不同任务使用对应创建人的凭证执行拉取、推送及按用户独立触发 AI Agent（或按需节点分配）。 | 引入 **`owner`** 角色：用户仅对自己创建的流水线拥有 `reviewer` 操作权限，对他人创建的流水线仅具备 `viewer` 只读权限；任务列表支持按 Owner 过滤隔离。 |

---

## 七、 分阶段实施路线图（当前优先级：前端优先）

1. **Phase 0（已完成）**：落盘统一需求与架构基线文档（本文档 `docs/REQUIREMENTS.md`）。
2. **Phase 1（当前立即启动） —— 前端类流水线控制台**：
   * 基于 **React + TypeScript + Vite + Tailwind CSS** 构建完全离线化前端（零外网 CDN，所有图标与 Diff 查看组件本地打包）；
   * 内置高保真前端演示状态驱动（后续无缝替换为 Phase 2 FastAPI REST + SSE），完整呈现：
     * **工单列表页**：人工新建缺陷工单弹窗（T 版本号、开发分支、部署形态、问题描述、可选模块提示、演示剧本选择）、状态筛选、高亮 `WAITING_HUMAN` 待确认项、Mock 角色切换；
     * **7 阶段流水线详情页**：横向 7 阶段拓扑图（含每节点 `AUTO/MANUAL` 动态开关）、SSE 风格实时终端日志流、Patch Diff 对比器与在线编辑覆盖、AI 裁决/GDB 诊断/Jenkins 6 小时轮询进度与 Diff 归因卡片、底部人工介入与审批栏（放行 / 打断注入提示 / 带意见打回 / 覆盖补丁并复核 / 保留现场 / 终止）、阶段 7「模拟 MR 已合入」闭环按钮；
     * **策略与节点预留页**：默认 7 阶段 `AUTO/MANUAL` 策略配置、单机编译并发配额与执行节点状态视图（为 Phase 3 弹性节点预留）。
3. **Phase 2 —— FastAPI 确定性编排后端 + 数据库 + Mock 引擎**：
   * 沉淀 `contracts/openapi.yaml`；实现 SQLAlchemy（PostgreSQL）持久化、7 阶段状态机、`gate_validator`、SSE 事件总线、Mock 引擎（剧本 A 顺畅路径 / 剧本 B AI 跑偏打断与补丁覆盖 / 剧本 C Jenkins 6h 差异归因与回退重修）；
   * 提供兼容 **Docker 18 + docker-compose v1（`version: "3.7"`）** 的全栈编排及 `docker save` 一键离线打包脚本。
4. **Phase 3 —— 基于 Celery + Valkey 的弹性执行节点框架**：
   * 独立 Worker 容器镜像与 Compose 模板，实现“新增机器 3 仅改 `.env` 一键扩容”、单机并发槽位与 `MAKE_JOBS` 限制、`--cpus`/`--memory` 隔离、3 min T 版本容器与编译容器统一调度、`ccache` 与增量 build 目录保留约定。
5. **Phase 4 —— 内网真实底座对接与 V2 增量特性**：
   * 在 `backend/adapters/prod/` 对接 T 版本 3 min 快部署工具、`make ***check` 脚本接口、容器化改造后的 `gdb-cli` skill、GitHub 风格内部 Git API、通用 Jenkins 6h 流水线、FastGPT 与内网 IM Bot；
   * 增量落地 V2 多用户工号/Token 类登录、`owner` 权限隔离、外部表单 Webhook、知识库风险评估，以及阶段 8（`ai_code_review`）与阶段 9（`ticket_auto_fill`）。

---

## 八、 待内网确认事项清单（不阻塞 Phase 1–2 开发）

随着核心平台（GitHub 风格）与通用 Jenkins 传参方式已明确，目前仅剩以下细节待 Phase 4 进内网对接前确认：

1. **宿主机 Linux 内核版本**：目标定制 CentOS 7 的内核版本号（用于最终验证 Docker 18 默认 seccomp 与外网导出基础镜像的兼容性）。
2. **`gdb-cli` skill 的容器化改造方案**：确认宿主机 `gdb-cli` 是通过挂载目标容器 PID/调试符号进独立容器，还是直接注入编译/复现镜像内执行。
3. **阶段 8 & 9 的后期对接接口（低优先级）**：内网自动检视 skill 的触发命令行/API，以及问题单系统的字段回填接口协议。
