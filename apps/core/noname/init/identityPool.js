import table from "./local-whitelist.json";

// 比赛名单是初始将池，之后按玩家设置选将。发将规则独立开关。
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
 * 优先取同名的主版本，保留玩家单独启用的替换版本。常备主选完后，除仅主外回到普通将池。
 * @param {string[]} names
 * @param {Record<string, string[]>} families
 */
export function contestGroups(names, families) {
	const lords = [];
	const general = [];
	const remaining = [];
	for (const name of names) {
		const versions = families[name]?.length ? families[name] : [name];
		const primary = versions.find(id => !substitutes.has(id)) || versions[0];
		(reserve.has(primary) ? lords : general).push(name);
		if (!lordOnly.has(primary)) remaining.push(name);
	}
	return { lords, general, remaining };
}
