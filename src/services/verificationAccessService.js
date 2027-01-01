import { ChannelType } from 'discord.js';

const LOCK_REASON = 'Pluto verification access gate';

export async function applyVerificationChannelLock(channel, verification) {
  if (!channel?.guild) return false;
  const panels = Array.isArray(verification.panels) && verification.panels.length
    ? verification.panels.filter(panel => panel.enabled !== false)
    : (verification.roleId ? [verification] : []);
  if (!panels.length) return false;
  const isVerificationChannel = panels.some(panel => panel.channelId === channel.id);
  await channel.permissionOverwrites.edit(
    channel.guild.roles.everyone,
    {
      ViewChannel: isVerificationChannel ? true : false,
      ...(isVerificationChannel
        ? { ReadMessageHistory: true }
        : {}),
    },
    LOCK_REASON
  );

  for (const panel of panels) {
    const verifiedRole = channel.guild.roles.cache.get(panel.roleId);
    if (verifiedRole) {
      await channel.permissionOverwrites.edit(verifiedRole, { ViewChannel: true }, { reason: LOCK_REASON });
    }
  }

  return true;
}

export async function applyVerificationGuildLock(guild, verification) {
  const channels = [...guild.channels.cache.values()].sort((a, b) => {
    const aCategory = a.type === ChannelType.GuildCategory ? 0 : 1;
    const bCategory = b.type === ChannelType.GuildCategory ? 0 : 1;
    return aCategory - bCategory;
  });

  let updated = 0;
  for (const channel of channels) {
    await applyVerificationChannelLock(channel, verification);
    updated += 1;
  }
  return updated;
}
