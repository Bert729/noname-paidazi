import { readFileSync } from "node:fs";
import vm from "node:vm";

export const root = new URL("../../apps/core/", import.meta.url);
const read = file => readFileSync(new URL(file, root), "utf8");
const window = {};
for (const file of ["game/package.js", "character/replace.js", "character/rank.js"]) {
	vm.runInNewContext(read(file), { window }, { filename: file });
}
export const packs = window.noname_package.character;
export const ranks = window.noname_character_rank;
export const families = window.noname_character_replace;
export const settings = JSON.parse(read("game/config.json"));
export const rows = [];
export const translations = {};
export const packNames = Object.keys(packs);
const raw = {};
const get = { poptip: value => (typeof value === "string" ? value : value.name || value.id || "") };

for (const pack of packNames) {
	const dir = "character/" + pack + "/";
	const characters = (await import(new URL(dir + "character.js", root))).default;
	const { characterSort, characterSortTranslate } = await import(new URL(dir + "sort.js", root));
	const filename = dir + "translate.js";
	const code = read(filename)
		.replace(/^import .*;$/gm, "")
		.replace(/export default (\w+);/, "$1;");
	const values = vm.runInNewContext(code, { get, lib: { assetURL: "" } }, { filename });
	raw[pack] = Object.fromEntries(
		Object.entries(Object.getOwnPropertyDescriptors(values))
			.filter(([, desc]) => typeof desc.value === "string")
			.map(([key, desc]) => [key, desc.value])
	);
	Object.assign(translations, raw[pack]);
	for (const [id, character] of Object.entries(characters)) {
		const sub = Object.keys(characterSort).find(group => characterSort[group].includes(id)) || "";
		const rank = Object.keys(ranks).find(key => Array.isArray(ranks[key]) && ranks[key].includes(id));
		rows.push({ id, pack, sub, set: characterSortTranslate[sub] || "", rank, ...character });
	}
}

export const byID = new Map();
translations.std_nanhualaoxian = "标南华老仙";
for (const row of rows) {
	const { id, pack } = row;
	row.name = raw[pack][id] || translations[id] || id;
	row.prefix = raw[pack][id + "_prefix"] || translations[id + "_prefix"] || "";
	row.skillNames = (row.skills || []).map(skill => raw[pack][skill] || translations[skill] || skill);
	if (byID.has(id)) throw new Error("重复武将 " + id);
	byID.set(id, row);
}
