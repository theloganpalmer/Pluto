import { PermissionFlagsBits, ChannelType } from 'discord.js';

const LOCK_REASON = 'Pluto verification access gate';

export async function applyVerificationChannelLock(channel, verification) {
  if (!channel?.guild || !verification?.roleId) return false;

  const isVerificationChannel = channel.id === verification.channelId;
  await channel.permissionOverwrites.edit(
    channel.guild.roles.everyone,
    {
      [PermissionFlagsBits.ViewChannel]: isVerificationChannel ? true : false,
      ...(isVerificationChannel
        ? { [PermissionFlagsBits.ReadMessageHistory]: true }
        : {}),
    },
    { reason: LOCK_REASON }
  );

  const verifiedRole = channel.guild.roles.cache.get(verification.roleId);
  if (verifiedRole) {
    await channel.permissionOverwrites.edit(
      verifiedRole,
      { [PermissionFlagsBits.ViewChannel]: true },
      { reason: LOCK_REASON }
    );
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
