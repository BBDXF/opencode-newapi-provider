import { Command, Plugin } from "@opencode/plugin/gui"
import { NewApiRPC } from "./rpc"
import type { Account, TokenInfo } from "./rpc"

/** Strip a trailing `/v1`, then the scheme + leading host segment. */
function siteHost(url: string): string {
  const base = url.replace(/\/+$/, "").replace(/\/v1$/, "")
  return base.replace(/^[a-z]+:\/\//i, "").replace(/^([^./]+).*$/i, "$1")
}

const errorOf = (err: unknown) => (err instanceof Error ? err.message : String(err))

const setup: Plugin.Setup = (ctx) => {
  const rpc = () => ctx.client.rpc(NewApiRPC)
  // Undefined lets the server fall back to its default accounts file.
  const accountsFile = ctx.options.accountsFile as string | undefined

  const toast = (description: string, variant: "success" | "error" = "success") =>
    ctx.toast.show({ title: "NewAPI", description, variant })

  const pickAccount = async (): Promise<Account | undefined> => {
    let list: Account[]
    try {
      list = (await rpc().listAccounts({ accountsFile })) as unknown as Account[]
    } catch (err) {
      toast(`无法读取账户文件: ${errorOf(err)}`, "error")
      return undefined
    }
    if (list.length === 0) {
      toast("账户列表为空，请编辑账户文件", "error")
      return undefined
    }
    if (list.length === 1) return list[0]
    return ctx.dialogs.select({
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
    let tokens: TokenInfo[]
    try {
      tokens = ((await rpc().listTokens({ account })) as unknown as { tokens: TokenInfo[] }).tokens
    } catch (err) {
      toast(`拉取 token 失败: ${errorOf(err)}`, "error")
      return undefined
    }
    if (tokens.length === 0) {
      toast("该账户没有任何 token", "error")
      return undefined
    }
    const enabled = tokens.filter((t) => t.status === 1)
    const all = enabled.length > 0 ? enabled : tokens
    return ctx.dialogs.select({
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
    const kind = await ctx.dialogs.select({
      title: "导入 provider",
      placeholder: "选择来源…",
      options: [
        { title: "账户文件（自动识别 New API / OpenAI 兼容）", value: "file" as const },
        { title: "手动输入 OpenAI 兼容地址（url + sk-key）", value: "manual" as const },
      ],
    })
    if (!kind) return

    let account: Account
    let tokenName: string
    let tokenID: string | undefined

    if (kind === "manual") {
      const url = await ctx.dialogs.prompt({
        title: "基础 URL（OpenAI 兼容，可带 /v1）",
        placeholder: "https://api.example.com/v1",
      })
      if (!url) return
      const key = await ctx.dialogs.prompt({ title: "API Key", placeholder: "sk-...", secret: true })
      if (!key) return
      const displayName =
        (await ctx.dialogs.prompt({ title: "显示名称（自定义 provider 名）", placeholder: "my-direct" })) || siteHost(url)
      account = { name: displayName, url, token: key, type: "openai" }
      tokenName = displayName
    } else {
      const picked = await pickAccount()
      if (!picked) return
      account = picked
      if (account.type === "openai") {
        tokenName = account.name
      } else {
        const token = await pickToken(account)
        if (!token) return
        tokenName = token.name
        tokenID = token.id
      }
    }

    let models: { id: string; name?: string }[]
    try {
      models = ((await rpc().listModels({ account, tokenID })) as unknown as { models: { id: string; name?: string }[] })
        .models
    } catch (err) {
      toast(`拉取模型失败: ${errorOf(err)}`, "error")
      return
    }
    if (models.length === 0) {
      toast("该 token 没有可用模型（分组可能未配置模型）", "error")
      return
    }

    const importAll = await ctx.dialogs.confirm({
      title: `导入模型（${account.name} / ${tokenName}）`,
      description: `该 token 共有 ${models.length} 个可用模型。选择“全部导入”直接使用全部，或逐个挑选。`,
      confirm: "全部导入",
      cancel: "逐个挑选",
    })

    let modelIDs: string[] | null = null
    if (!importAll) {
      const picked: string[] = []
      for (;;) {
        const remaining = models.filter((m) => !picked.includes(m.id))
        if (remaining.length === 0) break
        const choice = await ctx.dialogs.select({
          title: `挑选模型（已选 ${picked.length} 个，按 Esc 完成）`,
          placeholder: "搜索模型…",
          options: remaining.map((m) => ({ title: m.name ?? m.id, value: m.id, description: m.id })),
        })
        if (choice === undefined) break
        picked.push(choice)
      }
      if (picked.length === 0) {
        toast("未选择任何模型，已取消", "error")
        return
      }
      modelIDs = picked
    }

    try {
      const result = (await rpc().register({ account, tokenID, modelIDs })) as unknown as {
        providerID: string
        modelCount: number
        total: number
      }
      toast(`已导入 ${result.providerID}：${result.modelCount}/${result.total} 个模型`)
    } catch (err) {
      toast(`导入失败: ${errorOf(err)}`, "error")
    }
  }

  const runRemove = async () => {
    let providers: { providerID: string; name: string; origin?: "config" | "manual" }[]
    try {
      providers = ((await rpc().listStored({})) as unknown as {
        providers: { providerID: string; name: string; origin?: "config" | "manual" }[]
      }).providers
    } catch (err) {
      toast(`读取失败: ${errorOf(err)}`, "error")
      return
    }
    if (providers.length === 0) {
      toast("尚未导入任何 provider", "error")
      return
    }
    const target = await ctx.dialogs.select({
      title: "移除已导入的 provider",
      placeholder: "搜索…",
      options: providers.map((p) => ({
        title: p.name,
        value: p.providerID,
        description: `${p.providerID}${p.origin === "config" ? "（配置）" : "（手动）"}`,
      })),
    })
    if (!target) return
    if (!(await ctx.dialogs.confirm({ title: "确认移除", description: `移除 ${target} ?`, danger: true }))) return
    try {
      await rpc().remove({ providerID: target })
      toast(`已移除 ${target}`)
    } catch (err) {
      toast(`移除失败: ${errorOf(err)}`, "error")
    }
  }

  const runRefresh = async () => {
    try {
      const result = (await rpc().sync({})) as unknown as {
        synced: number
        kept: number
        removed: string[]
        providers: { providerID: string; modelCount: number; status: "synced" | "kept" }[]
        failed: { providerID: string; error: string }[]
      }
      const lines = result.providers.map(
        (p) => `${p.providerID}：${p.modelCount} 个模型${p.status === "kept" ? "（沿用上次缓存）" : ""}`,
      )
      if (result.removed.length > 0) lines.push(`已移除（配置中已删除）：${result.removed.join(", ")}`)
      lines.push(...result.failed.map((f) => `${f.providerID} 失败：${f.error}`))
      toast(`同步 ${result.synced} 个 provider，保留 ${result.kept} 个\n${lines.join("\n")}`, result.failed.length > 0 ? "error" : "success")
    } catch (err) {
      toast(`同步失败: ${errorOf(err)}`, "error")
    }
  }

  ctx.add(Command, {
    id: "import",
    title: "NewAPI: 导入 provider（账户文件或手填 URL）",
    group: "New API",
    slash: { name: "newapi-import" },
    suggested: true,
    run: () => void runImport(),
  })
  ctx.add(Command, {
    id: "refresh",
    title: "NewAPI: 按账户配置重建 provider 与模型",
    group: "New API",
    slash: { name: "newapi-refresh" },
    run: () => void runRefresh(),
  })
  ctx.add(Command, {
    id: "remove",
    title: "NewAPI: 移除已导入的 provider",
    group: "New API",
    slash: { name: "newapi-remove" },
    run: () => void runRemove(),
  })
}

export default Plugin.define({ setup })
