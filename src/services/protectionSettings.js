const PREFIX = 'guild:';
const DEFAULTS = {
  antinuke: { enabled: false, windowMs: 10000, threshold: 3 },
  antiraid: { enabled: false, windowMs: 10000, threshold: 8 },
  antiinvite: { enabled: false },
  antispam: { enabled: false, windowMs: 8000, threshold: 5, timeoutMs: 300000 },
};

export async function getProtectionSettings(client, guildId) {
  const saved = await client.db.get(`${PREFIX}${guildId}:protection`, {});
  return Object.fromEntries(Object.entries(DEFAULTS).map(([name, defaults]) => [
    name, { ...defaults, ...(saved?.[name] || {}) },
  ]));
}

export async function updateProtectionSettings(client, guildId, name, patch) {
  const all = await getProtectionSettings(client, guildId);
  if (!Object.hasOwn(DEFAULTS, name)) throw new Error('Unknown protection feature.');
  all[name] = { ...all[name], ...patch };
  await client.db.set(`${PREFIX}${guildId}:protection`, all);
  return all[name];
}

export function protectionDefaults() {
  return structuredClone(DEFAULTS);
}
