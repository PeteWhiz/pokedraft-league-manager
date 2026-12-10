// PokeDraft League Manager (PDLM) — Deno Edge Function: discord-bot
// Mirrors Web Crypto Ed25519 signature verification, PING/PONG, Slash Commands,
// and QA_SANDBOX_INTEGRATIONS=true deterministic webhook logging.

import { serve } from "https://deno.land/std@0.177.0/http/server.ts";

function hexToBytes(hex: string): Uint8Array | null {
  const clean = hex.trim();
  if (!clean || clean.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(clean)) {
    return null;
  }
  const bytes = new Uint8Array(clean.length / 2);
  for (let i = 0; i < clean.length; i += 2) {
    bytes[i / 2] = parseInt(clean.slice(i, i + 2), 16);
  }
  return bytes;
}

async function verifySignature(
  rawBody: string,
  signatureHex: string | null,
  timestamp: string | null,
  publicKeyHex: string | null
): Promise<boolean> {
  if (!signatureHex || !timestamp || !publicKeyHex) return false;
  const sig = hexToBytes(signatureHex);
  const pub = hexToBytes(publicKeyHex);
  if (!sig || !pub || sig.length !== 64 || pub.length !== 32) return false;
  try {
    const key = await crypto.subtle.importKey(
      "raw",
      pub,
      { name: "Ed25519" },
      false,
      ["verify"]
    );
    const msg = new TextEncoder().encode(`${timestamp}${rawBody}`);
    return await crypto.subtle.verify("Ed25519", key, sig, msg);
  } catch {
    return false;
  }
}

serve(async (req: Request) => {
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method Not Allowed" }), {
      status: 405,
      headers: { "Content-Type": "application/json" },
    });
  }

  const rawBody = await req.text();
  const signature = req.headers.get("x-signature-ed25519");
  const timestamp = req.headers.get("x-signature-timestamp");
  const publicKey = Deno.env.get("DISCORD_PUBLIC_KEY") ?? null;

  const valid = await verifySignature(rawBody, signature, timestamp, publicKey);
  if (!valid) {
    return new Response(JSON.stringify({ error: "Invalid request signature" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }

  const interaction = JSON.parse(rawBody) as {
    type: number;
    data?: { name?: string };
  };

  if (interaction.type === 1) {
    return new Response(JSON.stringify({ type: 1 }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }

  const cmd = interaction.data?.name ?? "standings";
  return new Response(
    JSON.stringify({
      type: 4,
      data: {
        embeds: [
          {
            title: `PDLM Broadcast · /${cmd}`,
            description:
              Deno.env.get("QA_SANDBOX_INTEGRATIONS") === "true"
                ? "Sandbox edge response generated deterministically."
                : "Live Arena Broadcast telemetry ready.",
            color: 0xd92d3a,
          },
        ],
      },
    }),
    {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }
  );
});
