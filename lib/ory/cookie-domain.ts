import psl from "psl";

import { httpOrigin } from "./security";

const DNS_LABEL_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const NUMERIC_LABEL_PATTERN = /^\d+$/;
const SESSION_COOKIE_NAME = "ory_kratos_session";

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

  const commonSuffix = longestCommonDomainSuffix(appHost, providerHost);
  if (!commonSuffix) {
    return undefined;
  }

  const appRegistrable = psl.get(appHost);
  if (
    !appRegistrable ||
    psl.get(commonSuffix) !== appRegistrable ||
    psl.get(providerHost) !== appRegistrable
  ) {
    return undefined;
  }

  return commonSuffix;
}

type DomainScopedSessionCookie = {
  path: string;
  httpOnly: boolean;
  secure: boolean;
  sameSite?: string;
};

/**
 * When the proxy issues a domain-scoped `ory_kratos_session` cookie, also
 * expire any pre-upgrade host-only `ory_kratos_session` cookie on the same
 * path so browsers do not send a stale host-only session ahead of the new
 * shared-domain session.
 */
export function expireLegacyHostOnlySessionCookies(
  response: Response,
  forceCookieDomain: string | undefined,
): void {
  if (!forceCookieDomain) {
    return;
  }

  const setCookies = response.headers.getSetCookie();
  if (setCookies.length === 0) {
    return;
  }

  const hostOnlyPaths = new Set<string>();
  const domainScopedByPath = new Map<string, DomainScopedSessionCookie>();

  for (const rawCookie of setCookies) {
    const segments = rawCookie.split(";").map((segment) => segment.trim());
    const nameValue = segments[0];
    if (!nameValue.startsWith(`${SESSION_COOKIE_NAME}=`)) {
      continue;
    }

    let hasDomain = false;
    let path = "/";
    let httpOnly = false;
    let secure = false;
    let sameSite: string | undefined;

    for (const attribute of segments.slice(1)) {
      const separatorIndex = attribute.indexOf("=");
      const attrName = (
        separatorIndex === -1 ? attribute : attribute.slice(0, separatorIndex)
      )
        .trim()
        .toLowerCase();
      const attrValue =
        separatorIndex === -1 ? "" : attribute.slice(separatorIndex + 1).trim();

      if (attrName === "domain" && attrValue) {
        hasDomain = true;
      } else if (attrName === "path" && attrValue) {
        path = attrValue;
      } else if (attrName === "httponly") {
        httpOnly = true;
      } else if (attrName === "secure") {
        secure = true;
      } else if (attrName === "samesite" && attrValue) {
        sameSite = attrValue;
      }
    }

    if (hasDomain) {
      if (!domainScopedByPath.has(path)) {
        domainScopedByPath.set(path, { path, httpOnly, secure, sameSite });
      }
    } else {
      hostOnlyPaths.add(path);
    }
  }

  for (const [path, cookie] of domainScopedByPath) {
    if (hostOnlyPaths.has(path)) {
      continue;
    }

    const parts = [
      `${SESSION_COOKIE_NAME}=`,
      "Max-Age=0",
      "Expires=Thu, 01 Jan 1970 00:00:00 GMT",
      `Path=${cookie.path}`,
    ];
    if (cookie.httpOnly) {
      parts.push("HttpOnly");
    }
    if (cookie.sameSite) {
      parts.push(`SameSite=${cookie.sameSite}`);
    }
    if (cookie.secure) {
      parts.push("Secure");
    }

    response.headers.append("Set-Cookie", parts.join("; "));
  }
}
