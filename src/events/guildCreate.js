import { Events, AuditLogEvent } from 'discord.js';
import { logger } from '../utils/logger.js';
import { getGuildConfig, setGuildConfig } from '../services/config/guildConfig.js';
import { registerGuildCommandsForGuild } from '../handlers/loaders/commandLoader.js';

export default {
  name: Events.GuildCreate,
  async execute(guild, client) {
    try {
      const blacklist = await client.db.get('pluto:intelligence:blacklist:' + guild.id, null);
      if (blacklist) {
        logger.warn('Pluto declined a blacklisted server and is leaving.', { guildId: guild.id, reason: blacklist.reason });
        await guild.leave();
        return;
      }
      const intelligenceKey = 'pluto:intelligence:guild:' + guild.id;
      const intelligence = await client.db.get(intelligenceKey, {});
      let inviterId = intelligence.inviterId || null;
      try {
        const audit = await guild.fetchAuditLogs({ type: AuditLogEvent.BotAdd, limit: 5 });
        const entry = audit.entries.find(item => item.target?.id === client.user.id && Date.now() - item.createdTimestamp < 10 * 60 * 1000);
        if (entry?.executorId) inviterId = entry.executorId;
      } catch (error) {
        logger.debug('Pluto could not read the server bot-add audit entry:', error.message);
      }
      await client.db.set(intelligenceKey, { ...intelligence, inviterId, joinedAt: intelligence.joinedAt || new Date().toISOString(), lastJoinedAt: new Date().toISOString(), serverName: guild.name, memberCount: guild.memberCount || null });
      logger.info('Bot joined guild', {
        event: 'guild.create',
        guildId: guild.id,
        guildName: guild.name,
        memberCount: guild.memberCount,
      });

      const config = await getGuildConfig(client, guild.id);
      await setGuildConfig(client, guild.id, config);
      await registerGuildCommandsForGuild(client, guild);
    } catch (error) {
      logger.error(`Error initializing guild ${guild?.id} on join:`, error);
    }
  },
};
