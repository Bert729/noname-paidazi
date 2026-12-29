import { existsSync, readFileSync, readdirSync } from "node:fs";

// 源码版直接使用项目的武将目录。免安装版只携带打包时生成的公开数据。
async function loadCatalog() {
	const script = new URL("../../../../scripts/roster/catalog.js", import.meta.url);
	if (!existsSync(script)) return JSON.parse(readFileSync(new URL("./catalog.json", import.meta.url), "utf8"));
	const { packs, rows } = await import(script.href);
	const files = new Set(readdirSync(new URL("../../../../apps/core/image/character/", import.meta.url)));
	const names = {},
		byPack = {},
		portraits = {};
	for (const { id, pack, name, img, sex, isUnseen } of rows) {
		if (isUnseen) continue;
		names[id] = name;
		(byPack[pack] ??= []).push(id);
		const file = img?.match(/^image\/character\/([\p{L}\d_]+\.(?:jpg|svg))$/u)?.[1] || id + ".jpg";
		if (!files.has(file)) portraits[id] = "default_silhouette_" + (sex === "female" ? "female" : "male") + ".jpg";
		else if (file !== id + ".jpg") portraits[id] = file;
	}
	return { packs, names, byPack, portraits };
}

export const catalog = await loadCatalog();
export const characters = Object.keys(catalog.byPack);
export const portraitFile = id => catalog.portraits[id] || id + ".jpg";
