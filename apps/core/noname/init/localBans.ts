import { allowed } from "./identityPool.js";
import menuBans from "./local-bans.json";

/** 根据比赛参考名单生成初始禁将，之后交给原生菜单编辑。 */
export function referenceBans(packs: Record<string, object>) {
	const ids = new Set(menuBans.common);
	for (const pack of Object.values(packs)) {
		for (const id of Object.keys(pack)) {
			if (!id.startsWith("gz_")) ids.add(id);
		}
	}
	return [...ids].filter(id => !allowed.has(id));
}

/**
 * 旧存档只记录玩家追加的禁将，首次升级时与原默认值合并一次。
 * 此后保存的是完整禁将列表，包括玩家主动清空后的空数组。
 */
export async function applyLocalBans(settings: Record<string, any>, packs: Record<string, object>, save: (key: string, value: unknown) => Promise<unknown>) {
	const common = referenceBans(packs);
	const national = [...new Set([...common, ...menuBans.guozhan, ...Object.keys(packs.mode_guozhan || {}).filter(id => !id.startsWith("gz_shibing"))])];
	for (const mode of settings.all.stockmode) {
		if (mode === "connect") continue;
		const defaults = mode === "guozhan" ? national : common;
		for (const key of [`${mode}_banned`, `connect_${mode}_banned`]) {
			const previous = settings[key];
			if (!Array.isArray(previous)) settings[key] = defaults.slice();
			else if (!settings.localEditablePools) await save(key, [...new Set([...previous, ...defaults])]);
		}
	}
	if (!settings.localEditablePools) await save("localEditablePools", true);
	settings.banned = settings[`${settings.mode}_banned`] || [];
}
