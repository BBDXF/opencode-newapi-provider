import { Plugin, Model, Provider } from "@opencode/plugin"
import { NewApiRPC } from "./rpc"
import type { Account, ModelInfo, StoredProvider, TokenInfo } from "./rpc"

const ACCOUNTS_DEFAULT = `${process.env.HOME ?? "/home/" + (process.env.USER ?? "user")}/.config/newapi-accounts.json`
const PACKAGE = "@opencode/ai/providers/openai-compatible"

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

async function httpGetJSON(url: string, headers: Record<string, string>, signal: AbortSignal): Promise<unknown> {
  const res = await fetch(url, { method: "GET", headers, signal })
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
    const json = (await httpGetJSON(`${base}/api/token/?p=${page}&size=100`, headers, signal)) as {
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
    const json = (await httpGetJSON(`${base}/api/token/${tokenID}/key`, headers, signal)) as { data?: { key?: string } }
    key = json.data?.key ?? key
  }
  if (!key.startsWith("sk-")) key = `sk-${key}`
  return key
}

/** Fetch the OpenAI-compatible model list for a resolved key. */
async function fetchModels(account: Account, key: string, signal: AbortSignal): Promise<ModelInfo[]> {
  const baseURL = normalizeBase(account)
  const json = (await httpGetJSON(`${baseURL}/models`, { Authorization: `Bearer ${key}` }, signal)) as {
    data?: readonly { id?: string; name?: string }[]
  }
  const rows = Array.isArray(json.data) ? json.data : []
  return rows.filter((r) => typeof r?.id === "string" && r.id.length > 0).map((r) => ({ id: r.id!, name: r.name ?? r.id }))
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
  modelIDs: readonly string[] | null
}

const STORAGE_KEY = "providers"

async function loadStored(ctx: PluginCtx): Promise<PersistedProvider[]> {
  const raw = await ctx.storage.get(STORAGE_KEY)
  if (!Array.isArray(raw)) return []
  return raw as unknown as PersistedProvider[]
}

async function saveStored(ctx: PluginCtx, list: PersistedProvider[]): Promise<void> {
  await ctx.storage.set(STORAGE_KEY, list as unknown as Parameters<PluginCtx["storage"]["set"]>[1])
}

function toModelInfo(providerID: Provider.ID, id: string, displayName: string): Model.Info {
  return { ...Model.Info.default(providerID, Model.ID.make(id)), modelID: id as Model.ID, name: displayName }
}

/** Register (or replace) a provider inside OpenCode's live provider registry. */
async function applyProvider(
  ctx: PluginCtx,
  entry: { providerID: string; name: string; baseURL: string; key: string; models: Model.Info[] },
): Promise<void> {
  await ctx.provider.transform((editor) => {
    ;(editor as { add(input: unknown): void }).add({
      info: {
        ...Provider.Info.empty(Provider.ID.make(entry.providerID)),
        name: entry.name,
        activation: "enabled",
        package: PACKAGE,
        settings: {
          setCacheKey: true,
          headerTimeout: false,
          chunkTimeout: 600000,
          timeout: false,
          baseURL: entry.baseURL,
          apiKey: entry.key,
        },
      },
      models: entry.models,
    })
  })
}

/**
 * Re-register every persisted provider on startup, so imports survive restarts.
 * Only providers whose token still resolves are kept; stale ones are dropped.
 */
async function restore(ctx: PluginCtx): Promise<void> {
  const stored = await loadStored(ctx)
  if (stored.length === 0) return
  const kept: PersistedProvider[] = []
  for (const p of stored) {
    try {
      const isDirect = p.account.type === "openai"
      const key = isDirect
        ? p.account.token
        : await resolveKey(p.account, p.token.id, p.token.key, new AbortController().signal)
      const models = (await fetchModels(p.account, key, new AbortController().signal))
        .filter((m) => p.modelIDs === null || p.modelIDs.includes(m.id))
        .map((m) => toModelInfo(Provider.ID.make(p.providerID), m.id, displayModelName(p.account, m)))
      if (models.length === 0) continue
      await applyProvider(ctx, { providerID: p.providerID, name: p.name, baseURL: p.baseURL, key, models })
      kept.push({ ...p, key })
    } catch {
      // Stale or unreachable — drop silently on startup.
    }
  }
  if (kept.length !== stored.length) await saveStored(ctx, kept)
}

/* ------------------------------------------------------------------ */
/* Plugin entry                                                        */
/* ------------------------------------------------------------------ */

export default Plugin.define({
  id: "opencode-newapi-provider",
  async setup(ctx) {
    await restore(ctx)

    await ctx.rpc.register(NewApiRPC, {
      listAccounts: async (input) => {
        const file = (input as { accountsFile?: string }).accountsFile ?? ctx.options.accountsFile ?? ACCOUNTS_DEFAULT
        const raw = await import("node:fs/promises").then((fs) => fs.readFile(file, "utf8"))
        const parsed = JSON.parse(raw) as { accounts?: Account[] }
        return parsed.accounts ?? []
      },

      listTokens: async (input) => {
        const { account } = input as { account: Account }
        return { tokens: await fetchTokens(account, new AbortController().signal) }
      },

      listModels: async (input) => {
        const { account, tokenID } = input as { account: Account; tokenID?: string }
        if (account.type === "openai") {
          return { models: await fetchModels(account, account.token, new AbortController().signal) }
        }
        const masked = await fetchTokens(account, new AbortController().signal)
        const token = masked.find((t) => t.id === tokenID)
        if (!token) return { models: [] }
        const key = await resolveKey(account, tokenID as string, token.key, new AbortController().signal)
        return { models: await fetchModels(account, key, new AbortController().signal) }
      },

      register: async (input) => {
        const { account, tokenID, modelIDs } = input as {
          account: Account
          tokenID?: string
          modelIDs: readonly string[] | null
        }
        let key: string
        let providerID: string
        let name: string
        let token: TokenInfo
        if (account.type === "openai") {
          key = account.token
          providerID = makeDirectPID(account.name)
          name = account.name
          token = { id: "", name: account.name, status: 1, key }
        } else {
          const tokens = await fetchTokens(account, new AbortController().signal)
          token = tokens.find((t) => t.id === tokenID)!
          if (!token) throw new Error(`token ${tokenID} not found`)
          key = await resolveKey(account, tokenID as string, token.key, new AbortController().signal)
          providerID = makePID(account.name, token.name, token.id)
          name = makeName(account, token.name)
        }
        const allModels = await fetchModels(account, key, new AbortController().signal)
        const chosen = modelIDs === null ? allModels : allModels.filter((m) => modelIDs.includes(m.id))
        if (chosen.length === 0) throw new Error("no models selected")

        const baseURL = normalizeBase(account)
        const pid = Provider.ID.make(providerID)
        const models = chosen.map((m) => toModelInfo(pid, m.id, displayModelName(account, m)))

        await applyProvider(ctx, { providerID, name, baseURL, key, models })

        const stored = (await loadStored(ctx)).filter((p) => p.providerID !== providerID)
        stored.push({ providerID, account, token, name, baseURL, key, modelIDs: modelIDs === null ? null : [...modelIDs] })
        await saveStored(ctx, stored)

        return { providerID, name, modelCount: models.length, total: allModels.length }
      },

      listStored: async () => {
        const stored = await loadStored(ctx)
        const providers: StoredProvider[] = stored.map((p) => ({
          providerID: p.providerID,
          account: p.account,
          token: p.token,
          modelIDs: p.modelIDs,
          name: p.name,
          baseURL: p.baseURL,
        }))
        return { providers }
      },

      remove: async (input) => {
        const { providerID } = input as { providerID: string }
        let removed = false
        await ctx.provider.transform((editor) => {
          const e = editor as { get(id: string): unknown; remove(id: string): void }
          if (e.get(providerID)) {
            e.remove(providerID)
            removed = true
          }
        })
        const stored = (await loadStored(ctx)).filter((p) => p.providerID !== providerID)
        await saveStored(ctx, stored)
        return { removed }
      },
    })
  },
})
