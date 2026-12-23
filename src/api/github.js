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

function createPartialLoader(directoryUrl) {
	const requests = new Map();

	// Tree and blob URLs are immutable. Evict failures so a retry can succeed.
	function read(url) {
		if (!requests.has(url)) {
			requests.set(url, get(url, { alertOnError: false }).catch((error) => {
				requests.delete(url);
				throw error;
			}));
		}
		return requests.get(url);
	}

	return async function loadPartial(name) {
		if (!directoryUrl) return;
		const { tree } = await read(directoryUrl);
		const file = tree.find(
			({ path, type }) => type === "blob" && path === name + ".rsc"
		);
		if (file) return decodeBase64((await read(file.url)).content);
	};
}

export async function fetchTemplates(version, device) {
	if (!device || !version) {
		throw new Error("Missing device or version");
	}

	const { tree } = await get(device.url);
	const templateItems = tree.filter((item) => item.path.match(/\.tmpl$/));
	// const metadataItems = tree.filter((item) => item.path === "meta.json");

	return Promise.all(
		templateItems.map(({ url, path }) =>
			get(url).then(({ content }) => {
				try {
					return { name: path, content: decodeBase64(content) };
				} catch {
					return { name: path, error: `Could not decode UTF-8 in "${path}".` };
				}
			})
		)
	);
}

// GitHub returns base64 of the file's UTF-8 bytes; atob alone gives Latin-1.
function decodeBase64(content) {
	const bytes = Uint8Array.from(atob(content), (c) => c.charCodeAt(0));
	return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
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
