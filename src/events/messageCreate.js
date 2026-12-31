import { Events } from 'discord.js';
import { logger } from '../utils/logger.js';
import { parsePrefixCommand } from '../utils/prefixParser.js';
import { supportsPrefixExecution, executePrefixCommand, resolvePrefixAccessKey } from '../utils/messageAdapter.js';
import { resolveCommandAlias, resolveSubcommandAlias } from '../config/commands/commandAliases.js';
import { getPrefixRestriction } from '../config/commands/prefixRestrictions.js';
import { getGuildConfig } from '../services/config/guildConfig.js';
import { getCommandPrefix, getBotMessage, isBotOwner, isCommandCategoryEnabled, isMaintenanceMode } from '../config/bot.js';
import { enforceAbuseProtection, formatCooldownDuration } from '../utils/abuseProtection.js';
import { createEmbed } from '../utils/embeds.js';
import { isCommandEnabled } from '../services/commandAccessService.js';
import { recordMemberMessage } from '../services/intelligenceMessageService.js';

const MESSAGE_XP_RATE_LIMIT_ATTEMPTS = 12;
const MESSAGE_XP_RATE_LIMIT_WINDOW_MS = 10000;

export default {
  name: Events.MessageCreate,
  async execute(message, client) {
    try {
      if (!message.guild) return;
      if (!message.author?.bot) {
        const key = 'pluto:intelligence:guild:' + message.guild.id;
        const current = await client.db.get(key, {});
        const now = Date.now();
        if (!current.lastActivityWriteAt || now - current.lastActivityWriteAt > 5 * 60 * 1000) {
          await client.db.set(key, { ...current, lastActiveAt: new Date(now).toISOString(), lastActivityWriteAt: now, serverName: message.guild.name });
        }
      }
      // Website support forum bridge: staff replies are mirrored to the ticket owner's private website chat.
      if (message.channel?.isThread?.() && message.channel.parentId === '1578616501080952854' && !message.author.bot) {
        const supportMember = message.member || await message.guild.members.fetch(message.author.id).catch(() => null);
        const staff = supportMember?.roles?.cache?.has('1578165025325973586');
        if (staff) {
          const body = String(message.content || '').trim();
          const ticketId = await client.db.get('pluto:website_support:thread:' + message.channel.id, null);
          const key = ticketId ? 'pluto:website_support:ticket:' + ticketId : null;
          const ticket = key ? await client.db.get(key, null) : null;
          if (/^\?(?:mesage|message)\b/i.test(body)) return; // Internal staff-only note: never sync to the website.
          if (ticket && /^(?:\?|!)close\b/i.test(body)) {
            const transcript = 'PLUTO WEBSITE SUPPORT TRANSCRIPT\nTicket: ' + ticket.id + '\nUser: ' + ticket.username + ' (' + ticket.userId + ')\nStatus: Closed\n\n' + (ticket.messages || []).map(m => '[' + new Date(m.createdAt).toISOString() + '] ' + m.author + ': ' + m.content).join('\n');
            const transcriptChannel = await client.channels.fetch('1578170286090747996');
            if (!transcriptChannel || transcriptChannel.guildId !== message.guild.id) throw new Error('The support transcript channel is not in the official support server.');
            await transcriptChannel.send({ content: '**Website support ticket closed** · ' + ticket.username + ' · Ticket ID: ' + ticket.id, files: [{ attachment: Buffer.from(transcript, 'utf8'), name: 'pluto-support-' + ticket.id + '.txt' }] });
            ticket.status = 'closed'; ticket.updatedAt = Date.now();
            await client.db.set(key, ticket);
            await message.channel.send('This website support ticket has been closed. The transcript was saved in the support transcript channel.');
            await message.channel.setLocked(true, 'Website support ticket closed by staff');
            await message.channel.setArchived(true, 'Website support ticket closed by staff');
            return;
          }
          if (ticket && /^\?reopen\b/i.test(body)) {
            ticket.status = 'open'; ticket.updatedAt = Date.now();
            await client.db.set(key, ticket);
            await message.channel.send('This website support ticket has been reopened.');
            return;
          }
          if (ticket && ticket.status === 'open' && body) {
            ticket.messages ||= [];
            ticket.messages.push({ id: message.id, authorId: message.author.id, author: supportMember?.displayName || message.author.username, content: body.slice(0, 3000), createdAt: message.createdTimestamp || Date.now(), visibility: 'public' });
            ticket.updatedAt = Date.now();
            await client.db.set(key, ticket);
          }
        }
        return;
      }
      if (message.author.bot) return;
      try { await recordMemberMessage(client, message); }
      catch (historyError) { logger.warn('Could not save member message history:', historyError.message); }

      // AFK state is scoped to this guild and automatically clears when the member speaks.
      try {
        const afkKey = `guild:${message.guild.id}:afk_statuses`;
        const afkStatuses = (await client.db.get(afkKey, {})) || {};
        if (afkStatuses[message.author.id]) {
          delete afkStatuses[message.author.id];
          await client.db.set(afkKey, afkStatuses);
          const currentName = message.member?.nickname || message.author.username;
          const restoredName = currentName.replace(/^\\[?AFK\\]?\\s*[|•-]?\\s*/i, '').trim();
          const botMember = message.guild.members.me;
          if (message.member && botMember?.permissions.has('ManageNicknames') && message.member.roles.highest.position < botMember.roles.highest.position && restoredName !== currentName) {
            await message.member.setNickname(restoredName || null, 'AFK cleared when member returned');
          }
          await message.reply({ content: `Welcome back, ${message.author}! Your AFK status has been removed.` }).catch(() => {});
        }
        const mentionedAfk = message.mentions.users.filter(user => afkStatuses[user.id]);
        if (mentionedAfk.size) {
          const notices = mentionedAfk.map(user => `**${user.username}** is AFK: ${afkStatuses[user.id].reason || 'AFK'}`);
          await message.reply({ content: notices.join('\n') }).catch(() => {});
        }
      } catch (afkError) {
        logger.warn('Could not process Pluto AFK state:', afkError.message);
      }

      logger.debug(`Message received from ${message.author.tag}: ${message.content}`);

      await handlePrefixCommand(message, client);
    } catch (error) {
      logger.error('Error in messageCreate event:', error);
    }
  }
};

async function handlePrefixCommand(message, client) {
  try {
    const guildConfig = await getGuildConfig(client, message.guild.id);
    const prefix = guildConfig?.prefix || getCommandPrefix();
    const parsed = parsePrefixCommand(message.content, prefix);
    
    if (!parsed) {
      return; 
    }
    const intelligenceKey = 'pluto:intelligence:guild:' + message.guild.id;
    const intelligence = await client.db.get(intelligenceKey, {});
    await client.db.set(intelligenceKey, { ...intelligence, lastPlutoActivityAt: new Date().toISOString() });

    let { commandName, args } = parsed;
    const musicPrefixShortcut = commandName.toLowerCase();
    const MUSIC_PREFIX_SHORTCUTS = new Set(['leave', 'pause', 'resume', 'skip', 'stop', 'volume']);
    if (MUSIC_PREFIX_SHORTCUTS.has(musicPrefixShortcut)) {
      commandName = 'music';
      args = [musicPrefixShortcut, ...args];
    }

    logger.info(`Prefix command detected: ${commandName}, args: ${args.join(', ')}`);

    const resolvedCommandName = resolveCommandAlias(commandName);
    logger.info(`Resolved command name: ${resolvedCommandName}`);
    const command = client.commands.get(resolvedCommandName);

    if (!command) {
      logger.warn(`Command not found: ${resolvedCommandName}`);
      return; 
    }

    if (isMaintenanceMode() && !isBotOwner(message.author.id)) {
      await message.channel.send({
        embeds: [createEmbed({
          title: 'Maintenance Mode',
          description: getBotMessage('maintenanceMode'),
          color: 'warning',
        })],
      }).catch(() => {});
      return;
    }

    if (!isCommandCategoryEnabled(command.category)) {
      await message.channel.send({
        embeds: [createEmbed({
          title: 'Feature Disabled',
          description: getBotMessage('commandDisabled'),
          color: 'error',
        })],
      }).catch(() => {});
      return;
    }

    const restriction = getPrefixRestriction(command, args, resolveSubcommandAlias);
    if (!supportsPrefixExecution(command) || restriction.blocked) {
      if (restriction.blocked && restriction.reason) {
        const embed = createEmbed({
          title: 'Slash Command Only',
          description: `${restriction.reason}\nUse \`/${resolvedCommandName}\` instead.`,
          color: 'info',
        });
        await message.channel.send({ embeds: [embed] }).catch(() => {});
      }
      return;
    }

    if (!(await isCommandEnabled(client, message.guild.id, resolvePrefixAccessKey(command.data, args), command.category))) {
      const embed = createEmbed({
        title: 'Command Disabled',
        description: 'This command has been disabled for this server.',
        color: 'error',
      });
      await message.channel.send({ embeds: [embed] }).catch(() => {});
      return;
    }

    const mockInteractionForProtection = {
      guildId: message.guild.id,
      user: message.author,
    };
    const abuseProtection = await enforceAbuseProtection(
      mockInteractionForProtection,
      command,
      resolvedCommandName,
    );
    if (!abuseProtection.allowed) {
      const formattedCooldown = formatCooldownDuration(abuseProtection.remainingMs);
      const embed = createEmbed({
        title: 'Command Cooldown',
        description: `This command is on cooldown. Please wait ${formattedCooldown} before trying again.`,
        color: 'error',
      });
      await message.channel.send({ embeds: [embed] }).catch(() => {});
      return;
    }

    logger.info(`Executing prefix command: ${prefix}${commandName} (resolved to ${resolvedCommandName}) by ${message.author.tag}`);
    
    await executePrefixCommand(command, message, args, client, prefix, guildConfig);
  } catch (error) {
    logger.error('Error handling prefix command:', error);
  }
}

