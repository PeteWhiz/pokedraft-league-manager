import { afterEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { isQaHarnessEnabled } from "@/lib/qa/guard";
import { POST as spawnCoachesPost } from "@/app/api/qa/spawn-coaches/route";
import { POST as authSwitchPost } from "@/app/api/qa/auth-switch/route";
import { POST as timeTravelPost } from "@/app/api/qa/time-travel/route";
import { POST as resetPost } from "@/app/api/qa/reset/route";
import { POST as timeoutPost } from "@/app/api/qa/process-draft-timeouts/route";

const ORIGINAL_ENV = {
  NEXT_PUBLIC_QA_HARNESS_ENABLED: process.env.NEXT_PUBLIC_QA_HARNESS_ENABLED,
  VERCEL_ENV: process.env.VERCEL_ENV,
  NODE_ENV: process.env.NODE_ENV,
};

function setMutableEnv(key: "NEXT_PUBLIC_QA_HARNESS_ENABLED" | "VERCEL_ENV" | "NODE_ENV", value: string | undefined) {
  const env = process.env as Record<string, string | undefined>;
  if (value === undefined) {
    delete env[key];
  } else {
    env[key] = value;
  }
}

afterEach(() => {
  setMutableEnv("NEXT_PUBLIC_QA_HARNESS_ENABLED", ORIGINAL_ENV.NEXT_PUBLIC_QA_HARNESS_ENABLED);
  setMutableEnv("VERCEL_ENV", ORIGINAL_ENV.VERCEL_ENV);
  setMutableEnv("NODE_ENV", ORIGINAL_ENV.NODE_ENV);
});

function makeJsonPostRequest(path: string, body: unknown = {}): NextRequest {
  return new NextRequest(`http://127.0.0.1:3000${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("Production QA Kill-Switch Triple Guard (Law 4)", () => {
  it("evaluates isQaHarnessEnabled() strictly against all three environment flags", () => {
    setMutableEnv("NEXT_PUBLIC_QA_HARNESS_ENABLED", "true");
    setMutableEnv("VERCEL_ENV", "preview");
    setMutableEnv("NODE_ENV", "test");
    expect(isQaHarnessEnabled()).toBe(true);

    setMutableEnv("NEXT_PUBLIC_QA_HARNESS_ENABLED", "false");
    expect(isQaHarnessEnabled()).toBe(false);

    setMutableEnv("NEXT_PUBLIC_QA_HARNESS_ENABLED", undefined);
    expect(isQaHarnessEnabled()).toBe(false);

    setMutableEnv("NEXT_PUBLIC_QA_HARNESS_ENABLED", "true");
    setMutableEnv("VERCEL_ENV", "production");
    setMutableEnv("NODE_ENV", "test");
    expect(isQaHarnessEnabled()).toBe(false);

    setMutableEnv("NEXT_PUBLIC_QA_HARNESS_ENABLED", "true");
    setMutableEnv("VERCEL_ENV", "preview");
    setMutableEnv("NODE_ENV", "production");
    expect(isQaHarnessEnabled()).toBe(false);
  });

  const failureModes: ReadonlyArray<{
    label: string;
    enabled: string | undefined;
    vercelEnv: string | undefined;
    nodeEnv: string;
  }> = [
    {
      label: "NEXT_PUBLIC_QA_HARNESS_ENABLED=false",
      enabled: "false",
      vercelEnv: "preview",
      nodeEnv: "development",
    },
    {
      label: "VERCEL_ENV=production",
      enabled: "true",
      vercelEnv: "production",
      nodeEnv: "test",
    },
    {
      label: "NODE_ENV=production",
      enabled: "true",
      vercelEnv: "preview",
      nodeEnv: "production",
    },
  ];

  for (const mode of failureModes) {
    it(`returns HTTP 404 across every /api/qa/* endpoint when ${mode.label}`, async () => {
      setMutableEnv("NEXT_PUBLIC_QA_HARNESS_ENABLED", mode.enabled);
      setMutableEnv("VERCEL_ENV", mode.vercelEnv);
      setMutableEnv("NODE_ENV", mode.nodeEnv);

      const responses = await Promise.all([
        spawnCoachesPost(makeJsonPostRequest("/api/qa/spawn-coaches", { count: 4 })),
        authSwitchPost(makeJsonPostRequest("/api/qa/auth-switch", { role: "coach_a" })),
        timeTravelPost(makeJsonPostRequest("/api/qa/time-travel", { shiftMinutes: -15 })),
        resetPost(),
        timeoutPost(makeJsonPostRequest("/api/qa/process-draft-timeouts", {})),
      ]);

      for (const res of responses) {
        expect(res.status).toBe(404);
        const json = (await res.json()) as { error?: string };
        expect(json.error).toBe("Not Found");
      }
    });
  }
});
