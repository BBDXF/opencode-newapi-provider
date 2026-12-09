"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/gui.ts
var gui_exports = {};
__export(gui_exports, {
  default: () => gui_default
});
module.exports = __toCommonJS(gui_exports);
var import_gui = require("@opencode/plugin/gui");

// src/rpc.ts
var import_rpc = require("@opencode/plugin/rpc");
var NewApiRPC = import_rpc.Rpc.define({
  id: "newapi-provider",
  methods: {
    listAccounts: {
      errors: { failed: { type: "object", properties: {}, additionalProperties: false } },
      input: {
        type: "object",
        properties: { accountsFile: { type: "string" } },
        additionalProperties: false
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
            type: { enum: ["newapi", "openai"] }
          },
          required: ["name", "url", "token"],
          additionalProperties: false
        }
      }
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
              type: { enum: ["newapi", "openai"] }
            },
            required: ["name", "url", "token"],
            additionalProperties: false
          }
        },
        required: ["account"],
        additionalProperties: false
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
                key: { type: "string" }
              },
              required: ["id", "name", "status", "key"],
              additionalProperties: false
            }
          }
        },
        required: ["tokens"],
        additionalProperties: false
      }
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
              type: { enum: ["newapi", "openai"] }
            },
            required: ["name", "url", "token"],
            additionalProperties: false
          },
          tokenID: { type: "string" }
        },
        required: ["account"],
        additionalProperties: false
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
                name: { type: "string" }
              },
              required: ["id"],
              additionalProperties: false
            }
          }
        },
        required: ["models"],
        additionalProperties: false
      }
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
              type: { enum: ["newapi", "openai"] }
            },
            required: ["name", "url", "token"],
            additionalProperties: false
          },
          tokenID: { type: "string" },
          modelIDs: { anyOf: [{ type: "array", items: { type: "string" } }, { type: "null" }] }
        },
        required: ["account"],
        additionalProperties: false
      },
      output: {
        type: "object",
        properties: {
          providerID: { type: "string" },
          name: { type: "string" },
          modelCount: { type: "number" },
          total: { type: "number" }
        },
        required: ["providerID", "name", "modelCount", "total"],
        additionalProperties: false
      }
    },
    listStored: {
      input: {
        type: "object",
        properties: {},
        additionalProperties: false
      },
      output: {
        type: "object",
        properties: {
          providers: {
            type: "array",
            items: { type: "object", additionalProperties: true }
          }
        },
        required: ["providers"],
        additionalProperties: false
      }
    },
    refresh: {
      errors: { failed: { type: "object", properties: {}, additionalProperties: false } },
      input: {
        type: "object",
        properties: { providerID: { type: "string" } },
        additionalProperties: false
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
              additionalProperties: false
            }
          }
        },
        required: ["refreshed", "failed"],
        additionalProperties: false
      }
    },
    sync: {
      errors: { failed: { type: "object", properties: {}, additionalProperties: false } },
      input: {
        type: "object",
        properties: { accountsFile: { type: "string" } },
        additionalProperties: false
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
                status: { enum: ["synced", "kept"] }
              },
              required: ["providerID", "name", "modelCount", "total", "status"],
              additionalProperties: false
            }
          },
          failed: {
            type: "array",
            items: {
              type: "object",
              properties: { providerID: { type: "string" }, error: { type: "string" } },
              required: ["providerID", "error"],
              additionalProperties: false
            }
          }
        },
        required: ["synced", "kept", "removed", "providers", "failed"],
        additionalProperties: false
      }
    },
    remove: {
      input: {
        type: "object",
        properties: { providerID: { type: "string" } },
        required: ["providerID"],
        additionalProperties: false
      },
      output: {
        type: "object",
        properties: { removed: { type: "boolean" } },
        required: ["removed"],
        additionalProperties: false
      }
    }
  },
  events: {}
});
function errorMessage(err) {
  if (err && typeof err === "object" && "message" in err) return String(err.message);
  return String(err);
}
var TRANSIENT = /* @__PURE__ */ new Set(["rpc.unavailable", "rpc.method_not_found"]);
async function withRetry(fn, attempts = 10, delayMs = 500) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      const type = err?.type;
      if (attempt >= attempts || typeof type !== "string" || !TRANSIENT.has(type)) throw err;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}
function resilient(client) {
  return new Proxy(client, {
    get(target, key, receiver) {
      const value = Reflect.get(target, key, receiver);
      return typeof value === "function" ? (...args) => withRetry(() => value.apply(target, args)) : value;
    }
  });
}

// src/gui.ts
function siteHost(url) {
  const base = url.replace(/\/+$/, "").replace(/\/v1$/, "");
  return base.replace(/^[a-z]+:\/\//i, "").replace(/^([^./]+).*$/i, "$1");
}
var errorOf = errorMessage;
var setup = (ctx) => {
  const rpc = () => resilient(ctx.client.rpc(NewApiRPC));
  const accountsFile = ctx.options.accountsFile;
  const toast = (description, variant = "success") => ctx.toast.show({ title: "NewAPI", description, variant });
  const pickAccount = async () => {
    let list;
    try {
      list = await rpc().listAccounts({ accountsFile });
    } catch (err) {
      toast(`\u65E0\u6CD5\u8BFB\u53D6\u8D26\u6237\u6587\u4EF6: ${errorOf(err)}`, "error");
      return void 0;
    }
    if (list.length === 0) {
      toast("\u8D26\u6237\u5217\u8868\u4E3A\u7A7A\uFF0C\u8BF7\u7F16\u8F91\u8D26\u6237\u6587\u4EF6", "error");
      return void 0;
    }
    if (list.length === 1) return list[0];
    return ctx.dialogs.select({
      title: "\u9009\u62E9\u8D26\u6237\uFF08New API \u6216 OpenAI \u517C\u5BB9\uFF09",
      placeholder: "\u641C\u7D22\u8D26\u6237\u2026",
      options: list.map((a) => ({
        title: `${a.type === "openai" ? "[OpenAI]" : "[NewAPI]"} ${a.name ?? ""}  ${a.url}`,
        value: a,
        description: a.type === "openai" ? "\u76F4\u8FDE sk-key" : a.user ? `\u7528\u6237 ${a.user}` : "\u7BA1\u7406\u63A5\u53E3"
      }))
    });
  };
  const pickToken = async (account) => {
    let tokens;
    try {
      tokens = (await rpc().listTokens({ account })).tokens;
    } catch (err) {
      toast(`\u62C9\u53D6 token \u5931\u8D25: ${errorOf(err)}`, "error");
      return void 0;
    }
    if (tokens.length === 0) {
      toast("\u8BE5\u8D26\u6237\u6CA1\u6709\u4EFB\u4F55 token", "error");
      return void 0;
    }
    const enabled = tokens.filter((t) => t.status === 1);
    const all = enabled.length > 0 ? enabled : tokens;
    return ctx.dialogs.select({
      title: `\u9009\u62E9 token\uFF08${account.name}\uFF09`,
      placeholder: "\u641C\u7D22 token\u2026",
      options: all.map((t) => ({
        title: `${t.name}${t.status === 1 ? "" : "  (\u7981\u7528)"}`,
        value: t,
        description: `id: ${t.id}`
      }))
    });
  };
  const runImport = async () => {
    const kind = await ctx.dialogs.select({
      title: "\u5BFC\u5165 provider",
      placeholder: "\u9009\u62E9\u6765\u6E90\u2026",
      options: [
        { title: "\u8D26\u6237\u6587\u4EF6\uFF08\u81EA\u52A8\u8BC6\u522B New API / OpenAI \u517C\u5BB9\uFF09", value: "file" },
        { title: "\u624B\u52A8\u8F93\u5165 OpenAI \u517C\u5BB9\u5730\u5740\uFF08url + sk-key\uFF09", value: "manual" }
      ]
    });
    if (!kind) return;
    let account;
    let tokenName;
    let tokenID;
    if (kind === "manual") {
      const url = await ctx.dialogs.prompt({
        title: "\u57FA\u7840 URL\uFF08OpenAI \u517C\u5BB9\uFF0C\u53EF\u5E26 /v1\uFF09",
        placeholder: "https://api.example.com/v1"
      });
      if (!url) return;
      const key = await ctx.dialogs.prompt({ title: "API Key", placeholder: "sk-...", secret: true });
      if (!key) return;
      const displayName = await ctx.dialogs.prompt({ title: "\u663E\u793A\u540D\u79F0\uFF08\u81EA\u5B9A\u4E49 provider \u540D\uFF09", placeholder: "my-direct" }) || siteHost(url);
      account = { name: displayName, url, token: key, type: "openai" };
      tokenName = displayName;
    } else {
      const picked = await pickAccount();
      if (!picked) return;
      account = picked;
      if (account.type === "openai") {
        tokenName = account.name;
      } else {
        const token = await pickToken(account);
        if (!token) return;
        tokenName = token.name;
        tokenID = token.id;
      }
    }
    let models;
    try {
      models = (await rpc().listModels({ account, tokenID })).models;
    } catch (err) {
      toast(`\u62C9\u53D6\u6A21\u578B\u5931\u8D25: ${errorOf(err)}`, "error");
      return;
    }
    if (models.length === 0) {
      toast("\u8BE5 token \u6CA1\u6709\u53EF\u7528\u6A21\u578B\uFF08\u5206\u7EC4\u53EF\u80FD\u672A\u914D\u7F6E\u6A21\u578B\uFF09", "error");
      return;
    }
    const importAll = await ctx.dialogs.confirm({
      title: `\u5BFC\u5165\u6A21\u578B\uFF08${account.name} / ${tokenName}\uFF09`,
      description: `\u8BE5 token \u5171\u6709 ${models.length} \u4E2A\u53EF\u7528\u6A21\u578B\u3002\u9009\u62E9\u201C\u5168\u90E8\u5BFC\u5165\u201D\u76F4\u63A5\u4F7F\u7528\u5168\u90E8\uFF0C\u6216\u9010\u4E2A\u6311\u9009\u3002`,
      confirm: "\u5168\u90E8\u5BFC\u5165",
      cancel: "\u9010\u4E2A\u6311\u9009"
    });
    let modelIDs = null;
    if (!importAll) {
      const picked = [];
      for (; ; ) {
        const remaining = models.filter((m) => !picked.includes(m.id));
        if (remaining.length === 0) break;
        const choice = await ctx.dialogs.select({
          title: `\u6311\u9009\u6A21\u578B\uFF08\u5DF2\u9009 ${picked.length} \u4E2A\uFF0C\u6309 Esc \u5B8C\u6210\uFF09`,
          placeholder: "\u641C\u7D22\u6A21\u578B\u2026",
          options: remaining.map((m) => ({ title: m.name ?? m.id, value: m.id, description: m.id }))
        });
        if (choice === void 0) break;
        picked.push(choice);
      }
      if (picked.length === 0) {
        toast("\u672A\u9009\u62E9\u4EFB\u4F55\u6A21\u578B\uFF0C\u5DF2\u53D6\u6D88", "error");
        return;
      }
      modelIDs = picked;
    }
    try {
      const result = await rpc().register({ account, tokenID, modelIDs });
      toast(`\u5DF2\u5BFC\u5165 ${result.providerID}\uFF1A${result.modelCount}/${result.total} \u4E2A\u6A21\u578B`);
    } catch (err) {
      toast(`\u5BFC\u5165\u5931\u8D25: ${errorOf(err)}`, "error");
    }
  };
  const runRemove = async () => {
    let providers;
    try {
      providers = (await rpc().listStored({})).providers;
    } catch (err) {
      toast(`\u8BFB\u53D6\u5931\u8D25: ${errorOf(err)}`, "error");
      return;
    }
    if (providers.length === 0) {
      toast("\u5C1A\u672A\u5BFC\u5165\u4EFB\u4F55 provider", "error");
      return;
    }
    const target = await ctx.dialogs.select({
      title: "\u79FB\u9664\u5DF2\u5BFC\u5165\u7684 provider",
      placeholder: "\u641C\u7D22\u2026",
      options: providers.map((p) => ({
        title: p.name,
        value: p.providerID,
        description: `${p.providerID}${p.origin === "config" ? "\uFF08\u914D\u7F6E\uFF09" : "\uFF08\u624B\u52A8\uFF09"}`
      }))
    });
    if (!target) return;
    if (!await ctx.dialogs.confirm({ title: "\u786E\u8BA4\u79FB\u9664", description: `\u79FB\u9664 ${target} ?`, danger: true })) return;
    try {
      await rpc().remove({ providerID: target });
      toast(`\u5DF2\u79FB\u9664 ${target}`);
    } catch (err) {
      toast(`\u79FB\u9664\u5931\u8D25: ${errorOf(err)}`, "error");
    }
  };
  const runRefresh = async () => {
    try {
      const result = await rpc().sync({});
      const lines = result.providers.map(
        (p) => `${p.providerID}\uFF1A${p.modelCount} \u4E2A\u6A21\u578B${p.status === "kept" ? "\uFF08\u6CBF\u7528\u4E0A\u6B21\u7F13\u5B58\uFF09" : ""}`
      );
      if (result.removed.length > 0) lines.push(`\u5DF2\u79FB\u9664\uFF08\u914D\u7F6E\u4E2D\u5DF2\u5220\u9664\uFF09\uFF1A${result.removed.join(", ")}`);
      lines.push(...result.failed.map((f) => `${f.providerID} \u5931\u8D25\uFF1A${f.error}`));
      toast(`\u540C\u6B65 ${result.synced} \u4E2A provider\uFF0C\u4FDD\u7559 ${result.kept} \u4E2A
${lines.join("\n")}`, result.failed.length > 0 ? "error" : "success");
    } catch (err) {
      toast(`\u540C\u6B65\u5931\u8D25: ${errorOf(err)}`, "error");
    }
  };
  ctx.add(import_gui.Command, {
    id: "import",
    title: "NewAPI: \u5BFC\u5165 provider\uFF08\u8D26\u6237\u6587\u4EF6\u6216\u624B\u586B URL\uFF09",
    group: "New API",
    slash: { name: "newapi-import" },
    suggested: true,
    run: () => void runImport()
  });
  ctx.add(import_gui.Command, {
    id: "refresh",
    title: "NewAPI: \u6309\u8D26\u6237\u914D\u7F6E\u91CD\u5EFA provider \u4E0E\u6A21\u578B",
    group: "New API",
    slash: { name: "newapi-refresh" },
    run: () => void runRefresh()
  });
  ctx.add(import_gui.Command, {
    id: "remove",
    title: "NewAPI: \u79FB\u9664\u5DF2\u5BFC\u5165\u7684 provider",
    group: "New API",
    slash: { name: "newapi-remove" },
    run: () => void runRemove()
  });
};
var gui_default = import_gui.Plugin.define({ setup });
