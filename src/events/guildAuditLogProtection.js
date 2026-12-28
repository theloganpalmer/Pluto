import { Events, AuditLogEvent, EmbedBuilder } from 'discord.js';
import { getProtectionSettings } from '../services/protectionSettings.js';

const WATCHED = new Set([
  AuditLogEvent.ChannelCreate, AuditLogEvent.ChannelDelete, AuditLogEvent.ChannelUpdate,
  AuditLogEvent.RoleCreate, AuditLogEvent.RoleDelete, AuditLogEvent.RoleUpdate,
  AuditLogEvent.WebhookCreate, AuditLogEvent.WebhookDelete, AuditLogEvent.WebhookUpdate,
  AuditLogEvent.MemberBanAdd, AuditLogEvent.BotAdd, AuditLogEvent.MemberKick,
]);

export default {
  name: Events.GuildAuditLogEntryCreate,
  async execute(entry, guild, client) {
    const settings = (await getProtectionSettings(client, guild.id)).antinuke;
    if (!settings.enabled || !WATCHED.has(entry.action) || !entry.executorId) return;
    if (entry.executorId === client.user.id || entry.executorId === guild.ownerId) return;
    const key = `pluto:antinuke:actions:${guild.id}:${entry.executorId}`;
    const now = Date.now();
    const actions = (await client.db.get(key, [])).filter((time) => now - time < settings.windowMs);
    actions.push(now);
    await client.db.set(key, actions);
    if (actions.length !== settings.threshold) return;
    const config = await client.db.get(`guild:${guild.id}:config`, {});
    const channelId = config?.logging?.channels?.audit || config?.logChannelId;
    const channel = channelId ? await client.channels.fetch(channelId).catch(() => null) : guild.systemChannel;
    if (!channel?.isTextBased()) return;
    await channel.send({ embeds: [new EmbedBuilder()
      .setColor(0xFB7185)
      .setTitle('Potential Nuke Activity Detected')
      .setDescription(`<@${entry.executorId}> triggered **${actions.length} monitored administrative actions** within ${settings.windowMs / 1000} seconds.\n\nPluto has alerted staff but has not automatically punished the administrator. Review the server audit log immediately.`)
      .addFields({ name: 'Latest action', value: String(entry.action).slice(0, 100) })
      .setTimestamp()] }).catch(() => {});
  },
};
