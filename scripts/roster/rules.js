import { readFileSync } from "node:fs";
import { root, rows } from "./catalog.js";
import { national } from "./guozhan.js";

// 这里的名称和顺序来自比赛表。空编号保留原位置，等待确认，不参与抽将。
export const table = JSON.parse(readFileSync(new URL("noname/init/local-whitelist.json", root), "utf8"));
export const allRows = [...rows, ...national];
const roster = new Map(allRows.map(row => [row.id, row]));
export const available = [];
export const pending = [];
for (const [group, entries] of Object.entries(table)) {
	for (const [label, id] of Object.entries(entries)) {
		if (!id) {
			pending.push(label);
			continue;
		}
		const row = roster.get(id);
		if (!row || row.isUnseen || row.source) throw new Error("白名单编号无效或重复 " + id);
		row.source = group;
		row.label = label;
		row.scope = group === "同名替换" ? "同名替换" : label.includes("仅主") ? "仅主" : group === "常备主" ? "常备主" : "常规";
		row.reason = "";
		available.push(row);
	}
}
export const banned = allRows.filter(row => !row.source);
for (const row of banned) {
	row.reason = "名单外";
	row.scope = "禁用";
	row.note = "不在比赛白名单内";
}
