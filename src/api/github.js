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

	return { devices, loadPartial: createPartialLoader(partialsDirectory?.url) };
}

function createPartialLoader(url) {
	let files;
	const contents = new Map();

	return async function loadPartial(name) {
		if (!url) return;

		if (!files) {
			files = get(url, { alertOnError: false })
				.then(({ tree }) => tree)
				.catch((error) => {
					files = undefined;
					throw error;
				});
		}

		const file = (await files).find(
			({ path, type }) => type === "blob" && path === name + ".rsc"
		);
		if (!file) return;

		if (!contents.has(name)) {
			const request = fetchPartial(file.url).catch((error) => {
				contents.delete(name);
				throw error;
			});
			contents.set(name, request);
		}
		return contents.get(name);
	};
}

async function fetchPartial(url) {
	const { content } = await get(url, { alertOnError: false });
	const bytes = Uint8Array.from(atob(content), (byte) => byte.charCodeAt(0));
	const decoder = new TextDecoder();
	return decoder.decode(bytes);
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

async function get(url, { alertOnError = true } = {}) {
	const response = await fetch(url);
	if (response.status !== 200) {
		const error = "GitHub request failed!";
		if (alertOnError) alert(error);
		throw new Error(error);
	}
	return response.json();
}
