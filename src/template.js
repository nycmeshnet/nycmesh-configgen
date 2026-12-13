import Mustache from "mustache";
import { RENDER_CONFIG } from "./inputs.js";

export function renderConfig(template, tags, partials) {
  return Mustache.render(template, tags, partials, RENDER_CONFIG);
}

export async function prepareTemplate(content, loadPartial) {
  const tags = new Set();
  const partials = Object.create(null);
  const visiting = new Set();

  await collect(content, Mustache.parse(content));
  return { tags: [...tags], partials };

  async function collect(source, tokens, inSection = false) {
    for (const [type, name, start, end, children] of tokens) {
      // Fields inside conditional sections aren't required inputs.
      if (!inSection && (type === "name" || type === "&")) tags.add(name);
      if (type === "#" || type === "^") await collect(source, children, true);
      if (type !== ">") continue;
      if (visiting.has(name)) {
        throw new Error(`Circular partial include "${[...visiting, name].join(" → ")}".`);
      }
      if (!(name in partials)) {
        let text;
        try {
          text = await loadPartial(name);
        } catch {
          throw new Error(`Could not load partial "${name}".`);
        }
        if (text === undefined) throw new Error(`Missing partial "${name}".`);
        partials[name] = text;
      }

      const partial = partials[name];
      // Mustache strips the newline after standalone includes. Without one
      // in the file, two commands can join, or a comment can hide a command.
      if (
        partial && !partial.endsWith("\n") &&
        !source.slice(source.lastIndexOf("\n", start) + 1, start).trim() &&
        /^[ \t]*\r?\n/.test(source.slice(end))
      ) {
        throw new Error(`Add a final newline to "${name}.rsc".`);
      }

      visiting.add(name);
      await collect(partial, Mustache.parse(partial), inSection);
      visiting.delete(name);
    }
  }
}
