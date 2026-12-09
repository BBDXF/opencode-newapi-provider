import { Plugin } from "@opencode/plugin/tui"
import { NewApiRPC, errorMessage, resilient } from "./rpc"
import type { Account, TokenInfo } from "./rpc"

const DEFAULT_ACCOUNTS_FILE = `${process.env.HOME ?? "/home/" + (process.env.USER ?? "user")}/.config/newapi-accounts.json`

/** Strip a trailing `/v1`, then the scheme + leading host segment. */
function siteHost(url: string): string {
  const base = url.replace(/\/+$/, "").replace(/\/v1$/, "")
  return base.replace(/^[a-z]+:\/\//i, "").replace(/^([^./]+).*$/i, "$1")
}

export default Plugin.define({
  id: "opencode-newapi-provider.tui",
  setup(context) {
    const rpc = resilient(context.client.rpc(NewApiRPC))
    const accountsFile = (context.options.accountsFile as string | undefined) ?? DEFAULT_ACCOUNTS_FILE

    const accounts = async (): Promise<Account[]> => {
      try {
        return ((await rpc.listAccounts({ accountsFile })) as unknown as Account[])
      } catch (err) {
        context.ui.toast.show({ title: "NewAPI", message: `无法读取账户文件: ${accountsFile}（${errorMessage(err)}）`, variant: "error" })
        return []
      }
    }

    const pickAccount = async (): Promise<Account | undefined> => {
      const list = await accounts()
      if (list.length === 0) {
        context.ui.toast.show({
          title: "NewAPI",
          message: "账户列表为空。请编辑 " + accountsFile,
          variant: "error",
        })
        return undefined
      }
      if (list.length === 1) return list[0]
      return context.ui.dialog.select({
        title: "选择账户（New API 或 OpenAI 兼容）",
        placeholder: "搜索账户…",
        options: list.map((a) => ({
          title: `${a.type === "openai" ? "[OpenAI]" : "[NewAPI]"} ${a.name ?? ""}  ${a.url}`,
          value: a,
          description: a.type === "openai" ? "直连 sk-key" : a.user ? `用户 ${a.user}` : "管理接口",
        })),
      })
    }

    const pickToken = async (account: Account): Promise<TokenInfo | undefined> => {
      let tokens: TokenInfo[] = []
      try {
        tokens = ((await rpc.listTokens({ account })) as unknown as { tokens: TokenInfo[] }).tokens
      } catch (err) {
        context.ui.toast.show({ title: "NewAPI", message: `拉取 token 失败: ${errorMessage(err)}`, variant: "error" })
        return undefined
      }
      if (tokens.length === 0) {
        context.ui.toast.show({ title: "NewAPI", message: "该账户没有任何 token", variant: "error" })
        return undefined
      }
      const enabled = tokens.filter((t) => t.status === 1)
      const all = enabled.length > 0 ? enabled : tokens
      return context.ui.dialog.select({
        title: `选择 token（${account.name}）`,
        placeholder: "搜索 token…",
        options: all.map((t) => ({
          title: `${t.name}${t.status === 1 ? "" : "  (禁用)"}`,
          value: t,
          description: `id: ${t.id}`,
        })),
      })
    }

    const runImport = async () => {
      const kind = await context.ui.dialog.select({
        title: "导入 provider",
        placeholder: "选择来源…",
        options: [
          { title: "账户文件（自动识别 New API / OpenAI 兼容）", value: "file" },
          { title: "手动输入 OpenAI 兼容地址（url + sk-key）", value: "manual" },
        ],
      })
      if (!kind) return

      let account: Account
      let tokenName: string
      let tokenID: string | undefined
      let listModelsArgs: { account: Account; tokenID?: string }

      if (kind === "manual") {
        const url = await context.ui.dialog.prompt({
          title: "基础 URL（OpenAI 兼容，可带 /v1）",
          placeholder: "https://api.example.com/v1",
        })
        if (!url) return
        const key = await context.ui.dialog.prompt({ title: "API Key", placeholder: "sk-..." })
        if (!key) return
        let displayName = await context.ui.dialog.prompt({ title: "显示名称（自定义 provider 名）", placeholder: "my-direct" })
        if (!displayName) {
          displayName = siteHost(url)
        }
        account = { name: displayName, url, token: key, type: "openai" }
        tokenName = displayName
        tokenID = undefined
        listModelsArgs = { account }
      } else {
        const picked = await pickAccount()
        if (!picked) return
        account = picked
        if (account.type === "openai") {
          tokenName = account.name
          tokenID = undefined
          listModelsArgs = { account }
        } else {
          const token = await pickToken(account)
          if (!token) return
          tokenName = token.name
          tokenID = token.id
          listModelsArgs = { account, tokenID }
        }
      }

      let models: { id: string; name?: string }[] = []
      try {
        models = ((await rpc.listModels(listModelsArgs)) as unknown as { models: { id: string; name?: string }[] }).models
      } catch (err) {
        context.ui.toast.show({ title: "NewAPI", message: `拉取模型失败: ${errorMessage(err)}`, variant: "error" })
        return
      }
      if (models.length === 0) {
        context.ui.toast.show({ title: "NewAPI", message: "该 token 没有可用模型（分组可能未配置模型）", variant: "error" })
        return
      }

      const importAll = await context.ui.dialog.confirm({
        title: `导入模型（${account.name} / ${tokenName}）`,
        message: `该 token 共有 ${models.length} 个可用模型。\n选择“全部导入”可直接使用全部；\n也可以逐个挑选。`,
        label: { confirm: "全部导入", cancel: "逐个挑选" },
      })

      let modelIDs: string[] | null
      if (importAll === true) {
        modelIDs = null
      } else {
        const picked: string[] = []
        for (;;) {
          const remaining = models.filter((m) => !picked.includes(m.id))
          if (remaining.length === 0) break
          const choice = await context.ui.dialog.select({
            title: `挑选模型（已选 ${picked.length} 个，按 Esc 完成）`,
            placeholder: "搜索模型…",
            options: remaining.map((m) => ({ title: m.name ?? m.id, value: m.id, description: m.id })),
            search: (query, options) =>
              query.trim()
                ? options.filter((o) => (o.title + " " + (o.description ?? "")).toLowerCase().includes(query.trim().toLowerCase()))
                : options,
          })
          if (choice === undefined) break
          picked.push(choice)
          context.ui.toast.show({ title: "NewAPI", message: `已添加 ${choice}`, variant: "success" })
        }
        if (picked.length === 0) {
          context.ui.toast.show({ title: "NewAPI", message: "未选择任何模型，已取消", variant: "error" })
          return
        }
        modelIDs = picked
      }

      try {
        const result = (await rpc.register({ account, tokenID, modelIDs })) as unknown as { providerID: string; modelCount: number; total: number }
        context.ui.toast.show({
          title: "NewAPI",
          message: `已导入 ${result.providerID}：${result.modelCount}/${result.total} 个模型`,
          variant: "success",
        })
      } catch (err) {
        context.ui.toast.show({ title: "NewAPI", message: `导入失败: ${errorMessage(err)}`, variant: "error" })
      }
    }

    const runRemove = async () => {
      let providers: { providerID: string; name: string; origin?: "config" | "manual" }[] = []
      try {
        providers = ((await rpc.listStored({})) as unknown as {
          providers: { providerID: string; name: string; origin?: "config" | "manual" }[]
        }).providers
      } catch (err) {
        context.ui.toast.show({ title: "NewAPI", message: `读取失败: ${errorMessage(err)}`, variant: "error" })
        return
      }
      if (providers.length === 0) {
        context.ui.toast.show({ title: "NewAPI", message: "尚未导入任何 provider", variant: "error" })
        return
      }
      const target = await context.ui.dialog.select({
        title: "移除已导入的 provider",
        placeholder: "搜索…",
        options: providers.map((p) => ({
          title: p.name,
          value: p.providerID,
          description: `${p.providerID}${p.origin === "config" ? "（配置）" : "（手动）"}`,
        })),
      })
      if (!target) return
      const confirmed = await context.ui.dialog.confirm({
        title: "确认移除",
        message: `移除 ${target} ?`,
      })
      if (confirmed !== true) return
      try {
        await rpc.remove({ providerID: target })
        context.ui.toast.show({ title: "NewAPI", message: `已移除 ${target}`, variant: "success" })
      } catch (err) {
        context.ui.toast.show({ title: "NewAPI", message: `移除失败: ${errorMessage(err)}`, variant: "error" })
      }
    }

    /**
     * Rebuild every provider from the accounts file. The file decides which
     * providers exist; the gateway's model list decides which models they have.
     */
    const runRefresh = async () => {
      try {
        const result = (await rpc.sync({})) as unknown as {
          synced: number
          kept: number
          removed: string[]
          providers: { providerID: string; name: string; modelCount: number; status: "synced" | "kept" }[]
          failed: { providerID: string; error: string }[]
        }
        const lines = result.providers.map(
          (p) => `${p.providerID}：${p.modelCount} 个模型${p.status === "kept" ? "（沿用上次缓存）" : ""}`,
        )
        if (result.removed.length > 0) lines.push(`已移除（配置中已删除）：${result.removed.join(", ")}`)
        if (result.failed.length > 0) {
          lines.push(...result.failed.map((f) => `${f.providerID} 失败：${f.error}`))
        }
        context.ui.toast.show({
          title: "NewAPI",
          message: `同步 ${result.synced} 个 provider，保留 ${result.kept} 个\n${lines.join("\n")}`,
          variant: result.failed.length > 0 ? "error" : "success",
        })
      } catch (err) {
        context.ui.toast.show({ title: "NewAPI", message: `同步失败: ${errorMessage(err)}`, variant: "error" })
      }
    }

    context.keymap.layer(() => ({
      mode: "global",
      commands: [
        {
          id: "newapi.import",
          title: "NewAPI: 导入 provider（账户文件或手填 URL）",
          group: "New API",
          slash: { name: "newapi-import" },
          suggested: true,
          run: () => void runImport(),
        },
        {
          id: "newapi.refresh",
          title: "NewAPI: 按账户配置重建 provider 与模型",
          group: "New API",
          slash: { name: "newapi-refresh" },
          run: () => void runRefresh(),
        },
        {
          id: "newapi.remove",
          title: "NewAPI: 移除已导入的 provider",
          group: "New API",
          slash: { name: "newapi-remove" },
          run: () => void runRemove(),
        },
      ],
    }))
  },
})
