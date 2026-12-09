import { Rpc } from "@opencode/plugin/rpc"

/**
 * Shape of one entry in the accounts file (default `~/.config/newapi-accounts.json`):
 * { "accounts": [ { "name": "wzw", "url": "https://wzw.pp.ua", "user": "10420", "token": "sk-..." } ] }
 */
export interface Account {
  readonly name: string
  readonly url: string
  readonly user?: string
  readonly token: string
  /** "newapi" (default): token is a New API system access token; "openai": direct OpenAI-compatible provider. */
  readonly type?: "newapi" | "openai"
}

/** A token as returned by the New API management API (`GET /api/token/`). */
export interface TokenInfo {
  readonly id: string
  readonly name: string
  readonly status: number
  readonly key: string
}

/** A model returned by `GET /v1/models` (OpenAI-compatible). */
export interface ModelInfo {
  readonly id: string
  readonly name?: string
}

export interface ListAccountsInput {
  readonly accountsFile?: string
}

export interface ListTokensInput {
  readonly account: Account
}

export interface ListModelsInput {
  readonly account: Account
  readonly tokenID?: string
}

export interface RegisterInput {
  readonly account: Account
  readonly tokenID?: string
  /** When null, every available model is imported. */
  readonly modelIDs: readonly string[] | null
}

export interface ListTokensOutput {
  readonly tokens: TokenInfo[]
}

export interface ListModelsOutput {
  readonly models: ModelInfo[]
}

export interface RegisterOutput {
  readonly providerID: string
  readonly name: string
  readonly modelCount: number
  readonly total: number
}

export interface ListStoredOutput {
  readonly providers: readonly StoredProvider[]
}

export interface StoredProvider {
  readonly providerID: string
  readonly account: Account
  readonly token: TokenInfo
  readonly modelIDs: readonly string[] | null
  readonly name: string
  readonly baseURL: string
  /** "config": rebuilt from the accounts file; "manual": imported by hand in the TUI. */
  readonly origin?: "config" | "manual"
}

export interface SyncInput {
  /** Accounts file to read. Defaults to the plugin's accounts file. */
  readonly accountsFile?: string
}

export interface SyncProviderResult {
  readonly providerID: string
  readonly name: string
  readonly modelCount: number
  readonly total: number
  /** "synced": rebuilt from the config; "kept": previous cache kept because the fetch failed. */
  readonly status: "synced" | "kept"
}

export interface SyncOutput {
  readonly synced: number
  readonly kept: number
  readonly removed: readonly string[]
  readonly providers: readonly SyncProviderResult[]
  readonly failed: readonly { readonly providerID: string; readonly error: string }[]
}

export interface RefreshInput {
  /** Omit to refresh every imported provider. */
  readonly providerID?: string
}

export interface RefreshOutput {
  readonly refreshed: number
  readonly failed: readonly { readonly providerID: string; readonly error: string }[]
}

export interface RemoveInput {
  readonly providerID: string
}

/**
 * RPC contract between the TUI part (drives the interactive flow) and the
 * server part (talks to New API and registers providers inside OpenCode).
 */
export const NewApiRPC = Rpc.define({
  id: "newapi-provider",
  methods: {
    listAccounts: {
      errors: { failed: { type: "object", properties: {}, additionalProperties: false } },
      input: {
        type: "object",
        properties: { accountsFile: { type: "string" } },
        additionalProperties: false,
      },
      output: {
        type: "array",
        items: {
          type: "object",
          properties: {
            name: { type: "string" },
            url: { type: "string" },
            user: { type: "string" },
            token: { type: "string" },
            type: { enum: ["newapi", "openai"] },
          },
          required: ["name", "url", "token"],
          additionalProperties: false,
        },
      },
    },
    listTokens: {
      errors: { failed: { type: "object", properties: {}, additionalProperties: false } },
      input: {
        type: "object",
        properties: {
          account: {
            type: "object",
            properties: {
              name: { type: "string" },
              url: { type: "string" },
              user: { type: "string" },
              token: { type: "string" },
              type: { enum: ["newapi", "openai"] },
            },
            required: ["name", "url", "token"],
            additionalProperties: false,
          },
        },
        required: ["account"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          tokens: {
            type: "array",
            items: {
              type: "object",
              properties: {
                id: { type: "string" },
                name: { type: "string" },
                status: { type: "number" },
                key: { type: "string" },
              },
              required: ["id", "name", "status", "key"],
              additionalProperties: false,
            },
          },
        },
        required: ["tokens"],
        additionalProperties: false,
      },
    },
    listModels: {
      errors: { failed: { type: "object", properties: {}, additionalProperties: false } },
      input: {
        type: "object",
        properties: {
          account: {
            type: "object",
            properties: {
              name: { type: "string" },
              url: { type: "string" },
              user: { type: "string" },
              token: { type: "string" },
              type: { enum: ["newapi", "openai"] },
            },
            required: ["name", "url", "token"],
            additionalProperties: false,
          },
          tokenID: { type: "string" },
        },
        required: ["account"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          models: {
            type: "array",
            items: {
              type: "object",
              properties: {
                id: { type: "string" },
                name: { type: "string" },
              },
              required: ["id"],
              additionalProperties: false,
            },
          },
        },
        required: ["models"],
        additionalProperties: false,
      },
    },
    register: {
      errors: { failed: { type: "object", properties: {}, additionalProperties: false } },
      input: {
        type: "object",
        properties: {
          account: {
            type: "object",
            properties: {
              name: { type: "string" },
              url: { type: "string" },
              user: { type: "string" },
              token: { type: "string" },
              type: { enum: ["newapi", "openai"] },
            },
            required: ["name", "url", "token"],
            additionalProperties: false,
          },
          tokenID: { type: "string" },
          modelIDs: { anyOf: [{ type: "array", items: { type: "string" } }, { type: "null" }] },
        },
        required: ["account"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          providerID: { type: "string" },
          name: { type: "string" },
          modelCount: { type: "number" },
          total: { type: "number" },
        },
        required: ["providerID", "name", "modelCount", "total"],
        additionalProperties: false,
      },
    },
    listStored: {
      input: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          providers: {
            type: "array",
            items: { type: "object", additionalProperties: true },
          },
        },
        required: ["providers"],
        additionalProperties: false,
      },
    },
    refresh: {
      errors: { failed: { type: "object", properties: {}, additionalProperties: false } },
      input: {
        type: "object",
        properties: { providerID: { type: "string" } },
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          refreshed: { type: "number" },
          failed: {
            type: "array",
            items: {
              type: "object",
              properties: { providerID: { type: "string" }, error: { type: "string" } },
              required: ["providerID", "error"],
              additionalProperties: false,
            },
          },
        },
        required: ["refreshed", "failed"],
        additionalProperties: false,
      },
    },
    sync: {
      errors: { failed: { type: "object", properties: {}, additionalProperties: false } },
      input: {
        type: "object",
        properties: { accountsFile: { type: "string" } },
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          synced: { type: "number" },
          kept: { type: "number" },
          removed: { type: "array", items: { type: "string" } },
          providers: {
            type: "array",
            items: {
              type: "object",
              properties: {
                providerID: { type: "string" },
                name: { type: "string" },
                modelCount: { type: "number" },
                total: { type: "number" },
                status: { enum: ["synced", "kept"] },
              },
              required: ["providerID", "name", "modelCount", "total", "status"],
              additionalProperties: false,
            },
          },
          failed: {
            type: "array",
            items: {
              type: "object",
              properties: { providerID: { type: "string" }, error: { type: "string" } },
              required: ["providerID", "error"],
              additionalProperties: false,
            },
          },
        },
        required: ["synced", "kept", "removed", "providers", "failed"],
        additionalProperties: false,
      },
    },
    remove: {
      input: {
        type: "object",
        properties: { providerID: { type: "string" } },
        required: ["providerID"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: { removed: { type: "boolean" } },
        required: ["removed"],
        additionalProperties: false,
      },
    },
  },
  events: {},
})

export type NewApiRPC = typeof NewApiRPC

/**
 * Clients throw plain `{ _tag: "RpcError", type, message }` objects, not `Error`
 * instances, so `instanceof Error` and `String(err)` both lose the message.
 */
export function errorMessage(err: unknown): string {
  if (err && typeof err === "object" && "message" in err) return String((err as { message: unknown }).message)
  return String(err)
}

/** Plugins load lazily per directory, so the first RPC after a (re)start can race the registration. */
const TRANSIENT = new Set(["rpc.unavailable", "rpc.method_not_found"])

export async function withRetry<T>(fn: () => Promise<T>, attempts = 10, delayMs = 500): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn()
    } catch (err) {
      const type = (err as { type?: unknown } | null)?.type
      if (attempt >= attempts || typeof type !== "string" || !TRANSIENT.has(type)) throw err
      await new Promise((resolve) => setTimeout(resolve, delayMs))
    }
  }
}

/** Wraps every method of an RPC client with `withRetry`. */
export function resilient<T extends object>(client: T): T {
  return new Proxy(client, {
    get(target, key, receiver) {
      const value = Reflect.get(target, key, receiver)
      return typeof value === "function" ? (...args: unknown[]) => withRetry(() => value.apply(target, args)) : value
    },
  })
}
