import { readFileSync, readdirSync } from "node:fs";
import vm from "node:vm";
import { root, byID, translations } from "./catalog.js";
import { guozhan } from "../../apps/core/mode/guozhan/src/info/rank.js";

const dir = new URL("mode/guozhan/src/", root);
const read = name => readFileSync(new URL(name + ".js", dir), "utf8");
const parts = ["rest", "normal", "zhen", "shi", "bian", "quan", "jiubian", "zifeng", "yingbian", "wushuang"];
const pool = {};
const text = {};
const files = {};
const context = {
	_status: { connectMode: false },
	lib: {
		element: {
			Character: class {
				constructor(data) {
					Object.assign(this, data);
				}
			},
		},
	},
	get: { config: () => false },
};

// 按国战入口的覆盖顺序读取默认技能，跳过占位士兵。
for (const part of parts) {
	const file = "character/" + part;
	const src = read(file)
		.replace(/^import .*;$/gm, "")
		.replace("export default", "const data =")
		.replaceAll("export const", "const");
	const { data, sort } = vm.runInNewContext(src + "\n;({ data, sort:typeof sort==='string'?sort:'' })", { ...context }, { filename: file });
	Object.assign(pool, data);
	files[part] = data;
	files[part + "Sort"] = sort;
	const tr = read(part === "rest" ? "translate/rest" : "translate/character/" + part);
	for (const [, key, value] of tr.matchAll(/^\s*([\w\u00c0-\u024F]+):\s*"([^"\n]*)",/gm)) text[key] = value;
	const match = tr.match(/export const sort = \["(.*?)", "(.*?)"\]/);
	if (match) text[match[1]] = match[2];
}
const groups = vm.runInNewContext(
	read("character/sort")
		.replace(/^import .*;$/gm, "")
		.replace("export default", "const groups =") + "\n groups",
	files
);
for (const file of readdirSync(new URL("translate/skill/character/", dir)).filter(f => f.endsWith(".js"))) {
	const code = read("translate/skill/character/" + file.slice(0, -3));
	for (const [, key, value] of code.matchAll(/^\s*([\w\u00c0-\u024F]+):\s*"([^"\n]*)",/gm)) text[key] = value;
}
const labels = { gz_sunchen: "孙綝", gz_wenqin: "文钦", gz_pengyang: "彭羕", gz_dongzhao: "董昭", gz_re_lvbu: "界吕布", gz_sp_duyu: "手杀杜预", gz_mb_luxun: "手杀陆逊", gz_sb_lvbu: "吕布（野心家）", gz_pot_weiyan: "魏延（野心家）" };
export const national = Object.entries(pool).map(([id, data]) => {
	const sub = Object.keys(groups).find(k => groups[k].includes(id)) || "";
	const base = id.slice(3);
	const fallback = (byID.get(base)?.name || translations[base] || id).replace(/^(手杀|旧|战役篇|界|OL|TW)/, "");
	const name = labels[id] || text[id] || fallback;
	const skillNames = data.skills.map(k => text[k] || translations[k] || translations[k.replace(/^gz_?|^fake/, "")] || k);
	const rank = Object.keys(guozhan).find(k => guozhan[k].includes(id));
	return { id, pack: "guozhan", sub, set: text[sub] || sub, ...data, name, rank, skillNames };
});
