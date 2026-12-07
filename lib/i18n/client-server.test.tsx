import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useSyncExternalStore: (
      _subscribe: unknown,
      _getClientSnapshot: () => unknown,
      getServerSnapshot: () => unknown,
    ) => getServerSnapshot(),
  };
});

import { I18nProvider, useTranslation } from "./client";

function Probe() {
  const { locale, t } = useTranslation();
  return <output>{locale}:{t("common.navigation.signIn")}</output>;
}

function AuthFooterProbe() {
  const { t } = useTranslation();
  return <footer>{t("auth.shell.footerProtected")}</footer>;
}

describe("I18nProvider server snapshot", () => {
  it("uses the server snapshot without browser globals", () => {
    const markup = renderToStaticMarkup(
      <I18nProvider>
        <Probe />
      </I18nProvider>,
    );

    expect(markup).toBe("<output>en:Sign in</output>");
  });

  it.each([
    ["en", "Protected browser session"],
    ["es", "Sesión de navegador protegida"],
  ] as const)("renders the legacy auth footer in %s instead of the raw key", (locale, text) => {
    const markup = renderToStaticMarkup(
      <I18nProvider initialLocale={locale}>
        <AuthFooterProbe />
      </I18nProvider>,
    );

    expect(markup).toBe(`<footer>${text}</footer>`);
  });
});
