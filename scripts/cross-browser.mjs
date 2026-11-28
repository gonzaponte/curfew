import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFile, mkdir } from "node:fs/promises";
import { pathToFileURL } from "node:url";
const { chromium, firefox, webkit } = await import(
  pathToFileURL(process.env.PLAYWRIGHT_MODULE)
);
const names = process.argv.slice(2);
const engines = names.length ? names : ["chromium", "firefox", "webkit"];
const offline = process.env.OFFLINE === "1";
const port = 18884;
const server = spawn(
  "python",
  ["-m", "http.server", String(port), "--bind", "127.0.0.1"],
  { stdio: "ignore" },
);
const origin = `http://127.0.0.1:${port}`;
const directory = offline ? "offline-dist" : "dist";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
try {
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(`${origin}/${directory}/`)).ok) break;
    } catch {
      /* starting */
    }
    await sleep(100);
  }
  for (const name of engines) {
    assert(
      ["chromium", "firefox", "webkit"].includes(name),
      `Unknown engine ${name}`,
    );
    const browser = await { chromium, firefox, webkit }[name].launch({
      headless: true,
    });
    try {
      const context = await browser.newContext({
        viewport: { width: 1440, height: 1000 },
      });
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      if (offline)
        await context.route("**/*", (route) =>
          route
            .request()
            .url()
            .startsWith(origin + "/")
            ? route.continue()
            : route.abort(),
        );
      await page.goto(`${origin}/${directory}/`);
      const complete = async () => {
        await page.waitForFunction(
          () =>
            document
              .getElementById("status")
              .textContent.includes("Fit complete") ||
            document.getElementById("status").classList.contains("error"),
          null,
          { timeout: 180_000 },
        );
        assert(
          !(
            (await page.locator("#status").getAttribute("class")) || ""
          ).includes("error"),
          await page.locator("#status").textContent(),
        );
      };
      await complete();
      assert.equal(await page.locator(".result").count(), 2);
      // Identical numerical inputs hit the worker cache, even after diagnostics change.
      await page.locator("#fit").click();
      await complete();
      assert.match(await page.locator("#status").textContent(), /Reused/);
      // Independent polynomial instances coexist, with separate labels and settings.
      await page.evaluate(async () => {
        const { restoreInstances } = await import("./js/instances.mjs");
        restoreInstances(
          [2, 3].map((degree) => ({
            id: `candidate-degree-${degree}`,
            name: "polynomial",
            label: `Degree ${degree}`,
            degree,
            enabled: true,
          })),
        );
        document.getElementById("fit").click();
      });
      await complete();
      assert.equal(await page.locator(".result").count(), 4);
      assert.equal(
        await page
          .locator('.result[data-instance="candidate-degree-3"] .parameters dd')
          .count(),
        4,
      );
      // Switch to known uncertainties, a linear custom expression and a dense covariance.
      await page.evaluate(async () => {
        const { restoreInstances } = await import("./js/instances.mjs");
        const { restoreOptions } = await import("./js/configuration.mjs");
        restoreInstances([]);
        restoreOptions({});
        document.querySelectorAll("#models input").forEach((el) => {
          el.checked = ["linear", "custom"].includes(el.value);
        });
        document.getElementById("custom-fields").hidden = false;
        const values = {
          data: "X Y\n0 1.1\n1 2.9\n2 5.2\n3 6.8\n4 9.1\n5 10.9",
          "custom-expression": "a*x+b",
          "custom-name": "Response τ <sample>",
          "custom-parameters": "a,b",
          "custom-initial": "1,0",
          uncertainties: "none",
          "covariance-y": JSON.stringify(
            Array.from({ length: 6 }, (_, i) =>
              Array.from(
                { length: 6 },
                (_, j) => 0.04 * 0.25 ** Math.abs(i - j),
              ),
            ),
          ),
        };
        for (const [id, value] of Object.entries(values))
          document.getElementById(id).value = value;
        document.getElementById("use-covariance").checked = true;
        document
          .getElementById("data")
          .dispatchEvent(new Event("input", { bubbles: true }));
        document.getElementById("fit").click();
      });
      await complete();
      assert.equal(await page.locator(".result").count(), 2);
      assert.equal(
        await page.locator('.result[data-model="custom"] h3').textContent(),
        "Response τ <sample>",
      );
      assert.equal(
        await page.locator("#plot .legendtext").last().textContent(),
        "Response τ <sample>",
      );
      const resultDownload = page.waitForEvent("download");
      await page
        .locator('.result[data-model="custom"] .exports button')
        .nth(1)
        .click();
      const namedExport = JSON.parse(
        await readFile(await (await resultDownload).path(), "utf8"),
      );
      assert.equal(namedExport.label, "Response τ <sample>");
      assert.equal(namedExport.model, "custom");
      assert.equal(namedExport.equation, "y = a*x+b");
      assert.match(
        await page.locator('.result[data-model="linear"]').textContent(),
        /correlated/,
      );
      await page.locator("#tab-diagnostics").click();
      await page.locator("#diagnostic-model").selectOption("linear");
      await page.evaluate(() => {
        document.getElementById("profile-points").value = "9";
        document.getElementById("run-profile").click();
      });
      await page.waitForFunction(
        () =>
          document.getElementById("status").textContent ===
          "Advanced inference complete.",
        null,
        { timeout: 60_000 },
      );
      assert.match(
        await page.locator("#advanced-output").textContent(),
        /95% interval/,
      );
      await page.evaluate(() => {
        document.getElementById("bootstrap-count").value = "20";
        document.getElementById("run-bootstrap").click();
      });
      await page.waitForFunction(
        () =>
          document.getElementById("status").textContent ===
          "Advanced inference complete.",
        null,
        { timeout: 90_000 },
      );
      assert.match(
        await page.locator("#advanced-output").textContent(),
        /20\/20 successful/,
      );
      // Save/reload actual analysis results as well as settings and matrices.
      await page.locator("#tab-session").click();
      const downloadPromise = page.waitForEvent("download");
      await page.locator("#save-session").click();
      const downloaded = await downloadPromise;
      const saved = JSON.parse(await readFile(await downloaded.path(), "utf8"));
      assert(saved.results.analyses.linear.profile);
      assert(saved.results.analyses.linear.bootstrap);
      assert(saved.results.cov_y);
      assert.equal(saved.settings.request.custom.name, "Response τ <sample>");
      await page.locator("#load-session").setInputFiles({
        name: "session.json",
        mimeType: "application/json",
        buffer: Buffer.from(JSON.stringify(saved)),
      });
      await page.waitForFunction(() =>
        document
          .getElementById("session-status")
          .textContent.includes("Session restored"),
      );
      assert.equal(
        await page.locator("#custom-name").inputValue(),
        "Response τ <sample>",
      );
      // Robust loss keeps raw chi-square visible and withholds ordinary covariance.
      await page.evaluate(async () => {
        const { restoreOptions } = await import("./js/configuration.mjs");
        restoreOptions({ linear: { starts: 1, loss: "huber", f_scale: 1 } });
        document.getElementById("fit").click();
      });
      await complete();
      assert.match(
        await page.locator('.result[data-model="linear"]').textContent(),
        /huber/,
      );
      assert.match(
        await page.locator("#results").textContent(),
        /Loss minimum/,
      );
      // Cancellation terminates even synchronous scientific work, then initializes afresh.
      await page.locator("#tab-diagnostics").click();
      await page.evaluate(() => {
        document.getElementById("bootstrap-count").value = "2000";
        document.getElementById("run-bootstrap").click();
      });
      await page.locator("#cancel").click();
      await page.waitForFunction(
        () =>
          document.getElementById("status").textContent ===
          "Scientific runtime ready.",
        null,
        { timeout: 180_000 },
      );
      assert.deepEqual(errors, []);
      await page.locator("#tab-fit").click();
      await page.locator("#fit").click();
      await complete();
      await mkdir(".cache/screenshots", { recursive: true });
      await page.screenshot({
        path: `.cache/screenshots/${name}${offline ? "-offline" : ""}.png`,
        fullPage: true,
      });
      console.log(
        `${name}: fit, cache, instances, correlated errors, profile, bootstrap, session, robust loss and cancellation passed${offline ? " with external network blocked" : ""}`,
      );
      await context.close();
    } finally {
      await browser.close();
    }
  }
} finally {
  server.kill();
}
