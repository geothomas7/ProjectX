/**
 * Tiny client helpers for talking to the billing API. We hand-roll these
 * (instead of going through the generated OpenAPI client) so the Billing
 * page stays self-contained and doesn't require a codegen step.
 */

const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

export type BillingPrice = {
  id: string;
  unit_amount: number;
  currency: string;
  recurring: { interval?: string } | null;
  product_name: string;
};

export type BillingSnapshot = {
  plan: "free" | "pro";
  limits: {
    maxCourses: number | null;
    aiGenerationsPerDay: number | null;
    scormDownload: boolean;
  };
  usage: { courseCount: number; aiUsageToday: number };
  subscription: {
    status: string | null;
    stripeCustomerId: string | null;
    stripeSubscriptionId: string | null;
    currentPeriodEnd: string | null;
  } | null;
};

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

export async function fetchBillingSnapshot(): Promise<BillingSnapshot> {
  const res = await fetch(`${basePath}/api/billing/me`, {
    credentials: "include",
  });
  return jsonOrThrow<BillingSnapshot>(res);
}

export async function fetchPrices(): Promise<BillingPrice[]> {
  const res = await fetch(`${basePath}/api/billing/prices`, {
    credentials: "include",
  });
  const data = await jsonOrThrow<{ prices: BillingPrice[] }>(res);
  return data.prices;
}

export async function startCheckout(priceId: string): Promise<string> {
  const res = await fetch(`${basePath}/api/billing/checkout`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ priceId }),
  });
  const data = await jsonOrThrow<{ url: string }>(res);
  return data.url;
}

export async function openBillingPortal(): Promise<string> {
  const res = await fetch(`${basePath}/api/billing/portal`, {
    method: "POST",
    credentials: "include",
  });
  const data = await jsonOrThrow<{ url: string }>(res);
  return data.url;
}

export function formatMoney(unitAmount: number, currency = "usd"): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: currency.toUpperCase(),
  }).format(unitAmount / 100);
}
