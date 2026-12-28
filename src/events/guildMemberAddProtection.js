import { Events, EmbedBuilder } from 'discord.js';
import { getProtectionSettings } from '../services/protectionSettings.js';

export default {
  name: Events.GuildMemberAdd,
  async execute(member, client) {
    const settings = (await getProtectionSettings(client, member.guild.id)).antiraid;
    if (!settings.enabled) return;
    const now = Date.now();
    const key = `pluto:antiraid:joins:${member.guild.id}`;
    const joins = (await client.db.get(key, [])).filter((time) => now - time < settings.windowMs);
    joins.push(now);
    await client.db.set(key, joins);
    if (joins.length !== settings.threshold) return;
    const channelId = (await client.db.get(`guild:${member.guild.id}:config`, {}))?.logging?.channels?.audit;
    const channel = (channelId ? await client.channels.fetch(channelId).catch(() => null) : null) || member.guild.systemChannel;
    if (!channel?.isTextBased()) return;
    await channel.send({ embeds: [new EmbedBuilder()
      .setColor(0xF9A8D4)
      .setTitle('Potential Join Raid Detected')
      .setDescription(`Pluto detected **${joins.length} members** joining within ${settings.windowMs / 1000} seconds.\n\nThis is an alert only. Review recent joins and take action if necessary.`)
      .setTimestamp()] }).catch(() => {});
  },
};
