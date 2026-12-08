import { describe, expect, it } from "vitest";

import {
  expireLegacyHostOnlySessionCookies,
  resolveOryCookieDomain,
} from "./cookie-domain";

describe("resolveOryCookieDomain", () => {
  describe("automatic derivation when ORY_COOKIE_DOMAIN is unset or empty", () => {
    it.each([
      [
        "sibling subdomains",
        "https://sso.example.com",
        "https://auth.example.com",
        "example.com",
      ],
      [
        "mixed-case and explicit default ports",
        "https://SSO.Example.Com:443",
        "https://Auth.Example.Com:443",
        "example.com",
      ],
      [
        "nested multi-label subdomains (narrowest shared parent)",
        "https://sso.tenant.example.com",
        "https://auth.tenant.example.com",
        "tenant.example.com",
      ],
      [
        "deeply nested sibling subdomains with different depths",
        "https://ui.sso.tenant.example.com",
        "https://auth.tenant.example.com",
        "tenant.example.com",
      ],
      [
        "parent and child origins (app on subdomain, provider on apex)",
        "https://sso.example.com",
        "https://example.com",
        "example.com",
      ],
      [
        "parent and child origins (app on apex, provider on subdomain)",
        "https://example.com",
        "https://auth.example.com",
        "example.com",
      ],
      [
        "multi-part public suffix (co.uk)",
        "https://sso.team.example.co.uk",
        "https://auth.team.example.co.uk",
        "team.example.co.uk",
      ],
      [
        "sibling subdomains directly under multi-part public suffix (co.uk)",
        "https://sso.example.co.uk",
        "https://auth.example.co.uk",
        "example.co.uk",
      ],
    ])("derives shared cookie domain for %s", (_label, appBaseUrl, oryProviderOrigin, expected) => {
      expect(
        resolveOryCookieDomain({
          appBaseUrl,
          oryProviderOrigin,
          explicitCookieDomain: undefined,
        }),
      ).toBe(expected);

      expect(
        resolveOryCookieDomain({
          appBaseUrl,
          oryProviderOrigin,
          explicitCookieDomain: "   ",
        }),
      ).toBe(expected);
    });

    it.each([
      [
        "same hostname",
        "https://sso.example.com",
        "https://sso.example.com",
      ],
      [
        "same hostname with different ports",
        "https://sso.example.com:3000",
        "https://sso.example.com:4433",
      ],
      [
        "missing appBaseUrl",
        undefined,
        "https://auth.example.com",
      ],
      [
        "missing oryProviderOrigin",
        "https://sso.example.com",
        undefined,
      ],
      [
        "invalid appBaseUrl",
        "not-a-url",
        "https://auth.example.com",
      ],
      [
        "non-HTTP scheme",
        "ftp://sso.example.com",
        "https://auth.example.com",
      ],
      [
        "embedded credentials",
        "https://user:pass@sso.example.com",
        "https://auth.example.com",
      ],
      [
        "loopback localhost hosts",
        "http://localhost:3000",
        "http://localhost:4433",
      ],
      [
        "loopback subdomain hosts",
        "http://sso.localhost:3000",
        "http://auth.localhost:4433",
      ],
      [
        "IPv4 hosts",
        "http://127.0.0.1:3000",
        "http://127.0.0.1:4433",
      ],
      [
        "different IPv4 hosts in same subnet",
        "http://10.0.0.1:3000",
        "http://10.0.0.2:4433",
      ],
      [
        "IPv6 loopback hosts",
        "http://[::1]:3000",
        "http://[::1]:4433",
      ],
      [
        "cross-site Ory Network origin",
        "https://sso.example.com",
        "https://slug.projects.oryapis.com",
      ],
      [
        "different registrable domains",
        "https://sso.example.com",
        "https://auth.other.com",
      ],
      [
        "different top-level domains with no shared suffix",
        "https://sso.example.com",
        "https://auth.example.net",
      ],
      [
        "unlisted .local hosts",
        "https://sso.example.local",
        "https://auth.example.local",
      ],
      [
        "hosts sharing only github.io public suffix",
        "https://app1.github.io",
        "https://app2.github.io",
      ],
      [
        "hosts sharing only vercel.app public suffix",
        "https://app1.vercel.app",
        "https://app2.vercel.app",
      ],
      [
        "hosts sharing only co.uk public suffix",
        "https://app1.co.uk",
        "https://app2.co.uk",
      ],
    ])("returns undefined (host-only) for %s", (_label, appBaseUrl, oryProviderOrigin) => {
      expect(
        resolveOryCookieDomain({
          appBaseUrl,
          oryProviderOrigin,
        }),
      ).toBeUndefined();
    });
  });

  describe("explicit ORY_COOKIE_DOMAIN override", () => {
    it.each([
      [
        "bare registrable domain",
        "example.com",
        "https://sso.example.com",
        "example.com",
      ],
      [
        "leading dot with mixed case and whitespace",
        "  .Example.COM  ",
        "https://sso.example.com",
        "example.com",
      ],
      [
        "subdomain matching nested app host",
        ".tenant.example.com",
        "https://sso.tenant.example.com",
        "tenant.example.com",
      ],
      [
        "exact match with app host",
        "sso.example.com",
        "https://sso.example.com",
        "sso.example.com",
      ],
      [
        "multi-part public suffix domain",
        ".team.example.co.uk",
        "https://sso.team.example.co.uk",
        "team.example.co.uk",
      ],
      [
        "valid explicit domain when appBaseUrl is unset",
        ".example.com",
        undefined,
        "example.com",
      ],
    ])("accepts %s", (_label, explicitCookieDomain, appBaseUrl, expected) => {
      expect(
        resolveOryCookieDomain({
          appBaseUrl,
          oryProviderOrigin: "https://slug.projects.oryapis.com",
          explicitCookieDomain,
        }),
      ).toBe(expected);
    });

    it.each([
      ["public suffix com", "com"],
      ["public suffix with leading dot", ".com"],
      ["multi-part public suffix co.uk", "co.uk"],
      ["private public suffix github.io", "github.io"],
      ["private public suffix vercel.app", ".vercel.app"],
      ["unrelated domain", "other.com"],
      ["suffix-confusion domain", "ample.com"],
      ["double leading dot", "..example.com"],
      ["trailing dot", "example.com."],
      ["single dot", "."],
      ["wildcard domain", "*.example.com"],
      ["scheme included", "https://example.com"],
      ["port included", "example.com:443"],
      ["path included", "example.com/auth"],
      ["embedded whitespace", "example .com"],
      ["control character", "example.com\r\nSet-Cookie: evil=1"],
      ["IPv4 address", "127.0.0.1"],
      ["IPv6 address", "::1"],
      ["bracketed IPv6 address", "[::1]"],
      ["localhost", "localhost"],
      ["subdomain of localhost", "sso.localhost"],
      ["leading hyphen label", "-example.com"],
      ["trailing hyphen label", "example-.com"],
      ["empty label", "a..example.com"],
    ])("fails closed to undefined without falling back to auto-derivation for %s", (_label, explicitCookieDomain) => {
      expect(
        resolveOryCookieDomain({
          appBaseUrl: "https://sso.example.com",
          oryProviderOrigin: "https://auth.example.com",
          explicitCookieDomain,
        }),
      ).toBeUndefined();
    });

    it("rejects explicit domain when appBaseUrl is a loopback host", () => {
      expect(
        resolveOryCookieDomain({
          appBaseUrl: "http://localhost:3000",
          oryProviderOrigin: "https://auth.example.com",
          explicitCookieDomain: "example.com",
        }),
      ).toBeUndefined();
    });
  });
});

describe("expireLegacyHostOnlySessionCookies", () => {
  it("does nothing when forceCookieDomain is unset or response has no Set-Cookie headers", () => {
    const hostOnlyResponse = new Response(null, {
      headers: {
        "set-cookie": "ory_kratos_session=token; Path=/; HttpOnly; SameSite=Lax; Domain=example.com",
      },
    });
    expireLegacyHostOnlySessionCookies(hostOnlyResponse, undefined);
    expect(hostOnlyResponse.headers.getSetCookie()).toHaveLength(1);

    const emptyResponse = new Response(null);
    expireLegacyHostOnlySessionCookies(emptyResponse, "example.com");
    expect(emptyResponse.headers.getSetCookie()).toEqual([]);
  });

  it("appends a host-only Max-Age=0 clearing cookie when a domain-scoped ory_kratos_session is issued", () => {
    const response = new Response(null, {
      headers: [
        [
          "set-cookie",
          "ory_kratos_session=session-token; Path=/auth; HttpOnly; SameSite=Lax; Secure; Domain=example.com",
        ],
        [
          "set-cookie",
          "__Host-ory_csrf_token=csrf-token; Path=/; HttpOnly; Secure; SameSite=Lax",
        ],
      ],
    });

    expireLegacyHostOnlySessionCookies(response, "example.com");

    expect(response.headers.getSetCookie()).toEqual([
      "ory_kratos_session=session-token; Path=/auth; HttpOnly; SameSite=Lax; Secure; Domain=example.com",
      "__Host-ory_csrf_token=csrf-token; Path=/; HttpOnly; Secure; SameSite=Lax",
      "ory_kratos_session=; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=/auth; HttpOnly; SameSite=Lax; Secure",
    ]);
  });

  it("defaults Path to / and omits optional attributes when absent on the domain-scoped cookie", () => {
    const response = new Response(null, {
      headers: [
        ["set-cookie", "ory_kratos_session=session-token; Domain=example.com"],
        ["set-cookie", "ory_kratos_session=session-token-2; Domain=example.com"],
      ],
    });

    expireLegacyHostOnlySessionCookies(response, "example.com");

    expect(response.headers.getSetCookie()).toEqual([
      "ory_kratos_session=session-token; Domain=example.com",
      "ory_kratos_session=session-token-2; Domain=example.com",
      "ory_kratos_session=; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=/",
    ]);
  });

  it("does not append a duplicate host-only clear when the response already includes a host-only ory_kratos_session on that path", () => {
    const response = new Response(null, {
      headers: [
        ["set-cookie", "ory_kratos_session=session-token; Path=/; Domain=example.com"],
        ["set-cookie", "ory_kratos_session=; Max-Age=0; Path=/"],
      ],
    });

    expireLegacyHostOnlySessionCookies(response, "example.com");

    expect(response.headers.getSetCookie()).toEqual([
      "ory_kratos_session=session-token; Path=/; Domain=example.com",
      "ory_kratos_session=; Max-Age=0; Path=/",
    ]);
  });
});
