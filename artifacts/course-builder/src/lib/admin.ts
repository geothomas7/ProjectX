/**
 * Hand-rolled fetch helpers for the /admin surface. The admin panel is
 * an internal tool, so we don't extend the OpenAPI codegen for it —
 * adding/removing fields is faster when the contract lives next to the
 * UI that consumes it.
 */

const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

async function jsonOrThrow<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let body: unknown;
    try {
      body = await res.json();
    } catch {
      body = { error: res.statusText };
    }
    throw Object.assign(new Error(`Request failed: ${res.status}`), {
      status: res.status,
      body,
    });
  }
  return (await res.json()) as T;
}

function api(path: string): string {
  return `${basePath}/api${path}`;
}

export type AdminMe = {
  id: string;
  email: string;
  fullName: string | null;
  isAdmin: boolean;
  isOperator: boolean;
};

export type AdminDashboard = {
  stats: {
    totalUsers: number;
    active7d: number;
    coursesCreated7d: number;
    aiCost7d: number;
    aiErrorRate24h: number;
    aiCalls24h: number;
  };
  activity: Array<{
    kind: "signup" | "publish" | "ai_error" | string;
    createdAt: string;
    label: string;
    detail: string | null;
  }>;
};

export type AdminUserRow = {
  id: string;
  email: string;
  fullName: string | null;
  orgName: string | null;
  plan: string;
  isAdmin: boolean;
  isOperator: boolean;
  suspended: boolean;
  suspendedReason: string | null;
  deletedAt: string | null;
  createdAt: string;
  lastActive: string | null;
  courseCount: number;
  aiUsage7d: number;
  aiCost7d: number;
};

export type AdminUserList = {
  users: AdminUserRow[];
  total: number;
  limit: number;
  offset: number;
};

export type WaitlistEntry = {
  id: string;
  fullName: string;
  email: string;
  role: string | null;
  organizationName: string | null;
  organizationSize: string | null;
  industry: string | null;
  country: string | null;
  trainingNeed: string | null;
  source: string;
  status: "new" | "contacted" | "admitted" | "declined" | string;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
};

export type AiUsageSummary = {
  sinceDays: number;
  rows: Array<{
    user_id: string;
    user_email: string | null;
    task_type: string | null;
    model_id: string | null;
    calls: number;
    input_tokens: number;
    output_tokens: number;
    cost_usd: number;
    avg_latency_ms: number;
    errors: number;
  }>;
  series: Array<{ day: string; costUsd: number; calls: number }>;
  recent: Array<{
    id: string;
    createdAt: string;
    userId: string;
    userEmail: string | null;
    taskType: string | null;
    modelId: string | null;
    status: string | null;
    inputTokens: number | null;
    outputTokens: number | null;
    costUsd: number | null;
    latencyMs: number | null;
  }>;
};

export type AdminError = {
  id: string;
  createdAt: string;
  userId: string;
  userEmail: string | null;
  taskType: string | null;
  route: string | null;
  provider: string | null;
  modelId: string | null;
  status: string | null;
  errorCode: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  costUsd: number | null;
  latencyMs: number | null;
  reason: string | null;
  flagged: boolean;
  refusalCount24h: number | null;
};

export type AdminErrorsFilter = "all" | "errors" | "blocked" | "flagged";

export type AdminSettings = {
  settings: Record<
    string,
    | {
        isSet: boolean;
        masked: string;
        updatedAt: string | null;
        updatedBy: string | null;
      }
    | {
        value: unknown;
        updatedAt: string | null;
        updatedBy: string | null;
      }
  >;
};

export async function fetchAdminMe(): Promise<AdminMe> {
  const r = await fetch(api("/admin/me"), { credentials: "include" });
  return jsonOrThrow<AdminMe>(r);
}

export async function fetchAdminDashboard(): Promise<AdminDashboard> {
  const r = await fetch(api("/admin/dashboard"), { credentials: "include" });
  return jsonOrThrow<AdminDashboard>(r);
}

export async function fetchAdminUsers(params: {
  search?: string;
  status?: "all" | "active" | "suspended" | "deleted";
  sort?: "created_at" | "last_active" | "course_count";
  dir?: "asc" | "desc";
  limit?: number;
  offset?: number;
}): Promise<AdminUserList> {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== "") q.set(k, String(v));
  }
  const r = await fetch(api(`/admin/users?${q}`), { credentials: "include" });
  return jsonOrThrow<AdminUserList>(r);
}

export async function patchAdminUser(
  id: string,
  body: Partial<{
    fullName: string | null;
    plan: "free" | "pro";
    isOperator: boolean;
    resetAiQuota: boolean;
  }>,
): Promise<void> {
  await jsonOrThrow(
    await fetch(api(`/admin/users/${id}`), {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(body),
    }),
  );
}

export async function suspendAdminUser(id: string, reason: string): Promise<void> {
  await jsonOrThrow(
    await fetch(api(`/admin/users/${id}/suspend`), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ reason }),
    }),
  );
}

export async function unsuspendAdminUser(id: string): Promise<void> {
  await jsonOrThrow(
    await fetch(api(`/admin/users/${id}/unsuspend`), {
      method: "POST",
      credentials: "include",
    }),
  );
}

export async function deleteAdminUser(id: string): Promise<void> {
  await jsonOrThrow(
    await fetch(api(`/admin/users/${id}`), {
      method: "DELETE",
      credentials: "include",
    }),
  );
}

export async function restoreAdminUser(id: string): Promise<void> {
  await jsonOrThrow(
    await fetch(api(`/admin/users/${id}/restore`), {
      method: "POST",
      credentials: "include",
    }),
  );
}

export async function fetchWaitlist(params: {
  status?: string;
  search?: string;
}): Promise<{ entries: WaitlistEntry[] }> {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== "") q.set(k, String(v));
  }
  const r = await fetch(api(`/admin/waitlist?${q}`), {
    credentials: "include",
  });
  return jsonOrThrow<{ entries: WaitlistEntry[] }>(r);
}

export async function createWaitlistEntry(
  body: Partial<WaitlistEntry>,
): Promise<{ entry: WaitlistEntry }> {
  return jsonOrThrow(
    await fetch(api("/admin/waitlist"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(body),
    }),
  );
}

export async function updateWaitlistEntry(
  id: string,
  body: Partial<{ status: string; notes: string | null }>,
): Promise<void> {
  await jsonOrThrow(
    await fetch(api(`/admin/waitlist/${id}`), {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(body),
    }),
  );
}

export async function admitWaitlistEntry(id: string): Promise<void> {
  await jsonOrThrow(
    await fetch(api(`/admin/waitlist/${id}/admit`), {
      method: "POST",
      credentials: "include",
    }),
  );
}

export async function declineWaitlistEntry(
  id: string,
  reason: string,
): Promise<void> {
  await jsonOrThrow(
    await fetch(api(`/admin/waitlist/${id}/decline`), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ reason }),
    }),
  );
}

export async function deleteWaitlistEntry(id: string): Promise<void> {
  await jsonOrThrow(
    await fetch(api(`/admin/waitlist/${id}`), {
      method: "DELETE",
      credentials: "include",
    }),
  );
}

export type RoutingSnapshot = {
  rules: Array<{ taskType: string; provider: string; modelId: string }>;
  resolution: string[];
  providers: string[];
  pricing: Array<{
    provider: string;
    modelId: string;
    inputPer1M: number;
    outputPer1M: number;
  }>;
};

export async function fetchRouting(): Promise<RoutingSnapshot> {
  const r = await fetch(api("/admin/routing"), { credentials: "include" });
  return jsonOrThrow<RoutingSnapshot>(r);
}

export async function fetchAiUsage(days: number): Promise<AiUsageSummary> {
  const r = await fetch(api(`/admin/ai-usage/summary?days=${days}`), {
    credentials: "include",
  });
  return jsonOrThrow<AiUsageSummary>(r);
}

export async function fetchAdminErrors(
  filter: AdminErrorsFilter = "all",
): Promise<{ errors: AdminError[] }> {
  const r = await fetch(api(`/admin/errors?filter=${filter}`), { credentials: "include" });
  return jsonOrThrow<{ errors: AdminError[] }>(r);
}

export async function fetchAdminSettings(): Promise<AdminSettings> {
  const r = await fetch(api("/admin/settings"), { credentials: "include" });
  return jsonOrThrow<AdminSettings>(r);
}

export async function saveAdminSetting(
  key: string,
  value: unknown,
  password: string,
): Promise<void> {
  await jsonOrThrow(
    await fetch(api(`/admin/settings/${encodeURIComponent(key)}`), {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ value, password }),
    }),
  );
}

export async function testAdminSetting(
  key: string,
  value?: string,
): Promise<{ ok: boolean; message: string }> {
  const r = await fetch(
    api(`/admin/settings/${encodeURIComponent(key)}/test`),
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(value ? { value } : {}),
    },
  );
  return jsonOrThrow<{ ok: boolean; message: string }>(r);
}

export async function sendTestEmail(
  to?: string,
): Promise<{ ok: boolean; message: string; providerId?: string | null }> {
  const r = await fetch(api("/admin/settings/resend/send-test-email"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(to ? { to } : {}),
  });
  return jsonOrThrow<{ ok: boolean; message: string; providerId?: string | null }>(r);
}
