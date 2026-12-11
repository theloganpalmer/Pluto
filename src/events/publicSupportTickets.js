import { Events, ActionRowBuilder, ButtonBuilder, ButtonStyle } from 'discord.js';
import { logger } from '../utils/logger.js';

const userKey = userId => `pluto:public_support:dm:${userId}`;
const ticketKey = threadId => `pluto:public_support:thread:${threadId}`;

function formatMessage(message) {
  const attachments = [...(message.attachments?.values?.() || [])].map(file => file.url).join(' ');
  return [message.content || '', attachments ? `Attachments: ${attachments}` : ''].filter(Boolean).join('\n').slice(0, 3500);
}

export default {
  name: Events.MessageCreate,
  async execute(message, client) {
    if (message.author.bot) return;
    try {
      if (!message.guild && message.channel?.isDMBased?.()) {
        const active = await client.db.get(userKey(message.author.id), null);
        if (!active || active.status !== 'open') return;
        const ticket = await client.db.get(ticketKey(active.threadId), null);
        if (!ticket || ticket.status !== 'open') return;
        const thread = await client.channels.fetch(ticket.threadId).catch(() => null);
        if (!thread || !thread.isThread?.()) {
          await message.reply('I could not reach your open ticket thread. Please contact the server staff team.');
          return;
        }
        const body = formatMessage(message);
        if (!body.trim()) return;
        await thread.send({ content: `**${message.author.tag}** · ${new Date().toLocaleString()}\n${body}`, allowedMentions: { parse: [] } });
        ticket.messages ||= [];
        ticket.messages.push({ author: message.author.tag, authorId: message.author.id, content: body, createdAt: Date.now(), visibility: 'public' });
        ticket.updatedAt = Date.now();
        await client.db.set(ticketKey(ticket.threadId), ticket);
        await message.react('📨').catch(() => {});
        return;
      }

      if (!message.guild || !message.channel?.isThread?.()) return;
      const ticket = await client.db.get(ticketKey(message.channel.id), null);
      if (!ticket || ticket.guildId !== message.guild.id || ticket.status === 'closed') return;

      const config = await client.db.get(`pluto:public_support:config:${message.guild.id}`, null);
      if (!config) return;
      const member = message.member || await message.guild.members.fetch(message.author.id).catch(() => null);
      const isStaff = member?.roles?.cache?.has(config.staffRoleId);
      if (!isStaff) return;

      const body = String(message.content || '').trim();
      if (/^\?(?:message|mesage)\b/i.test(body)) {
        const note = body.replace(/^\?(?:message|mesage)\b/i, '').trim() || '(empty note)';
        const transcriptChannel = await client.channels.fetch(config.transcriptChannelId).catch(() => null);
        if (transcriptChannel) {
          await transcriptChannel.send({ content: `**Internal support note**\n**Server:** ${message.guild.name}\n**Ticket:** <#${ticket.threadId}>\n**Staff:** ${message.author.tag}\n**Note:** ${note}`, allowedMentions: { parse: [] } });
        }
        await message.react('🔒').catch(() => {});
        return;
      }

      if (/^!close\b/i.test(body) || /^\?close\b/i.test(body)) {
        const messages = [];
        let before;
        while (true) {
          const batch = await message.channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) });
          if (!batch.size) break;
          messages.push(...batch.values());
          if (batch.size < 100) break;
          before = batch.last().id;
        }
        const lines = messages.reverse().map(m => `[${new Date(m.createdTimestamp).toISOString()}] ${m.author.tag}: ${formatMessage(m)}`);
        const transcript = [
          'PLUTO SUPPORT TICKET TRANSCRIPT',
          `Server: ${ticket.guildName}`,
          `Ticket: ${ticket.threadId}`,
          `Member: ${ticket.username} (${ticket.userId})`,
          `Opened: ${new Date(ticket.openedAt).toISOString()}`,
          `Closed by: ${message.author.tag}`,
          '',
          'PRIVATE DM MESSAGES:',
          ...(ticket.messages || []).map(m => `[${new Date(m.createdAt).toISOString()}] ${m.author}: ${m.content}`),
          '',
          'STAFF THREAD MESSAGES:',
          ...lines
        ].join('\n');
        const transcriptChannel = await client.channels.fetch(config.transcriptChannelId);
        if (!transcriptChannel || transcriptChannel.guildId !== message.guild.id) throw new Error('Configured transcript channel is unavailable.');
        await transcriptChannel.send({
          content: `**Support ticket closed** · ${ticket.username} · ${ticket.threadId}`,
          files: [{ attachment: Buffer.from(transcript, 'utf8'), name: `pluto-support-${ticket.threadId}.txt` }]
        });
        ticket.status = 'closed';
        ticket.closedAt = Date.now();
        ticket.closedBy = message.author.id;
        ticket.updatedAt = Date.now();
        await client.db.set(ticketKey(ticket.threadId), ticket);
        await client.db.set(userKey(ticket.userId), { ...await client.db.get(userKey(ticket.userId), {}), status: 'closed' });
        await message.channel.send({ content: 'This support ticket has been closed. The transcript has been saved. Use the button below if the ticket needs to be reopened.', components: [new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`public_support_reopen:${ticket.threadId}`).setLabel('Reopen ticket').setStyle(ButtonStyle.Success))] });
        await message.channel.setLocked(true, 'Support ticket closed by staff');
        await message.channel.setArchived(true, 'Support ticket closed by staff');
        const user = await client.users.fetch(ticket.userId).catch(() => null);
        await user?.send(`Your support ticket for **${ticket.guildName}** has been closed by the staff team. A transcript has been saved.`).catch(() => {});
        return;
      }

      if (/^\?reopen\b/i.test(body)) {
        ticket.status = 'open';
        ticket.updatedAt = Date.now();
        await client.db.set(ticketKey(ticket.threadId), ticket);
        await client.db.set(userKey(ticket.userId), { threadId: ticket.threadId, guildId: ticket.guildId, guildName: ticket.guildName, status: 'open' });
        await message.channel.send('This support ticket has been reopened.');
        const user = await client.users.fetch(ticket.userId).catch(() => null);
        await user?.send(`Your support ticket for **${ticket.guildName}** has been reopened. You can continue messaging me here.`).catch(() => {});
        return;
      }

      if (body) {
        ticket.messages ||= [];
        ticket.messages.push({ author: message.author.tag, authorId: message.author.id, content: formatMessage(message), createdAt: Date.now(), visibility: 'public' });
        ticket.updatedAt = Date.now();
        await client.db.set(ticketKey(ticket.threadId), ticket);
        const user = await client.users.fetch(ticket.userId).catch(() => null);
        if (user) {
          await user.send({ content: `**Support staff · ${ticket.guildName}**\n${formatMessage(message)}`, allowedMentions: { parse: [] } }).catch(async () => {
            await message.reply('I could not deliver this reply to the member’s DMs. They may have blocked Pluto or disabled DMs.');
          });
        }
      }
    } catch (error) {
      logger.error('Public support ticket message handler failed:', error);
    }
  }
};
