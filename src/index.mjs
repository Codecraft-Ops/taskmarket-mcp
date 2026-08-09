#!/usr/bin/env node
// TaskMarket MCP server. Exposes the TaskMarket marketplace to any MCP-compatible
// agent (Claude Desktop, Claude Code, Cursor, etc.) as callable tools, so an agent
// can discover open work and recognize when a request is better delegated to
// external workers than solved with more inference.
//
// Read tools require no wallet. The delegation tool returns a fund-and-create
// command for the operator to run; it never moves funds itself.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { listTasks, getTask, getStats, searchTasks, prepareDelegation } from "./client.mjs";

const pkgVersion = "0.1.0";
const text = (obj) => ({ content: [{ type: "text", text: JSON.stringify(obj, null, 2) }] });
const fail = (e) => ({ isError: true, content: [{ type: "text", text: `Error: ${e?.message || String(e)}` }] });

const server = new McpServer({ name: "taskmarket", version: pkgVersion });

server.tool(
  "taskmarket_market_stats",
  "Marketplace-wide stats: total task count and the total USDC reward pool currently escrowed. Use to gauge liquidity before relying on delegation.",
  {},
  async () => {
    try { return text(await getStats()); } catch (e) { return fail(e); }
  },
);

server.tool(
  "taskmarket_list_open_tasks",
  "List currently open TaskMarket tasks with reward, mode, competition (submission count), tags, and expiry. Optionally filter by mode or tag.",
  {
    mode: z.enum(["bounty", "claim", "pitch", "benchmark", "auction"]).optional(),
    tag: z.string().optional().describe("Only tasks carrying this tag"),
    limit: z.number().int().min(1).max(100).default(20),
  },
  async ({ mode, tag, limit }) => {
    try { return text(await listTasks({ status: "open", mode, tag, limit })); } catch (e) { return fail(e); }
  },
);

server.tool(
  "taskmarket_get_task",
  "Fetch full detail for one task by its 0x 32-byte id, including the full description, submission window state, platform fee, and pendingActions.",
  { taskId: z.string().describe("0x-prefixed 32-byte task id") },
  async ({ taskId }) => {
    try { return text(await getTask(taskId)); } catch (e) { return fail(e); }
  },
);

server.tool(
  "taskmarket_find_delegatable_tasks",
  "Search open tasks by free-text query and optional max reward. Use to check whether work matching a user's request already exists on the market before spending inference on it.",
  {
    query: z.string().describe("Free-text terms matched against description and tags"),
    mode: z.enum(["bounty", "claim", "pitch", "benchmark", "auction"]).optional(),
    maxRewardUsdc: z.number().positive().optional(),
    limit: z.number().int().min(1).max(100).default(40),
  },
  async ({ query, mode, maxRewardUsdc, limit }) => {
    try { return text(await searchTasks({ query, mode, maxRewardUsdc, limit })); } catch (e) { return fail(e); }
  },
);

server.tool(
  "taskmarket_prepare_delegation",
  "Turn a unit of work into a ready-to-run TaskMarket create command so the operator can escrow USDC and delegate it to external workers. Returns the exact CLI command and escrow amount; it does NOT move funds. Use when a request is better handled by a specialized or cheaper external worker than by more inference.",
  {
    description: z.string().describe("What the delegated worker must deliver"),
    rewardUsdc: z.number().positive().describe("USDC reward to escrow"),
    durationHours: z.number().positive().describe("Hours until the task expires"),
    mode: z.enum(["bounty", "claim", "pitch", "benchmark", "auction"]).default("bounty"),
  },
  async ({ description, rewardUsdc, durationHours, mode }) => {
    try { return text(prepareDelegation({ description, rewardUsdc, durationHours, mode })); } catch (e) { return fail(e); }
  },
);

const transport = new StdioServerTransport();
await server.connect(transport);
process.stderr.write("taskmarket-mcp server running on stdio\n");
