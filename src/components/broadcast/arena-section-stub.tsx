import { getTranslations } from "next-intl/server";

export async function ArenaSectionStub({
  navKey,
  moduleCode,
}: {
  navKey:
    | "draft"
    | "match"
    | "roster"
    | "alerts"
    | "standings"
    | "trades"
    | "governance";
  moduleCode: string;
}) {
  const tNav = await getTranslations("nav");
  const tCommon = await getTranslations("common");

  return (
    <section className="rounded-md border border-border bg-card p-6">
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-sm border border-info/40 bg-info/15 px-2 py-0.5 font-telemetry text-[11px] font-semibold text-info">
          {moduleCode}
        </span>
        <span className="rounded-sm border border-border bg-secondary px-2 py-0.5 font-telemetry text-[11px] text-muted-foreground">
          {tCommon("regulationBadge")}
        </span>
      </div>
      <h1 className="mt-3 font-broadcast-heading text-2xl font-bold tracking-wide text-foreground">
        {tNav(navKey)}
      </h1>
      <p className="mt-1 text-sm text-muted-foreground">
        {tCommon("brandFull")} · {tCommon("broadcastTag")}
      </p>
    </section>
  );
}
