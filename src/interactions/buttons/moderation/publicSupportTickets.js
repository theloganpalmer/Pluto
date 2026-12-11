import { MessageFlags } from 'discord.js';
import { logger } from '../../../utils/logger.js';

const configKey = guildId => `pluto:public_support:config:${guildId}`;
const userKey = userId => `pluto:public_support:dm:${userId}`;
const ticketKey = threadId => `pluto:public_support:thread:${threadId}`;

export default {
  name: 'public_support_open',
  async execute(interaction, client) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    try {
      const config = await client.db.get(configKey(interaction.guildId), null);
      if (!config) {
        return interaction.editReply('Support tickets have not been configured in this server yet.');
      }

      const active = await client.db.get(userKey(interaction.user.id), null);
      if (active?.status === 'open') {
        return interaction.editReply(`You already have an open support ticket with Pluto. Please continue in your DMs with me before opening another. (Server: ${active.guildName})`);
      }

      const forum = await client.channels.fetch(config.forumChannelId);
      const staffRole = await interaction.guild.roles.fetch(config.staffRoleId);
      if (!forum || !staffRole || forum.guildId !== interaction.guildId) {
        return interaction.editReply('The support configuration is incomplete. Please ask a server administrator to run /support setup again.');
      }

      const thread = await forum.threads.create({
        name: `support-${interaction.user.username}`.slice(0, 100),
        message: {
          content: `<@&${staffRole.id}> **New support ticket**\n**Member:** ${interaction.user.tag} (<@${interaction.user.id}>)\n**Server:** ${interaction.guild.name}\n\nReply in this thread to speak with the member. Their messages will be delivered here from DMs, and your replies will be sent privately to them.`,
          allowedMentions: { roles: [staffRole.id], users: [] }
        },
        reason: `Support ticket opened by ${interaction.user.tag}`
      });

      const ticket = {
        id: thread.id,
        threadId: thread.id,
        guildId: interaction.guildId,
        guildName: interaction.guild.name,
        userId: interaction.user.id,
        username: interaction.user.tag,
        status: 'open',
        openedAt: Date.now(),
        updatedAt: Date.now(),
        messages: []
      };

      await client.db.set(ticketKey(thread.id), ticket);
      await client.db.set(userKey(interaction.user.id), { threadId: thread.id, guildId: interaction.guildId, guildName: interaction.guild.name, status: 'open' });

      try {
        await interaction.user.send({
          content: `Your support ticket for **${interaction.guild.name}** is open. You can now message me here and I’ll deliver your messages privately to the staff team. Staff replies will appear in this DM.\n\nIf you need the ticket closed, ask the staff team in this conversation.`
        });
      } catch (dmError) {
        await thread.send('⚠️ I could not DM the ticket owner. They may need to enable DMs from server members before this ticket can continue.');
        ticket.status = 'dm_unavailable';
        await client.db.set(ticketKey(thread.id), ticket);
        await client.db.set(userKey(interaction.user.id), { threadId: thread.id, guildId: interaction.guildId, guildName: interaction.guild.name, status: 'dm_unavailable' });
        return interaction.editReply('Your ticket thread was created, but I could not DM you. Please enable direct messages from server members in this server and press the button again after staff closes this empty ticket.');
      }

      return interaction.editReply(`Your private support conversation is ready. Check your DMs with Pluto to speak with the staff team for **${interaction.guild.name}**. Ticket reference: ${thread.id}.`);
    } catch (error) {
      logger.error('Could not open public support ticket:', error);
      return interaction.editReply('I could not create your support ticket. Please try again or contact the server staff.');
    }
  }
};
