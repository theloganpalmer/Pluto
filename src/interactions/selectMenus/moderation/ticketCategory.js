import { createTicket } from '../../../services/ticketService.js';

export default {
  name: 'ticketCategory',
  async execute(interaction, client) {
    const category = interaction.values?.[0];
    if (!['general', 'bug', 'feature', 'other'].includes(category)) {
      return interaction.reply({ content: 'Please choose a valid ticket category.', ephemeral: true });
    }
    return createTicket(interaction, client, category);
  },
};
