import psl from "psl";

import { httpOrigin } from "./security";

const DNS_LABEL_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const NUMERIC_LABEL_PATTERN = /^\d+$/;

export type ResolveOryCookieDomainOptions = {
  appBaseUrl?: string;
  oryProviderOrigin?: string;
  explicitCookieDomain?: string;
};

function isLoopbackHostname(hostname: string): boolean {
  return hostname === "localhost" || hostname.endsWith(".localhost");
}

function isValidDnsHostname(hostname: string): boolean {
  if (!hostname || hostname.length > 253 || isLoopbackHostname(hostname)) {
    return false;
  }

  const labels = hostname.split(".");
  if (labels.length < 2) {
    return false;
  }

  // Reject IPv4 literals and invalid all-numeric TLDs (RFC 3696).
  if (NUMERIC_LABEL_PATTERN.test(labels[labels.length - 1])) {
    return false;
  }

  return labels.every((label) => DNS_LABEL_PATTERN.test(label));
}

function parseOriginHostname(value: string | undefined): string | undefined {
  const origin = httpOrigin(value);
  if (!origin) {
    return undefined;
  }

  return new URL(origin).hostname.toLowerCase();
}

function isSameOrSubdomain(hostname: string, domain: string): boolean {
  return hostname === domain || hostname.endsWith(`.${domain}`);
}

function longestCommonDomainSuffix(hostA: string, hostB: string): string | undefined {
  const labelsA = hostA.split(".");
  const labelsB = hostB.split(".");
  const common: string[] = [];

  for (
    let i = labelsA.length - 1, j = labelsB.length - 1;
    i >= 0 && j >= 0;
    i -= 1, j -= 1
  ) {
    if (labelsA[i] !== labelsB[j]) {
      break;
    }
    common.push(labelsA[i]);
  }

  return common.length > 0 ? common.reverse().join(".") : undefined;
}

/**
 * Resolves the optional `Domain` attribute to pass to `@ory/nextjs` proxy
 * middleware (`forceCookieDomain`).
 *
 * - When `explicitCookieDomain` (`ORY_COOKIE_DOMAIN`) is non-empty after
 *   trimming, validates it strictly and fails closed to `undefined` (host-only)
 *   without falling back to automatic derivation.
 * - Otherwise, derives the narrowest shared parent domain between `appBaseUrl`
 *   and `oryProviderOrigin` when both are distinct valid DNS hosts sharing the
 *   same registrable domain according to the Public Suffix List.
 */
export function resolveOryCookieDomain({
  appBaseUrl,
  oryProviderOrigin,
  explicitCookieDomain,
}: ResolveOryCookieDomainOptions): string | undefined {
  const trimmedExplicit = explicitCookieDomain?.trim();
  if (trimmedExplicit) {
    const lower = trimmedExplicit.toLowerCase();
    const normalized = lower.startsWith(".") ? lower.slice(1) : lower;

    if (!isValidDnsHostname(normalized) || psl.get(normalized) === null) {
      return undefined;
    }

    const appHost = parseOriginHostname(appBaseUrl);
    if (appHost && !isSameOrSubdomain(appHost, normalized)) {
      return undefined;
    }

    return normalized;
  }

  const appHost = parseOriginHostname(appBaseUrl);
  const providerHost = parseOriginHostname(oryProviderOrigin);
  if (
    !appHost ||
    !providerHost ||
    appHost === providerHost ||
    !isValidDnsHostname(appHost) ||
    !isValidDnsHostname(providerHost)
  ) {
    return undefined;
  }

  const appRegistrable = psl.get(appHost);
  const providerRegistrable = psl.get(providerHost);
  if (!appRegistrable || appRegistrable !== providerRegistrable) {
    return undefined;
  }

  const commonSuffix = longestCommonDomainSuffix(appHost, providerHost);
  if (!commonSuffix || psl.get(commonSuffix) !== appRegistrable) {
    return undefined;
  }

  return commonSuffix;
}
