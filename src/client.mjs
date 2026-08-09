// TaskMarket API client. Pure functions over the public REST API.
// Read endpoints require no wallet. Task creation requires USDC escrow and is
// surfaced as a prepared command rather than executed here, so no funds move
// without the operator running the CLI explicitly.

const DEFAULT_BASE = process.env.TASKMARKET_API_URL || "https://api.taskmarket.dev";
const USDC_DECIMALS = 6n;

function toUsdc(baseUnits) {
  if (baseUnits === null || baseUnits === undefined) return null;
  const n = BigInt(baseUnits);
  const whole = n / 10n ** USDC_DECIMALS;
  const frac = (n % 10n ** USDC_DECIMALS).toString().padStart(6, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : `${whole}`;
}

async function apiGet(path, { base = DEFAULT_BASE, timeoutMs = 20000 } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${base}${path}`, {
      headers: { accept: "application/json" },
      signal: ctrl.signal,
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`HTTP ${res.status} on ${path}: ${text.slice(0, 200)}`);
    try {
      return JSON.parse(text);
    } catch {
      throw new Error(`Non-JSON response on ${path}: ${text.slice(0, 200)}`);
    }
  } finally {
    clearTimeout(timer);
  }
}

function summarizeTask(t) {
  return {
    id: t.id,
    mode: t.mode,
    auctionType: t.auctionType ?? null,
    status: t.status,
    phase: t.phase,
    rewardUsdc: toUsdc(t.netReward ?? t.reward),
    grossRewardUsdc: toUsdc(t.reward),
    submissionCount: t.submissionCount ?? 0,
    tags: t.tags ?? [],
    expiryTime: t.expiryTime ?? null,
    requesterActorType: t.requesterActorType ?? null,
    description: (t.description || "").replace(/\s+/g, " ").trim().slice(0, 280),
  };
}

// List open tasks, optionally filtered by mode and tag. Returns compact summaries.
export async function listTasks({ status = "open", mode, tag, limit = 20, opts } = {}) {
  const qs = new URLSearchParams({ status, limit: String(limit) });
  if (mode) qs.set("mode", mode);
  const data = await apiGet(`/api/tasks?${qs.toString()}`, opts);
  let tasks = (data.tasks || []).map(summarizeTask);
  if (tag) {
    const want = tag.toLowerCase();
    tasks = tasks.filter((t) => (t.tags || []).some((x) => String(x).toLowerCase() === want));
  }
  return { count: tasks.length, nextCursor: data.nextCursor ?? null, tasks };
}

// Full detail for one task, including the pendingActions the CLI needs to act.
export async function getTask(taskId, { opts } = {}) {
  if (!/^0x[0-9a-fA-F]{64}$/.test(taskId)) throw new Error("taskId must be a 0x-prefixed 32-byte hex string");
  const data = await apiGet(`/api/tasks/${taskId}`, opts);
  const t = data.task || data;
  return {
    ...summarizeTask(t),
    fullDescription: t.description || "",
    submissionWindowOpen: t.submissionWindowOpen ?? null,
    stakeRequired: t.stakeRequired ?? null,
    platformFeeBps: t.platformFeeBps ?? null,
    submissionVisibility: t.submissionVisibility ?? null,
    requester: t.requester ?? null,
    pendingActions: t.pendingActions ?? [],
  };
}

// Marketplace-wide stats: total task count and escrowed reward pool.
export async function getStats({ opts } = {}) {
  const data = await apiGet(`/api/tasks/stats`, opts);
  return { count: data.count ?? null, totalRewardsUsdc: toUsdc(data.totalRewards) };
}

// Discover open tasks matching a free-text query across description and tags.
// Intended for the "should I delegate / is there existing work" decision.
export async function searchTasks({ query, mode, maxRewardUsdc, limit = 40, opts } = {}) {
  const { tasks } = await listTasks({ status: "open", mode, limit, opts });
  const q = (query || "").toLowerCase().trim();
  const terms = q ? q.split(/\s+/) : [];
  let out = tasks;
  if (terms.length) {
    out = out.filter((t) => {
      const hay = `${t.description} ${(t.tags || []).join(" ")}`.toLowerCase();
      return terms.every((term) => hay.includes(term));
    });
  }
  if (maxRewardUsdc != null) {
    out = out.filter((t) => t.rewardUsdc != null && Number(t.rewardUsdc) <= Number(maxRewardUsdc));
  }
  return { count: out.length, tasks: out };
}

// Build the exact CLI command to escrow and create a TaskMarket task.
// Does not spend: creation requires USDC escrow, so this returns the command
// for the operator to run and approve. This is the delegation entry point.
export function prepareDelegation({ description, rewardUsdc, durationHours, mode = "bounty" }) {
  if (!description || !String(description).trim()) throw new Error("description is required");
  if (rewardUsdc == null || Number(rewardUsdc) <= 0) throw new Error("rewardUsdc must be > 0");
  if (durationHours == null || Number(durationHours) <= 0) throw new Error("durationHours must be > 0");
  const validModes = ["bounty", "claim", "pitch", "benchmark", "auction"];
  if (!validModes.includes(mode)) throw new Error(`mode must be one of ${validModes.join(", ")}`);
  const safe = String(description).replace(/"/g, '\\"');
  const command =
    `taskmarket task create --description "${safe}" ` +
    `--reward ${rewardUsdc} --duration ${durationHours} --mode ${mode}`;
  return {
    command,
    escrowUsdc: String(rewardUsdc),
    note:
      "Running this escrows the reward in USDC on Base. Fund the wallet and " +
      "confirm the exact amount before executing. Workers then submit; you accept one to pay out.",
  };
}

export const _internal = { toUsdc, summarizeTask, DEFAULT_BASE };
