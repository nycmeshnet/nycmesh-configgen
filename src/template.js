import Mustache from "mustache";

export async function prepareTemplate(content, loadPartial) {
  const tags = new Set();
  const partials = Object.create(null);
  const visiting = new Set();

  await collect(Mustache.parse(content));
  return { tags: [...tags], partials };

  async function collect(tokens) {
    for (const [type, name, , , children] of tokens) {
      if (type === "name" || type === "&") tags.add(name);
      if (type === "#" || type === "^") await collect(children);
      if (type !== ">") continue;

      if (visiting.has(name)) {
        throw new Error(`Circular partial include "${[...visiting, name].join(" → ")}".`);
      }
      if (name in partials) continue;

      let partial;
      try {
        partial = await loadPartial(name);
      } catch {
        throw new Error(`Could not load partial "${name}".`);
      }
      if (partial === undefined) throw new Error(`Missing partial "${name}".`);

      partials[name] = partial;
      visiting.add(name);
      await collect(Mustache.parse(partial));
      visiting.delete(name);
    }
  }
}
