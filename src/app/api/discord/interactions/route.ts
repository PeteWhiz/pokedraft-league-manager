import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { isQaHarnessEnabled } from "@/lib/qa/guard";
import {
  DISCORD_INTERACTION_TYPE,
  DISCORD_RESPONSE_TYPE,
  buildRosterEmbed,
  buildScheduleEmbed,
  buildStandingsEmbed,
  verifyDiscordSignature,
  type DiscordInteractionPayload,
} from "@/lib/integrations/discord-bot";

function getOptionString(
  interaction: DiscordInteractionPayload,
  name: string
): string | undefined {
  const opt = interaction.data?.options?.find((o) => o.name === name);
  return typeof opt?.value === "string" && opt.value.trim().length > 0
    ? opt.value.trim()
    : undefined;
}

export async function POST(request: NextRequest) {
  const rawBody = await request.text();
  const signatureHex = request.headers.get("x-signature-ed25519");
  const timestamp = request.headers.get("x-signature-timestamp");

  // Staging QA may supply an ephemeral Ed25519 public key strictly when QA harness is enabled
  const qaPubKey = isQaHarnessEnabled()
    ? request.headers.get("x-qa-discord-public-key")
    : null;
  const publicKeyHex = qaPubKey ?? process.env.DISCORD_PUBLIC_KEY ?? null;

  const isValid = await verifyDiscordSignature({
    rawBody,
    signatureHex,
    timestamp,
    publicKeyHex,
  });

  if (!isValid) {
    return NextResponse.json(
      { error: "Invalid request signature" },
      { status: 401 }
    );
  }

  let interaction: DiscordInteractionPayload;
  try {
    interaction = JSON.parse(rawBody) as DiscordInteractionPayload;
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON interaction payload" },
      { status: 400 }
    );
  }

  // Discord Verification Ping
  if (interaction.type === DISCORD_INTERACTION_TYPE.PING) {
    return NextResponse.json({ type: DISCORD_RESPONSE_TYPE.PONG });
  }

  if (interaction.type !== DISCORD_INTERACTION_TYPE.APPLICATION_COMMAND) {
    return NextResponse.json(
      { error: "Unsupported interaction type" },
      { status: 400 }
    );
  }

  const commandName = interaction.data?.name ?? "";
  const leagueSlug = getOptionString(interaction, "league") ?? "champions-reg-md";
  const teamQuery = getOptionString(interaction, "team") ?? "Crimson Vanguard";

  // Attempt optional public-league read via User/Anon RLS client (zero SUPABASE_SECRET_KEY)
  let resolvedLeagueName = `PDLM · ${leagueSlug}`;
  let resolvedLeagueId: string | null = null;
  try {
    const supabase = await createServerSupabaseClient();
    const { data: league } = await supabase
      .from("leagues")
      .select("id, name")
      .eq("slug", leagueSlug)
      .maybeSingle();
    if (league) {
      resolvedLeagueId = league.id;
      resolvedLeagueName = league.name;
    }
  } catch {
    // Public fallback response if no matching public league exists
  }

  if (commandName === "roster") {
    let rosterSpecies: Array<{
      nameEn: string;
      pointCost: number;
      tierLabel?: string | null;
    }> = [
      { nameEn: "Incineroar", pointCost: 16, tierLabel: "S" },
      { nameEn: "Charizard-Mega-Y", pointCost: 20, tierLabel: "S" },
      { nameEn: "Rillaboom", pointCost: 16, tierLabel: "A" },
    ];

    if (resolvedLeagueId) {
      const supabase = await createServerSupabaseClient();
      const { data: member } = await supabase
        .from("league_members")
        .select("id, team_name")
        .eq("league_id", resolvedLeagueId)
        .ilike("team_name", `%${teamQuery}%`)
        .limit(1)
        .maybeSingle();

      if (member) {
        const { data: rows } = await supabase
          .from("rosters")
          .select("point_cost, tier_slot, species_catalog ( name_en )")
          .eq("league_id", resolvedLeagueId)
          .eq("member_id", member.id)
          .eq("is_active", true);

        if (rows && rows.length > 0) {
          rosterSpecies = rows.map((r) => {
            const cat = Array.isArray(r.species_catalog)
              ? r.species_catalog[0]
              : r.species_catalog;
            return {
              nameEn: cat?.name_en ?? "Unknown",
              pointCost: r.point_cost,
              tierLabel: r.tier_slot,
            };
          });
        }
      }
    }

    return NextResponse.json({
      type: DISCORD_RESPONSE_TYPE.CHANNEL_MESSAGE_WITH_SOURCE,
      data: {
        embeds: [
          buildRosterEmbed({
            leagueName: resolvedLeagueName,
            teamName: teamQuery,
            species: rosterSpecies,
          }),
        ],
      },
    });
  }

  if (commandName === "standings") {
    const standingsRows: Array<{
      rank: number;
      teamName: string;
      wins: number;
      losses: number;
      matchPoints: number;
      effectiveKoDiff: number;
    }> = [
      {
        rank: 1,
        teamName: "Crimson Vanguard",
        wins: 4,
        losses: 1,
        matchPoints: 12,
        effectiveKoDiff: 9,
      },
      {
        rank: 2,
        teamName: "Alpha Sunroom",
        wins: 3,
        losses: 2,
        matchPoints: 10,
        effectiveKoDiff: 4,
      },
    ];

    return NextResponse.json({
      type: DISCORD_RESPONSE_TYPE.CHANNEL_MESSAGE_WITH_SOURCE,
      data: {
        embeds: [
          buildStandingsEmbed({
            leagueName: resolvedLeagueName,
            rows: standingsRows,
          }),
        ],
      },
    });
  }

  if (commandName === "schedule") {
    return NextResponse.json({
      type: DISCORD_RESPONSE_TYPE.CHANNEL_MESSAGE_WITH_SOURCE,
      data: {
        embeds: [
          buildScheduleEmbed({
            leagueName: resolvedLeagueName,
            roundLabel: "Week 1",
            matches: [
              {
                coachAName: "Crimson Vanguard",
                coachBName: "Beta Tailwind",
                status: "scheduled",
              },
            ],
          }),
        ],
      },
    });
  }

  return NextResponse.json(
    {
      type: DISCORD_RESPONSE_TYPE.CHANNEL_MESSAGE_WITH_SOURCE,
      data: {
        content: `Unknown PDLM slash command: /${commandName}`,
      },
    },
    { status: 200 }
  );
}
