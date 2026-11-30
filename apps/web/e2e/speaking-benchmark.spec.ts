import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

const sample = process.env.SPEAKING_E2E_WAV;
test.skip(!sample || process.env.VITE_SPEAKING_LOCAL_DIAGNOSTICS !== "true", "Requires the diagnostics build and a synthetic WAV.");

test("speech benchmarking and blind calibration export measurements without identifying details", async ({ page }, testInfo) => {
  test.setTimeout(220_000);
  page.setDefaultTimeout(15_000);
  await page.addInitScript(() => localStorage.setItem("gyakuteneigo.language", "en"));
  await page.goto("/speak/prepare");
  await page.getByLabel("Processing backend").selectOption("wasm");
  await page.getByRole("button", { name: "Prepare speech model" }).click();
  await expect(page.getByText(/Startup with model downloads/u)).toBeVisible({ timeout: 180_000 });
  await page.getByRole("button", { name: "Test cached startup" }).click();
  await expect(page.getByText(/Cached startup/u)).toBeVisible({ timeout: 45_000 });
  await page.getByLabel("Or choose an audio file").setInputFiles(sample!);
  await page.getByText("Long reading benchmark (up to 90 seconds)", { exact: true }).click();
  await page.getByLabel("Original passage for comparison").fill("I like reading stories. My favorite subject is English.");
  await page.getByLabel("Reference transcript for measurement").fill("I like reading books. My favorite subject is English.");
  await page.getByRole("button", { name: "Run speech recognition" }).click();
  await expect(page.getByText(/Word error rate/u)).toBeVisible({ timeout: 45_000 });
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export benchmark measurements" }).click();
  const path = await (await download).path();
  expect(path).toBeTruthy();
  const raw = await readFile(path!, "utf8");
  const metrics = JSON.parse(raw);
  expect(metrics.startups).toHaveLength(2);
  expect(metrics.startups[0].downloadedBytes).toBeGreaterThan(0);
  expect(metrics.startups[1].downloadedBytes).toBe(0);
  expect(metrics.benchmarkRuns).toHaveLength(1);
  expect(metrics.benchmarkRuns[0].referenceWords).toBe(9);
  expect(metrics.benchmarkRuns[0].recognizedWords).toBeGreaterThan(0);
  expect(metrics.benchmarkRuns[0].sampleSource).toBe("synthetic");
  expect(metrics.version).toBe(3);
  expect(metrics.browser).toBeUndefined();
  expect(metrics.benchmarkRuns[0].reading).toHaveProperty("recognitionAgainstSpoken");
  expect(raw).not.toContain("I like reading books.");
  expect(raw).not.toContain(sample);

  await page.getByText("Rubric calibration", { exact: true }).click();
  const compare = page.getByRole("button", { name: "Record scores and compare" });
  await expect(compare).toBeDisabled();
  await page.getByLabel("Reading accuracy").selectOption("4");
  for (const criterion of ["Pronunciation", "Fluency", "Intonation and expression"]) {
    await page.getByLabel(criterion).selectOption("na");
  }
  const privateComment = "Synthetic teacher note kept in the tab";
  await page.getByLabel("Comment (tab only)").fill(privateComment);
  await expect(page.getByText("Teacher 4 · Provisional", { exact: false })).toBeHidden();
  await compare.click();
  await expect(page.getByText("Teacher 4 · Provisional", { exact: false })).toBeVisible();
  const pairsDownload = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export de-identified score pairs" }).click();
  const pairsText = await readFile((await (await pairsDownload).path())!, "utf8");
  expect(JSON.parse(pairsText)).toContainEqual({ criterion: "pronunciation", provisional: null, teacher: null });
  expect(pairsText).not.toContain(privateComment);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await page.screenshot({ path: testInfo.outputPath("calibration-desktop.png"), fullPage: true });
});
