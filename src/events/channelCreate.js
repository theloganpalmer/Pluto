import { Events } from 'discord.js';
import { getGuildConfig } from '../services/config/guildConfig.js';
import { applyVerificationChannelLock } from '../services/verificationAccessService.js';
import { logger } from '../utils/logger.js';

export default {
  name: Events.ChannelCreate,
  once: false,
  async execute(channel, client) {
    if (!channel.guild) return;

    try {
      const config = await getGuildConfig(client, channel.guild.id);
      const verification = config?.verification;
      if (!verification?.enabled || !verification?.lockdownEnabled) return;

      await applyVerificationChannelLock(channel, verification);
      logger.info('Applied verification access lock to newly created channel', {
        guildId: channel.guild.id,
        channelId: channel.id,
      });
    } catch (error) {
      logger.error('Failed to apply verification access lock to new channel', {
        guildId: channel.guild.id,
        channelId: channel.id,
        error: error.message,
      });
    }
  },
};
