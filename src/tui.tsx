import { Plugin } from "@opencode/plugin/tui"
import { NewApiRPC } from "./rpc"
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
    const rpc = context.client.rpc(NewApiRPC)
    const accountsFile = (context.options.accountsFile as string | undefined) ?? DEFAULT_ACCOUNTS_FILE

    const accounts = async (): Promise<Account[]> => {
      try {
        return ((await rpc.listAccounts({ accountsFile })) as unknown as Account[])
      } catch {
        context.ui.toast.show({ title: "NewAPI", message: `无法读取账户文件: ${accountsFile}`, variant: "error" })
        return []
      }
    }

    const pickAccount = async (): Promise<Account | undefined> => {
      const list = (await accounts()).filter((a) => a.type !== "openai")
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
        title: "选择 New API 账户",
        placeholder: "搜索账户…",
        options: list.map((a) => ({
          title: `${a.name ?? ""}  ${a.url}`,
          value: a,
          description: a.user ? `用户 ${a.user}` : undefined,
        })),
      })
    }

    const pickToken = async (account: Account): Promise<TokenInfo | undefined> => {
      let tokens: TokenInfo[] = []
      try {
        tokens = ((await rpc.listTokens({ account })) as unknown as { tokens: TokenInfo[] }).tokens
      } catch (err) {
        context.ui.toast.show({ title: "NewAPI", message: `拉取 token 失败: ${(err as Error).message}`, variant: "error" })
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
        placeholder: "选择账户类型…",
        options: [
          { title: "New API 站点账户（access token）", value: "newapi" },
          { title: "OpenAI 兼容地址（url + sk-key）", value: "openai" },
        ],
      })
      if (!kind) return

      let account: Account
      let tokenName: string
      let tokenID: string | undefined
      let listModelsArgs: { account: Account; tokenID?: string }

      if (kind === "openai") {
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
        const token = await pickToken(account)
        if (!token) return
        tokenName = token.name
        tokenID = token.id
        listModelsArgs = { account, tokenID }
      }

      let models: { id: string; name?: string }[] = []
      try {
        models = ((await rpc.listModels(listModelsArgs)) as unknown as { models: { id: string; name?: string }[] }).models
      } catch (err) {
        context.ui.toast.show({ title: "NewAPI", message: `拉取模型失败: ${(err as Error).message}`, variant: "error" })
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
        context.ui.toast.show({ title: "NewAPI", message: `导入失败: ${(err as Error).message}`, variant: "error" })
      }
    }

    const runRemove = async () => {
      let providers: { providerID: string; name: string }[] = []
      try {
        providers = ((await rpc.listStored({})) as unknown as { providers: { providerID: string; name: string }[] }).providers
      } catch (err) {
        context.ui.toast.show({ title: "NewAPI", message: `读取失败: ${(err as Error).message}`, variant: "error" })
        return
      }
      if (providers.length === 0) {
        context.ui.toast.show({ title: "NewAPI", message: "尚未导入任何 provider", variant: "error" })
        return
      }
      const target = await context.ui.dialog.select({
        title: "移除已导入的 provider",
        placeholder: "搜索…",
        options: providers.map((p) => ({ title: p.name, value: p.providerID, description: p.providerID })),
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
        context.ui.toast.show({ title: "NewAPI", message: `移除失败: ${(err as Error).message}`, variant: "error" })
      }
    }

    const runRefresh = async () => {
      let providers: { providerID: string; name: string }[] = []
      try {
        providers = ((await rpc.listStored({})) as unknown as { providers: { providerID: string; name: string }[] }).providers
      } catch (err) {
        context.ui.toast.show({ title: "NewAPI", message: `读取失败: ${(err as Error).message}`, variant: "error" })
        return
      }
      if (providers.length === 0) {
        context.ui.toast.show({ title: "NewAPI", message: "尚未导入任何 provider", variant: "error" })
        return
      }
      const ALL = "\u0000all"
      const target = await context.ui.dialog.select({
        title: "刷新已导入的 provider（重新拉取 key 与模型）",
        placeholder: "搜索…",
        options: [
          { title: "全部刷新", value: ALL, description: `${providers.length} 个 provider` },
          ...providers.map((p) => ({ title: p.name, value: p.providerID, description: p.providerID })),
        ],
      })
      if (!target) return
      try {
        const result = (await rpc.refresh(target === ALL ? {} : { providerID: target })) as unknown as {
          refreshed: number
          failed: { providerID: string; error: string }[]
        }
        if (result.failed.length === 0) {
          context.ui.toast.show({ title: "NewAPI", message: `已刷新 ${result.refreshed} 个 provider`, variant: "success" })
        } else {
          context.ui.toast.show({
            title: "NewAPI",
            message: `刷新成功 ${result.refreshed}，失败 ${result.failed.length}：${result.failed
              .map((f) => `${f.providerID}: ${f.error}`)
              .join("; ")}`,
            variant: "error",
          })
        }
      } catch (err) {
        context.ui.toast.show({ title: "NewAPI", message: `刷新失败: ${(err as Error).message}`, variant: "error" })
      }
    }

    context.keymap.layer(() => ({
      mode: "global",
      commands: [
        {
          id: "newapi.import",
          title: "New API / OpenAI 兼容: 导入 provider",
          group: "New API",
          slash: { name: "newapi", aliases: ["newapi-import"] },
          suggested: true,
          run: () => void runImport(),
        },
        {
          id: "newapi.refresh",
          title: "New API: 刷新已导入的 provider",
          group: "New API",
          slash: { name: "newapi-refresh" },
          run: () => void runRefresh(),
        },
        {
          id: "newapi.remove",
          title: "New API: 移除已导入的 provider",
          group: "New API",
          slash: { name: "newapi-remove" },
          run: () => void runRemove(),
        },
      ],
    }))
  },
})
