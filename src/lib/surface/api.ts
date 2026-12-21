/**
 * Client de l'API de surface (workers/surface-api) : ce que le navigateur ne peut pas lire lui-même
 * (en-têtes d'un site tiers, journaux CT, RDAP). Adresse surchargeable au build : PUBLIC_SURFACE_API.
 */
import type { CtResult, RdapResult, WebResult } from "./api-types";

export const API_BASE: string = (import.meta.env?.PUBLIC_SURFACE_API as string | undefined) ?? "https://api.audit-hq.dev";

export type ApiError = { error: string };
export const isApiError = (x: unknown): x is ApiError => !!x && typeof x === "object" && "error" in x && typeof (x as ApiError).error === "string" && !("chain" in x);

async function call<T>(path: string, domain: string, fetchImpl: typeof fetch): Promise<T | ApiError> {
  try {
    const res = await fetchImpl(`${API_BASE}${path}?domain=${encodeURIComponent(domain)}`, { signal: AbortSignal.timeout(45000) });
    if (res.status === 429) return { error: "rate_limited" };
    if (!res.ok) return { error: `http_${res.status}` };
    return (await res.json()) as T;
  } catch {
    return { error: "unreachable" };
  }
}

export const getCt = (d: string, f: typeof fetch) => call<CtResult>("/v1/ct", d, f);
export const getWeb = (d: string, f: typeof fetch) => call<WebResult>("/v1/web", d, f);
export const getRdap = (d: string, f: typeof fetch) => call<RdapResult>("/v1/rdap", d, f);
