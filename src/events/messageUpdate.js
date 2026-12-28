import { Events } from 'discord.js';
import { logEvent, EVENT_TYPES } from '../services/loggingService.js';
import { logger } from '../utils/logger.js';
import { formatLogLine } from '../utils/logging/logEmbeds.js';

const MAX_LOGGED_EDIT_CONTENT_LENGTH = 512;

export default {
  name: Events.MessageUpdate,
  once: false,

  async execute(oldMessage, newMessage) {
    try {
      if (!newMessage.guild) return;

      if (oldMessage.partial) {
        oldMessage = await oldMessage.fetch().catch(() => oldMessage);
      }
      if (newMessage.partial) {
        newMessage = await newMessage.fetch().catch(() => newMessage);
      }
      if (newMessage.author?.bot) return;

      const oldContent = oldMessage.content || '';
      const newContent = newMessage.content || '';
      const oldAttachments = [...(oldMessage.attachments?.values() || [])].map((item) => `${item.name || 'Attachment'} (${item.url})`).join('\n');
      const newAttachments = [...(newMessage.attachments?.values() || [])].map((item) => `${item.name || 'Attachment'} (${item.url})`).join('\n');
      if (oldContent === newContent && oldAttachments === newAttachments) return;

      const metaLines = [
        formatLogLine('Channel', newMessage.channel ? `${newMessage.channel.name} ${newMessage.channel.toString()}` : 'Unknown'),
        formatLogLine('Message ID', `\`${newMessage.id}\``),
        formatLogLine('Message author', newMessage.author ? newMessage.author.toString() : 'Unknown'),
        formatLogLine('Message created', `<t:${Math.floor(newMessage.createdTimestamp / 1000)}:R>`),
      ];

      const oldContentDisplay = oldContent || '*(No text content)*';
      const newContentDisplay = newContent || '*(No text content)*';
      const oldContentTruncated = oldContentDisplay.length > MAX_LOGGED_EDIT_CONTENT_LENGTH
        ? `${oldContentDisplay.substring(0, MAX_LOGGED_EDIT_CONTENT_LENGTH - 3)}...`
        : oldContentDisplay;
      const newContentTruncated = newContentDisplay.length > MAX_LOGGED_EDIT_CONTENT_LENGTH
        ? `${newContentDisplay.substring(0, MAX_LOGGED_EDIT_CONTENT_LENGTH - 3)}...`
        : newContentDisplay;

      await logEvent({
        client: newMessage.client,
        guildId: newMessage.guild.id,
        eventType: EVENT_TYPES.MESSAGE_EDIT,
        data: {
          title: 'Message edited',
          lines: metaLines,
          quoted: true,
          fields: [
            { name: 'Before', value: oldContentTruncated, inline: true },
            { name: 'After', value: newContentTruncated, inline: true },
            ...(oldAttachments !== newAttachments ? [
              { name: 'Attachments before', value: oldAttachments.slice(0, 1024) || '*(None)*', inline: false },
              { name: 'Attachments after', value: newAttachments.slice(0, 1024) || '*(None)*', inline: false },
            ] : []),
          ],
          userId: newMessage.author?.id,
          channelId: newMessage.channel.id,
        }
      });

    } catch (error) {
      logger.error('Error in messageUpdate event:', error);
    }
  }
};
