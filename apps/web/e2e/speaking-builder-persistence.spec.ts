import { expect, test } from "@playwright/test";
import type { SpeakingActivity } from "@quizstrike/shared";

test("builder spaces persist through create, reopen, edit and save", async ({ page, request }, testInfo) => {
  const signup = await request.post("/api/auth/signup", { data: { name: "Builder audit", email: `builder-${Date.now()}@example.test`, password: "speaking-pass" } });
  expect(signup.status()).toBe(201);
  const { token } = await signup.json() as { token: string };
  await page.addInitScript((value) => localStorage.setItem("quizstrike_token", value), token);
  await page.goto("/quiz-strike/teacher/speaking/create");
  await page.locator("#speaking-settings > summary").click();
  await page.locator("#speaking-guidance > summary").click();
  const values = {
    "Task name": "Giving Train Directions for Grade 2",
    "Speaking situation": "The student should give directions using the metro map.",
    "Speaking partner role": "Confused Tourist",
    "Student role": "Station helper",
    "Opening line": "Hello there, can you help?",
    "Student goal": "Explain the route clearly.",
    "Speaking partner context": "The visitor needs to reach Osaka.",
    "Possible complication": "The visitor misunderstands the platform."
  };
  for (const [label, value] of Object.entries(values)) {
    const input = page.getByRole("textbox", { name: label, exact: label !== "Student goal" });
    await input.fill("");
    await input.pressSequentially(value);
    await expect(input).toHaveValue(value);
    await expect(input).toBeFocused();
  }
  const conditions = page.getByLabel("Success conditions", { exact: false });
  await conditions.fill("");
  await conditions.pressSequentially("Explain the route");
  await conditions.press("Enter");
  await conditions.pressSequentially("Confirm understanding");
  await expect(conditions).toHaveValue("Explain the route\nConfirm understanding");
  await page.getByRole("button", { name: "Save only", exact: true }).last().click();
  await expect(page).toHaveURL(/\/activity\/[^/]+$/);
  const detail = page.url();
  await page.goto(`${detail}/edit`);
  await page.locator("#speaking-settings > summary").click();
  await page.locator("#speaking-guidance > summary").click();
  await expect(page.getByRole("heading", { name: "Edit Speaking Task" })).toBeVisible();
  await expect(conditions).toHaveValue("Explain the route\nConfirm understanding");
  for (const [label, value] of Object.entries(values)) await expect(page.getByRole("textbox", { name: label, exact: label !== "Student goal" })).toHaveValue(value);
  const title = page.getByRole("textbox", { name: "Task name", exact: true });
  await title.press("End");
  await title.pressSequentially(" Class A");
  await page.getByRole("button", { name: "Save changes", exact: true }).last().click();
  await expect(page).toHaveURL(detail);
  await page.goto(`${detail}/edit`);
  await page.locator("#speaking-settings > summary").click();
  await page.locator("#speaking-guidance > summary").click();
  await expect(title).toHaveValue(`${values["Task name"]} Class A`);
  for (const [label, value] of Object.entries(values).filter(([label]) => label !== "Task name")) await expect(page.getByRole("textbox", { name: label, exact: label !== "Student goal" })).toHaveValue(value);
  await page.screenshot({ path: testInfo.outputPath("builder-persisted-spaces.png"), fullPage: true });
});

test("editing an existing task preserves its optional scene environment and context", async ({ page, request }) => {
  const signup = await request.post("/api/auth/signup", { data: { name: "Scene audit", email: `scene-${Date.now()}@example.test`, password: "speaking-pass" } });
  expect(signup.status()).toBe(201);
  const { token } = await signup.json() as { token: string };
  const headers = { Authorization: `Bearer ${token}` };
  const { items } = await (await request.get("/api/speaking/templates")).json() as { items: SpeakingActivity[] };
  const sceneBackground = "/assets/speaking/practice-plaza.webp";
  const template = items.find((item) => item.id === "core-helping-a-tourist")!;
  const created = await request.post("/api/speaking/activities", { headers, data: {
    ...template, scenarioResources: { ...template.scenarioResources, sceneBackground }
  } });
  expect(created.status()).toBe(201);
  const { activity } = await created.json() as { activity: SpeakingActivity };
  await page.addInitScript((value) => localStorage.setItem("quizstrike_token", value), token);
  await page.goto(`/quiz-strike/teacher/speaking/activity/${activity.id}/edit`);
  await page.getByRole("textbox", { name: "Task name", exact: true }).fill("Tourist scene preserved after editing");
  await page.getByRole("button", { name: "Save changes", exact: true }).last().click();
  await expect(page).toHaveURL(new RegExp(`/activity/${activity.id}$`));
  const saved = await (await request.get(`/api/speaking/activities/${activity.id}`, { headers })).json() as { activity: SpeakingActivity };
  expect(saved.activity.title).toBe("Tourist scene preserved after editing");
  expect(saved.activity.scenarioResources?.sceneBackground).toBe(sceneBackground);
  expect(saved.activity.context?.imageUrl).toBe(template.context?.imageUrl);
});

for (const failLaunch of [false, true]) {
  test(`save and get a join code ${failLaunch ? "recovers without duplicating the task" : "waits for the teacher to start"}`, async ({ page, request }) => {
    const signup = await request.post("/api/auth/signup", { data: { name: "Quick setup", email: `quick-${Date.now()}@example.test`, password: "speaking-pass" } });
    const { token } = await signup.json();
    const headers = { Authorization: `Bearer ${token}` };
    await page.addInitScript((value) => localStorage.setItem("quizstrike_token", value), token);
    await page.goto("/speak/teacher/create");
    const launch = page.getByRole("button", { name: "Save & get join code" });
    await launch.click();
    await expect(page.getByLabel("Task name", { exact: true })).toBeFocused();
    await page.getByLabel("Task name", { exact: true }).fill("Weekend plans");
    await page.getByLabel("Speaking partner role").fill("Friend");
    await page.getByLabel("Student role").fill("Classmate");
    await page.getByLabel("Speaking situation").fill("Make plans for Saturday.");
    const goal = "Agree on a time to meet.";
    await page.getByLabel(/^Student goal/).fill(goal);
    await expect(page.getByLabel("Speaking time")).toBeHidden();
    await page.locator("#speaking-settings > summary").click();
    await page.getByLabel("Speaking time").selectOption("240");
    await page.locator("#speaking-language > summary").click();
    await page.getByLabel("New target expression").fill("How about ten?");
    await page.locator("#speaking-guidance > summary").click();
    await page.getByLabel(/^Success conditions/).fill("  ");
    if (failLaunch) {
      await page.route("**/api/speaking/activities/*/sessions", route => route.fulfill({ status: 503, json: {} }), { times: 1 });
    }
    await launch.click();
    if (failLaunch) {
      await expect(page.getByRole("alert")).toContainText("Task saved");
      await page.getByRole("button", { name: "Launch session" }).click();
    }
    await expect(page.getByRole("button", { name: "Start session" })).toBeVisible();
    await expect(page.getByLabel("Search classroom roster")).toBeHidden();
    const { items } = await (await request.get("/api/speaking/library", { headers })).json();
    expect(items).toHaveLength(1);
    expect(items[0].activeSession.status).toBe("ready");
    expect(items[0].activity.durationSeconds).toBe(240);
    expect(items[0].activity.targetExpressions).toEqual(["How about ten?"]);
    expect(items[0].activity.scenarioResources.successConditions).toEqual([goal]);
  });
}
