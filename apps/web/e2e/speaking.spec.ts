import { expect, test, type Page } from "@playwright/test";
import { fileURLToPath } from "node:url";

test("result reconnects after network failure and resumes polling after manual retry", async ({ page, request }) => {
  const templatesResponse = await request.get("/api/speaking/templates");
  const { items } = await templatesResponse.json() as { items: Array<Record<string, unknown>> };
  const activity = { ...items[0], nativeLanguage: "en" };
  const participantId = "result-recovery-regression";
  const baseResult = { activity, session: { id: "result-session", status: "ended" }, participant: { id: participantId, status: "error" }, turns: [{ id: "student-1", participantId, speaker: "student", text: "Hello.", createdAt: new Date().toISOString() }] };
  let attempts = 0;
  let retried = false;
  let ready = false;
  await page.addInitScript((id) => sessionStorage.setItem(`speaking-participant-token:${id}`, "test-token"), participantId);
  await page.route(`**/api/speaking/results/${participantId}`, async (route) => {
    attempts += 1;
    if (attempts === 1) { await route.abort("failed"); return; }
    const evaluation = ready ? {
      participantId, language: "en", assessmentStatus: "scored", scores: { communication: 3 }, evidence: { communication: "You greeted the partner." },
      strengths: ["You greeted your partner."], improvements: [], usefulEnglish: [], overallMessage: "You greeted your partner.", createdAt: new Date().toISOString()
    } : undefined;
    await route.fulfill({ json: { result: { ...baseResult, participant: { ...baseResult.participant, status: ready ? "completed" : retried ? "evaluating" : "error" }, evaluation }, evaluationStatus: ready ? "completed" : retried ? "retrying" : "failed", evaluationRetryable: !ready } });
  });
  await page.route("**/api/speaking/sessions/result-session/finish", async (route) => {
    retried = true;
    await route.fulfill({ status: 202, json: { result: { ...baseResult, participant: { ...baseResult.participant, status: "evaluating" } }, evaluationStatus: "retrying", evaluationRetryable: true } });
  });
  await page.goto(`/speak/result/${participantId}`);
  await expect(page.getByRole("heading", { name: "Feedback needs another try" })).toBeVisible();
  await expect(page.getByText(/You won[’']t need to speak again/)).toBeVisible();
  await expect(page.getByText(/saved turns will not be sent again/)).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Session not found" })).toHaveCount(0);
  await page.getByRole("button", { name: "Retry feedback", exact: true }).click();
  await expect(page.getByText("Feedback retrying", { exact: true })).toBeVisible();
  const attemptsAfterRetry = attempts;
  await expect.poll(() => attempts).toBeGreaterThan(attemptsAfterRetry);
  await page.reload();
  await expect(page.getByText("Feedback retrying", { exact: true })).toBeVisible();
  ready = true;
  await expect(page.locator(".speaking-result-hero h1")).toBeVisible({ timeout: 15_000 });
  await expect(page.locator(".speaking-result-panel")).toContainText("You greeted your partner.");
});

test("non-retryable terminal result stops polling and offers no retry", async ({ page, request }) => {
  const { items } = await (await request.get("/api/speaking/templates")).json();
  const participantId = "non-retryable-result";
  let polls = 0;
  await page.clock.install();
  await page.addInitScript((id) => sessionStorage.setItem(`speaking-participant-token:${id}`, "test-token"), participantId);
  await page.route(`**/api/speaking/results/${participantId}`, async (route) => {
    polls += 1;
    await route.fulfill({ json: {
      result: { activity: { ...items[0], nativeLanguage: "en" }, session: { id: "terminal-session", status: "ended" }, participant: { id: participantId, status: "error" }, turns: [] },
      evaluationStatus: "failed", evaluationRetryable: false, evaluationManualRetryable: false
    } });
  });
  await page.goto(`/speak/result/${participantId}`);
  await expect(page.locator(".speaking-result-hero")).toBeVisible();
  await expect(page.getByRole("button", { name: "Retry feedback", exact: true })).toHaveCount(0);
  const settledPolls = polls;
  await page.clock.fastForward(600_000);
  await expect(page.locator(".speaking-result-hero")).toBeVisible();
  expect(polls).toBe(settledPolls);
});

test("logged-out teacher returns to the Speaking builder after existing auth", async ({ browser, request }, testInfo) => {
  const suffix = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const email = `speaking-return-${suffix}@example.test`;
  const signup = await request.post("/api/auth/signup", {
    data: { name: "Speaking Return Teacher", email, password: "speaking-pass" }
  });
  expect(signup.status()).toBe(201);

  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    await page.goto("/speak/teacher/create");
    await expect(page.getByRole("heading", { name: "Sign in to GyakutenEigo" })).toBeVisible();
    await expect(page).toHaveURL(/\/quiz-strike\/teacher\/speaking\/create$/);
    await page.screenshot({ path: testInfo.outputPath("teacher-sign-in.png"), fullPage: true });
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password", { exact: true }).fill("speaking-pass");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(/\/quiz-strike\/teacher\/speaking\/create$/);
    await expect(page.getByRole("heading", { name: "Create a Speaking Task" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Speaking Tasks", exact: true })).toHaveClass(/active/);
    await page.getByRole("button", { name: "Speaking Tasks", exact: true }).click();
    await expect(page).toHaveURL(/\/quiz-strike\/teacher\/speaking$/);
    await expect(page.getByRole("heading", { name: "Speaking Tasks", exact: true })).toBeVisible();
    await expect(page.locator(".speaking-embedded-teacher .speaking-teacher-sidebar")).toBeHidden();
    await page.getByRole("button", { name: "Home", exact: true }).click();
    await expect(page).toHaveURL(/\/quiz-strike\/teacher\/home$/);
    await expect(page.getByRole("heading", { name: /Welcome back/ })).toBeVisible();
    await page.getByRole("button", { name: "Speaking Tasks", exact: true }).click();
    await page.getByRole("complementary", { name: "Teacher sections" }).getByRole("button", { name: "New task", exact: true }).click();
    await expect(page).toHaveURL(/\/quiz-strike\/teacher\/speaking\/create$/);
    await expect(page.getByRole("heading", { name: "Create a Speaking Task" })).toBeVisible();
  } finally {
    await context.close();
  }
});

test("teacher and student Speaking Practice screens use the connected mock API", async ({ browser, request }, testInfo) => {
  const suffix = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const signup = await request.post("/api/auth/signup", {
    data: { name: "Speaking E2E Teacher", email: `speaking-${suffix}@example.test`, password: "speaking-pass" }
  });
  expect(signup.status()).toBe(201);
  const { token: teacherToken } = await signup.json() as { token: string };
  const authorization = { Authorization: `Bearer ${teacherToken}` };

  const teacherContext = await browser.newContext();
  const teacherPage = await teacherContext.newPage();
  await teacherPage.addInitScript((token) => localStorage.setItem("quizstrike_token", token), teacherToken);
  await teacherPage.goto("/quiz-strike/teacher/speaking/create");
  await expect(teacherPage.getByRole("heading", { name: "Create a Speaking Task" })).toBeVisible();
  for (const [label, value] of Object.entries({
    "Task name": "Connected mock activity",
    "Speaking partner role": "Speaking partner",
    "Student role": "Student",
    "Speaking situation": "Talk with your partner about your day."
  })) {
    await teacherPage.getByRole("textbox", { name: label, exact: true }).fill(value);
  }
  await teacherPage.getByRole("textbox", { name: /^Student goal/ }).fill("Exchange information about your day and ask a follow-up question.");
  await teacherPage.locator("#speaking-settings > summary").click();
  await teacherPage.locator("#speaking-language > summary").click();
  await teacherPage.getByRole("combobox", { name: "Mode", exact: true }).selectOption("practice");
  await teacherPage.locator("#speaking-support > summary").click();
  for (const option of await teacherPage.getByRole("group", { name: "Student support", exact: true }).getByRole("checkbox").all()) await option.check();
  const expression = teacherPage.getByRole("textbox", { name: "New target expression", exact: true });
  await expression.fill("Hello");
  await expression.pressSequentially(" there.");
  await expect(expression).toHaveValue("Hello there.");
  await expect(expression).toBeFocused();
  await expression.press("Enter");
  await expect(teacherPage.getByRole("textbox", { name: "Target expression 1", exact: true })).toHaveValue("Hello there.");
  const contextEditor = teacherPage.getByRole("region", { name: "Context image", exact: true });
  await contextEditor.locator('input[type="file"]').setInputFiles(fileURLToPath(new URL("../public/assets/speaking/context-school-supplies.webp", import.meta.url)));
  await expect(contextEditor.locator(".speaking-context-editor-preview img")).toBeVisible();
  await contextEditor.getByRole("button", { name: "Remove image", exact: true }).click();
  await expect(contextEditor.getByRole("button", { name: "Add image", exact: true })).toBeVisible();
  await teacherPage.setViewportSize({ width: 1366, height: 768 });
  await teacherPage.evaluate(() => window.scrollTo(0, 0));
  await teacherPage.screenshot({ path: testInfo.outputPath("teacher-builder.png"), fullPage: true });
  await teacherPage.screenshot({ path: testInfo.outputPath("teacher-builder-viewport.png"), fullPage: false });
  for (const viewport of [{ width: 1024, height: 768 }, { width: 768, height: 1024 }, { width: 390, height: 844 }]) {
    await teacherPage.setViewportSize(viewport);
    expect(await teacherPage.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
    await teacherPage.screenshot({ path: testInfo.outputPath(`teacher-builder-${viewport.width}.png`), fullPage: true });
  }
  await teacherPage.setViewportSize({ width: 1366, height: 768 });
  await teacherPage.getByRole("button", { name: "Save only", exact: true }).last().click();
  await expect(teacherPage).toHaveURL(/\/speaking\/activity\/[^/]+$/);
  const activityId = new URL(teacherPage.url()).pathname.split("/").pop()!;
  const savedActivity = await request.get(`/api/speaking/activities/${activityId}`, { headers: authorization });
  expect(savedActivity.status()).toBe(200);
  const { activity: savedActivityRecord } = await savedActivity.json() as { activity: { context?: unknown; scenarioResources?: { context?: unknown } } };
  expect(savedActivityRecord.context).toBeUndefined();
  expect(savedActivityRecord.scenarioResources?.context).toBeUndefined();
  await teacherPage.goto(`/quiz-strike/teacher/speaking/activity/${activityId}/results`);
  await expect(teacherPage.getByRole("heading", { name: "No classroom sessions yet" })).toBeVisible();
  await teacherPage.getByRole("button", { name: "Open activity", exact: true }).click();
  await expect(teacherPage.getByRole("button", { name: "Launch session", exact: true })).toBeVisible();
  await teacherPage.getByRole("button", { name: "Launch session", exact: true }).click();
  await expect(teacherPage.locator(".speaking-join-code-block strong")).toBeVisible();
  const joinCode = await teacherPage.locator(".speaking-join-code-block strong").innerText();
  const startBounds = await teacherPage.getByRole("button", { name: "Start session", exact: true }).boundingBox();
  expect(startBounds!.y + startBounds!.height).toBeLessThanOrEqual(768);
  await teacherPage.screenshot({ path: testInfo.outputPath("teacher-classroom.png"), fullPage: true });
  await teacherPage.setViewportSize({ width: 1280, height: 640 });
  const compactStart = await teacherPage.getByRole("button", { name: "Start session", exact: true }).boundingBox();
  expect(compactStart!.y + compactStart!.height).toBeLessThanOrEqual(640);
  await teacherPage.screenshot({ path: testInfo.outputPath("teacher-classroom-1280.png"), fullPage: false });
  await teacherPage.setViewportSize({ width: 1366, height: 768 });
  await teacherPage.getByRole("button", { name: "Start session", exact: true }).click();
  await expect(teacherPage.getByRole("button", { name: "Pause session", exact: true })).toBeVisible();

  const sessions = await request.get(`/api/speaking/activities/${activityId}/sessions`, { headers: authorization });
  expect(sessions.status()).toBe(200);
  const { sessions: launchedSessions } = await sessions.json() as { sessions: Array<{ id: string; joinCode: string }> };
  const session = launchedSessions.find((candidate) => candidate.joinCode === joinCode);
  expect(session).toBeTruthy();

  const studentContext = await browser.newContext();
  await studentContext.grantPermissions(["microphone"], { origin: "http://127.0.0.1:4173" });
  const studentPage = await studentContext.newPage();
  await studentPage.addInitScript(() => {
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: async () => {
      const context = new AudioContext();
      const destination = context.createMediaStreamDestination();
      const oscillator = context.createOscillator();
      oscillator.connect(destination); oscillator.start(); await context.resume();
      return destination.stream;
    } } });
    class FakeMediaRecorder {
      static isTypeSupported = () => true;
      state = "inactive";
      mimeType = "audio/webm";
      ondataavailable?: (event: { data: Blob }) => void;
      onstop?: () => void;
      constructor(readonly stream: unknown, readonly options?: { mimeType?: string }) {}
      start() { this.state = "recording"; }
      stop() {
        if (this.state !== "recording") return;
        this.state = "inactive";
        this.ondataavailable?.({ data: new Blob(["mock browser audio"], { type: this.mimeType }) });
        this.onstop?.();
      }
    }
    Object.defineProperty(window, "MediaRecorder", { configurable: true, value: FakeMediaRecorder });
    class FakeSpeechSynthesisUtterance {
      lang = "";
      onend?: () => void;
      onerror?: () => void;
      rate = 1;
      voice?: { voiceURI?: string };
      constructor(readonly text: string) {}
    }
    Object.defineProperty(window, "SpeechSynthesisUtterance", { configurable: true, value: FakeSpeechSynthesisUtterance });
    const speakingVoices = [
      { default: true, lang: "en-US", localService: true, name: "Microsoft Jenny Online (Natural) - English (United States)", voiceURI: "fake-mika" },
      { default: false, lang: "en-US", localService: true, name: "Microsoft Guy Online (Natural) - English (United States)", voiceURI: "fake-ken" },
      { default: false, lang: "en-GB", localService: true, name: "Microsoft Sonia Online (Natural) - English (United Kingdom)", voiceURI: "fake-alex" }
    ];
    const speakingSpeechLog: Array<{ text: string; voiceId: string }> = [];
    let speakingSpeechCancelCount = 0;
    Object.defineProperty(window, "__speakingSpeechLog", { configurable: true, value: speakingSpeechLog });
    Object.defineProperty(window, "__speakingSpeechCancelCount", { configurable: true, get: () => speakingSpeechCancelCount });
    Object.defineProperty(window, "speechSynthesis", { configurable: true, value: {
      addEventListener: () => undefined,
      cancel: () => { speakingSpeechCancelCount += 1; },
      getVoices: () => speakingVoices,
      removeEventListener: () => undefined,
      speak: (utterance: { onend?: () => void; text?: string; voice?: { voiceURI?: string } }) => {
        speakingSpeechLog.push({ text: utterance.text ?? "", voiceId: utterance.voice?.voiceURI ?? "" });
        setTimeout(() => utterance.onend?.(), 0);
      }
    } });
  });
  await studentPage.route("**/api/speaking/join", async (route) => {
    const response = await route.fetch();
    const payload = await response.json() as { activity: Record<string, unknown> } & Record<string, unknown>;
    await route.fulfill({
      status: response.status(),
      contentType: "application/json",
      body: JSON.stringify({
        ...payload,
        activity: {
          ...payload.activity,
          title: "Giving Train Directions",
          scenario: "A visitor asks you how to reach a popular place by train from the station information desk.",
          aiRole: "Visitor",
          studentRole: "Station helper",
          durationSeconds: 240,
          targetExpressions: ["Take the… line.", "Change at…", "Get off at…", "Let me check that for you."],
          scenarioResources: {
            ...(payload.activity as { scenarioResources?: Record<string, unknown> }).scenarioResources,
            studentGoal: "Explain the line, platform, transfer, and arrival stop in a way the visitor can repeat.",
            imageSrc: "/assets/speaking/scenario-train-directions.webp",
            imageAlt: "A station helper giving train directions"
          },
          context: {
            title: "Train information",
            description: "Use this route map to explain the line, platform, transfer, and arrival stop.",
            imageUrl: "/assets/speaking/context-transit-map.webp",
            alt: "Illustrated transit map with train lines and station labels",
            type: "subway"
          }
        }
      })
    });
  });
  await studentPage.route("**/api/speaking/sessions/*", async (route) => {
    const requestUrl = new URL(route.request().url());
    if (route.request().method() !== "GET" || !/\/api\/speaking\/sessions\/[^/]+$/u.test(requestUrl.pathname)) {
      await route.continue();
      return;
    }
    const response = await route.fetch();
    const payload = await response.json() as { activity: Record<string, unknown> } & Record<string, unknown>;
    await route.fulfill({
      status: response.status(),
      contentType: "application/json",
      body: JSON.stringify({
        ...payload,
        activity: {
          ...payload.activity,
          context: {
            title: "Train information",
            description: "Use this route map to explain the line, platform, transfer, and arrival stop.",
            imageUrl: "/assets/speaking/context-transit-map.webp",
            alt: "Illustrated transit map with train lines and station labels",
            type: "subway"
          }
        }
      })
    });
  });
  await studentPage.goto(`/speak/join/${joinCode}`);
  await studentPage.getByLabel("Nickname or student number").fill("Aki");
  await studentPage.getByRole("button", { name: "Join speaking task", exact: true }).click();
  await studentPage.setViewportSize({ width: 1680, height: 942 });
  await studentPage.screenshot({ path: testInfo.outputPath("student-microphone.png"), fullPage: true });
  await expect(studentPage.getByRole("heading", { name: "Your task", exact: true })).toBeVisible();
  await expect(studentPage.getByRole("heading", { name: "Choose a speaking partner voice", exact: true })).toBeVisible();
  await expect(studentPage.locator("[data-testid^='speaking-voice-card-']")).toHaveCount(3);
  await studentPage.getByRole("button", { name: "Choose Ken voice", exact: true }).click();
  await expect(studentPage.locator("[data-testid='speaking-voice-card-ken']").getByRole("button", { name: "Choose Ken voice", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => studentPage.evaluate((id) => sessionStorage.getItem(`speaking-voice:${id}`), session!.id)).toContain("fake-ken");
  const cancelCountBeforePreview = await studentPage.evaluate(() => (window as Window & { __speakingSpeechCancelCount?: number }).__speakingSpeechCancelCount ?? 0);
  await studentPage.getByRole("button", { name: "Preview Ken voice", exact: true }).click();
  await expect.poll(() => studentPage.evaluate(() => (window as Window & { __speakingSpeechLog?: Array<{ voiceId: string }> }).__speakingSpeechLog?.length ?? 0)).toBeGreaterThan(0);
  expect(await studentPage.evaluate(() => (window as Window & { __speakingSpeechLog?: Array<{ voiceId: string }> }).__speakingSpeechLog?.at(-1)?.voiceId)).toBe("fake-ken");
  await studentPage.getByRole("button", { name: "Preview Alex voice", exact: true }).click();
  await expect.poll(() => studentPage.evaluate(() => (window as Window & { __speakingSpeechLog?: Array<{ voiceId: string }> }).__speakingSpeechLog?.at(-1)?.voiceId)).toBe("fake-alex");
  expect(await studentPage.evaluate(() => (window as Window & { __speakingSpeechCancelCount?: number }).__speakingSpeechCancelCount ?? 0)).toBeGreaterThan(cancelCountBeforePreview);
  await studentPage.screenshot({ path: testInfo.outputPath("student-briefing.png"), fullPage: true });
  for (const viewport of [{ width: 768, height: 1024 }, { width: 390, height: 844 }]) {
    await studentPage.setViewportSize(viewport);
    expect(await studentPage.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
    await studentPage.screenshot({ path: testInfo.outputPath(`student-briefing-${viewport.width}.png`), fullPage: true });
  }
  const cancelCountBeforeStart = await studentPage.evaluate(() => (window as Window & { __speakingSpeechCancelCount?: number }).__speakingSpeechCancelCount ?? 0);
  await studentPage.evaluate(() => { (window as Window & { __speakingSpeechLog?: unknown[] }).__speakingSpeechLog?.splice(0); });
  await studentPage.getByRole("button", { name: "Start practice", exact: true }).click();
  await expect(studentPage.getByRole("button", { name: "Tap to speak", exact: true })).toBeEnabled();
  expect(await studentPage.evaluate(() => (window as Window & { __speakingSpeechCancelCount?: number }).__speakingSpeechCancelCount ?? 0)).toBeGreaterThan(cancelCountBeforeStart);
  await expect.poll(() => studentPage.evaluate(() => (window as Window & { __speakingSpeechLog?: Array<{ voiceId: string }> }).__speakingSpeechLog?.some((entry) => entry.voiceId === "fake-ken") ?? false)).toBe(true);
  await expect(studentPage.locator(".speaking-flow-panel")).toHaveCount(0);
  await studentPage.getByRole("button", { name: "Conversation Your conversation so far", exact: true }).click();
  await expect(studentPage.getByRole("heading", { name: "Conversation", exact: true })).toBeVisible();
  await expect(studentPage.getByRole("list", { name: "Conversation turns", exact: true })).toBeVisible();
  await studentPage.getByRole("button", { name: "Useful English", exact: true }).click();
  await expect(studentPage.getByRole("tab", { name: "Useful English", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(studentPage.getByText("Notes", { exact: true })).toHaveCount(0);
  await expect(studentPage.getByLabel("Notes", { exact: true })).toHaveCount(0);
  await expect(studentPage.getByText("Use these examples or your own words.", { exact: true })).toBeVisible();
  await expect(studentPage.locator(".speaking-student-expression-list button")).toHaveCount(0);
  await closeStudentSupport(studentPage);
  const responsiveViewports = [
    { width: 360, height: 800 },
    { width: 1366, height: 768 },
    { width: 1280, height: 800 },
    { width: 1280, height: 640 },
    { width: 1180, height: 820 },
    { width: 1440, height: 900 },
    { width: 1920, height: 1080 },
    { width: 820, height: 1180 },
    { width: 1024, height: 768 },
    { width: 768, height: 1024 },
    { width: 390, height: 844 }
  ];
  for (const viewport of responsiveViewports) {
    await studentPage.setViewportSize(viewport);
    await openStudentContext(studentPage);
    await expect(studentPage.locator(".speaking-context-image-scroll > img")).toBeVisible();
    await expect(studentPage.locator(".speaking-context-image-scroll > img")).toHaveAttribute("src", "/assets/speaking/context-transit-map.webp");
    const contextPanel = studentPage.getByRole("tabpanel", { name: "Context", exact: true });
    await expect(contextPanel.locator("h2, p")).toHaveCount(0);
    await expect(contextPanel.locator(".speaking-context-image-scroll > img")).toHaveAttribute("alt", "Illustrated transit map with train lines and station labels");
    await expect(contextPanel).toHaveClass(/speaking-support-tabpanel-context/u);
    const contextLayout = await contextPanel.evaluate((panel) => {
      const visual = panel.querySelector<HTMLElement>(".speaking-context-image-scroll");
      const image = panel.querySelector<HTMLImageElement>(".speaking-context-image-scroll > img");
      if (!visual || !image) return undefined;
      const visualStyle = getComputedStyle(visual);
      const imageStyle = getComputedStyle(image);
      return {
        panelPadding: getComputedStyle(panel).padding,
        visualWidth: visual.getBoundingClientRect().width,
        visualHeight: visual.getBoundingClientRect().height,
        visualContentWidth: visual.clientWidth,
        visualContentHeight: visual.clientHeight,
        imageWidth: image.getBoundingClientRect().width,
        imageHeight: image.getBoundingClientRect().height,
        imageFit: imageStyle.objectFit,
        visualPadding: visualStyle.padding
      };
    });
    expect(contextLayout).toBeTruthy();
    expect(contextLayout!.panelPadding).toBe("0px");
    expect(contextLayout!.visualPadding).toBe("0px");
    expect(contextLayout!.imageFit).toBe("contain");
    expect(contextLayout!.imageWidth).toBeCloseTo(contextLayout!.visualContentWidth, 0);
    expect(contextLayout!.imageHeight).toBeCloseTo(contextLayout!.visualContentHeight, 0);
    await studentPage.screenshot({ path: testInfo.outputPath(`speaking-context-${viewport.width}x${viewport.height}.png`), fullPage: false });
    await closeStudentSupport(studentPage);
    await expect(studentPage.locator(".speaking-student-sidebar")).toHaveClass(/is-collapsed/u);
    if (await studentPage.locator(".speaking-scene-conversation-toggle").getAttribute("aria-expanded") === "false") {
      await studentPage.getByRole("button", { name: "Conversation Your conversation so far", exact: true }).click();
    }
    const bounds = await studentPage.evaluate(() => {
      const read = (selector: string) => {
        const element = document.querySelector<HTMLElement>(selector);
        if (!element) return undefined;
        const rect = element.getBoundingClientRect();
        return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width, height: rect.height };
      };
      return {
        viewport: { width: window.innerWidth, height: window.innerHeight },
        mic: read(".speaking-student-mic"),
        finish: read(".speaking-student-timer button"),
        context: read(".speaking-student-context-button"),
        transcript: read(".speaking-transcript-card")
      };
    });
    expect(bounds.mic).toBeTruthy();
    expect(bounds.finish).toBeTruthy();
    expect(bounds.context).toBeTruthy();
    expect(bounds.transcript).toBeTruthy();
    for (const control of [bounds.mic, bounds.finish, bounds.context]) {
      expect(control!.left).toBeGreaterThanOrEqual(0);
      expect(control!.right).toBeLessThanOrEqual(viewport.width + 1);
      expect(control!.bottom).toBeLessThanOrEqual(viewport.height + 1);
    }
    expect(bounds.transcript!.height).toBeGreaterThan(100);
    await studentPage.getByRole("button", { name: "Tap to speak", exact: true }).click();
    const stopSpeakingAtViewport = studentPage.getByRole("button", { name: "Stop speaking", exact: true });
    await expect(stopSpeakingAtViewport).toBeVisible();
    const stopBoundsAtViewport = await stopSpeakingAtViewport.boundingBox();
    expect(stopBoundsAtViewport).toBeTruthy();
    expect(stopBoundsAtViewport!.x).toBeGreaterThanOrEqual(0);
    expect(stopBoundsAtViewport!.x + stopBoundsAtViewport!.width).toBeLessThanOrEqual(viewport.width + 1);
    expect(stopBoundsAtViewport!.y).toBeGreaterThanOrEqual(0);
    expect(stopBoundsAtViewport!.y + stopBoundsAtViewport!.height).toBeLessThanOrEqual(viewport.height + 1);
    // Give the synthetic tone time to reach the real audio activity monitor.
    await studentPage.waitForTimeout(300);
    await stopSpeakingAtViewport.click();
    await expect(studentPage.getByRole("button", { name: "Tap to speak", exact: true })).toBeEnabled({ timeout: 15_000 });
    await studentPage.screenshot({ path: testInfo.outputPath(`speaking-${viewport.width}x${viewport.height}.png`), fullPage: false });
  }
  await studentPage.setViewportSize({ width: 1366, height: 768 });
  const conversationButton = studentPage.getByRole("button", { name: "Conversation Your conversation so far", exact: true });
  if (await conversationButton.getAttribute("aria-expanded") !== "true") await conversationButton.click();
  const transcriptList = studentPage.locator(".speaking-transcript-list");
  const transcriptMetrics = await transcriptList.evaluate((element) => ({ scrollHeight: element.scrollHeight, clientHeight: element.clientHeight }));
  expect(transcriptMetrics.scrollHeight).toBeGreaterThan(transcriptMetrics.clientHeight);
  await transcriptList.dispatchEvent("wheel", { deltaY: -1000 });
  await transcriptList.evaluate((element) => {
    element.scrollTop = 0;
    element.dispatchEvent(new Event("scroll", { bubbles: true }));
  });
  await expect(studentPage.getByRole("button", { name: "Jump to latest", exact: true })).toBeVisible();
  await studentPage.getByRole("button", { name: "Jump to latest", exact: true }).click();
  await expect(studentPage.getByRole("button", { name: "Jump to latest", exact: true })).toBeHidden();
  await studentPage.setViewportSize({ width: 390, height: 844 });
  await studentPage.evaluate(() => {
    document.documentElement.style.zoom = "1.25";
  });
  const zoomedMic = await studentPage.locator(".speaking-student-mic").boundingBox();
  const zoomViewport = await studentPage.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }));
  expect(zoomedMic).toBeTruthy();
  expect(zoomedMic!.x).toBeGreaterThanOrEqual(0);
  expect(zoomedMic!.x + zoomedMic!.width).toBeLessThanOrEqual(zoomViewport.width + 1);
  expect(zoomedMic!.y).toBeGreaterThanOrEqual(0);
  expect(zoomedMic!.y + zoomedMic!.height).toBeLessThanOrEqual(zoomViewport.height + 1);
  await studentPage.screenshot({ path: testInfo.outputPath("speaking-zoom-125.png"), fullPage: false });
  await studentPage.evaluate(() => { document.documentElement.style.zoom = ""; });
  // Exercise the global shortcut with focus outside inputs and buttons.
  await studentPage.locator("#main-content").focus();
  await studentPage.keyboard.press("Space");
  await expect(studentPage.getByRole("button", { name: "Stop speaking", exact: true })).toBeVisible();
  await studentPage.waitForTimeout(300);
  await studentPage.keyboard.press("Space");
  await expect(studentPage.getByRole("button", { name: "Tap to speak", exact: true })).toBeEnabled({ timeout: 15_000 });
  const tapToSpeak = studentPage.getByRole("button", { name: "Tap to speak", exact: true });
  await tapToSpeak.focus();
  await expect(tapToSpeak).toBeFocused();
  await studentPage.keyboard.press("Enter");
  const stopSpeaking = studentPage.getByRole("button", { name: "Stop speaking", exact: true });
  await expect(stopSpeaking).toBeVisible();
  const stopBounds = await stopSpeaking.boundingBox();
  expect(stopBounds).toBeTruthy();
  expect(stopBounds!.x).toBeGreaterThanOrEqual(0);
  expect(stopBounds!.x + stopBounds!.width).toBeLessThanOrEqual(390 + 1);
  expect(stopBounds!.y).toBeGreaterThanOrEqual(0);
  expect(stopBounds!.y + stopBounds!.height).toBeLessThanOrEqual(844 + 1);
  await stopSpeaking.focus();
  await studentPage.waitForTimeout(300);
  await studentPage.keyboard.press("Enter");
  await expect(studentPage.locator(".speaking-transcript-card")).toContainText("practice this conversation", { timeout: 15_000 });
  await studentPage.getByRole("button", { name: "Finish practice", exact: true }).click();
  await expect(studentPage.getByRole("heading", { name: "Practice complete", exact: true })).toBeVisible({ timeout: 15_000 });

  await teacherPage.goto(`/quiz-strike/teacher/speaking/activity/${activityId}/results?sessionId=${encodeURIComponent(session!.id)}`);
  await expect(teacherPage.locator(".speaking-results-table-row").filter({ hasText: "Aki" })).toContainText("Completed");
  await expect(teacherPage.locator(".speaking-table-score")).not.toHaveText("—");
  await teacherPage.screenshot({ path: testInfo.outputPath("teacher-results.png"), fullPage: true });
  await studentPage.setViewportSize({ width: 1366, height: 768 });
  await studentPage.screenshot({ path: testInfo.outputPath("student-result.png"), fullPage: true });
  for (const viewport of [{ width: 768, height: 1024 }, { width: 390, height: 844 }]) {
    await studentPage.setViewportSize(viewport);
    expect(await studentPage.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
    await studentPage.screenshot({ path: testInfo.outputPath(`student-result-${viewport.width}.png`), fullPage: true });
  }
  let teacherResultReads = 0;
  await teacherPage.route("**/api/speaking/results/*", async (route) => {
    teacherResultReads += 1;
    if (teacherResultReads > 2) { await route.continue(); return; }
    const response = await route.fetch();
    const payload = await response.json() as { result: { participant: Record<string, unknown> } };
    await route.fulfill({ json: { ...payload, evaluationStatus: "retrying", evaluationRetryable: true, result: { ...payload.result, participant: { ...payload.result.participant, status: "evaluating" }, evaluation: undefined } } });
  });
  await teacherPage.getByRole("button", { name: "Aki", exact: true }).click();
  await expect(teacherPage.getByRole("heading", { name: "Evaluation in progress" })).toBeVisible();
  await expect(teacherPage.locator(".speaking-empty-card")).toBeVisible();
  await expect.poll(() => teacherResultReads, { timeout: 15_000 }).toBeGreaterThan(2);
  await expect(teacherPage.locator(".speaking-result-panel")).toBeVisible({ timeout: 15_000 });
  await expect(teacherPage.getByRole("meter")).toHaveCount(4);
  await teacherPage.screenshot({ path: testInfo.outputPath("teacher-student-result.png"), fullPage: true });

  await studentContext.close();
  await teacherContext.close();
});

test("Speaking Practice recovers each failed operation without cross-retrying", async ({ browser, request }, testInfo) => {
  const suffix = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const signup = await request.post("/api/auth/signup", {
    data: { name: "Speaking Recovery Teacher", email: `speaking-recovery-${suffix}@example.test`, password: "speaking-pass" }
  });
  expect(signup.status()).toBe(201);
  const { token: teacherToken } = await signup.json() as { token: string };
  const authorization = { Authorization: `Bearer ${teacherToken}` };
  const activityResponse = await request.post("/api/speaking/activities", {
    headers: authorization,
    data: {
      title: "Recovery conversation",
      mode: "practice",
      scenario: "The student practices asking a classmate for help.",
      aiRole: "Classmate",
      studentRole: "Student",
      level: "beginner",
      difficulty: "easy",
      nativeLanguage: "ja",
      durationSeconds: 120,
      identifierMode: "nickname",
      targetExpressions: ["Could you help me?", "I would like to practice.", "Thank you.", "See you.", "Could you repeat that?", "One more question."],
      rubric: [{ id: "communication", name: "Communication", description: "Communicates a clear idea.", enabled: true }]
    }
  });
  expect(activityResponse.status()).toBe(201);
  const { activity } = await activityResponse.json() as { activity: { id: string } };
  const sessionResponse = await request.post(`/api/speaking/activities/${activity.id}/sessions`, { headers: authorization, data: {} });
  expect(sessionResponse.status()).toBe(201);
  const { session } = await sessionResponse.json() as { session: { id: string; joinCode: string } };
  const started = await request.post(`/api/speaking/sessions/${session.id}/start-session`, { headers: authorization, data: {} });
  expect(started.status()).toBe(200);

  const deniedContext = await browser.newContext();
  const deniedPage = await deniedContext.newPage();
  await deniedPage.addInitScript(() => {
    let microphoneAllowed = false;
    const fakeStream = { getTracks: () => [{ stop: () => undefined }] };
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia: async () => {
          if (!microphoneAllowed) throw new DOMException("Permission denied", "NotAllowedError");
          return fakeStream;
        }
      }
    });
    (window as typeof window & { __allowSpeakingMicrophone?: () => void }).__allowSpeakingMicrophone = () => { microphoneAllowed = true; };
  });
  await deniedPage.goto(`/speak/join/${session.joinCode}`);
  await deniedPage.getByLabel("Nickname or student number").fill("Denied then recovered");
  await deniedPage.getByRole("button", { name: "Join speaking task", exact: true }).click();
  await deniedPage.getByRole("button", { name: "Start practice", exact: true }).click();
  await expect(deniedPage.getByRole("button", { name: "Retry microphone", exact: true })).toBeVisible();
  await expect(deniedPage.getByRole("alert")).toContainText("Microphone permission was denied");
  await deniedPage.screenshot({ path: testInfo.outputPath("microphone-denied.png"), fullPage: true });
  await deniedPage.evaluate(() => (window as typeof window & { __allowSpeakingMicrophone?: () => void }).__allowSpeakingMicrophone?.());
  await deniedPage.getByRole("button", { name: "Retry microphone", exact: true }).click();
  await expect(deniedPage.getByRole("alert")).toContainText("could not measure input");
  await expect(deniedPage.getByLabel("Microphone input detected", { exact: true })).toHaveCount(0);
  await deniedPage.getByRole("button", { name: "Continue without input test", exact: true }).click();
  await expect(deniedPage).toHaveURL(new RegExp(`/speak/session/${session.id}$`));
  await deniedContext.close();

  const context = await browser.newContext();
  await context.grantPermissions(["microphone"], { origin: "http://127.0.0.1:4173" });
  const page = await context.newPage();
  await page.addInitScript(() => {
    const fakeStream = { getTracks: () => [{ stop: () => undefined }] };
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: async () => fakeStream } });
    class FakeMediaRecorder {
      static isTypeSupported = () => true;
      state = "inactive";
      mimeType = "audio/webm";
      ondataavailable?: (event: { data: Blob }) => void;
      onstop?: () => void;
      constructor(readonly stream: unknown, readonly options?: { mimeType?: string }) {}
      start() { this.state = "recording"; }
      stop() {
        if (this.state !== "recording") return;
        this.state = "inactive";
        this.ondataavailable?.({ data: new Blob(["mock browser audio"], { type: this.mimeType }) });
        this.onstop?.();
      }
    }
    Object.defineProperty(window, "MediaRecorder", { configurable: true, value: FakeMediaRecorder });
    Object.defineProperty(window, "speechSynthesis", { configurable: true, value: { cancel: () => undefined, speak: (utterance: { onend?: () => void }) => setTimeout(() => utterance.onend?.(), 0) } });
  });
  try {
    await page.clock.install();
    await page.goto(`/speak/join/${session.joinCode}`);
    await page.getByLabel("Nickname or student number").fill("Recovery student");
    await page.getByRole("button", { name: "Join speaking task", exact: true }).click();
    await page.getByRole("button", { name: "Start practice", exact: true }).click();
    await page.getByRole("button", { name: "Continue without input test", exact: true }).click();
    await expect(page.getByRole("button", { name: "Tap to speak", exact: true })).toBeEnabled();
    await expect(page.getByText("One more question.", { exact: true })).toBeVisible();

    await expect(page.getByRole("button", { name: "Open Context support", exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Tap to speak", exact: true })).toBeEnabled();
    await page.getByRole("button", { name: "Useful English", exact: true }).click();
    await expect(page.getByRole("tab", { name: "Useful English", exact: true })).toHaveAttribute("aria-selected", "true");
    await page.screenshot({ path: testInfo.outputPath("student-context-empty.png"), fullPage: true });
    await closeStudentSupport(page);
    await expect(page.getByRole("button", { name: "Close support panel", exact: true })).toBeHidden();
    await page.getByRole("button", { name: "Useful English", exact: true }).click();

    const turnAttempts: Array<{ requestId?: string; recording: string | null }> = [];
    await page.route(`**/api/speaking/sessions/${session.id}/turn`, async (route) => {
      const request = route.request();
      turnAttempts.push({ requestId: request.headers()["x-speaking-turn-id"], recording: request.postData() });
      if (turnAttempts.length === 1) {
        await route.fulfill({ status: 429, json: { code: "SPEAKING_UPLOAD_BUSY", retryAfterSeconds: 1, error: "Upload busy." } });
        return;
      }
      if (turnAttempts.length === 2) {
        await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "Turn service temporarily unavailable." }) });
        return;
      }
      if (turnAttempts.length === 3) {
        await route.fulfill({ status: 429, json: { code: "SPEAKING_TRANSCRIPTION_BUSY", retryAfterSeconds: 10, error: "Turn service is busy." } });
        return;
      }
      await route.continue();
    });
    await page.getByRole("button", { name: "Tap to speak", exact: true }).click();
    await page.getByRole("button", { name: "Stop speaking", exact: true }).click();
    const retryTurn = page.getByRole("button", { name: "Retry this turn", exact: true });
    await retryTurn.click();
    await expect(page.getByText(/Your recording is kept in this tab\. Try again after/)).toBeVisible();
    await expect(retryTurn).toBeDisabled();
    await page.clock.fastForward(12_000);
    await expect(retryTurn).toBeEnabled();
    expect(turnAttempts).toHaveLength(3);
    await retryTurn.click();
    await expect(page.locator(".speaking-transcript-card")).toContainText("practice this conversation", { timeout: 15_000 });
    expect(turnAttempts).toHaveLength(4);
    expect(turnAttempts[0]?.requestId).toBeTruthy();
    expect(turnAttempts[0]?.recording).toBe("mock browser audio");
    expect(turnAttempts.slice(1)).toEqual([turnAttempts[0], turnAttempts[0], turnAttempts[0]]);

    let finishAttempts = 0;
    // The server accepts the first finish even though its response is lost.
    // Hold status polling so automatic recovery cannot beat the manual retry under test.
    let releaseStatus!: () => void;
    const manualRetry = new Promise<void>((resolve) => { releaseStatus = resolve; });
    await page.route(`**/api/speaking/sessions/${session.id}/status`, async (route) => {
      await manualRetry;
      await route.continue();
    });
    let pendingResultShown = false;
    await page.route(`**/api/speaking/sessions/${session.id}/finish`, async (route) => {
      finishAttempts += 1;
      if (finishAttempts === 2) releaseStatus();
      if (finishAttempts === 1) {
        const response = await route.fetch();
        await response.body();
        await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "Evaluation service temporarily unavailable." }) });
        return;
      }
      await route.continue();
    });
    await page.route(`**/api/speaking/results/*`, async (route) => {
      if (pendingResultShown) {
        await route.continue();
        return;
      }
      pendingResultShown = true;
      const response = await route.fetch();
      const payload = await response.json() as { result: Record<string, unknown>; evaluationStatus?: string };
      const result = payload.result as { participant: Record<string, unknown> };
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ...payload, evaluationStatus: "running", result: { ...result, participant: { ...result.participant, status: "evaluating" }, evaluation: undefined } })
      });
    });
    await page.getByRole("button", { name: "Finish practice", exact: true }).click();
    await expect(page.getByRole("button", { name: "Check evaluation", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Check evaluation", exact: true }).click();
    expect(turnAttempts).toHaveLength(4);
    await expect(page.locator(".speaking-result-hero h1")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole("heading", { name: "Practice complete", exact: true })).toBeVisible({ timeout: 15_000 });
    expect(finishAttempts).toBe(2);
    expect(pendingResultShown).toBe(true);
    await page.reload();
    await expect(page.getByRole("heading", { name: "Practice complete", exact: true })).toBeVisible({ timeout: 15_000 });
  } finally {
    await context.close();
  }
});


test("the product hub routes visitors to both classroom products", async ({ page }, testInfo) => {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  page.on("console", (message) => { if (message.type() === "error") consoleErrors.push(message.text()); });
  page.on("pageerror", (error) => pageErrors.push(error.message));

  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Small steps. Confident English.", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "SpeakCheck", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "QuizStrike", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Open SpeakCheck", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Open QuizStrike", exact: true })).toBeVisible();
  expect(await page.locator("img").evaluateAll((images) => images.every((image) => {
    const element = image as HTMLImageElement;
    return element.complete && element.naturalWidth > 0;
  }))).toBeTruthy();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1280);

  await page.setViewportSize({ width: 1672, height: 941 });
  await page.goto("/");
  const quizArtwork = page.locator(".product-hub-quiz-art-frame img");
  await expect(quizArtwork).toHaveJSProperty("naturalWidth", 1448);
  await quizArtwork.evaluate(async (image) => { await (image as HTMLImageElement).decode(); });
  await page.evaluate(async () => { await document.fonts.ready; });
  await page.waitForTimeout(1000);
  for (const name of ["Open SpeakCheck", "Open QuizStrike"]) {
    const bounds = await page.getByRole("link", { name, exact: true }).boundingBox();
    expect(bounds).toBeTruthy();
    expect(bounds!.height).toBeGreaterThanOrEqual(44);
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(1672);
  }
  await page.screenshot({ path: testInfo.outputPath("product-hub-1672.png"), fullPage: false });

  await page.setViewportSize({ width: 1891, height: 900 });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Small steps. Confident English.", exact: true })).toBeVisible();
  const wideHub = await page.evaluate(() => {
    const header = document.querySelector(".product-hub-topbar")?.getBoundingClientRect();
    const shell = document.querySelector(".product-hub-shell")?.getBoundingClientRect();
    const brandMark = document.querySelector(".product-hub-topbar .gyakuteneigo-brand")?.getBoundingClientRect();
    return { headerHeight: header?.height ?? 0, shellLeft: shell?.left ?? 0, shellWidth: shell?.width ?? 0, brandMarkWidth: brandMark?.width ?? 0 };
  });
  expect(wideHub.headerHeight).toBeGreaterThanOrEqual(72);
  expect(wideHub.shellLeft).toBeGreaterThanOrEqual(24);
  expect(wideHub.shellWidth).toBeLessThanOrEqual(1200);
  expect(wideHub.shellWidth).toBeGreaterThanOrEqual(1100);
  expect(wideHub.brandMarkWidth).toBeGreaterThanOrEqual(150);
  await expect(page.locator(".product-hub-quiz-art-frame img")).toHaveJSProperty("naturalWidth", 1448);
  await page.screenshot({ path: testInfo.outputPath("product-hub-1891.png"), fullPage: false });

  await page.getByRole("link", { name: "Open SpeakCheck", exact: true }).click();
  await expect(page).toHaveURL(/\/speak\/$/);
  await expect(page.getByRole("heading", { name: "Use the English you’ve learned.", exact: true })).toBeVisible();

  await page.goto("/");
  await page.getByRole("link", { name: "Open QuizStrike", exact: true }).click();
  await expect(page).toHaveURL(/\/quiz-strike\/$/);
  await expect(page.getByRole("heading", { name: "Enter the QuizStrike Arena", exact: true })).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Small steps. Confident English.", exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.screenshot({ path: testInfo.outputPath("product-hub-390.png"), fullPage: true });
  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
});

test("speaking entry and join fit laptop viewports without page scaling", async ({ page }, testInfo) => {
  for (const viewport of [{ width: 1366, height: 768 }, { width: 1280, height: 640 }, { width: 1024, height: 768 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport);
    await page.goto("/speak");
    const student = page.getByRole("button", { name: "Join with Code", exact: true });
    const teacher = page.getByRole("button", { name: "Create a Speaking Task", exact: true });
    await expect(student).toBeVisible();
    await expect(teacher).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
    if (viewport.width >= 1024) {
      for (const action of [student, teacher]) {
        const bounds = await action.boundingBox();
        expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(viewport.height);
      }
    }
    await page.screenshot({ path: testInfo.outputPath(`welcome-${viewport.width}.png`), fullPage: true });
    await student.click();
    await expect(page.getByRole("button", { name: "Join speaking task", exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
    await page.screenshot({ path: testInfo.outputPath(`join-${viewport.width}.png`), fullPage: true });
  }
  await page.setViewportSize({ width: 1894, height: 912 });
  await page.goto("/speak");
  await expect(page.getByRole("heading", { name: "Use the English you’ve learned.", exact: true })).toBeVisible();
  await page.evaluate(async () => { await document.fonts.ready; });
  await page.locator(".speaking-welcome img").evaluateAll(async (images) => {
    await Promise.all(images.map((image) => (image as HTMLImageElement).decode()));
  });
  await page.screenshot({ path: testInfo.outputPath("speaking-reference.png"), fullPage: false });
});

async function openStudentContext(page: Page) {
  const button = page.getByRole("button", { name: "Open Context support", exact: true });
  if (await button.getAttribute("aria-expanded") !== "true") await button.click();
}

async function closeStudentSupport(page: Page) {
  const close = page.getByRole("button", { name: "Close support panel", exact: true });
  if (await close.isVisible()) await close.click();
  else if (await page.locator(".speaking-student-sidebar").isVisible()) {
    await page.getByRole("button", { name: "Open Context support", exact: true }).click();
  }
}
