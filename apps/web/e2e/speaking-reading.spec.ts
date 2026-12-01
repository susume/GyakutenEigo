import { expect, test } from "@playwright/test";

const sampleWav = process.env.SPEAKING_E2E_WAV;

test("the Read Aloud tab stays visible when the pilot is disabled", async ({ page, request }, testInfo) => {
  const signup = await request.post("/api/auth/signup", { data: { name: "Reading Navigation Teacher", email: `reading-navigation-${Date.now()}@example.test`, password: "synthetic-reading-pass" } });
  expect(signup.status()).toBe(201);
  const { token } = await signup.json();
  await page.addInitScript((value) => {
    localStorage.setItem("quizstrike_token", value);
    localStorage.setItem("gyakuteneigo.language", "en");
  }, token);
  await page.route("**/api/speaking/read-aloud", (route) => route.fulfill({ json: { enabled: false } }));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/quiz-strike/teacher/speaking");
  const tabs = page.getByRole("tablist", { name: "Speaking Tasks library" });
  await expect(tabs.getByRole("tab").nth(1)).toContainText("Core Library");
  await expect(tabs.getByRole("tab").nth(2)).toHaveText("Read Aloud");
  const readingTab = tabs.getByRole("tab", { name: "Read Aloud", exact: true });
  await expect(readingTab).toBeInViewport();
  await readingTab.click();
  await expect(page).toHaveURL(/\/teacher\/speaking\/read-aloud$/u);
  await expect(page.getByText(/Read Aloud is disabled/u)).toBeVisible();
  await expect(page.getByRole("button", { name: "Create Read Aloud task" })).toBeHidden();
  await page.reload();
  await expect(readingTab).toHaveAttribute("aria-selected", "true");
  await expect(page.getByText(/Read Aloud is disabled/u)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.screenshot({ path: testInfo.outputPath("read-aloud-tab-mobile.png"), fullPage: true });
});

test("teacher imports and assigns a passage, student uploads local audio, and teacher confirms", async ({ page, browser, request, baseURL }, testInfo) => {
  test.skip(!sampleWav || process.env.SPEAKING_READ_ALOUD_ENABLED !== "true", "Enable Read Aloud on the disposable API and provide an original synthetic WAV.");
  test.setTimeout(250_000);
  page.setDefaultTimeout(15_000);
  const signup = await request.post("/api/auth/signup", { data: { name: "Synthetic Reading Teacher", email: `reading-${Date.now()}@example.test`, password: "synthetic-reading-pass" } });
  expect(signup.status()).toBe(201);
  const { token } = await signup.json();
  await page.addInitScript((value) => {
    localStorage.setItem("quizstrike_token", value);
    localStorage.setItem("gyakuteneigo.language", "en");
  }, token);
  await page.goto("/quiz-strike/teacher/speaking");
  await page.getByRole("tab", { name: "Read Aloud", exact: true }).click();
  await page.getByLabel("Task name", { exact: true }).fill("Original reading assessment");
  await page.screenshot({ path: testInfo.outputPath("read-aloud-tab-desktop.png"), fullPage: true });
  const creation = page.waitForResponse((response) => response.request().method() === "POST" && response.url().endsWith("/api/speaking/activities"));
  await page.getByRole("button", { name: "Create Read Aloud task", exact: true }).click();
  const created = await creation;
  expect(created.status()).toBe(201);
  const { activity } = await created.json();
  await expect(page.getByRole("heading", { name: activity.title, exact: true })).toBeVisible();
  await expect(page.getByRole("radio", { name: "Read Aloud", exact: true })).toBeChecked();
  await page.reload();
  await expect(page.getByRole("radio", { name: "Read Aloud", exact: true })).toBeChecked();
  const skipLink = page.getByRole("link", { name: "Skip to main content", exact: true });
  await expect(skipLink).toHaveCSS("clip-path", "inset(50%)");
  await page.keyboard.press("Tab");
  await expect(skipLink).toBeFocused();
  await expect(skipLink).toHaveCSS("clip-path", "none");
  await page.keyboard.press("Tab");
  await expect(skipLink).toHaveCSS("clip-path", "inset(50%)");
  if (process.env.SPEAKING_STRUCTURED_ENABLED === "true" && process.env.SPEAKING_ADAPTIVE_ENABLED === "true") {
    const mode = page.getByRole("radio", { name: "Adaptive conversation", exact: true });
    await mode.check();
    await page.getByRole("button", { name: "Use weekend template" }).click();
    await page.getByLabel("Sample student response").fill("I stayed home.");
    await page.getByRole("button", { name: "Try response" }).click();
    await expect(page.getByText("What did you do at home?", { exact: true })).toBeVisible();
    await expect(page.getByText("Alternate answer cue matched", { exact: true })).toBeVisible();
  }
  await page.getByRole("radio", { name: "Read Aloud", exact: true }).check();
  const launchButton = page.getByRole("button", { name: "Launch session", exact: true });
  await expect(launchButton).toBeDisabled();
  await expect(page.getByText("Ready to launch", { exact: true })).toBeHidden();
  await expect(page.locator(".speaking-share-actions")).toBeHidden();
  await page.getByLabel("Paste JSON").fill(JSON.stringify({ formatVersion: 1, passages: [
    { grade: 1, textbook: "Original Reading", edition: "Pilot", unit: "1", part: "A", title: "The books I like to read", text: "I like reading books. My favorite subject is English." },
    { grade: 2, textbook: "Original Reading", edition: "Pilot", unit: "3", part: "B", text: "We made a new map." }
  ] }));
  await page.getByRole("button", { name: "Preview import" }).click();
  const authorize = page.getByRole("checkbox", { name: "I have permission" });
  await authorize.check();
  const candidate = page.getByRole("listitem").filter({ hasText: "The books I like to read" });
  await candidate.getByText(/Original Reading.*Unit 1.*The books I like to read/u).click();
  await candidate.getByLabel("Publication year").fill("2026");
  await expect(authorize).not.toBeChecked();
  await authorize.check();
  await page.getByRole("button", { name: "Import validated passages" }).click();
  await expect(page.getByText("Passages saved.")).toBeVisible();
  const picker = page.locator(".speaking-reading-picker");
  await picker.getByLabel("Grade").selectOption("2");
  await picker.getByLabel("Textbook").selectOption({ label: "Original Reading" });
  await picker.getByLabel("Unit").selectOption("3");
  await picker.getByLabel("Grade").selectOption("1");
  await expect(picker.getByLabel("Unit")).toBeDisabled();
  await expect(picker.getByLabel("Part")).toBeDisabled();
  await picker.getByLabel("Textbook").selectOption({ label: "Original Reading" });
  await picker.getByLabel("Unit").selectOption("1");
  await picker.getByLabel("Part").selectOption({ label: "A · The books I like to read" });
  const alternativeMode = page.getByRole("radio", { name: /^(Conversation|Adaptive conversation)$/ }).first();
  if (await alternativeMode.count()) {
    await alternativeMode.check();
    await expect(picker).toBeHidden();
    await page.getByRole("radio", { name: "Read Aloud", exact: true }).check();
    await expect(picker.getByLabel("Part").locator("option:checked")).toHaveText("A · The books I like to read");
  }
  await expect(launchButton).toBeEnabled();
  await expect(page.getByText(/Confirm selected passage · The books I like to read/)).toBeVisible();
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await page.screenshot({ path: testInfo.outputPath("teacher-assignment.png"), fullPage: true });
  const desktopViewport = page.viewportSize()!;
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  expect((await picker.getByLabel("Part").boundingBox())?.width ?? 0).toBeGreaterThan(290);
  await page.screenshot({ path: testInfo.outputPath("teacher-assignment-mobile.png"), fullPage: true });
  await page.setViewportSize(desktopViewport);
  const launch = page.waitForResponse((response) => response.request().method() === "POST" && response.url().endsWith(`/activities/${activity.id}/sessions`));
  await launchButton.click();
  const launched = await launch;
  expect(launched.status()).toBe(201);
  const { session } = await launched.json();

  const studentContext = await browser.newContext({ viewport: { width: 390, height: 844 }, baseURL });
  try {
    await studentContext.addInitScript(() => localStorage.setItem("gyakuteneigo.language", "en"));
    const student = await studentContext.newPage();
    await student.goto("/speak/read-aloud");
    await expect(student.getByRole("heading", { name: "Read Aloud" })).toBeVisible();
    await student.goto(`/speak/join/${session.joinCode}`);
    await student.getByLabel("Nickname or student number", { exact: false }).fill("Synthetic learner");
    await student.getByRole("button", { name: "Join speaking task" }).click();
    await expect(student.getByText("I like reading books. My favorite subject is English.")).toBeVisible();
    await student.getByLabel("Choose a recording").setInputFiles(sampleWav!);
    await expect(student.getByLabel("Preview recording")).toBeVisible();
    expect(await student.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await student.screenshot({ path: testInfo.outputPath("student-upload-mobile.png"), fullPage: true });
    await page.getByRole("button", { name: "Start session", exact: true }).click();
    const submit = student.getByRole("button", { name: "Transcribe and submit" });
    await expect(submit).toBeVisible();
    const turn = student.waitForResponse((response) => response.request().method() === "POST" && response.url().endsWith("/turn"), { timeout: 180_000 });
    await submit.click();
    const turnResponse = await turn;
    expect(turnResponse.ok()).toBe(true);
    expect(turnResponse.request().headers()["content-type"]).toBe("application/vnd.speakcheck.transcript+json");
    expect(Buffer.byteLength(turnResponse.request().postData() ?? "")).toBeLessThan(1_000);
    const { studentTurn } = await turnResponse.json();
    await expect(student.getByRole("heading", { name: "Waiting for teacher review" })).toBeVisible();
    await student.setViewportSize({ width: 768, height: 1024 });
    expect(await student.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(768);
    await student.screenshot({ path: testInfo.outputPath("student-results-tablet.png"), fullPage: true });
    await page.goto(`/quiz-strike/teacher/speaking/result/${studentTurn.participantId}`);
    await expect(page.getByRole("heading", { name: "Waiting for teacher review" })).toBeVisible();
    await expect(page.getByText(/Recording not collected/u)).toBeVisible();
    await page.getByText("Verify spoken words", { exact: true }).click();
    await page.getByLabel("Verified spoken words (optional)").fill("I like reading books. My favorite subject is English.");
    await expect(page.getByText(/Verified words matching the passage 9\/9/u)).toBeVisible();
    await page.getByRole("combobox", { name: "Reading accuracy", exact: true }).selectOption("3");
    await page.getByLabel("Comment").fill("Clear and steady when I listened in class.");
    await page.getByRole("button", { name: "Confirm assessment", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Teacher assessment confirmed" })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath("teacher-review-desktop.png"), fullPage: true });
    await student.getByRole("button", { name: "Refresh review status" }).click();
    await expect(student.getByRole("heading", { name: "Teacher assessment confirmed" })).toBeVisible();
  } finally { await studentContext.close().catch(() => {}); }
});
