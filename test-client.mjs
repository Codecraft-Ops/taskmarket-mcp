// Live integration test against the public TaskMarket API. No wallet required.
// Run: node test-client.mjs
import { listTasks, getTask, getStats, searchTasks, prepareDelegation } from "./src/client.mjs";

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERT FAILED: ${msg}`);
  console.log(`  ok: ${msg}`);
}

const stats = await getStats();
console.log("stats:", stats);
assert(typeof stats.count === "number", "stats.count is a number");
assert(stats.totalRewardsUsdc != null, "stats.totalRewardsUsdc present");

const open = await listTasks({ status: "open", limit: 20 });
console.log(`open tasks: ${open.count}`);
assert(Array.isArray(open.tasks), "listTasks returns an array");
assert(open.tasks.every((t) => /^0x[0-9a-fA-F]{64}$/.test(t.id)), "every task id is 32-byte hex");
assert(open.tasks.every((t) => t.rewardUsdc != null), "every task has a USDC reward");

if (open.tasks.length) {
  const one = await getTask(open.tasks[0].id);
  console.log("getTask sample:", { id: one.id, reward: one.rewardUsdc, mode: one.mode, subs: one.submissionCount });
  assert(one.fullDescription.length >= 0, "getTask returns a description");
  assert(Array.isArray(one.pendingActions), "getTask returns pendingActions array");
}

const bounties = await listTasks({ status: "open", mode: "bounty", limit: 20 });
assert(bounties.tasks.every((t) => t.mode === "bounty"), "mode filter returns only bounties");

const found = await searchTasks({ query: "taskmarket integration", limit: 40 });
console.log(`search "taskmarket integration": ${found.count} matches`);
assert(Array.isArray(found.tasks), "searchTasks returns an array");

const del = prepareDelegation({ description: "Summarize a 40-page PDF", rewardUsdc: 5, durationHours: 24 });
console.log("prepareDelegation:", del.command);
assert(del.command.startsWith("taskmarket task create"), "delegation builds a create command");
assert(del.escrowUsdc === "5", "escrow amount echoed");

let threw = false;
try { await getTask("not-a-hash"); } catch { threw = true; }
assert(threw, "getTask rejects a malformed task id");

console.log("\nALL CLIENT TESTS PASSED");
