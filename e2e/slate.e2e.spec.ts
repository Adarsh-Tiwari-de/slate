import { execFile, spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { promisify } from "node:util";
import { expect, test, type Page } from "@playwright/test";
import { e2eSharedEnv, E2E_STORAGE_ROOT } from "./e2e-env.js";

const execFileAsync = promisify(execFile);

function pnpmCommandArgs(pnpmArgs: string[]): { bin: string; args: string[] } {
  if (process.platform === "win32") {
    return {
      bin: "cmd.exe",
      args: ["/c", "corepack.cmd", "pnpm", ...pnpmArgs],
    };
  }
  return {
    bin: "corepack",
    args: ["pnpm", ...pnpmArgs],
  };
}

async function runDbHelper(args: string[]): Promise<string> {
  const { bin, args: fullArgs } = pnpmCommandArgs([
    "--filter",
    "@slate/api",
    "exec",
    "tsx",
    "../../e2e/db-helper.ts",
    ...args,
  ]);
  const { stdout } = await execFileAsync(bin, fullArgs, {
    cwd: process.cwd(),
    env: e2eSharedEnv,
  });
  return stdout.trim();
}

async function createMinimalValidMp4(outputPath: string, ffmpegPath: string): Promise<void> {
  await execFileAsync(ffmpegPath, [
    "-y",
    "-f",
    "lavfi",
    "-i",
    "testsrc=duration=1:size=128x96",
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=440:duration=1",
    "-c:v",
    "mpeg4",
    "-c:a",
    "aac",
    "-shortest",
    outputPath,
  ]);
}

async function stopWorkerProcess(child: ChildProcess | null): Promise<void> {
  if (!child || child.pid === undefined) return;
  if (process.platform === "win32") {
    await execFileAsync("taskkill", ["/PID", String(child.pid), "/T", "/F"]).catch(() => {});
  } else {
    child.kill("SIGTERM");
  }
}

async function signIn(page: Page, email: string, password: string): Promise<void> {
  await page.goto("/login");
  await page.fill("#login-email", email);
  await page.fill("#login-password", password);
  await page.getByRole("button", { name: /^sign in$/i }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

test.describe.serial("Slate End-to-End Acceptance Suite (E2E-01 .. E2E-06)", () => {
  const runTag = Date.now().toString(36);
  const adminEmail = `e2e-admin-${runTag}@slate.local`;
  const adminPassword = `Admin!Strong-${runTag}`;
  const teacherEmail = `e2e-teacher-${runTag}@slate.local`;
  const studentEmail = `e2e-student-${runTag}@slate.local`;
  const tempPassword = `TempPass!Slate-${runTag}`;
  const teacherPassword = `Teacher!Strong-${runTag}`;
  const studentPassword = `Student!Strong-${runTag}`;

  const courseCode = `E2E-${runTag.toUpperCase()}`;
  const semesterCode = `SEM-${runTag.toUpperCase()}`;
  const subjectCode = `SUB-${runTag.toUpperCase()}`;
  const lectureTitle = `Week 1 E2E Acoustics (${runTag})`;

  let workerChild: ChildProcess | null = null;
  let fixturesDir = "";
  let validWavPath = "";
  let invalidMp4Path = "";
  let uploadedLectureId = "";
  let shareUrl = "";

  const ffmpegPath = e2eSharedEnv.FFMPEG_PATH || "ffmpeg";

  test.beforeAll(async () => {
    await runDbHelper(["create-e2e-admin", adminEmail, adminPassword]);
    await fs.mkdir(E2E_STORAGE_ROOT, { recursive: true });
    fixturesDir = await fs.mkdtemp(path.join(os.tmpdir(), "slate-e2e-fixtures-"));
    validWavPath = path.join(fixturesDir, "lecture-sample.wav");
    invalidMp4Path = path.join(fixturesDir, "invalid-video.mp4");

    await execFileAsync(ffmpegPath, [
      "-y",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=440:duration=2",
      "-ar",
      "16000",
      "-ac",
      "1",
      validWavPath,
    ]);
    await createMinimalValidMp4(invalidMp4Path, ffmpegPath);

    const workerCmd = pnpmCommandArgs(["--filter", "@slate/worker", "exec", "tsx", "src/index.ts"]);
    workerChild = spawn(workerCmd.bin, workerCmd.args, {
      cwd: process.cwd(),
      env: e2eSharedEnv,
      stdio: ["ignore", "pipe", "pipe"],
      shell: false,
    });

    await new Promise((resolve) => setTimeout(resolve, 2500));
  });

  test.afterAll(async () => {
    await stopWorkerProcess(workerChild);
    await runDbHelper([
      "cleanup",
      courseCode,
      `e2e-mock-stt-${runTag}`,
      adminEmail,
      teacherEmail,
      studentEmail,
    ]).catch(() => {});

    if (fixturesDir) {
      await fs.rm(fixturesDir, { recursive: true, force: true }).catch(() => {});
    }
    await fs.rm(E2E_STORAGE_ROOT, { recursive: true, force: true }).catch(() => {});
  });

  test("E2E-01: Admin configures providers, provisions users & academics, and teacher completes first login password change", async ({
    page,
  }) => {
    await page.goto("/login");
    await page.fill("#login-email", adminEmail);
    await page.fill("#login-password", adminPassword);
    await page.getByRole("button", { name: /^sign in$/i }).click();

    await expect(page).toHaveURL(/\/dashboard$/);

    // Admin Provider Configuration & Safe Connectivity Check
    await page.getByRole("link", { name: "Providers" }).click();
    await expect(page).toHaveURL(/\/admin\/providers$/);
    await expect(page.getByText("Raw secrets are never saved or displayed")).toBeVisible();

    const testButtons = page.getByRole("button", { name: /test connectivity/i });
    await testButtons.first().click();
    await expect(page.getByRole("status")).toContainText(/PASS/i);

    await page.selectOption("#provider-type", "STT");
    await page.fill("#provider-id", `e2e-mock-stt-${runTag}`);
    await page.fill("#provider-display-name", "E2E Whisper Adapter");
    await page.fill("#provider-secret-ref", "OPENAI_API_KEY");
    await page.fill("#provider-config-json", '{"model":"whisper-e2e"}');
    await page.getByRole("button", { name: /add provider/i }).click();
    await expect(page.getByText("E2E Whisper Adapter")).toBeVisible();

    // Admin provisions Teacher and Student accounts
    await page.getByRole("link", { name: "Users" }).click();
    await expect(page).toHaveURL(/\/admin\/users$/);

    await page.fill("#new-user-name", "Dr. E2E Teacher");
    await page.fill("#new-user-email", teacherEmail);
    await page.selectOption("#new-user-role", "TEACHER");
    await page.selectOption("#new-user-status", "INVITED");
    await page.fill("#new-user-password", tempPassword);
    await page.getByRole("button", { name: /create user/i }).click();
    await expect(page.getByText(`Created teacher account for ${teacherEmail}`)).toBeVisible();

    await page.fill("#new-user-name", "Aarav E2E Student");
    await page.fill("#new-user-email", studentEmail);
    await page.selectOption("#new-user-role", "STUDENT");
    await page.selectOption("#new-user-status", "ACTIVE");
    await page.fill("#new-user-password", tempPassword);
    await page.getByRole("button", { name: /create user/i }).click();
    await expect(page.getByText(`Created student account for ${studentEmail}`)).toBeVisible();

    // Admin creates Course -> Semester -> Subject -> Assignment -> Enrollment
    await page.getByRole("link", { name: "Academics" }).click();
    await expect(page).toHaveURL(/\/admin\/academics$/);

    await page.fill("#course-code", courseCode);
    await page.fill("#course-title", "E2E Computer Science");
    await page.getByRole("button", { name: "Add Course" }).click();
    await expect(page.getByRole("cell", { name: courseCode })).toBeVisible();

    await page.getByRole("tab", { name: "Semesters" }).click();
    await page.selectOption("#sem-course", { label: `${courseCode} — E2E Computer Science` });
    await page.fill("#sem-code", semesterCode);
    await page.fill("#sem-name", `Autumn ${runTag}`);
    await page.getByRole("button", { name: "Add Semester" }).click();
    await expect(page.getByText(semesterCode).first()).toBeVisible();

    await page.getByRole("tab", { name: "Subjects" }).click();
    await page.selectOption("#subj-sem", { label: `${courseCode} / Autumn ${runTag}` });
    await page.fill("#subj-code", subjectCode);
    await page.fill("#subj-title", "Digital Acoustics");
    await page.getByRole("button", { name: "Add Subject" }).click();
    await expect(page.getByText(subjectCode).first()).toBeVisible();

    await page.getByRole("tab", { name: "Teacher Assignments" }).click();
    await page.selectOption("#assign-teacher", { label: `Dr. E2E Teacher (${teacherEmail})` });
    await page.selectOption("#assign-subject", {
      label: `${courseCode} / ${semesterCode} / ${subjectCode} — Digital Acoustics`,
    });
    await page.getByRole("button", { name: "Assign Teacher" }).click();
    await expect(
      page.getByText(new RegExp(`Dr\\. E2E Teacher.*${subjectCode}`)).first(),
    ).toBeVisible();

    await page.getByRole("tab", { name: "Student Enrollments" }).click();
    await page.selectOption("#enroll-student", { label: `Aarav E2E Student (${studentEmail})` });
    await page.selectOption("#enroll-semester", { label: `${courseCode} / Autumn ${runTag}` });
    await page.selectOption("#enroll-subject", { label: `${subjectCode} — Digital Acoustics` });
    await page.getByRole("button", { name: "Enroll Student" }).click();
    await expect(
      page.getByText(new RegExp(`Aarav E2E Student.*${subjectCode}`)).first(),
    ).toBeVisible();

    // Admin signs out; Teacher completes mandatory first-login password change
    await page.getByRole("button", { name: /sign out/i }).click();
    await expect(page).toHaveURL(/\/login$/);

    await page.fill("#login-email", teacherEmail);
    await page.fill("#login-password", tempPassword);
    await page.getByRole("button", { name: /^sign in$/i }).click();

    await expect(page).toHaveURL(/\/change-password$/);
    await page.fill("#force-current-password", tempPassword);
    await page.fill("#force-new-password", teacherPassword);
    await page.fill("#force-confirm-password", teacherPassword);
    await page.getByRole("button", { name: "Update password" }).click();

    await expect(page).toHaveURL(/\/dashboard$/);
  });

  test("E2E-02: Teacher rejects video upload, uploads WAV audio, worker processes asynchronously, teacher edits & clears notification", async ({
    page,
  }) => {
    await page.goto("/login");
    await page.fill("#login-email", teacherEmail);
    await page.fill("#login-password", teacherPassword);
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page).toHaveURL(/\/dashboard$/);

    await page.getByRole("link", { name: "Upload Lecture" }).click();
    await expect(page).toHaveURL(/\/lectures\/new$/);

    // Negative audio-only check: MP4 containing video stream must be rejected
    await page.fill("#upload-title", "Rejected Video Test");
    await page.setInputFiles("#upload-file", invalidMp4Path);
    await page.getByRole("button", { name: /upload lecture audio/i }).click();
    await expect(page.getByRole("alert")).toBeVisible();

    // Valid WAV audio upload
    await page.fill("#upload-title", lectureTitle);
    await page.selectOption("#upload-language", "HINGLISH");
    await page.setInputFiles("#upload-file", validWavPath);
    await page.getByRole("button", { name: /upload lecture audio/i }).click();

    await expect(page).toHaveURL(/\/lectures\/[0-9a-f-]+$/);
    uploadedLectureId = page.url().split("/").pop() ?? "";
    expect(uploadedLectureId).toMatch(/^[0-9a-f-]+$/);

    // Wait for async BullMQ + FFmpeg worker to reach REVIEW_REQUIRED
    await expect(page.getByText(/awaiting teacher review|REVIEW_REQUIRED/i).first()).toBeVisible({
      timeout: 35_000,
    });

    // Open Notification Bell once badge arrives and verify PROCESSING_READY notification, then mark read
    await expect(page.getByTestId("notification-unread-badge")).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: /notifications/i }).click();
    await expect(page.getByText("Lecture ready for review").first()).toBeVisible({
      timeout: 15_000,
    });
    const markReadBtn = page
      .getByRole("button", { name: /mark lecture ready for review as read/i })
      .first();
    await markReadBtn.click();
    await expect(page.getByTestId("notification-unread-badge")).toHaveCount(0);
    await page.getByRole("button", { name: /notifications/i }).click();

    // Teacher edits transcript segment (preserving v2 history)
    await page.getByRole("tab", { name: "Transcript" }).click();
    const seg1Input = page.getByLabel("Transcript text for segment 1");
    await expect(seg1Input).toBeVisible();
    await seg1Input.fill("Wait — ek student Q&A clarified harmonic resonance in detail.");
    await page.getByRole("button", { name: "Save new transcript version" }).click();
    await expect(page.getByText(/Saved transcript v2/i)).toBeVisible();

    // Teacher edits structured notes (creates TEACHER_EDIT v2)
    await page.getByRole("tab", { name: "Structured Notes" }).click();
    await expect(page.locator("#notes-title")).toBeVisible();
    await page.fill("#notes-title", `${lectureTitle} — Reviewed Notes`);
    await page.getByRole("button", { name: "Save new version" }).click();
    await expect(page.getByText("TEACHER_EDIT").first()).toBeVisible();
  });

  test("E2E-03: Draft is hidden from students until published, then visible read-only", async ({
    browser,
    page,
  }) => {
    const studentCtx = await browser.newContext();
    const studentPage = await studentCtx.newPage();

    await studentPage.goto("/login");
    await studentPage.fill("#login-email", studentEmail);
    await studentPage.fill("#login-password", tempPassword);
    await studentPage.getByRole("button", { name: /^sign in$/i }).click();

    await expect(studentPage).toHaveURL(/\/change-password$/);
    await studentPage.fill("#force-current-password", tempPassword);
    await studentPage.fill("#force-new-password", studentPassword);
    await studentPage.fill("#force-confirm-password", studentPassword);
    await studentPage.getByRole("button", { name: "Update password" }).click();
    await expect(studentPage).toHaveURL(/\/dashboard$/);

    // Before publish: Student cannot list or directly fetch draft lecture
    await studentPage.getByRole("link", { name: "Lectures" }).click();
    await expect(studentPage.getByText(lectureTitle)).toHaveCount(0);
    const draftApiAttempt = await studentPage.request.get(`/api/v1/lectures/${uploadedLectureId}`);
    expect([403, 404]).toContain(draftApiAttempt.status());

    // Teacher explicitly publishes the lecture
    await signIn(page, teacherEmail, teacherPassword);
    await page.goto(`/lectures/${uploadedLectureId}`);

    await page
      .getByRole("button", { name: /publish/i })
      .first()
      .click();
    await expect(page.getByText("PUBLISHED").first()).toBeVisible();

    // Now Student refreshes Study Library -> sees published transcript & notes read-only
    await studentPage.reload();
    await expect(studentPage.getByText(lectureTitle)).toBeVisible();
    await studentPage.getByText(lectureTitle).click();
    await expect(studentPage.getByRole("button", { name: /publish/i })).toHaveCount(0);
    await expect(
      studentPage.getByText("Wait — ek student Q&A clarified harmonic resonance in detail."),
    ).toBeVisible();

    await studentPage.getByRole("tab", { name: "Structured Notes" }).click();
    await expect(studentPage.getByText(`${lectureTitle} — Reviewed Notes`)).toBeVisible();

    await studentCtx.close();
  });

  test("E2E-04: Teacher creates revocable public share link, incognito views, then revokes", async ({
    browser,
    page,
  }) => {
    await signIn(page, teacherEmail, teacherPassword);
    await page.goto(`/lectures/${uploadedLectureId}`);

    await page.getByRole("button", { name: "Manage Share Links" }).click();
    await page.getByPlaceholder(/guest syllabus handout/i).fill("Guest Handout E2E");
    await page.getByRole("button", { name: "Create Share Link" }).click();

    const codeLocator = page.locator("code", { hasText: /\/shared\// }).first();
    await expect(codeLocator).toBeVisible();
    shareUrl = (await codeLocator.textContent())?.trim() ?? "";
    expect(shareUrl).toContain("/shared/");

    // Unauthenticated incognito visitor can open shared lecture
    const anonCtx = await browser.newContext();
    const anonPage = await anonCtx.newPage();
    await anonPage.goto(shareUrl);
    await expect(anonPage.getByText(`${lectureTitle} — Reviewed Notes`)).toBeVisible();
    await anonPage.getByRole("tab", { name: "Transcript" }).click();
    await expect(
      anonPage.getByText("Wait — ek student Q&A clarified harmonic resonance in detail."),
    ).toBeVisible();

    // Teacher revokes share link -> anonymous page sees unavailable
    await page.getByRole("button", { name: "Revoke" }).first().click();
    await expect(page.getByText("Revoked")).toBeVisible();

    await anonPage.reload();
    await expect(anonPage.getByText("Shared Lecture Unavailable")).toBeVisible();
    await anonCtx.close();
  });

  test("E2E-05: Soft delete hides lecture from students until restored from Recycle Bin", async ({
    browser,
    page,
  }) => {
    await signIn(page, teacherEmail, teacherPassword);
    await page.goto(`/lectures/${uploadedLectureId}`);

    await page.getByRole("button", { name: /move to recycle bin/i }).click();
    await page.getByRole("button", { name: /confirm/i }).click();
    await expect(page).toHaveURL(/\/lectures$/);

    // Student confirms lecture is hidden from Study Library while trashed
    const studentCtx = await browser.newContext();
    const studentPage = await studentCtx.newPage();
    await signIn(studentPage, studentEmail, studentPassword);
    await studentPage.getByRole("link", { name: "Lectures" }).click();
    await expect(studentPage.getByText(lectureTitle)).toHaveCount(0);

    // Teacher restores lecture from Recycle Bin
    await page.getByRole("link", { name: "Recycle Bin" }).click();
    await expect(page.getByText(lectureTitle)).toBeVisible();
    await page.getByRole("button", { name: "Restore" }).first().click();
    await expect(
      page.getByText(
        new RegExp(`Restored "${lectureTitle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"`),
      ),
    ).toBeVisible();

    // Student refreshes Study Library -> lecture is restored & visible again
    await studentPage.reload();
    await expect(studentPage.getByText(lectureTitle)).toBeVisible();
    await studentCtx.close();
  });

  test("E2E-06: Admin monitors jobs and retries failed run safely without leaking secrets", async ({
    page,
  }) => {
    const failedRunId = await runDbHelper(["seed-failed-run", uploadedLectureId]);
    expect(failedRunId).toBeTruthy();

    await signIn(page, adminEmail, adminPassword);

    await page.getByRole("link", { name: "Processing Jobs" }).click();
    await expect(page).toHaveURL(/\/admin\/jobs$/);

    await page.selectOption("#job-status-filter", "FAILED");
    await expect(page.getByText(lectureTitle).first()).toBeVisible();
    await expect(page.getByText("Simulated upstream STT request timed out.")).toBeVisible();

    await page
      .getByRole("button", { name: /retry job/i })
      .first()
      .click();

    await page.selectOption("#job-status-filter", "ALL");
    await expect
      .poll(() => runDbHelper(["get-lecture-status", uploadedLectureId]), { timeout: 35_000 })
      .toBe("REVIEW_REQUIRED");
  });
});
