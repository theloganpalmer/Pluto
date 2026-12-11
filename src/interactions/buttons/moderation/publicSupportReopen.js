import { MessageFlags } from 'discord.js';
import { logger } from '../../../utils/logger.js';

export default {
  name: 'public_support_reopen',
  async execute(interaction, client, args) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    try {
      const threadId = args[0];
      const ticket = await client.db.get(`pluto:public_support:thread:${threadId}`, null);
      if (!ticket || ticket.guildId !== interaction.guildId) return interaction.editReply('This support ticket could not be found.');
      const config = await client.db.get(`pluto:public_support:config:${interaction.guildId}`, null);
      const member = await interaction.guild.members.fetch(interaction.user.id).catch(() => null);\n      if (!config || !member?.roles.cache.has(config.staffRoleId)) return interaction.editReply('Only this server’s configured support staff can reopen tickets.');
      const thread = await client.channels.fetch(threadId);
      if (!thread?.isThread?.()) return interaction.editReply('The ticket thread is unavailable.');
      await thread.setArchived(false, 'Reopened by support staff');
      await thread.setLocked(false, 'Reopened by support staff');
      ticket.status = 'open';
      ticket.reopenedAt = Date.now();
      ticket.updatedAt = Date.now();
      await client.db.set(`pluto:public_support:thread:${threadId}`, ticket);
      await client.db.set(`pluto:public_support:dm:${ticket.userId}`, { threadId, guildId: ticket.guildId, guildName: ticket.guildName, status: 'open' });
      await thread.send('This support ticket has been reopened.');
      const user = await client.users.fetch(ticket.userId).catch(() => null);
      await user?.send(`Your support ticket for **${ticket.guildName}** has been reopened. You can continue messaging me here.`).catch(() => {});
      return interaction.editReply('Ticket reopened successfully.');
    } catch (error) {
      logger.error('Could not reopen public support ticket:', error);
      return interaction.editReply('I could not reopen this ticket. Please check Pluto’s Manage Threads permission.');
    }
  }
};
