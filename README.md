# opencode-newapi-provider

[![CI](https://github.com/BBDXF/opencode-newapi-provider/actions/workflows/ci.yml/badge.svg)](https://github.com/BBDXF/opencode-newapi-provider/actions/workflows/ci.yml)

An OpenCode v2 plugin that dynamically imports providers from your New API / One API accounts, making their models immediately available in `/models`. It also supports importing any direct OpenAI-compatible endpoint — a base `url` plus an `sk-key` with a custom display name — via TUI commands.

Commands: `/newapi-import` (import), `/newapi-refresh` (**rebuild every provider from the accounts file** — the gateway's `/v1/models` response is the only source of truth for which models exist), `/newapi-remove` (drop a provider), plus the server-side `/newapi-sync` that also works in the web UI.

OpenCode 插件：从 **New API / One API** 站点，把你选中的 **account + token** 动态导入为
OpenCode 的 provider，并把它支持的模型实时提供给 OpenCode 使用（在 `/models` 里可见、可选用）。

它是对 `newapi-provider.sh` 脚本的原生插件化移植，参考了
[opencode-models-discovery](https://github.com/yuhp/opencode-models-discovery) 与
[opencode-dynamic-custom-providers](https://github.com/b3nw/opencode-dynamic-custom-providers) 的插件模式。

## 特性

- **交互式选择**：TUI 命令里用对话框挑账户 → 挑 token → 挑模型（或一键全部导入）。
- **动态注册**：选定后通过 `ctx.provider.transform` 把 provider 实时注册进 OpenCode，
  模型立刻出现在 `/models`，无需手改 `opencode.json`。
- **自动解析打码 key**：用账户的 system access token 通过管理接口把打码的 `sk-***` 还原成完整 key。
- **模型前缀**：模型名带 `[账户名]` 前缀，方便区分来源。
- **持久化**：已导入的 provider 存入 OpenCode storage，重启后自动恢复。
- **移除**：`/newapi-remove` 命令删除已导入的 provider。
- **直接 OpenAI 兼容 provider**：`/newapi-import` 里可选「账户文件」中的 `type: "openai"` 条目，
  或手填「OpenAI 兼容地址（url + sk-key）」，直接导入任意 OpenAI 兼容端点，无需 New API 管理接口。
- **配置驱动同步**：`/newapi-refresh` 以账户文件为唯一依据重建全部 provider；
  模型清单**只认网关**返回的 `GET {base}/models`，不合并旧缓存。
- **替换而非追加**：网关模型列表变化后，旧模型立即消失；账户文件里删掉的账户，其 provider 一并移除。
- **失败保底**：网关不可达时该 provider 保留上次缓存的模型，并提示失败原因（不会因一次网络抖动清空模型）。
- **来源可辨**：每条 provider 记录标记 `origin`（`config` / `manual`），手动导入的不被同步覆盖。
- **codex 协议自动识别**：token（或直接账户）名含 `codex` → 走 Responses 协议的兼容包，
  其余 → 走 Chat Completions 的兼容包（规则见下文「协议与 Provider 包」）。

## 安装

OpenCode 自动发现的插件目录只有两个（v2.4.2 实测）：

- **全局**：`~/.config/opencode/plugins/`
- **项目**：`<项目根>/.opencode/plugins/`

> 旧的 `~/.config/opencode/.opencode/plugins/` 已不再被加载，不要再用。

插件目录内若有 `package.json` 的 `name` + `exports`（本仓库已配好），OpenCode 按 `exports`
加载 `src/*.ts`，**无需 `npm install`、无需构建**（`@opencode/plugin` 由 OpenCode 运行时提供）。
符号链接（`ln -s`）到该目录同样生效。

### 方式一：放进全局插件目录（推荐）

```bash
# ── 1a. 克隆公开仓库 ────────────────────────────────
mkdir -p ~/.config/opencode/plugins
git clone https://github.com/BBDXF/opencode-newapi-provider.git ~/.config/opencode/plugins/opencode-newapi-provider

# ── 1b. 或从 GitHub Release 下载（含源码与 dist，免编译）──
# https://github.com/BBDXF/opencode-newapi-provider/releases 下载
# opencode-newapi-provider-vX.Y.Z.tar.gz，解压到插件目录：
#   mkdir -p ~/.config/opencode/plugins
#   tar -xzf opencode-newapi-provider-v0.3.2.tar.gz -C ~/.config/opencode/plugins

# ── 1c. 或把本地已有目录链接过去 ─────────────────────
# ln -s /path/to/opencode-newapi-provider ~/.config/opencode/plugins/opencode-newapi-provider
```

### 方式二：把路径写进全局配置（插件放在任意位置）

```jsonc
// ~/.config/opencode/opencode.json
{
  "plugins": ["/path/to/opencode-newapi-provider"]
  // 相对路径以本配置文件所在目录为基准，也可写 file:///... ；条目必须是目录
}
```

### 方式三：项目级

把插件目录放到 `<项目根>/.opencode/plugins/` 下，只对该项目生效。
用 `opencode serve` 起服务时同理，放服务所在项目根的 `.opencode/plugins/` 下。

### 方式四：`opencode plugin add`（git / npm 包，可自动检查更新）

```bash
opencode plugin add github:BBDXF/opencode-newapi-provider
opencode plugin update        # 之后手动更新（裸 github: 规格装完固定在当时的版本）
```

> 注意：包里**不能有名为 `build` 的 npm 脚本**，否则安装会在 OpenCode 的 git 依赖准备阶段失败
> （上游 issue `anomalyco/opencode#49704`）。本仓库因此把构建脚本命名为 `build:dist`。
> 本地目录请用方式一/二，不受此限制。

安装后 `/reload`（或 `opencode service restart`），输入 `/newapi-import` 开始导入。

### 编译（可选）

只有做类型检查、改代码或发布 npm 时才需要构建：

```bash
npm install
npm run typecheck
npm run build:dist   # 产物在 dist/，仅发布时用；exports 指向的是 src/*.ts
```

## 账户配置

默认读取 `~/.config/newapi-accounts.json`（与 `newapi-provider.sh` 相同），可用插件
`options.accountsFile` 覆盖。格式：

```json
{
  "accounts": [
    { "name": "wzw", "url": "https://wzw.pp.ua", "user": "10420", "token": "sk-xxxx" }
  ]
}
```

- `name`：账户名（作为 provider id 前缀和模型前缀）
- `url`：站点地址（可带 `/v1`，插件会自动规整）
- `user`：可选，New API 用户 ID（管理接口 `New-Api-User` 头）
- `token`：账户的 **system access token**（管理接口用，不是普通 sk-key）
- `type`：可选，`"newapi"`（默认）或 `"openai"`（见下）

### `type: "openai"` 直接 provider

当 `type` 为 `"openai"` 时，该「账户」就是一个直接的 OpenAI 兼容 provider：
`token` 是普通的 `sk-...` 密钥（不再走 New API 管理接口），`url` 是 OpenAI 兼容基础地址，
`name` 直接作为 provider 显示名。

```json
{
  "accounts": [
    { "type": "openai", "name": "my-direct", "url": "https://api.example.com/v1", "token": "sk-xxxx" }
  ]
}
```

> 若省略 `type`，按 `"newapi"` 处理，保持向后兼容。

## 协议与 Provider 包（openai 兼容 vs codex）

「openai 兼容」在 OpenCode v2 里其实是**两个不同的 provider 包**，它们决定发给网关的请求是哪个协议。
插件只可能用到下面两个（`github-copilot`、`opencode` 之类内置 provider 的 `@opencode/ai/providers/openai/responses`
是它们自己的，与本插件无关）：

| 包名 | 协议 | 实际打到的端点 | 适合谁 |
|------|------|----------------|--------|
| `@opencode/ai/providers/openai-compatible` | Chat Completions（**openai 兼容，默认**） | `POST {baseURL}/chat/completions` | 绝大多数 New API 网关、自建 vLLM / Ollama / 各种转发站 |
| `@opencode/ai/providers/openai-compatible-responses` | Open Responses（**codex 用**） | `POST {baseURL}/responses` | 只开 `/responses` 端点的上游，典型是 codex 系 token（模型只有 `gpt-5.x` codex、`codex-*` 这类） |

`@opencode/ai/providers/openai-compatible/responses`（`openai-compatible` 下的子路径）是 `openai-compatible-responses`
的别名，指向同一个模块（`export * from "../openai-compatible-responses.js"`），两种写法等价；
本插件注册时写的是不带别名的顶层路径，日志 / `/api/provider` 里看到的就是 `openai-compatible-responses`。

### 选择规则（插件侧，唯一依据是名字）

判定发生在 `provider.transform` 注册 provider 的那一刻，只看名字、不看模型 id、不看配置里的协议字段：

- **New API 账户**（`type` 省略或 `"newapi"`）：看 **token 名**，含 `codex`（不区分大小写）→ Responses 包
- **直接 OpenAI 兼容账户**（`type: "openai"`）：看 **`name` 字段**，含 `codex` → Responses 包
  （直接账户没有 token，插件拿 `name` 同时当 provider id、显示名和这里的判定名）
- 其余一律用 Chat Completions 包

判定结果不写入 storage，每次注册现算，所以改名后跑一次 `/newapi-refresh` 就换好协议，不用动别的地方。

```bash
# 确认生效：看每个 provider 实际挂的是哪个包
opencode api get /api/provider | jq -r '.data[] | [.id, .package] | @tsv'
# run-newapi-codex	@opencode/ai/providers/openai-compatible-responses
# run-newapi-df	@opencode/ai/providers/openai-compatible
```

### 怎么改协议

| 目标 | 做法 |
|------|------|
| 让某个 token 走 Responses | 在站点后台把 token 名改成含 `codex`（例如 `codex`、`gpt-codex`），再 `/newapi-refresh` |
| 让某个 token 走 Chat Completions | 把 token 名里的 `codex` 去掉，再 `/newapi-refresh` |
| 直接（`type: "openai"`）账户同理 | 改 `name` 字段（含/去掉 `codex`），再 `/newapi-refresh` |

> 改名会改变 provider id（`<账户>-newapi-<token名>` / `<name>-direct`），等于**新建 + 删除**：
> 旧 id 下的模型全部消失，已建会话需重新选模型。
>
> 反例说明规则边界：模型 id 里带 `codex`（例如 `gpt-5.3-codex`）**不会**触发 Responses 包 ——
> 包只认 token / 账户名。若这类模型其实只走 `/responses`，请把 token 名改成含 `codex`。

## 使用

### `/newapi-import` —— 导入

1. 选来源：
   - **账户文件（自动识别 New API / OpenAI 兼容）**：读取 `~/.config/newapi-accounts.json`，两类账户都能直接选
   - **手动输入 OpenAI 兼容地址（url + sk-key）**：输入基础 URL、API Key、显示名称后直接导入
2. （New API 类型）选 token（列表来自 `GET /api/token/`，自动过滤禁用项）；（OpenAI 兼容类型）跳过此步
3. 选模型：
   - **全部导入**：一次导入该 token 的全部可用模型
   - **逐个挑选**：反复弹出带搜索的对话框，回车加入，Esc 完成
4. 完成后 toast 提示 `已导入 <providerID>：N/M 个模型`，在 `/models` 里即可选用。

### `/newapi-refresh` —— 按配置重建（同步）

以**账户文件为唯一依据**重建全部 provider：

- 账户文件里有的账户 → 重新解析 key、重新拉取网关的模型列表（`GET {base}/models`），模型以网关返回为准；
  - `type: "openai"`：一个账户生成一个 provider（`<name>-direct`）
  - `type: "newapi"`：每个启用的 token 各生成一个 provider（`<账户>-newapi-<token名>`）
- 账户文件里删掉的账户 → 对应 provider 及其模型一并移除
- 抓取失败的 provider → 保留上次缓存的模型，并在提示里标出失败原因
- 手动导入（不在账户文件里）的 provider → 保留，直到 `/newapi-remove`
- **协议按名字自动选择**（详见「协议与 Provider 包」）：token / 直接账户名含 `codex`（不区分大小写）→
  `@opencode/ai/providers/openai-compatible-responses`（Responses，`POST {base}/responses`）；
  其余 → `@opencode/ai/providers/openai-compatible`（Chat Completions，`POST {base}/chat/completions`）。
  codex 上游通常不提供 Chat Completions，用错包会 `404` / `model not found`。

结束后提示每个 provider 的模型数量。启动时仍先用缓存恢复，再在后台刷新一次。

#### 常用操作

| 目标 | 怎么做 |
|------|--------|
| 换掉一批模型 | 网关返回新的模型列表后执行 `/newapi-refresh`，旧模型自动消失（无需单独删除） |
| 删掉某个 provider | 从 `~/.config/newapi-accounts.json` 里删掉该账户，再 `/newapi-refresh` → 对应 provider 与模型全部移除 |
| 删掉手动导入的 provider | `/newapi-remove`（它不在账户文件里，同步不会动它） |
| 强制清空一个抓取失败的 provider | 把它从账户文件里删掉再同步（失败时插件会保底保留缓存，不会自动清空） |

> provider id 由账户 `name`（+ token 名）决定：改 `name` 等于「新建 + 删除」，旧 id 下的模型不会迁移过去，
> 这样可以避免新旧两个 provider 同时存在、同名模型重复。
>
> 模型被替换或删除后，已经用旧模型 id 建立的会话会报 `Model unavailable`，需要重新选模型。

### `/newapi-remove` —— 移除

列出已导入的 provider（标注「配置」/「手动」来源），选择并确认后移除。

### 在 Web / 桌面端使用

| 客户端 | 可用命令 |
|--------|----------|
| 终端 TUI | `/newapi-import`、`/newapi-refresh`、`/newapi-remove`、`/newapi-sync` |
| 桌面 App | 同上（通过 `./gui-experimental` 包，命令面板与输入框 `/` 菜单都有） |
| 浏览器 Web | 仅 `/newapi-sync` |

- `/newapi-sync` 是服务端命令，等价于 `/newapi-refresh`，但不弹提示：执行后刷新模型选择即可看到结果
  （日志里有 `[newapi-provider] sync: …`），不会向模型发送任何消息。
- OpenCode 只在桌面 App（Electron）里加载插件的 GUI 包，浏览器标签页不加载第三方插件界面，
  所以 Web 端暂时只能用服务端命令；需要交互式导入/移除时请用终端或桌面 App。
- 桌面 GUI 包是预编译的 `gui-dist/gui.cjs`，修改 `src/gui.ts` 后需执行 `npm run build:gui` 重新生成。

## 工作原理

| 步骤 | 实现 |
|------|------|
| 列账户 | 读 `~/.config/newapi-accounts.json` |
| 列 token | `GET {site}/api/token/`，头 `Authorization: {access_token}` + 可选 `New-Api-User` |
| 还原 key | `POST {site}/api/token/{id}/key`，失败时回退 `GET`（部分 New API fork 只支持 GET），拼 `sk-` 前缀 |
| 列模型 | `GET {site}/v1/models`，头 `Authorization: Bearer {sk-key}`（**唯一的模型清单来源**） |
| 注册 | `ctx.provider.transform` → `editor.add({ info, models })`；包按名字选：含 `codex` → `openai-compatible-responses`（Responses），否则 `openai-compatible`（Chat Completions），见「协议与 Provider 包」 |
| 持久化 | `ctx.storage.set("providers", …)`（含模型缓存与 `origin` 标记），`setup()` 时恢复 |
| 刷新 | 单个 provider transform 读取内存表，变更后 `ctx.provider.reload()` |
| 同步 | 读账户文件 → 逐账户重建 → 重建整个内存表 → `ctx.provider.reload()`；文件中没有的 provider 被移除 |

Provider 命名规则（与脚本一致）：`<账户>-newapi-<token名>`，显示名 `NewApi - <站点> <token名>`。
直接 provider（`type: "openai"`）命名规则：`<name>-direct`，显示名直接采用 `name`。

## 程序化调用（RPC）

插件暴露 `newapi-provider` 命名空间的 RPC，其中 `sync` 与 `/newapi-refresh` 等价：

```bash
opencode api post /api/rpc/newapi-provider/sync --data '{"input":{}}'
# 也可指定账户文件：{"input":{"accountsFile":"/path/to/accounts.json"}}
```

返回：

```jsonc
{
  "synced": 2,          // 成功重建的 provider 数
  "kept": 0,            // 抓取失败、沿用上次缓存的 provider 数
  "removed": [],        // 已被移除的 provider id
  "providers": [        // 每个 provider 的模型数量与状态（synced / kept）
    { "providerID": "amd-cloud-direct", "name": "amd-cloud", "modelCount": 13, "total": 13, "status": "synced" }
  ],
  "failed": []          // [{ "providerID": "...", "error": "..." }]
}
```

> 注意：HTTP 调用体要用 `{"input": {...}}` 包裹，直接 POST 裸对象会被 RPC 校验拒绝。

## 排错

- **提示 `RPC call failed`（旧版本）**：多半是账户文件里某个 `url` 写坏了（例如把两个地址拼在了一起：
  `http://host-a192.168.2.19/llm/v1`）。v0.3.4 起会直接提示 `请求地址无效：…` 或 `请求失败 <url>：<原因>`；
  `/newapi-refresh` 则会把该 provider 列为失败项，其余 provider 不受影响。
- **TUI / 网页里调用提示失败（旧版本）**：OpenCode 的插件按目录懒加载，服务（重）启动后，某个目录里**第一次** RPC
  调用会返回 `rpc.unavailable`，网页版还因 `listAccounts` 把 `accountsFile` 设为必填而每次都 400。
  v0.3.5 起客户端会自动重试（最多约 5 秒），`accountsFile` 也改为可选，并显示完整错误原因。
  升级后请**重启服务**（`systemctl --user restart opencode`）并重开 TUI / 刷新网页，让新代码生效。
- **`HTTP 429`**：站点限流（短时间内连续同步所致），稍等片刻再执行 `/newapi-refresh`；失败的 provider 会沿用缓存的模型。

## 限制

- 运行时通过 `ctx.provider.transform` 注册的 provider 不写入 `opencode.json`，
  而是存于 OpenCode storage；移除用 `/newapi-remove`。
- 模型元数据（上下文窗口、成本等）沿用默认值；如需更精确信息可再对 models.dev 做富化。
- 依赖 OpenCode v2 的插件与 TUI API（`@opencode/plugin`）。
- 直接 provider 不走 New API 管理接口，因此不能从管理 API 拉取/还原 token；需直接提供完整的 `sk-` 密钥。
- 同步不会删除「抓取失败」的 provider（保底保留缓存），要强制删除需从账户文件里移除该账户。
- 协议选择只看名字（token 名 / 直接账户 `name`），**不看模型 id、也没有配置开关**：
  codex 类 token 必须让名字里含 `codex`，否则会被当成 Chat Completions provider 并在调用时报错。
  改名会改变 provider id（等于新建 + 删除），旧 id 下的模型不会迁移。

## License

MIT
