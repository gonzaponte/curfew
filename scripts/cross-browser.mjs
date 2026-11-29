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
      await page.addInitScript(() => {
        const NativeWorker = window.Worker;
        window.fitWorkerEvents = [];
        window.holdCandidateFits = false;
        window.Worker = class extends NativeWorker {
          postMessage(request, ...args) {
            window.fitWorkerEvents.push({
              type: "request",
              action: request.action,
              models: request.models,
              instances: request.instances?.map((item) => item.id),
            });
            if (
              window.holdCandidateFits &&
              request.action === "fit" &&
              request.instances?.length
            )
              return;
            super.postMessage(request, ...args);
          }
          terminate() {
            window.fitWorkerEvents.push({ type: "terminate" });
            super.terminate();
          }
        };
      });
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
      await page.locator("#tab-diagnostics").click();
      await page.waitForFunction(
        () =>
          document
            .getElementById("residual-plot")
            .data?.filter((trace) => trace.type !== "histogram").length === 2,
      );
      await mkdir(".cache/screenshots", { recursive: true });
      await page.screenshot({
        path: `.cache/screenshots/${name}-multiple-residuals.png`,
        fullPage: true,
      });
      await page.locator("#tab-fit").click();
      // User selections/additions run automatically; unrelated completed fits are retained.
      const requestCount = () =>
        page.evaluate(
          () =>
            window.fitWorkerEvents.filter((e) => e.type === "request").length,
        );
      let before = await requestCount();
      await page.locator('#models input[value="polynomial"]').check();
      await page.waitForFunction(
        () =>
          document.querySelectorAll(".result").length === 3 &&
          document
            .getElementById("status")
            .textContent.includes("Fit complete"),
      );
      assert.equal(await requestCount(), before + 1);
      await page.locator("#degree").fill("3");
      await page.waitForFunction(
        () =>
          document.querySelectorAll(
            '.result[data-model="polynomial"] .parameters dd',
          ).length === 4 &&
          document
            .getElementById("status")
            .textContent.includes("Fit complete"),
      );
      assert.equal(await requestCount(), before + 2);
      await page.locator('#models input[value="polynomial"]').uncheck();
      await page.waitForFunction(
        () => document.querySelectorAll(".result").length === 2,
      );
      assert.equal(await requestCount(), before + 2);
      await page.evaluate(() => {
        document.getElementById("instance-template").closest("details").open =
          true;
      });
      await page.locator("#instance-template").selectOption("linear");
      before = await requestCount();
      await page.locator("#add-instance").click();
      await page.waitForFunction(
        () =>
          document.querySelectorAll(".result").length === 3 &&
          document
            .getElementById("status")
            .textContent.includes("Fit complete"),
      );
      assert.equal(await requestCount(), before + 1);
      const firstInstance = await page
        .locator("#instances-list details")
        .first();
      await firstInstance.locator("summary").click();
      await firstInstance
        .getByRole("button", { name: "Remove candidate" })
        .click();
      await page.waitForFunction(
        () => document.querySelectorAll(".result").length === 2,
      );
      // Hold a candidate request before dispatch to make per-job cancellation deterministic.
      await page.evaluate(() => {
        window.holdCandidateFits = true;
      });
      await page.locator("#add-instance").click();
      await page.locator('.fit-job[data-state="running"] button').click();
      await page.waitForFunction(() =>
        document.querySelector('.fit-job[data-state="cancelled"]'),
      );
      assert.equal(await page.locator(".result").count(), 2);
      assert(
        await page.evaluate(() =>
          window.fitWorkerEvents.some((e) => e.type === "terminate"),
        ),
      );
      await page.waitForTimeout(500);
      assert.equal(
        await page.locator('.fit-job[data-state="cancelled"]').count(),
        1,
      );
      await page.evaluate(() => {
        window.holdCandidateFits = false;
      });
      await page.locator("#auto-fit").uncheck();
      await page.locator("#auto-fit").check();
      await page.waitForFunction(
        () =>
          document.querySelectorAll(".result").length === 3 &&
          document
            .getElementById("status")
            .textContent.includes("Fit complete"),
      );
      await page.evaluate(async () => {
        const { restoreInstances } = await import("./js/instances.mjs");
        restoreInstances([]);
      });
      await complete();
      // Turning automatic fitting off leaves selections pending until Run fit.
      await page.locator("#auto-fit").uncheck();
      before = await requestCount();
      await page.locator('#models input[value="polynomial"]').check();
      await page.waitForTimeout(500);
      assert.equal(await requestCount(), before);
      assert.equal(
        await page.locator('.fit-job[data-state="waiting"]').count(),
        1,
      );
      await page.locator("#fit").click();
      await complete();
      await page.locator('#models input[value="polynomial"]').uncheck();
      await page.locator("#auto-fit").check();
      await complete();
      // Applying edited data keeps the automatic refit scheduled alongside preview.
      await page.locator("#tab-data").click();
      await page.locator("#preview-data").click();
      await page.waitForFunction(() =>
        document
          .getElementById("status")
          .textContent.includes("Data preview ready"),
      );
      await page
        .getByRole("textbox", { name: "Observation 1, column 1", exact: true })
        .fill("2.11");
      assert.equal(await page.locator(".result").count(), 0);
      await page.locator("#apply-data").click();
      await complete();
      assert.equal(
        await page.evaluate(() => document.getElementById("plot").data[0].y[0]),
        2.11,
      );
      await page.locator("#tab-fit").click();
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
      await page.locator("#tab-diagnostics").click();
      await page.waitForFunction(
        () =>
          document
            .getElementById("residual-plot")
            .data?.filter((trace) => trace.type !== "histogram").length === 4,
      );
      const variants = await page.evaluate(() =>
        document
          .getElementById("residual-plot")
          .data.filter(
            (trace) =>
              trace.type !== "histogram" &&
              trace.meta.modelId.startsWith("candidate-degree-"),
          )
          .map((trace) => ({
            color: trace.marker.color,
            symbol: trace.marker.symbol,
          })),
      );
      assert.equal(variants.length, 2);
      assert.equal(variants[0].color, variants[1].color);
      assert(variants.every((trace) => trace.symbol === "diamond"));
      await page.locator("#tab-fit").click();
      // Switch to known uncertainties, a linear custom expression and a dense covariance.
      await page.evaluate(async () => {
        const { restoreInstances } = await import("./js/instances.mjs");
        const { restoreOptions } = await import("./js/configuration.mjs");
        restoreInstances([]);
        restoreOptions({});
        document
          .querySelectorAll("#models input[type=checkbox]")
          .forEach((el) => {
            el.checked = ["linear", "custom"].includes(el.value);
          });
        document.getElementById("custom-fields").hidden = false;
        const values = {
          data: "X Y\n0 1.1\n1 2.9\n2 5.2\n3 6.8\n4 9.1\n5 10.9",
          format: "table",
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
      // Compact help stays out of the layout and is available by hover/focus/click.
      const expressionHelp = page.locator("#custom-help");
      const helpMarker = page.locator(".field-help:has(#custom-help) button");
      assert.equal(await expressionHelp.isVisible(), false);
      assert((await page.locator("#custom-fields").boundingBox()).height < 340);
      await helpMarker.hover();
      assert(await expressionHelp.isVisible());
      assert.match(await expressionHelp.textContent(), /natural logarithms/);
      await helpMarker.press("Escape");
      assert.equal(await expressionHelp.isVisible(), false);
      await page.locator("#custom-name").focus();
      await page.mouse.move(0, 0);
      await helpMarker.focus();
      assert(await expressionHelp.isVisible());
      await helpMarker.click();
      await page.locator("#custom-name").click();
      assert.equal(await expressionHelp.isVisible(), false);
      // Editing a custom expression debounces and refits only that candidate.
      before = await requestCount();
      await page.locator("#custom-expression").fill("a*x+b+1");
      await page.locator("#custom-expression").fill("a*x+b+2");
      await page.locator("#custom-expression").fill("a*x+b+0");
      await page.waitForFunction(
        () =>
          document.querySelector('.result[data-model="custom"] .equation')
            ?.textContent === "y = a*x+b+0" &&
          document
            .getElementById("status")
            .textContent.includes("Fit complete"),
      );
      assert.equal(await requestCount(), before + 1);
      await page.locator("#custom-expression").fill("a*x+b");
      await page.waitForFunction(
        () =>
          document.querySelector('.result[data-model="custom"] .equation')
            ?.textContent === "y = a*x+b" &&
          document
            .getElementById("status")
            .textContent.includes("Fit complete"),
      );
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
      const checkProjection = async (components) => {
        await page.waitForFunction(
          (count) =>
            document
              .getElementById("residual-plot")
              .data?.filter((trace) => trace.type === "histogram").length ===
            count,
          components,
        );
        const projection = await page.evaluate(() => {
          const plot = document.getElementById("residual-plot");
          return {
            domain: plot.layout.xaxis.domain,
            histogramDomain: plot.layout.xaxis2.domain,
            pairs: plot.data
              .filter((trace) => trace.type === "histogram")
              .map((histogram) => {
                const index = plot.data.indexOf(histogram);
                const scatter = plot.data.find(
                  (trace) =>
                    trace.type !== "histogram" &&
                    trace.legendgroup === histogram.legendgroup,
                );
                return {
                  values: histogram.y,
                  original: scatter.y,
                  color: histogram.marker.color,
                  originalColor: scatter.marker.color,
                  axis: histogram.yaxis,
                  counted: plot.calcdata[index].reduce(
                    (sum, bin) => sum + (bin.s || 0),
                    0,
                  ),
                  bins: plot._fullData[index].ybins,
                  centers: plot.calcdata[index].map((bin) => bin.p),
                };
              }),
          };
        });
        assert(projection.domain[1] < projection.histogramDomain[0]);
        for (const pair of projection.pairs) {
          assert.deepEqual(pair.values, pair.original);
          assert.equal(pair.axis, "y");
          assert.equal(pair.color, pair.originalColor);
          assert.equal(pair.counted, pair.original.length);
        }
        if (components > 1) {
          // Plotly stores shared bin options on the first group member only.
          const bins = projection.pairs.find((pair) => pair.bins)?.bins;
          assert(bins && bins.size > 0);
          for (const pair of projection.pairs)
            for (const center of pair.centers) {
              const index = (center - bins.start) / bins.size - 0.5;
              assert(Math.abs(index - Math.round(index)) < 1e-7);
            }
        }
      };
      await page.locator("#diagnostic-mode").selectOption("vertical");
      await checkProjection(2);
      await page.locator("#diagnostic-mode").selectOption("normalized");
      await checkProjection(2);
      const colors = await page.evaluate(() => ({
        fit: document
          .getElementById("plot")
          .data.filter((trace) => trace.mode === "lines")
          .map((trace) => trace.line.color)
          .sort(),
        residuals: document
          .getElementById("residual-plot")
          .data.filter((trace) => trace.type !== "histogram")
          .map((trace) => trace.marker.color)
          .sort(),
      }));
      assert.deepEqual(colors.fit, colors.residuals);
      await page.locator("#diagnostic-model").selectOption("custom");
      await checkProjection(2);
      await page.locator("#diagnostic-model").selectOption("linear");
      await page.locator("#custom-enabled").uncheck();
      await checkProjection(1);
      assert.equal(
        await page.evaluate(
          () =>
            document
              .getElementById("plot")
              .data.filter((trace) => trace.mode === "lines").length,
        ),
        1,
      );
      await page.locator("#custom-enabled").check();
      await checkProjection(2);

      await page.evaluate(async () => {
        await Plotly.relayout("residual-plot", { "yaxis.range": [-1, 1] });
      });
      assert.deepEqual(
        await page.evaluate(
          () => document.getElementById("residual-plot").layout.yaxis.range,
        ),
        [-1, 1],
      );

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
      // Cancellation terminates synchronous scientific work and retains completed fits.
      await page.locator("#tab-diagnostics").click();
      await page.evaluate(() => {
        document.getElementById("bootstrap-count").value = "2000";
        document.getElementById("run-bootstrap").click();
      });
      await page.locator("#cancel").click();
      await page.waitForFunction(
        () =>
          document
            .getElementById("status")
            .textContent.includes("Fitting stopped"),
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
        `${name}: automatic parallel fits, per-job cancellation, manual mode, cache, instances, correlated errors, profiles, bootstrap and sessions passed${offline ? " with external network blocked" : ""}`,
      );
      // A shared residual axis also handles two correction components and constants.
      await page.locator("#tab-diagnostics").click();
      await page.evaluate(async (snapshot) => {
        const { setDiagnostics } = await import("./js/diagnostics.mjs");
        const data = structuredClone(snapshot);
        data.sigma_x = data.x.map(() => 0.1);
        for (const item of data.results)
          if (!item.error) {
            item.diagnostics.x_correction = data.x.map((_, i) => (i - 2) / 3);
            item.diagnostics.y_correction = data.x.map(() => 0);
          }
        setDiagnostics(data);
      }, saved.results);
      await page.locator("#diagnostic-mode").selectOption("joint");
      await checkProjection(4);
      await page.screenshot({
        path: `.cache/screenshots/${name}-residual-projection.png`,
        fullPage: true,
      });
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForFunction(() => {
        const plot = document.getElementById("residual-plot");
        return plot._fullLayout.width <= plot.clientWidth + 1;
      });
      await page.screenshot({
        path: `.cache/screenshots/${name}-residual-projection-mobile.png`,
        fullPage: true,
      });
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth + 1,
        ),
      );
      await page.locator(".field-help:has(#custom-help) button").click();
      assert(await expressionHelp.isVisible());
      const tooltipBounds = await expressionHelp.boundingBox();
      assert(
        tooltipBounds.x >= 0 && tooltipBounds.x + tooltipBounds.width <= 391,
      );
      await page.screenshot({
        path: `.cache/screenshots/${name}-custom-help-mobile.png`,
        fullPage: true,
      });
      await page.locator("#custom-name").click();
      assert.equal(await expressionHelp.isVisible(), false);
      assert.deepEqual(errors, []);
      // Each physical candidate fits automatically and exposes its own parameters.
      await page.setViewportSize({ width: 1440, height: 1000 });
      for (const [family, curve, parameter] of [
        ["sigmoid", (x) => 0.3 + 4 / (1 + Math.exp(-(x - 4) / 0.6)), "width"],
        ["lorentzian", (x) => 0.3 + 3 / (1 + ((x - 4) / 0.7) ** 2), "gamma"],
        ["decay", (x) => 0.3 + 4 * Math.exp(-x / 2), "tau"],
        ["saturation", (x) => 0.3 + (4 * x) / (1.5 + x), "half_saturation"],
        [
          "damped_oscillation",
          (x) =>
            0.4 +
            3 * Math.exp(-0.2 * x) * Math.cos(2 * Math.PI * 0.7 * x + 0.3),
          "frequency",
        ],
      ]) {
        const text =
          "X Y\n" +
          Array.from({ length: 80 }, (_, i) => {
            const x = (i * 10) / 79;
            return `${x} ${curve(x)}`;
          }).join("\n");
        await page.evaluate(
          async ({ family, text }) => {
            const { restoreInstances } = await import("./js/instances.mjs");
            const { restoreOptions } = await import("./js/configuration.mjs");
            restoreInstances([]);
            restoreOptions({});
            document
              .querySelectorAll("#models input[type=checkbox]")
              .forEach((el) => {
                el.checked = el.value === family;
              });
            for (const [id, value] of Object.entries({
              data: text,
              format: "table",
              uncertainties: "none",
              "config-model": family,
            }))
              document.getElementById(id).value = value;
            document.getElementById("header").checked = true;
            document.getElementById("use-covariance").checked = false;
            document.getElementById("custom-fields").hidden = true;
            document
              .getElementById("config-model")
              .dispatchEvent(new Event("change"));
            document
              .getElementById("data")
              .dispatchEvent(new Event("input", { bubbles: true }));
          },
          { family, text },
        );
        await page.waitForFunction(
          (family) =>
            document.querySelector(`.result[data-model="${family}"] .exports`),
          family,
          { timeout: 90_000 },
        );
        assert.equal(await page.locator(".result").count(), 1);
        assert(
          (
            await page
              .locator(`.result[data-model="${family}"] .parameters`)
              .textContent()
          ).includes(parameter),
        );
        assert(
          await page
            .locator(`#parameter-controls [data-parameter="${parameter}"]`)
            .count(),
        );
      }
      await page.screenshot({
        path: `.cache/screenshots/${name}-physical-models.png`,
        fullPage: true,
      });
      assert.deepEqual(errors, []);
      await context.close();
    } finally {
      await browser.close();
    }
  }
} finally {
  server.kill();
}
