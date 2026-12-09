import { Plugin, Model, Provider } from "@opencode/plugin"
import { NewApiRPC } from "./rpc"
import type { Account, ModelInfo, StoredProvider, TokenInfo } from "./rpc"

const ACCOUNTS_DEFAULT = `${process.env.HOME ?? "/home/" + (process.env.USER ?? "user")}/.config/newapi-accounts.json`
const PACKAGE = "@opencode/ai/providers/openai-compatible"
const PACKAGE_RESPONSES = "@opencode/ai/providers/openai-compatible-responses"

/**
 * Codex keys only speak the Responses API (`/responses`); Chat Completions
 * (`/chat/completions`) is not supported for them. Token names are the only
 * reliable signal we have, so a token whose name contains "codex" gets the
 * Responses package and everything else keeps the default one.
 */
function providerPackage(tokenName: string): string {
  return /codex/i.test(tokenName) ? PACKAGE_RESPONSES : PACKAGE
}

/** The server plugin context type, inferred from `Plugin.define`. */
type PluginCtx = Parameters<Parameters<typeof Plugin.define>[0]["setup"]>[0]

/* ------------------------------------------------------------------ */
/* Small helpers mirroring newapi-provider.sh                          */
/* ------------------------------------------------------------------ */

/** Strip a trailing `/v1`, then the scheme + leading host segment. */
function siteHost(url: string): string {
  const base = url.replace(/\/+$/, "").replace(/\/v1$/, "")
  return base.replace(/^[a-z]+:\/\//i, "").replace(/^([^./]+).*$/i, "$1")
}

/** Lowercase + keep [a-z0-9-] only (used in provider ids). */
function pidSanitize(value: string): string {
  const s = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "")
  return s || "newapi"
}

/** Provider id rule: <account>-newapi-<tokenName>. */
function makePID(account: string, tokenName: string, tokenID?: string): string {
  const a = pidSanitize(account)
  let t = pidSanitize(tokenName)
  if (!t) t = pidSanitize(tokenID ?? "x") || "x"
  return `${a}-newapi-${t}`
}

/** Provider id rule for direct (openai) providers: <name>-direct. */
function makeDirectPID(name: string): string {
  const n = pidSanitize(name)
  return `${n || "direct"}-direct`
}

/** The full user-visible provider name, e.g. "NewApi - wzw def". */
function makeName(account: Account, tokenName: string): string {
  return `NewApi - ${siteHost(account.url)} ${tokenName}`
}

/** Normalize a base URL: keep a trailing `/v1` for the runtime baseURL. */
function normalizeBase(account: Account): string {
  let base = account.url.replace(/\/+$/, "")
  if (!/\/v1$/.test(base)) base += "/v1"
  return base
}

function displayModelName(account: Account, m: ModelInfo): string {
  return `[${account.name}] ${m.name ?? m.id}`
}

/* ------------------------------------------------------------------ */
/* HTTP                                                                */
/* ------------------------------------------------------------------ */

async function httpJSON(
  method: "GET" | "POST",
  url: string,
  headers: Record<string, string>,
  signal: AbortSignal,
): Promise<unknown> {
  try {
    new URL(url)
  } catch {
    throw new Error(`请求地址无效：${url}（检查账户文件里的 url 是否多写、拼接了地址）`)
  }
  let res: Response
  try {
    res = await fetch(url, { method, headers, signal })
  } catch (err) {
    const cause = (err as { cause?: { message?: string } })?.cause?.message
    throw new Error(`请求失败 ${url}：${cause ?? (err as Error)?.message ?? err}`)
  }
  if (!res.ok) {
    const body = await res.text().catch(() => "")
    throw new Error(`HTTP ${res.status} ${res.statusText}: ${body.slice(0, 300)}`)
  }
  return res.json()
}

/**
 * Fetch every token for an account from the New API management API.
 * Uses the account's system access token (+ optional New-Api-User header).
 */
async function fetchTokens(account: Account, signal: AbortSignal): Promise<TokenInfo[]> {
  const base = account.url.replace(/\/+$/, "").replace(/\/v1$/, "")
  const headers: Record<string, string> = { Accept: "application/json", Authorization: account.token }
  if (account.user) headers["New-Api-User"] = account.user

  const out: TokenInfo[] = []
  let page = 1
  for (;;) {
    const json = (await httpJSON("GET", `${base}/api/token/?p=${page}&size=100`, headers, signal)) as {
      success?: boolean
      message?: string
      data?: unknown
    }
    if (json.success === false) throw new Error(json.message ?? "New API returned success:false")
    const data = json.data
    const batch = (Array.isArray(data) ? data : (data as { items?: TokenInfo[] })?.items ?? []) as TokenInfo[]
    for (const t of batch) {
      out.push({ id: String(t.id), name: t.name ?? `token-${t.id}`, status: t.status ?? 1, key: t.key ?? "" })
    }
    if (batch.length < 100) break
    page++
    if (page > 40) break
  }
  return out
}

/**
 * Resolve the (possibly masked) token key into a full `sk-...` key by asking
 * the management API, exactly like the reference script.
 */
async function resolveKey(account: Account, tokenID: string, masked: string, signal: AbortSignal): Promise<string> {
  const base = account.url.replace(/\/+$/, "").replace(/\/v1$/, "")
  const headers: Record<string, string> = { Accept: "application/json", Authorization: account.token }
  if (account.user) headers["New-Api-User"] = account.user

  let key = masked
  if (key.includes("*")) {
    type KeyResponse = { success?: boolean; message?: string; data?: { key?: string } }
    const url = `${base}/api/token/${tokenID}/key`
    let json: KeyResponse
    try {
      json = (await httpJSON("POST", url, headers, signal)) as KeyResponse
    } catch (err) {
      // Some New API forks (e.g. custom-terra) only expose this route via GET.
      try {
        json = (await httpJSON("GET", url, headers, signal)) as KeyResponse
      } catch (fallbackErr) {
        const msg = (e: unknown) => String((e as Error)?.message ?? e)
        throw new Error(`POST ${url}: ${msg(err)}; GET ${url}: ${msg(fallbackErr)}`)
      }
    }
    if (json.success === false) throw new Error(json.message ?? "New API returned success:false")
    key = json.data?.key ?? key
  }
  if (!key.startsWith("sk-")) key = `sk-${key}`
  return key
}

/** Fetch the OpenAI-compatible model list for a resolved key. */
async function fetchModels(account: Account, key: string, signal: AbortSignal): Promise<ModelInfo[]> {
  const baseURL = normalizeBase(account)
  const json = (await httpJSON("GET", `${baseURL}/models`, { Authorization: `Bearer ${key}` }, signal)) as {
    data?: readonly { id?: string; name?: string }[]
  }
  const rows = Array.isArray(json.data) ? json.data : []
  return rows.filter((r) => typeof r?.id === "string" && r.id.length > 0).map((r) => ({ id: r.id!, name: r.name ?? r.id }))
}

/**
 * Turn a thrown error into the contract's typed `failed` error so clients see
 * the real reason instead of the opaque "RPC call failed" of an unhandled throw.
 */
function guard<I, O>(fn: (input: I) => Promise<O>) {
  return async (input: I, context: { error: (type: "failed", message: string, data: Record<string, never>) => any }) => {
    try {
      return await fn(input)
    } catch (err) {
      return context.error("failed", String((err as Error)?.message ?? err), {})
    }
  }
}

/* ------------------------------------------------------------------ */
/* Provider registration inside OpenCode                              */
/* ------------------------------------------------------------------ */

interface PersistedProvider {
  providerID: string
  account: Account
  token: TokenInfo
  name: string
  baseURL: string
  key: string
  /** Selected model IDs; null means "every model the token can use". */
  modelIDs: readonly string[] | null
  /** Last successfully fetched model list, used when the site is unreachable at startup. */
  models?: readonly ModelInfo[]
  /** "config": rebuilt from the accounts file; "manual": imported by hand in the TUI. */
  origin?: "config" | "manual"
}

const STORAGE_KEY = "providers"

async function loadStored(ctx: PluginCtx): Promise<PersistedProvider[]> {
  const raw = await ctx.storage.get(STORAGE_KEY)
  if (!Array.isArray(raw)) return []
  return raw as unknown as PersistedProvider[]
}

async function saveStored(ctx: PluginCtx, list: readonly PersistedProvider[]): Promise<void> {
  await ctx.storage.set(STORAGE_KEY, list as unknown as Parameters<PluginCtx["storage"]["set"]>[1])
}

function toModelInfo(providerID: Provider.ID, id: string, displayName: string): Model.Info {
  return { ...Model.Info.default(providerID, Model.ID.make(id)), modelID: id as Model.ID, name: displayName }
}

function selectModels(all: readonly ModelInfo[], modelIDs: readonly string[] | null): ModelInfo[] {
  return modelIDs === null ? [...all] : all.filter((m) => modelIDs.includes(m.id))
}

/** Fetch a fresh key + model list for a stored provider. */
async function fetchProvider(p: PersistedProvider, signal: AbortSignal): Promise<PersistedProvider> {
  const key =
    p.account.type === "openai" ? p.account.token : await resolveKey(p.account, p.token.id, p.token.key, signal)
  const models = await fetchModels(p.account, key, signal)
  return { ...p, key, models }
}

export default Plugin.define({
  id: "opencode-newapi-provider",
  async setup(ctx) {
    /**
     * Single source of truth for registered providers. The one provider transform
     * below replays this map; every change mutates it and calls `ctx.provider.reload()`.
     */
    const active = new Map<string, PersistedProvider>()

    await ctx.provider.transform((editor) => {
      for (const p of active.values()) {
        const pid = Provider.ID.make(p.providerID)
        const models = selectModels(p.models ?? [], p.modelIDs).map((m) =>
          toModelInfo(pid, m.id, displayModelName(p.account, m)),
        )
        if (models.length === 0) continue
        editor.add({
          info: {
            ...Provider.Info.empty(pid),
            name: p.name,
            activation: "enabled",
            package: providerPackage(p.token.name),
            settings: {
              setCacheKey: true,
              headerTimeout: false,
              chunkTimeout: 600000,
              timeout: false,
              baseURL: p.baseURL,
              apiKey: p.key,
            },
          },
          models,
        })
      }
    })

    const persist = () => saveStored(ctx, [...active.values()])

    /** Refresh stored providers (all, or one). Failures keep the cached models. */
    const refresh = async (providerID?: string) => {
      const targets = [...active.values()].filter((p) => !providerID || p.providerID === providerID)
      const results = await Promise.allSettled(
        targets.map((p) => fetchProvider(p, AbortSignal.timeout(30_000))),
      )
      const failed: { providerID: string; error: string }[] = []
      let refreshed = 0
      results.forEach((r, i) => {
        const target = targets[i]!
        if (r.status === "fulfilled") {
          active.set(target.providerID, r.value)
          refreshed++
        } else {
          failed.push({ providerID: target.providerID, error: String((r.reason as Error)?.message ?? r.reason) })
        }
      })
      await persist()
      await ctx.provider.reload()
      return { refreshed, failed }
    }

    /**
     * Rebuild every provider from the accounts file: the file is the source of
     * truth for which providers exist, and the gateway's model list is the
     * source of truth for which models they offer.
     *
     * - config providers are re-fetched from scratch (key + models)
     * - a provider whose fetch fails keeps its last known models ("kept")
     * - providers no longer present in the file are dropped
     * - manually imported providers are kept unless the file claims the same id
     */
    const sync = async (accountsFile?: string) => {
      const file = accountsFile ?? ctx.options.accountsFile ?? ACCOUNTS_DEFAULT
      const fs = await import("node:fs/promises")
      const raw = await fs.readFile(file, "utf8")
      const parsed = JSON.parse(raw) as { accounts?: Account[] }
      const accounts = parsed.accounts ?? []
      const signal = AbortSignal.timeout(60_000)

      const fresh = new Map<string, PersistedProvider>()
      const failed: { providerID: string; error: string }[] = []
      const providers: { providerID: string; name: string; modelCount: number; total: number; status: "synced" | "kept" }[] = []

      const build = async (entry: PersistedProvider, providerID: string) => {
        try {
          const built = await fetchProvider(entry, signal)
          fresh.set(providerID, { ...built, origin: "config" })
          providers.push({
            providerID,
            name: built.name,
            modelCount: built.models?.length ?? 0,
            total: built.models?.length ?? 0,
            status: "synced",
          })
        } catch (err) {
          failed.push({ providerID, error: String((err as Error)?.message ?? err) })
          const previous = active.get(providerID)
          if (previous) {
            fresh.set(providerID, previous)
            providers.push({
              providerID,
              name: previous.name,
              modelCount: previous.models?.length ?? 0,
              total: previous.models?.length ?? 0,
              status: "kept",
            })
          }
        }
      }

      for (const account of accounts) {
        if (account.type === "openai") {
          const providerID = makeDirectPID(account.name)
          await build(
            {
              providerID,
              account,
              token: { id: "", name: account.name, status: 1, key: account.token },
              name: account.name,
              baseURL: normalizeBase(account),
              key: account.token,
              modelIDs: null,
            },
            providerID,
          )
          continue
        }
        let tokens: TokenInfo[] = []
        try {
          tokens = await fetchTokens(account, signal)
        } catch (err) {
          failed.push({ providerID: makePID(account.name, account.name), error: String((err as Error)?.message ?? err) })
          continue
        }
        const enabled = tokens.filter((t) => t.status === 1)
        const usable = enabled.length > 0 ? enabled : tokens
        for (const token of usable) {
          const providerID = makePID(account.name, token.name, token.id)
          await build(
            {
              providerID,
              account,
              token,
              name: makeName(account, token.name),
              baseURL: normalizeBase(account),
              key: "",
              modelIDs: null,
            },
            providerID,
          )
        }
      }

      // Keep manually imported providers, unless the config file owns the same id.
      for (const p of active.values()) {
        if (p.origin === "manual" && !fresh.has(p.providerID)) fresh.set(p.providerID, p)
      }

      const removed = [...active.keys()].filter((id) => !fresh.has(id))
      active.clear()
      for (const [id, p] of fresh) active.set(id, p)
      await persist()
      await ctx.provider.reload()

      return {
        synced: providers.filter((p) => p.status === "synced").length,
        kept: providers.filter((p) => p.status === "kept").length,
        removed,
        providers,
        failed,
      }
    }

    // Restore from storage using cached data immediately, then refresh in the
    // background so a slow or offline site never blocks plugin startup.
    for (const p of await loadStored(ctx)) active.set(p.providerID, { ...p, origin: p.origin ?? "manual" })
    if (active.size > 0) {
      await ctx.provider.reload()
      void refresh().catch((err) => console.error("[newapi-provider] startup refresh failed", err))
    }

    // A server command reaches every client (web, desktop, TUI); GUI plugin
    // bundles only load in the desktop app, not in a browser tab.
    await ctx.command.transform((editor) => {
      editor.add({
        name: "newapi-sync",
        description: "NewAPI: 按账户配置重建 provider 与模型",
        execute: async () => {
          const result = await sync()
          console.log(
            `[newapi-provider] sync: ${result.synced} synced, ${result.kept} kept, removed=[${result.removed.join(",")}]`,
            result.failed,
          )
        },
      })
    })

    await ctx.rpc.register(NewApiRPC, {
      listAccounts: guard(async (input: unknown) => {
        const file = (input as { accountsFile?: string }).accountsFile ?? ctx.options.accountsFile ?? ACCOUNTS_DEFAULT
        const raw = await import("node:fs/promises").then((fs) => fs.readFile(file as string, "utf8"))
        const parsed = JSON.parse(raw) as { accounts?: Account[] }
        return parsed.accounts ?? []
      }),

      listTokens: guard(async (input: unknown) => {
        const { account } = input as { account: Account }
        return { tokens: await fetchTokens(account, AbortSignal.timeout(30_000)) }
      }),

      listModels: guard(async (input: unknown) => {
        const { account, tokenID } = input as { account: Account; tokenID?: string }
        const signal = AbortSignal.timeout(30_000)
        if (account.type === "openai") {
          return { models: await fetchModels(account, account.token, signal) }
        }
        const token = (await fetchTokens(account, signal)).find((t) => t.id === tokenID)
        if (!token) return { models: [] }
        const key = await resolveKey(account, token.id, token.key, signal)
        return { models: await fetchModels(account, key, signal) }
      }),

      register: guard(async (input: unknown) => {
        const { account, tokenID, modelIDs } = input as {
          account: Account
          tokenID?: string
          modelIDs: readonly string[] | null
        }
        const signal = AbortSignal.timeout(30_000)
        let entry: PersistedProvider
        if (account.type === "openai") {
          entry = {
            providerID: makeDirectPID(account.name),
            account,
            token: { id: "", name: account.name, status: 1, key: account.token },
            name: account.name,
            baseURL: normalizeBase(account),
            key: account.token,
            modelIDs,
          }
        } else {
          const token = (await fetchTokens(account, signal)).find((t) => t.id === tokenID)
          if (!token) throw new Error(`token ${tokenID} not found`)
          entry = {
            providerID: makePID(account.name, token.name, token.id),
            account,
            token,
            name: makeName(account, token.name),
            baseURL: normalizeBase(account),
            key: "",
            modelIDs,
          }
        }
        entry = await fetchProvider(entry, signal)
        const all = entry.models ?? []
        const chosen = selectModels(all, modelIDs)
        if (chosen.length === 0) throw new Error("no models selected")

        entry = { ...entry, modelIDs: modelIDs === null ? null : [...modelIDs], origin: "manual" }
        active.set(entry.providerID, entry)
        await persist()
        await ctx.provider.reload()
        return { providerID: entry.providerID, name: entry.name, modelCount: chosen.length, total: all.length }
      }),

      refresh: guard(async (input: unknown) => refresh((input as { providerID?: string }).providerID)),

      sync: guard(async (input: unknown) => sync((input as { accountsFile?: string }).accountsFile)),

      listStored: async () => {
        const providers: StoredProvider[] = [...active.values()].map((p) => ({
          providerID: p.providerID,
          account: p.account,
          token: p.token,
          modelIDs: p.modelIDs,
          name: p.name,
          baseURL: p.baseURL,
          origin: p.origin ?? "manual",
        }))
        return { providers }
      },

      remove: async (input) => {
        const { providerID } = input as { providerID: string }
        const removed = active.delete(providerID)
        await persist()
        await ctx.provider.reload()
        return { removed }
      },
    })
  },
})
