/**
 * Disposable loopback proof: trusted roles, Storage upload, browser MediaPipe,
 * analysis persistence, coach review, retry, and family isolation.
 *
 * Refuses any URL that is not loopback or that names a hosted project.
 * Skipped unless VANTA_DISPOSABLE_MOVEMENT_PROOF=true.
 */
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { mkdirSync, readFileSync, existsSync, writeFileSync } from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, describe, expect, it } from "vitest";
import { chromium } from "playwright";
import { getSessionRole } from "@/lib/auth/session-role";
import { preparePoseSidecarPayload } from "@/lib/capture/pose-sidecar-contract";
import { runRepVideoPipelineWithClient } from "@/modules/rep-processing/rep-video-pipeline";
import type { LandmarkFrame } from "@/modules/analysis-adapters/types";

const ENABLED = process.env.VANTA_DISPOSABLE_MOVEMENT_PROOF === "true";

function movementProofArtifactPath(): string {
  const configured = process.env.VANTA_PROOF_ARTIFACT?.trim();
  if (configured) return configured;
  const runnerTemp = process.env.RUNNER_TEMP?.trim();
  if (runnerTemp) return path.join(runnerTemp, "p2-vanta-movement-proof.json");
  return path.join(process.cwd(), ".artifacts", "p2-vanta-movement-proof.json");
}
const BANNED = [
  "puwjpnmlfwaxtrjtxxsj",
  "juyggnkcwfwdbhguzdgn",
  "neon.tech",
  "ep-rough-shadow",
  "ep-spring-base",
];

type StatusFile = {
  API_URL: string;
  ANON_KEY: string;
  SERVICE_ROLE_KEY: string;
  DB_URL: string;
};

function loadStatus(): StatusFile {
  const file = process.env.VANTA_STATUS_FILE ?? "/tmp/vanta-status.json";
  const raw = readFileSync(file, "utf8");
  const lowered = raw.toLowerCase();
  for (const banned of BANNED) {
    if (lowered.includes(banned)) {
      throw new Error(`Disposable status names a banned target: ${banned}`);
    }
  }
  const parsed = JSON.parse(raw) as StatusFile;
  const api = new URL(parsed.API_URL);
  const db = new URL(parsed.DB_URL);
  if (api.hostname !== "127.0.0.1" && api.hostname !== "localhost") {
    throw new Error("API host is not loopback");
  }
  if (db.hostname !== "127.0.0.1" && db.hostname !== "localhost") {
    throw new Error("Database host is not loopback");
  }
  if (api.protocol !== "http:") throw new Error("API is not local http");
  return parsed;
}

function userClient(status: StatusFile) {
  return createClient(status.API_URL, status.ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function adminClient(status: StatusFile) {
  return createClient(status.API_URL, status.SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

async function createTrustedUser(
  admin: SupabaseClient,
  email: string,
  password: string,
  role: "athlete" | "coach",
) {
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    app_metadata: { role },
    user_metadata: { role: "admin", full_name: "Spoofed Admin" },
  });
  if (error || !data.user) {
    throw new Error(`createUser ${email}: ${error?.message ?? "no user"}`);
  }
  return data.user.id;
}

async function signIn(status: StatusFile, email: string, password: string) {
  const client = userClient(status);
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error || !data.session || !data.user) {
    throw new Error(`signIn ${email}: ${error?.message ?? "no session"}`);
  }
  return { client, session: data.session, user: data.user };
}

const createdIds: string[] = [];

describe.skipIf(!ENABLED)("disposable Vanta movement proof", () => {
  afterAll(async () => {
    if (!ENABLED || createdIds.length === 0) return;
    if (process.env.VANTA_KEEP_DISPOSABLE_USERS === "true") return;
    const status = loadStatus();
    const admin = adminClient(status);
    for (const id of createdIds) {
      await admin.auth.admin.deleteUser(id);
    }
  });

  it(
    "proves upload, MediaPipe, review, retry, and isolation on loopback",
    async () => {
      delete process.env.SUPABASE_SERVICE_ROLE_KEY;
      delete process.env.NEXT_PUBLIC_SUPABASE_URL;
      delete process.env.ATHLETE_HOUZE_REPORTING_MODE;

      const status = loadStatus();
      const admin = adminClient(status);
      const password = randomBytes(18).toString("base64url");
      const stamp = randomUUID().slice(0, 8);
      const emailA = `athlete-a-${stamp}@vanta.disposable.test`;
      const emailB = `athlete-b-${stamp}@vanta.disposable.test`;
      const emailC = `coach-${stamp}@vanta.disposable.test`;

      const athleteA = await createTrustedUser(admin, emailA, password, "athlete");
      const athleteB = await createTrustedUser(admin, emailB, password, "athlete");
      const coachId = await createTrustedUser(admin, emailC, password, "coach");
      createdIds.push(athleteA, athleteB, coachId);

      const signedA = await signIn(status, emailA, password);
      const signedB = await signIn(status, emailB, password);
      const signedC = await signIn(status, emailC, password);
      expect(getSessionRole(signedA.user)).toBe("athlete");
      expect(getSessionRole(signedB.user)).toBe("athlete");
      expect(getSessionRole(signedC.user)).toBe("coach");
      expect(signedA.user.user_metadata.role).toBe("admin");
      expect(signedA.user.app_metadata.role).toBe("athlete");

      const profile = async (
        client: SupabaseClient,
        id: string,
        email: string,
        role: "athlete" | "coach",
      ) => {
        const { error } = await client.from("profiles").insert({
          id,
          role,
          email,
          full_name: role === "coach" ? "Disposable Coach" : "Disposable Athlete",
        });
        if (error) throw new Error(`profile ${role}: ${error.message}`);
        if (role === "athlete") {
          const { error: athleteError } = await client.from("athlete_profiles").insert({
            id,
            display_name: "Disposable Athlete",
          });
          if (athleteError) throw new Error(`athlete profile: ${athleteError.message}`);
        } else {
          const { error: coachError } = await client.from("coach_profiles").insert({ id });
          if (coachError) throw new Error(`coach profile: ${coachError.message}`);
        }
      };

      await profile(signedA.client, athleteA, emailA, "athlete");
      await profile(signedB.client, athleteB, emailB, "athlete");
      await profile(signedC.client, coachId, emailC, "coach");

      const teamId = randomUUID();
      const { error: teamError } = await signedC.client.from("teams").insert({
        id: teamId,
        name: "Disposable proof team",
        slug: `disposable-proof-${stamp}`,
        sport: "football",
        owner_coach_id: coachId,
      });
      if (teamError) throw new Error(`team: ${teamError.message}`);

      const { error: coachLinkError } = await signedC.client.from("team_coaches").insert({
        team_id: teamId,
        coach_id: coachId,
        is_active: true,
      });
      if (coachLinkError) throw new Error(`team coach: ${coachLinkError.message}`);

      const { error: rosterError } = await admin.from("team_athletes").insert({
        team_id: teamId,
        athlete_id: athleteA,
        is_active: true,
      });
      if (rosterError) throw new Error(`roster seed: ${rosterError.message}`);

      const videoPath =
        process.env.VANTA_TEST_VIDEO ?? "/tmp/vanta-fixtures/first-step-sample.mp4";
      if (!existsSync(videoPath)) {
        throw new Error(`Missing consented test video fixture at ${videoPath}`);
      }
      const videoBytes = readFileSync(videoPath);

      async function captureRep(client: SupabaseClient, athleteId: string) {
        const { data: session, error: sessionError } = await client
          .from("sessions")
          .insert({
            athlete_id: athleteId,
            movement_id: "first-step-acceleration",
            status: "active",
            source: "athlete_app",
            camera_angle: "side",
            started_at: new Date().toISOString(),
          })
          .select("id")
          .single();
        if (sessionError || !session) throw new Error(`session: ${sessionError?.message}`);
        const { data: rep, error: repError } = await client
          .from("rep_captures")
          .insert({
            session_id: session.id,
            athlete_id: athleteId,
            movement_id: "first-step-acceleration",
            camera_angle: "side",
            analysis_status: "queued",
          })
          .select("id")
          .single();
        if (repError || !rep) throw new Error(`rep: ${repError?.message}`);
        return { sessionId: session.id as string, repId: rep.id as string };
      }

      async function uploadVideo(
        token: string,
        athleteId: string,
        sessionId: string,
        repId: string,
      ) {
        const objectPath = `${athleteId}/${sessionId}/${repId}/first-step-sample.mp4`;
        const response = await fetch(
          `${status.API_URL}/storage/v1/object/rep-videos/${objectPath}`,
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${token}`,
              apikey: status.ANON_KEY,
              "Content-Type": "video/mp4",
              "x-upsert": "false",
            },
            body: videoBytes,
          },
        );
        if (!response.ok) {
          throw new Error(`storage upload ${response.status}: ${await response.text()}`);
        }
        return objectPath;
      }

      const original = await captureRep(signedA.client, athleteA);
      const originalPath = await uploadVideo(
        signedA.session.access_token,
        athleteA,
        original.sessionId,
        original.repId,
      );

      const ownerDownload = await signedA.client.storage
        .from("rep-videos")
        .download(originalPath);
      expect(ownerDownload.error).toBeNull();
      expect(ownerDownload.data?.size).toBeGreaterThan(1000);

      const strangerDownload = await signedB.client.storage
        .from("rep-videos")
        .download(originalPath);
      expect(strangerDownload.data).toBeNull();
      expect(strangerDownload.error).toBeTruthy();

      const coachDownload = await signedC.client.storage
        .from("rep-videos")
        .download(originalPath);
      expect(coachDownload.error).toBeNull();

      const bundleDir = "/tmp/vanta-pose-proof";
      execFileSync("mkdir", ["-p", bundleDir]);
      execFileSync(
        path.join(process.cwd(), "node_modules/.bin/esbuild"),
        [
          "src/tests/pose-proof-entry.ts",
          "--bundle",
          "--format=iife",
          "--platform=browser",
          "--outfile=" + path.join(bundleDir, "pose-proof.js"),
          "--alias:@" + "=" + path.join(process.cwd(), "src"),
          "--define:process.env.NODE_ENV=\"production\"",
          "--define:process.env.NEXT_PUBLIC_CAPTURE_DEBUG=\"0\"",
          "--define:process.env.NEXT_PUBLIC_MEDIAPIPE_WASM_BASE=\"\"",
          "--define:process.env.NEXT_PUBLIC_MEDIAPIPE_MODEL_URL=\"\"",
        ],
        { stdio: "inherit" },
      );
      const html = `<!doctype html><html><body>
        <input id="file" type="file" />
        <script src="/pose-proof.js"></script>
      </body></html>`;
      const publicRoot = path.join(process.cwd(), "public");
      const server = createServer((req, res) => {
        const url = new URL(req.url ?? "/", "http://127.0.0.1");
        if (url.pathname === "/pose-proof.html") {
          res.setHeader("content-type", "text/html");
          res.end(html);
          return;
        }
        if (url.pathname === "/pose-proof.js") {
          res.setHeader("content-type", "text/javascript");
          res.end(readFileSync(path.join(bundleDir, "pose-proof.js")));
          return;
        }
        if (url.pathname.startsWith("/mediapipe/")) {
          const file = path.join(publicRoot, url.pathname);
          if (!file.startsWith(publicRoot) || !existsSync(file)) {
            res.statusCode = 404;
            res.end("missing");
            return;
          }
          if (file.endsWith(".wasm")) res.setHeader("content-type", "application/wasm");
          res.end(readFileSync(file));
          return;
        }
        res.statusCode = 404;
        res.end("no");
      });
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      const address = server.address();
      if (!address || typeof address === "string") throw new Error("pose server failed");
      const poseUrl = `http://127.0.0.1:${address.port}/pose-proof.html`;

      const browser = await chromium.launch({
        headless: true,
        args: ["--disable-gpu", "--disable-dev-shm-usage"],
      });
      let pose: {
        ok: boolean;
        reason: string | null;
        frameCount: number;
        usableFrameCount: number;
        inferenceCallCount: number;
        initProbe: string | null;
        successfulSeekCount: number;
        successfulFrameDrawCount: number;
        durationMs: number;
        videoWidth: number;
        videoHeight: number;
        frames: LandmarkFrame[];
      };
      try {
        const page = await browser.newPage();
        const browserNotes: string[] = [];
        page.on("console", (msg) => browserNotes.push(`${msg.type()}: ${msg.text()}`));
        page.on("pageerror", (error) => browserNotes.push(`pageerror: ${error.message}`));
        page.on("response", (response) => {
          if (response.status() >= 400) {
            browserNotes.push(`http ${response.status()} ${response.url()}`);
          }
        });
        page.setDefaultTimeout(480000);
        await page.goto(poseUrl);
        await page.waitForFunction(() => typeof window.runPoseProof === "function");
        await page.setInputFiles("#file", videoPath);
        pose = await page.evaluate(async () => {
          const input = document.querySelector("#file") as HTMLInputElement;
          const file = input.files?.[0];
          if (!file || !window.runPoseProof) throw new Error("pose harness not ready");
          return window.runPoseProof(file);
        });
        if (pose.inferenceCallCount === 0) {
          throw new Error(
            `pose did not run: ${JSON.stringify({
              reason: pose.reason,
              initProbe: pose.initProbe,
              frameCount: pose.frameCount,
              width: pose.videoWidth,
              height: pose.videoHeight,
              seeks: pose.successfulSeekCount,
              draws: pose.successfulFrameDrawCount,
              notes: browserNotes.slice(0, 12),
            })}`,
          );
        }
      } finally {
        await browser.close();
        server.close();
      }

      expect(pose.inferenceCallCount).toBeGreaterThan(0);
      expect(pose.videoWidth).toBeGreaterThan(0);

      const usableFrames = pose.ok ? pose.frames : [];
      if (usableFrames.length > 0) {
        const prepared = preparePoseSidecarPayload(usableFrames);
        expect(prepared.ok).toBe(true);
        const sidecarPath = `${originalPath}.pose.json`;
        const sidecarResponse = await fetch(
          `${status.API_URL}/storage/v1/object/rep-videos/${sidecarPath}`,
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${signedA.session.access_token}`,
              apikey: status.ANON_KEY,
              "Content-Type": "application/json",
              "x-upsert": "false",
            },
            body: prepared.payload,
          },
        );
        if (!sidecarResponse.ok) {
          throw new Error(`pose sidecar ${sidecarResponse.status}: ${await sidecarResponse.text()}`);
        }
      }

      const { error: stampError } = await signedA.client
        .from("rep_captures")
        .update({
          storage_bucket: "rep-videos",
          video_path: originalPath,
          analysis_status: "uploaded",
          duration_ms: pose.durationMs || null,
        })
        .eq("id", original.repId);
      if (stampError) throw new Error(`stamp: ${stampError.message}`);

      await runRepVideoPipelineWithClient(admin, original.repId, {
        expectedAthleteId: athleteA,
        poseFramesOverride: usableFrames,
      });

      const { data: analysis, error: analysisError } = await signedA.client
        .from("rep_analyses")
        .select("id, status, primary_score, manual_review_required, published_to_athlete, processor, raw_output")
        .eq("rep_capture_id", original.repId)
        .single();
      if (analysisError || !analysis) throw new Error(`analysis read: ${analysisError?.message}`);

      const { data: hiddenAnalysis } = await signedB.client
        .from("rep_analyses")
        .select("id")
        .eq("rep_capture_id", original.repId);
      expect(hiddenAnalysis ?? []).toEqual([]);

      const cue =
        analysis.manual_review_required || Number(analysis.primary_score ?? 0) === 0
          ? "The clip does not show a side-view first step. Retry from the side: stay low and drive out."
          : "Use the reviewed cue on one retry of this movement.";

      const { data: coachTeams, error: coachTeamError } = await signedC.client
        .from("team_coaches")
        .select("team_id")
        .eq("coach_id", coachId)
        .eq("is_active", true);
      if (coachTeamError) throw new Error(coachTeamError.message);
      const teamIds = (coachTeams ?? []).map((row) => row.team_id);
      expect(teamIds.length).toBeGreaterThan(0);
      const { data: membership } = await signedC.client
        .from("team_athletes")
        .select("id")
        .eq("athlete_id", athleteA)
        .in("team_id", teamIds)
        .eq("is_active", true)
        .maybeSingle();
      expect(membership?.id).toBeTruthy();

      const { error: reviewError } = await signedC.client.from("coach_reviews").insert({
        rep_analysis_id: analysis.id,
        rep_capture_id: original.repId,
        athlete_id: athleteA,
        coach_id: coachId,
        notes: cue,
        review_payload: { status: "approved", coachName: "Disposable Coach" },
        reviewed_at: new Date().toISOString(),
      });
      if (reviewError) throw new Error(`coach review: ${reviewError.message}`);

      const { error: publishError } = await signedC.client
        .from("rep_analyses")
        .update({ published_to_athlete: true, status: "published" })
        .eq("id", analysis.id);
      if (publishError) throw new Error(`publish: ${publishError.message}`);
      const { error: publishCaptureError } = await signedC.client
        .from("rep_captures")
        .update({ analysis_status: "published" })
        .eq("id", original.repId);
      if (publishCaptureError) throw new Error(`publish capture: ${publishCaptureError.message}`);

      const retry = await captureRep(signedA.client, athleteA);
      const retryPath = await uploadVideo(
        signedA.session.access_token,
        athleteA,
        retry.sessionId,
        retry.repId,
      );
      const { error: retryStampError } = await signedA.client
        .from("rep_captures")
        .update({
          storage_bucket: "rep-videos",
          video_path: retryPath,
          analysis_status: "uploaded",
        })
        .eq("id", retry.repId);
      if (retryStampError) throw new Error(retryStampError.message);
      await runRepVideoPipelineWithClient(admin, retry.repId, {
        expectedAthleteId: athleteA,
        poseFramesOverride: usableFrames,
      });

      const reloaded = await signIn(status, emailA, password);
      const { data: history, error: historyError } = await reloaded.client
        .from("rep_captures")
        .select("id, analysis_status, video_path")
        .in("id", [original.repId, retry.repId]);
      if (historyError) throw new Error(historyError.message);
      const ids = (history ?? []).map((row) => row.id).sort();
      expect(ids).toEqual([original.repId, retry.repId].sort());

      const { data: reloadedReview } = await reloaded.client
        .from("coach_reviews")
        .select("id, notes")
        .eq("rep_capture_id", original.repId);
      expect(reloadedReview?.length).toBe(1);
      expect(reloadedReview?.[0]?.notes).toContain("stay low");

      const { data: bReps } = await signedB.client
        .from("rep_captures")
        .select("id")
        .eq("athlete_id", athleteA);
      expect(bReps ?? []).toEqual([]);
      const { data: bNotes } = await signedB.client
        .from("coach_reviews")
        .select("id")
        .eq("athlete_id", athleteA);
      expect(bNotes ?? []).toEqual([]);

      const { data: retryAnalysis } = await reloaded.client
        .from("rep_analyses")
        .select("id, status, primary_score, manual_review_required, published_to_athlete, processor")
        .eq("rep_capture_id", retry.repId)
        .single();

      const summary = {
        apiHost: new URL(status.API_URL).host,
        dbHost: new URL(status.DB_URL).host,
        athleteA,
        athleteB,
        coachId,
        originalRepId: original.repId,
        retryRepId: retry.repId,
        videoSha256: createHash("sha256").update(videoBytes).digest("hex"),
        videoBytes: videoBytes.length,
        pose: {
          ok: pose.ok,
          reason: pose.reason,
          frameCount: pose.frameCount,
          usableFrameCount: pose.usableFrameCount,
          returnedFrames: pose.frames.length,
          inferenceCallCount: pose.inferenceCallCount,
          successfulSeekCount: pose.successfulSeekCount,
          successfulFrameDrawCount: pose.successfulFrameDrawCount,
          durationMs: pose.durationMs,
          videoWidth: pose.videoWidth,
          videoHeight: pose.videoHeight,
        },
        originalAnalysis: {
          id: analysis.id,
          status: analysis.status,
          primaryScore: analysis.primary_score,
          manualReviewRequired: analysis.manual_review_required,
          publishedToAthlete: true,
          processor: analysis.processor,
        },
        retryAnalysis: retryAnalysis
          ? {
              id: retryAnalysis.id,
              status: retryAnalysis.status,
              primaryScore: retryAnalysis.primary_score,
              manualReviewRequired: retryAnalysis.manual_review_required,
              publishedToAthlete: retryAnalysis.published_to_athlete,
              processor: retryAnalysis.processor,
            }
          : null,
        coachCue: cue,
        athleteBBlocked: true,
      };
      const artifactPath = movementProofArtifactPath();
      mkdirSync(path.dirname(artifactPath), { recursive: true });
      writeFileSync(artifactPath, JSON.stringify(summary, null, 2));
      console.log(
        JSON.stringify({
          poseReason: summary.pose.reason,
          inferenceCallCount: summary.pose.inferenceCallCount,
          returnedFrames: summary.pose.returnedFrames,
          primaryScore: summary.originalAnalysis.primaryScore,
          athleteBBlocked: summary.athleteBBlocked,
        }),
      );
      expect(summary.originalRepId).not.toBe(summary.retryRepId);
      if (pose.ok) {
        expect(Number(analysis.primary_score)).not.toBe(50);
      } else {
        expect(analysis.manual_review_required).toBe(true);
        expect(Number(analysis.primary_score ?? 0)).toBe(0);
      }
    },
    540000,
  );
});
