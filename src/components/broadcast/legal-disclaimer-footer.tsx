"use client";

import { ShieldCheck } from "lucide-react";
import { useTranslations } from "next-intl";

export function LegalDisclaimerFooter() {
  const t = useTranslations("footer");

  return (
    <footer
      data-testid="legal-disclaimer-footer"
      className="mt-auto border-t border-border bg-card px-4 py-3 text-xs text-muted-foreground md:px-6"
    >
      <div className="mx-auto flex max-w-7xl items-start gap-2.5 leading-relaxed">
        <ShieldCheck
          className="mt-0.5 size-4 shrink-0 text-muted-foreground"
          aria-hidden="true"
        />
        <p>{t("disclaimer")}</p>
      </div>
    </footer>
  );
}
