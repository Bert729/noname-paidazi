import table from "./local-whitelist.json";

// 比赛表按版本编号准入。分组先于“主公技”标签，例如界孙坚属于常规将。
export const allowed = new Set(
	Object.values(table)
		.flatMap(group => Object.values(group))
		.filter(Boolean)
);
const reserve = new Set(Object.values(table.常备主));
export const substitutes = new Set(Object.values(table.同名替换));
export const lordOnly = new Set(
	Object.entries(table.常备主)
		.filter(([name]) => name.includes("仅主"))
		.map(([, id]) => id)
);
export const choiceCount = { zhu: 6, fan: 7, zhong: 8, nei: 9 };

/**
 * 传入的是引擎同名分组编号（例如 zhaoyun），不能直接当作武将编号。
 * 蓝色版本只允许随同名的主版本出现。常备主选完后，除仅主外回到普通将池。
 * @param {string[]} names
 * @param {Record<string, string[]>} families
 */
export function contestGroups(names, families) {
	const lords = [];
	const general = [];
	const remaining = [];
	for (const name of names) {
		const versions = families[name]?.length ? families[name] : [name];
		const primary = versions.find(id => allowed.has(id) && !substitutes.has(id));
		if (!primary) continue;
		(reserve.has(primary) ? lords : general).push(name);
		if (!lordOnly.has(primary)) remaining.push(name);
	}
	return { lords, general, remaining };
}
