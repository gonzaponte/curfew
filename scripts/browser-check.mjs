// Optional end-to-end check using Chromium's DevTools protocol and Node 24.
import { spawn } from "node:child_process";
import {
  mkdtemp,
  mkdir,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
const chrome = process.env.CHROME_BIN;
if (!chrome) throw new Error("Set CHROME_BIN to a Chromium executable.");
const temporary = await mkdtemp(join(tmpdir(), "curfew-browser-"));
const server = spawn(
  "python",
  ["-m", "http.server", "18883", "--bind", "127.0.0.1"],
  { stdio: "ignore" },
);
const browser = spawn(
  chrome,
  [
    "--headless",
    "--no-sandbox",
    "--disable-dev-shm-usage",
    "--remote-debugging-port=19229",
    `--user-data-dir=${temporary}`,
    "about:blank",
  ],
  { stdio: "ignore" },
);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let socket;
try {
  let targets;
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      targets = await (await fetch("http://127.0.0.1:19229/json/list")).json();
      break;
    } catch {
      await sleep(100);
    }
  }
  assert(targets, "Chromium did not start");
  socket = new WebSocket(
    targets.find((t) => t.type === "page").webSocketDebuggerUrl,
  );
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = reject;
  });
  let sequence = 0;
  const pending = new Map();
  socket.onmessage = (event) => {
    const message = JSON.parse(event.data);
    if (message.id) {
      const entry = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) entry.reject(message.error);
      else entry.resolve(message.result);
    }
  };
  function call(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++sequence;
      pending.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params }));
    });
  }
  async function evaluate(expression) {
    const response = await call("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (response.exceptionDetails)
      throw new Error(JSON.stringify(response.exceptionDetails));
    return response.result.value;
  }
  async function until(expression, seconds = 120) {
    for (let i = 0; i < seconds * 2; i++) {
      if (await evaluate(expression)) return;
      await sleep(500);
    }
    throw new Error(
      `Timed out: ${expression}; status: ${await evaluate('document.getElementById("status")?.textContent')}`,
    );
  }
  await call("Page.enable");
  const downloads = join(temporary, "downloads");
  await mkdir(downloads);
  await call("Browser.setDownloadBehavior", {
    behavior: "allow",
    downloadPath: downloads,
  });
  await call("Page.navigate", { url: "http://127.0.0.1:18883/dist/" });
  await until(
    'document.getElementById("status")?.textContent.includes("Fit complete")',
  );
  assert.equal(
    await evaluate('document.querySelectorAll(".result").length'),
    2,
  );
  assert.equal(
    await evaluate('document.querySelectorAll(".exports button").length'),
    6,
  );
  assert.equal(
    await evaluate('document.getElementById("plot").data.length'),
    3,
  );
  // Retain explicit-run coverage alongside the separate automatic acceptance suite.
  await evaluate('document.getElementById("auto-fit").click()');
  await evaluate(
    'document.querySelectorAll(".exports button")[0].click();document.querySelectorAll(".exports button")[1].click();document.querySelectorAll(".exports button")[2].click()',
  );
  for (let i = 0; i < 50; i++) {
    if (
      (await readdir(downloads)).filter((name) => !name.endsWith(".crdownload"))
        .length >= 3
    )
      break;
    await sleep(100);
  }
  assert.match(
    await readFile(join(downloads, "linear-parameters.csv"), "utf8"),
    /slope,/,
  );
  assert.equal(
    JSON.parse(await readFile(join(downloads, "linear-results.json"), "utf8"))
      .model,
    "linear",
  );
  assert.match(
    await readFile(join(downloads, "linear-fitted.csv"), "utf8"),
    /^x,y,fitted,residual/,
  );

  await evaluate(
    'document.getElementById("data").value="X Y\\n1 bad";document.getElementById("data").dispatchEvent(new Event("input",{bubbles:true}));document.getElementById("fit").click()',
  );
  await until(
    'document.getElementById("status").classList.contains("error")',
    15,
  );
  assert.match(
    await evaluate('document.getElementById("status").textContent'),
    /Line 2/,
  );
  assert.equal(
    await evaluate('document.querySelectorAll(".exports button").length'),
    0,
  );
  await evaluate(
    'document.getElementById("sample").click();document.getElementById("fit").click()',
  );
  await until(
    'document.getElementById("status").textContent.includes("Fit complete")',
    20,
  );
  await evaluate(
    'document.getElementById("custom-enabled").click();document.getElementById("data").value="X Y\\n0 3\\n1 5\\n2 7\\n3 9\\n4 11";document.getElementById("custom-expression").value="a*x+b";document.getElementById("custom-parameters").value="a, b";document.getElementById("custom-initial").value="1, 0";document.getElementById("data").dispatchEvent(new Event("input",{bubbles:true}));document.getElementById("fit").click()',
  );
  await until(
    'document.getElementById("status").textContent.includes("Fit complete")',
    20,
  );
  assert.equal(
    await evaluate('document.querySelectorAll(".result").length'),
    3,
  );
  assert.equal(
    await evaluate(
      'document.querySelector(".result[data-model=custom] .equation").textContent',
    ),
    "y = a*x+b",
  );
  assert.equal(
    await evaluate(
      'document.querySelector(".result[data-model=custom] .parameters dd").textContent',
    ),
    "2.00000",
  );
  await evaluate(
    'document.querySelectorAll(".result[data-model=custom] .exports button")[1].click()',
  );
  for (let i = 0; i < 50; i++) {
    try {
      await readFile(join(downloads, "custom-results.json"));
      break;
    } catch {
      await sleep(100);
    }
  }
  const customExport = JSON.parse(
    await readFile(join(downloads, "custom-results.json"), "utf8"),
  );
  assert.equal(customExport.equation, "y = a*x+b");
  assert(Math.abs(customExport.parameters.b - 3) < 1e-6);
  await evaluate(
    'document.getElementById("custom-expression").value="a*x + unknown";document.getElementById("custom-expression").dispatchEvent(new Event("input",{bubbles:true}));document.getElementById("fit").click()',
  );
  await until(
    'document.getElementById("status").textContent.includes("Fit complete")',
    20,
  );
  assert.match(
    await evaluate(
      'document.querySelector(".result[data-model=custom] .warning").textContent',
    ),
    /Unknown name/,
  );
  assert.equal(
    await evaluate(
      'document.querySelectorAll(".result[data-model=linear] .exports button").length',
    ),
    3,
  );
  await evaluate('document.getElementById("custom-enabled").click()');
  assert(await evaluate('document.getElementById("custom-fields").hidden'));
  const csvFile = join(temporary, "observations.csv");
  await writeFile(csvFile, "label,X,Y\na,1,3\nb,2,5\nc,3,7\nd,4,9\ne,5,11");
  const dom = await call("DOM.getDocument");
  const input = await call("DOM.querySelector", {
    nodeId: dom.root.nodeId,
    selector: "#upload",
  });
  await call("DOM.setFileInputFiles", {
    nodeId: input.nodeId,
    files: [csvFile],
  });
  await until('document.getElementById("format").value === "csv"', 10);
  await evaluate(
    'document.getElementById("x-column").value="X";document.getElementById("y-column").value="Y";document.getElementById("fit").click()',
  );
  await until(
    'document.getElementById("status").textContent.includes("Fit complete")',
    20,
  );
  assert.equal(
    await evaluate('document.getElementById("count").textContent'),
    "5 observations",
  );
  await evaluate(
    'Plotly.downloadImage(document.getElementById("plot"),{format:"png",filename:"curfew-check"})',
  );
  for (let i = 0; i < 50; i++) {
    try {
      await readFile(join(downloads, "curfew-check.png"));
      break;
    } catch {
      await sleep(100);
    }
  }
  assert((await readFile(join(downloads, "curfew-check.png"))).length > 1000);
  for (const mode of ["y", "xy"]) {
    const text =
      mode === "y"
        ? "X Y sy\n0 1 .2\n1 3.1 .2\n2 5 .2\n3 6.9 .2\n4 9.1 .2"
        : "X Y sx sy\n0 1 .1 .2\n1 3.1 .1 .2\n2 5 .1 .2\n3 6.9 .1 .2\n4 9.1 .1 .2";
    await evaluate(
      `document.getElementById("format").value="table";document.getElementById("uncertainties").value=${JSON.stringify(mode)};document.getElementById("uncertainties").dispatchEvent(new Event("change"));document.getElementById("data").value=${JSON.stringify(text)};document.getElementById("data").dispatchEvent(new Event("input",{bubbles:true}));document.getElementById("fit").click()`,
    );
    await until(
      'document.getElementById("status").textContent.includes("Fit complete")',
      30,
    );
    assert(
      await evaluate('document.getElementById("plot").data[0].error_y.visible'),
    );
    assert.equal(
      await evaluate('document.getElementById("plot").data[0].error_x.visible'),
      mode === "xy",
    );
    assert.match(
      await evaluate(
        'document.querySelector(".result[data-model=linear] p.hint").textContent',
      ),
      /χ²/,
    );
    assert.equal(
      await evaluate('document.querySelectorAll(".result .warning").length'),
      0,
    );
    await evaluate(
      'document.querySelectorAll(".result[data-model=linear] .exports button")[1].click()',
    );
    let exported;
    for (let attempt = 0; attempt < 50; attempt++) {
      exported = JSON.parse(
        await readFile(join(downloads, "linear-results.json"), "utf8"),
      );
      if (
        exported.sigma_y?.length === 5 &&
        !!exported.sigma_x === (mode === "xy")
      )
        break;
      await sleep(100);
    }
    assert(exported.chi2 >= 0);
    assert.equal(exported.sigma_y.length, 5);
    assert.equal(!!exported.sigma_x, mode === "xy");
    assert.equal(exported.dof, 3);
  }
  await evaluate(
    'document.getElementById("sample").click();document.getElementById("fit").click()',
  );
  await until(
    'document.getElementById("status").textContent.includes("Fit complete")',
    20,
  );
  assert.equal(
    await evaluate('document.getElementById("plot").data[0].error_y.visible'),
    false,
  );
  const selectedBefore = await evaluate(
    '[...document.querySelectorAll("#models input[type=checkbox]:checked")].map(el=>el.value).join(",")',
  );
  await evaluate('document.getElementById("suggest").click()');
  await until(
    'document.getElementById("status").textContent.includes("Suggestions ready")',
    60,
  );
  assert.equal(
    await evaluate(
      '[...document.querySelectorAll("#models input[type=checkbox]:checked")].map(el=>el.value).join(",")',
    ),
    selectedBefore,
  );
  const suggestedCount = await evaluate(
    'document.querySelectorAll(".suggestion-list li").length',
  );
  assert(suggestedCount >= 1 && suggestedCount <= 5);
  assert(
    await evaluate(
      'document.querySelector("#suggestions").textContent.includes("held-out")',
    ),
  );
  await evaluate('document.getElementById("apply-suggestions").click()');
  await until(
    'document.getElementById("status").textContent.includes("Fit complete")',
    30,
  );
  assert.equal(
    await evaluate('document.querySelectorAll(".result").length'),
    suggestedCount,
  );
  await evaluate('document.getElementById("suggest").click()');
  await until(
    'document.getElementById("status").textContent.includes("Suggestions ready")',
    60,
  );
  await evaluate(
    'document.getElementById("data").dispatchEvent(new Event("input",{bubbles:true}))',
  );
  assert(await evaluate('document.getElementById("suggestions-panel").hidden'));
  await evaluate(
    'document.getElementById("data").value="X Y\\n0 1\\n1 2\\n2 3";document.getElementById("suggest").click()',
  );
  await until(
    'document.getElementById("status").classList.contains("error")',
    15,
  );
  assert.match(
    await evaluate('document.getElementById("status").textContent'),
    /9 observations/,
  );
  await evaluate(
    'document.getElementById("sample").click();document.getElementById("fit").click()',
  );
  await until(
    'document.getElementById("status").textContent.includes("Fit complete")',
    30,
  );
  // Tabbed diagnostics and optional bands.
  await evaluate('document.getElementById("tab-diagnostics").click()');
  await until('document.getElementById("residual-plot").data?.length>0', 10);
  assert.match(
    await evaluate('document.getElementById("inference").textContent'),
    /Parameter uncertainty/,
  );
  await evaluate(
    'document.getElementById("tab-fit").click();document.getElementById("band-mode").value="confidence";document.getElementById("band-mode").dispatchEvent(new Event("change"))',
  );
  await sleep(300);
  assert(
    await evaluate(
      'document.getElementById("plot").data.some(trace=>trace.fill==="tonexty")',
    ),
  );
  await evaluate(
    'document.getElementById("band-mode").value="none";document.getElementById("band-mode").dispatchEvent(new Event("change"))',
  );
  // Editable preview rejects invalid cells and blocks unapplied edits.
  await evaluate(
    'document.getElementById("tab-data").click();document.getElementById("data").value="X,Y\\n0,1\\n1,bad\\n2,5\\n3,7\\n4,9";document.getElementById("format").value="csv";document.getElementById("data").dispatchEvent(new Event("input",{bubbles:true}));document.getElementById("preview-data").click()',
  );
  await until(
    'document.getElementById("status").textContent.includes("Data preview ready")',
    15,
  );
  assert.equal(
    await evaluate(
      'document.querySelectorAll("#data-preview [aria-invalid=true]").length',
    ),
    1,
  );
  await evaluate(
    'const cell=document.querySelector("#data-preview [aria-invalid=true]");cell.value="3";cell.dispatchEvent(new Event("input",{bubbles:true}));document.getElementById("fit").click()',
  );
  assert.match(
    await evaluate('document.getElementById("status").textContent'),
    /Apply table edits/,
  );
  await evaluate('document.getElementById("apply-data").click()');
  await until(
    'document.getElementById("status").textContent.includes("Data preview ready")',
    15,
  );
  assert.equal(
    await evaluate(
      'document.querySelectorAll("#data-preview [aria-invalid=true]").length',
    ),
    0,
  );
  // Bounds, fixed parameters, units and multiple starts survive a session roundtrip.
  await evaluate(
    'document.getElementById("x-label").value="Time";document.getElementById("x-unit").value="s";document.querySelectorAll("#models input[type=checkbox]").forEach(el=>el.checked=el.value==="linear");document.getElementById("config-model").value="linear";document.getElementById("config-model").dispatchEvent(new Event("change"));document.querySelector("[data-parameter=intercept][data-setting=initial]").value="1";document.querySelector("[data-parameter=intercept][data-setting=fixed]").checked=true;document.querySelector("[data-parameter=slope][data-setting=lower]").value="0";document.querySelector("[data-parameter=slope][data-setting=upper]").value="3";document.getElementById("config-starts").value="3";document.getElementById("config-starts").dispatchEvent(new Event("input",{bubbles:true}));document.getElementById("fit").click()',
  );
  await until(
    'document.getElementById("status").textContent.includes("Fit complete")',
    30,
  );
  assert.equal(
    await evaluate('document.getElementById("plot").layout.xaxis.title.text'),
    "Time (s)",
  );
  await evaluate(
    'document.getElementById("tab-session").click();document.getElementById("save-session").click()',
  );
  await until(
    'document.getElementById("session-status").textContent.includes("Session saved")',
    10,
  );
  const sessionFile = join(downloads, "curfew-session.json");
  for (let i = 0; i < 100; i++) {
    try {
      JSON.parse(await readFile(sessionFile, "utf8"));
      break;
    } catch {
      await sleep(100);
    }
  }
  const savedSession = JSON.parse(await readFile(sessionFile, "utf8"));
  assert.equal(
    savedSession.settings.request.model_options.linear.fixed.intercept,
    1,
  );
  assert.equal(savedSession.results.results[0].dof, 4);
  assert.equal(savedSession.results.results[0].start_diagnostics.length, 3);
  assert(savedSession.provenance.runtime.scipy);
  await evaluate('document.getElementById("sample").click()');
  const sessionDOM = await call("DOM.getDocument");
  const sessionInput = await call("DOM.querySelector", {
    nodeId: sessionDOM.root.nodeId,
    selector: "#load-session",
  });
  await call("DOM.setFileInputFiles", {
    nodeId: sessionInput.nodeId,
    files: [sessionFile],
  });
  await until(
    'document.getElementById("session-status").textContent.includes("Session restored")',
    15,
  );
  assert.equal(await evaluate('document.getElementById("x-unit").value'), "s");
  assert.equal(
    await evaluate('document.getElementById("plot").layout.xaxis.title.text'),
    "Time (s)",
  );
  const restoredData = await evaluate('document.getElementById("data").value');
  const malformed = join(temporary, "bad-session.json");
  await writeFile(
    malformed,
    JSON.stringify({ ...savedSession, schema_version: 99 }),
  );
  await call("DOM.setFileInputFiles", {
    nodeId: sessionInput.nodeId,
    files: [malformed],
  });
  await until(
    'document.getElementById("session-status").textContent.includes("Invalid session")',
    10,
  );
  assert.equal(
    await evaluate('document.getElementById("data").value'),
    restoredData,
  );
  assert.equal(
    await evaluate('document.querySelectorAll(".result").length'),
    1,
  );
  await call("Emulation.setDeviceMetricsOverride", {
    width: 390,
    height: 844,
    deviceScaleFactor: 1,
    mobile: true,
  });
  await sleep(500);
  assert(
    await evaluate("document.documentElement.scrollWidth <= innerWidth"),
    "Mobile page overflows",
  );
  await call("Page.navigate", { url: "http://127.0.0.1:18883/dist/" });
  await until(
    'document.getElementById("status")?.textContent.includes("Fit complete")',
  );
  await sleep(500);
  assert(await evaluate("document.documentElement.scrollWidth <= innerWidth"));
  if (process.env.SCREENSHOT) {
    const result = await call("Page.captureScreenshot", {
      format: "png",
      captureBeyondViewport: true,
    });
    await writeFile(process.env.SCREENSHOT, Buffer.from(result.data, "base64"));
  }
  console.log(
    "Browser checks passed: project subpath, Pyodide/SciPy fit, plots, exports, invalid data, recovery, mobile layout.",
  );
} finally {
  socket?.close();
  browser.kill();
  server.kill();
  await sleep(500);
  await rm(temporary, { recursive: true, force: true });
}
