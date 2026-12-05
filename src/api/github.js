const REPO_BASE = "https://api.github.com/repos/nycmeshnet/nycmesh-configs";

export async function fetchVersions() {
	const tags = await get(REPO_BASE + "/tags");
	return tags.map((t) => t.name);
}

export async function fetchVersionConfig(version) {
	if (!version) {
		throw new Error("Missing version");
	}
	const { tree } = await get(REPO_BASE + "/git/trees/" + version);
	const directories = tree.filter((item) => item.type === "tree");
	const partialsDirectory = directories.find(({ path }) => path === "_partials");
	const devices = directories
		.filter(({ path }) => path !== "_partials")
		.map(({ path, url }) => ({ name: path, url }));

	const partials = await fetchPartials(partialsDirectory?.url);
	return { devices, partials };
}

async function fetchPartials(url) {
	const partials = Object.create(null);
	if (!url) return partials;

	const { tree } = await get(url);
	const files = tree.filter(
		({ path, type }) => type === "blob" && path.endsWith(".rsc")
	);
	const decoder = new TextDecoder();
	await Promise.all(
		files.map(async ({ path, url }) => {
			const { content } = await get(url);
			const bytes = Uint8Array.from(atob(content), (byte) => byte.charCodeAt(0));
			partials[path.slice(0, -4)] = decoder.decode(bytes);
		})
	);
	return partials;
}

export async function fetchTemplates(version, device) {
	if (!device || !version) {
		throw new Error("Missing device or version");
	}

	const { tree } = await get(device.url);
	const templateItems = tree.filter((item) => item.path.match(/.tmpl$/));
	// const metadataItems = tree.filter((item) => item.path === "meta.json");

	return Promise.all(
		templateItems.map(({ url, path }) =>
			get(url).then(({ content }) => ({
				name: path,
				content: atob(content),
			}))
		)
	);
}

async function get(url) {
	const response = await fetch(url);
	if (response.status !== 200) {
		const error = "GitHub request failed!";
		alert(error);
		throw new Error(error);
	}
	return response.json();
}
