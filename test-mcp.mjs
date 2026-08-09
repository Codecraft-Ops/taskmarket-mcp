// End-to-end MCP test: spawn the server over stdio, list tools, and call two of them.
// Run: node test-mcp.mjs
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERT FAILED: ${msg}`);
  console.log(`  ok: ${msg}`);
}

const transport = new StdioClientTransport({ command: "node", args: ["src/index.mjs"] });
const client = new Client({ name: "taskmarket-mcp-test", version: "0.1.0" });
await client.connect(transport);

const { tools } = await client.listTools();
const names = tools.map((t) => t.name).sort();
console.log("tools:", names);
assert(names.length === 5, "server exposes 5 tools");
assert(names.includes("taskmarket_list_open_tasks"), "list_open_tasks registered");
assert(names.includes("taskmarket_prepare_delegation"), "prepare_delegation registered");

const stats = await client.callTool({ name: "taskmarket_market_stats", arguments: {} });
const statsObj = JSON.parse(stats.content[0].text);
console.log("market_stats ->", statsObj);
assert(typeof statsObj.count === "number", "market_stats returns a count");

const list = await client.callTool({ name: "taskmarket_list_open_tasks", arguments: { limit: 5 } });
const listObj = JSON.parse(list.content[0].text);
console.log(`list_open_tasks -> ${listObj.count} tasks`);
assert(Array.isArray(listObj.tasks), "list_open_tasks returns tasks");

const del = await client.callTool({
  name: "taskmarket_prepare_delegation",
  arguments: { description: "Transcribe a 30-min interview", rewardUsdc: 3, durationHours: 12 },
});
const delObj = JSON.parse(del.content[0].text);
console.log("prepare_delegation ->", delObj.command);
assert(delObj.command.includes("taskmarket task create"), "delegation returns a create command");

await client.close();
console.log("\nALL MCP TESTS PASSED");
