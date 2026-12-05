import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { TextDecoder } from "util";
import App from "./App";

jest.mock("highlight.js", () => ({
  registerLanguage: jest.fn(),
  highlightElement: jest.fn(),
}));

const repo = "https://api.github.com/repos/nycmeshnet/nycmesh-configs";
const entry = (path, type, url) => ({ path, type, url });
const tree = (...entries) => ({ tree: entries });
const blob = (text) => ({ content: Buffer.from(text).toString("base64") });

let container;
let root;

beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  global.TextDecoder = TextDecoder;
  window.history.replaceState(null, "", "/");
  window.URL.createObjectURL = jest.fn(() => "blob:config");
  jest.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  jest.restoreAllMocks();
});

function mockGitHub(template, automation) {
  const responses = new Map([
    [repo + "/tags", [{ name: "v2" }, { name: "v1" }]],
    [repo + "/git/trees/v2", tree(
      entry("_partials", "tree", "partials"),
      entry("Omnitik5AC", "tree", "omni-v2")
    )],
    [repo + "/git/trees/v1", tree(entry("Omnitik5AC", "tree", "omni-v1"))],
    ["partials", tree(
      entry("automation.rsc", "blob", "automation"),
      entry("identity.rsc", "blob", "identity"),
      entry("unused.rsc", "blob", "unused")
    )],
    ["automation", blob(automation)],
    ["identity", blob("/system identity set name=nn{{nodenumber}}\n")],
    ["omni-v2", tree(
      entry("omni.rsc.tmpl", "blob", "template"),
      entry("standalone.rsc.tmpl", "blob", "standalone")
    )],
    ["template", blob(template)],
    ["standalone", blob("# Standalone config\n")],
    ["omni-v1", tree(entry("omni.rsc.tmpl", "blob", "legacy"))],
    ["legacy", blob("# Legacy config\n")],
  ]);
  global.fetch = jest.fn(async (url) => ({
    status: responses.has(url) ? 200 : 503,
    json: async () => responses.get(url),
  }));
  return responses;
}

function button() {
  return container.querySelector('input[type="submit"]');
}

async function selectOption(index, value) {
  const select = container.querySelectorAll("select")[index];
  await act(async () => {
    select.value = value;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

async function submit() {
  await act(async () => {
    container.querySelector("form").dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true })
    );
  });
}

test("uses nested partial fields and includes the same commands in the preview and download", async () => {
  mockGitHub("{{> automation}}\n{{> identity}}\n", "# Clé SSH\n{{> identity}}\n");
  await act(async () => root.render(<App />));

  const device = container.querySelectorAll("select")[1];
  expect([...device.options].map(({ value }) => value)).toEqual(["Omnitik5AC"]);
  const inputs = container.querySelectorAll("input[required]");
  expect(inputs).toHaveLength(1);
  expect(container.querySelector('label[for="nodenumber"]').textContent).toBe("network number");

  await act(async () => {
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    setValue.call(inputs[0], "321");
    inputs[0].dispatchEvent(new Event("input", { bubbles: true }));
  });
  const preview = container.querySelector("code").textContent;
  expect(preview).toBe("# Clé SSH\n/system identity set name=nn321\n/system identity set name=nn321\n");
  await submit();
  const config = window.URL.createObjectURL.mock.calls[0][0];
  const downloaded = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsText(config);
  });
  expect(downloaded).toBe(preview);

  expect(global.fetch.mock.calls.filter(([url]) => url === "identity")).toHaveLength(1);
  expect(global.fetch).not.toHaveBeenCalledWith("unused");

  await selectOption(0, "v1");
  expect(container.querySelector("code").textContent).toBe("# Legacy config\n");
  expect(button().disabled).toBe(false);
});

test("blocks rendering and download when an included partial is missing", async () => {
  mockGitHub("# Start\n{{> automation}}\n", "{{> missing}}\n");
  await act(async () => root.render(<App />));

  expect(container.querySelector('[role="alert"]').textContent).toContain('"missing"');
  expect(container.querySelector("code")).toBeNull();
  expect(button().disabled).toBe(true);
  await submit();
  expect(window.URL.createObjectURL).not.toHaveBeenCalled();
});

test("requests partials only for the selected template and isolates failures", async () => {
  const responses = mockGitHub("{{> automation}}\n", "");
  responses.delete("automation");
  window.history.replaceState(null, "", "/?template=standalone.rsc.tmpl");
  await act(async () => root.render(<App />));

  expect(container.querySelector("code").textContent).toBe("# Standalone config\n");
  expect(global.fetch).not.toHaveBeenCalledWith("partials");

  await selectOption(2, "omni.rsc.tmpl");
  expect(container.querySelector('[role="alert"]').textContent).toBe('Could not load partial "automation".');
  expect(button().disabled).toBe(true);
  expect(global.fetch).not.toHaveBeenCalledWith("unused");

  await selectOption(2, "standalone.rsc.tmpl");
  expect(container.querySelector("code").textContent).toBe("# Standalone config\n");
  expect(button().disabled).toBe(false);

  responses.set("automation", blob("# SSH setup\n"));
  await selectOption(2, "omni.rsc.tmpl");
  expect(container.querySelector("code").textContent).toBe("# SSH setup\n");
  expect(button().disabled).toBe(false);
});

test("reports circular partial includes", async () => {
  mockGitHub("{{> automation}}\n", "{{> automation}}\n");
  await act(async () => root.render(<App />));

  expect(container.querySelector('[role="alert"]').textContent).toContain("Circular partial include");
  expect(button().disabled).toBe(true);
});

test("keeps download disabled while a partial is loading", async () => {
  const responses = mockGitHub("{{> automation}}\n", "");
  let finishLoading;
  responses.set("automation", new Promise((resolve) => { finishLoading = resolve; }));
  await act(async () => root.render(<App />));

  expect(container.querySelector('[role="status"]')).not.toBeNull();
  expect(button().disabled).toBe(true);
  await submit();
  expect(window.URL.createObjectURL).not.toHaveBeenCalled();

  await act(async () => finishLoading(blob("# Loaded\n")));
  expect(container.querySelector("code").textContent).toBe("# Loaded\n");
  expect(button().disabled).toBe(false);
});
