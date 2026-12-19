// A school's sign-in page frame in one of the approved layouts (D72; docs/ui-ux-guidelines.md 4a).
// Used by the real sign-in pages and by the preview on the branding settings page, so the preview
// always matches. Everything the school typed is shown as text, never as markup.
import type { ReactNode } from "react";
import { BRAND_COLORS } from "@educore/shared";
import { t } from "@/words";
import type { SchoolBrand } from "@/services/types";

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter((w) => /^[A-Za-z]/.test(w))
    .slice(0, 3)
    .map((w) => w[0]!.toUpperCase())
    .join("");
}

export function SchoolLogo({
  brand,
  logoSrc,
  size = "h-16 w-16",
  onColor = false,
}: {
  brand: SchoolBrand;
  logoSrc?: string | null;
  size?: string;
  onColor?: boolean;
}) {
  // undefined: the saved logo of this address's school; null: no logo (show initials).
  const src = logoSrc === undefined ? (brand.hasLogo ? "/api/v1/site/logo" : null) : logoSrc;
  if (src)
    return (
      <img
        src={src}
        alt={t("site.logoAlt", { school: brand.name })}
        className={`${size} rounded-xl bg-white object-contain p-1`}
      />
    );
  const color = BRAND_COLORS[brand.color];
  return (
    <div
      aria-hidden
      className={`${size} flex shrink-0 items-center justify-center rounded-full font-bold ${size.includes("12") ? "text-sm" : "text-lg"}`}
      style={onColor ? { background: "#FFFFFF", color } : { background: color, color: "#FFFFFF" }}
    >
      {initials(brand.name)}
    </div>
  );
}

function Welcome({ brand, light }: { brand: SchoolBrand; light?: boolean }) {
  return (
    <>
      {brand.motto ? (
        <p className={`text-sm italic ${light ? "text-white/85" : "text-ink-soft"}`}>{brand.motto}</p>
      ) : null}
      {brand.welcomeTitle ? (
        <p className={`mt-3 text-lg font-semibold ${light ? "text-white" : "text-ink"}`}>
          {brand.welcomeTitle}
        </p>
      ) : null}
      {brand.welcomeMessage ? (
        <p className={`mt-1 text-sm ${light ? "text-white/85" : "text-ink-soft"}`}>{brand.welcomeMessage}</p>
      ) : null}
    </>
  );
}

export function LoginBrand({
  brand,
  children,
  logoSrc,
  preview = false,
}: {
  brand: SchoolBrand;
  children: ReactNode;
  /** The preview shows a logo that is not saved yet. */
  logoSrc?: string | null;
  preview?: boolean;
}) {
  const color = BRAND_COLORS[brand.color];
  const outer = preview ? "min-h-[28rem]" : "min-h-screen";

  if (brand.template === "split") {
    return (
      <div className={`flex ${outer} flex-col bg-surface-page md:flex-row`} data-template="split">
        <div
          className="flex flex-col justify-center gap-3 px-6 py-8 text-white md:w-2/5 md:px-10"
          style={{ background: color }}
        >
          <SchoolLogo brand={brand} logoSrc={logoSrc} onColor />
          <h2 className="text-2xl font-bold text-white">{brand.name}</h2>
          <Welcome brand={brand} light />
        </div>
        <div className="flex flex-1 items-center justify-center px-4 py-8">
          <div className="w-full max-w-md">{children}</div>
        </div>
      </div>
    );
  }

  if (brand.template === "banner") {
    return (
      <div className={`${outer} bg-surface-page`} data-template="banner">
        <div className="px-4 py-6 text-white" style={{ background: color }}>
          <div className="mx-auto flex max-w-md items-center gap-4">
            <SchoolLogo brand={brand} logoSrc={logoSrc} size="h-12 w-12" onColor />
            <div>
              <h2 className="text-xl font-bold text-white">{brand.name}</h2>
              {brand.motto ? <p className="text-sm italic text-white/85">{brand.motto}</p> : null}
            </div>
          </div>
        </div>
        <div className="mx-auto w-full max-w-md px-4 py-8">
          {brand.welcomeTitle || brand.welcomeMessage ? (
            <div className="mb-4">
              <Welcome brand={{ ...brand, motto: null }} />
            </div>
          ) : null}
          {children}
        </div>
      </div>
    );
  }

  return (
    <div
      className={`flex ${outer} flex-col items-center justify-center bg-surface-page px-4 py-10`}
      data-template="classic"
      style={{ borderTop: `6px solid ${color}` }}
    >
      <div className="w-full max-w-md">
        <div className="mb-5 flex flex-col items-center gap-2 text-center">
          <SchoolLogo brand={brand} logoSrc={logoSrc} />
          <h2 className="text-xl font-bold text-ink">{brand.name}</h2>
          <Welcome brand={brand} />
        </div>
        {children}
      </div>
    </div>
  );
}
