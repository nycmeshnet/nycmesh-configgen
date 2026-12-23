import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { TextDecoder } from "util";
import App from "./App";
import { prepareTemplate, renderConfig } from "./template";

jest.mock("highlight.js", () => ({
  registerLanguage: jest.fn(),
  highlightElement: jest.fn(),
}));

const repo = "https://api.github.com/repos/nycmeshnet/nycmesh-configs";
const blob = (text) => ({ content: Buffer.from(text).toString("base64").replace(/.{8}/g, "$&\n") });
const tree = (...entries) => ({ tree: entries });
const dir = (path, url) => ({ path, url, type: "tree" });
const file = (path, url) => ({ path, url, type: "blob" });
const query = (selector) => document.querySelector(selector);
const button = () => query('input[type="submit"]');
let root, responses;

beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  global.TextDecoder = TextDecoder;
  window.history.replaceState(null, "", "/");
  window.URL.createObjectURL = jest.fn(() => "blob:config");
  jest.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  root = createRoot(document.body.appendChild(document.createElement("div")));
  responses = new Map([
    [repo + "/tags", [{ name: "v2" }, { name: "v1" }]],
    [repo + "/git/trees/v2", tree(dir("_partials", "partials"), dir("Omni", "omni"))],
    [repo + "/git/trees/v1", tree(dir("Omni", "old"))],
    ["old", tree(file("legacy.tmpl", "legacy"))],
    ["legacy", blob("# Legacy\n")],
    ["omni", tree(file("omni.tmpl", "template"), file("solo.tmpl", "solo"), file("xtmpl", "ignored"))],
    ["solo", blob("# Solo\n")],
    ["template", blob("# Réseau\n{{> setup}}\n{{> route}}\n")],
    ["partials", tree(file("setup.rsc", "setup"), file("route.rsc", "route"), file("unused.rsc", "unused"))],
    ["setup", blob("# Clé\n{{> route}}\n")],
    ["route", blob("/ip address add address={{address}}\n")],
  ]);
  global.fetch = jest.fn(async (url) => ({
    status: responses.has(url) ? 200 : 503,
    json: async () => responses.get(url),
  }));
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.replaceChildren();
  jest.restoreAllMocks();
});

const mount = () => act(async () => root.render(<App />));
const submit = () => act(async () => {
  query("form").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
});

async function select(index, value) {
  const element = document.querySelectorAll("select")[index];
  await act(async () => {
    element.value = value;
    element.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

test("renders nested snippets as separate lines in the preview and download", async () => {
  await mount();
  const device = document.querySelectorAll("select")[1];
  expect([...device.options].map((option) => option.value)).toEqual(["Omni"]);
  expect(document.querySelectorAll("input[required]")).toHaveLength(1);
  const input = query("input[required]");
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    setter.call(input, "192.0.2.1/31");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const expected = "# Réseau\n# Clé\n" + "/ip address add address=192.0.2.1/31\n".repeat(2);
  expect(query("code").textContent).toBe(expected);
  await submit();
  const downloaded = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsText(window.URL.createObjectURL.mock.calls[0][0]);
  });
  expect(downloaded).toBe(expected);
  expect(fetch.mock.calls.filter(([url]) => url === "route")).toHaveLength(1);
  expect(fetch).not.toHaveBeenCalledWith("unused");
});

test.each([
  ["setup", blob("{{> missing}}\n"), '"missing"'],
  ["setup", blob("{{> setup}}\n"), "Circular partial include"],
  ["setup", blob("# no line ending"), 'final newline to "setup.rsc"'],
  ["setup", { content: "/w==" }, '"setup"'],
  ["template", { content: "/w==" }, "omni.tmpl"],
])("blocks a bad %s and isolates the error (%#)", async (url, value, message) => {
  responses.set(url, value);
  await mount();
  expect(query('[role="alert"]').textContent).toContain(message);
  expect(query("code")).toBeNull();
  expect(button().disabled).toBe(true);
  await submit();
  expect(window.URL.createObjectURL).not.toHaveBeenCalled();
  await select(2, "solo.tmpl");
  expect(button().disabled).toBe(false);
});

test.each(["partials", "setup"])("loads on demand and retries failed requests for %s", async (url) => {
  window.history.replaceState(null, "", "/?template=solo.tmpl");
  const original = responses.get(url);
  responses.delete(url);
  await mount();
  expect(query("code").textContent).toBe("# Solo\n");
  expect(fetch).not.toHaveBeenCalledWith("partials");
  expect(fetch).not.toHaveBeenCalledWith("ignored");
  await select(2, "omni.tmpl");
  expect(query('[role="alert"]').textContent).toBe('Could not load partial "setup".');
  expect(button().disabled).toBe(true);
  await select(2, "solo.tmpl");
  responses.set(url, original);
  await select(2, "omni.tmpl");
  expect(query("code").textContent).toContain("# Clé");
});

test("blocks a pending download and ignores a late partial from an older selection", async () => {
  let finish;
  responses.set("setup", new Promise((resolve) => { finish = resolve; }));
  await mount();
  expect(query('[role="status"]')).not.toBeNull();
  expect(button().disabled).toBe(true);
  await submit();
  expect(window.URL.createObjectURL).not.toHaveBeenCalled();
  await select(0, "v1");
  await act(async () => finish(blob("# Late\n")));
  expect(query("code").textContent).toBe("# Legacy\n");
  expect(button().disabled).toBe(false);
});

test("does not require hidden fields, even when the same snippet occurs outside the section", async () => {
  const template = "{{#advanced}}{{hidden}}{{> route}}{{/advanced}}\n{{> route}}";
  const { tags } = await prepareTemplate(template, async () => "{{address}}");
  expect(tags).toEqual(["address"]);
});

test("allows inline snippets without a trailing newline", async () => {
  const template = "name=nn{{> number}}-omni\n";
  const { partials } = await prepareTemplate(template, async () => "321");
  expect(renderConfig(template, {}, partials)).toBe("name=nn321-omni\n");
});

test("preserves RouterOS values and leaves missing fields blank", () => {
  const value = '10.70.253.200/31 A&B a=b "mesh" Café';
  expect(renderConfig("{{value}}|{{zero}}|{{missing}}", { value, zero: 0 }))
    .toBe(value + "|0|");
});
