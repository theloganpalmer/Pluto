import { handleTicketButton } from '../../../services/ticketService.js';

export default {
  name: 'ticketClaim',
  async execute(interaction, client) {
    const action = ({
      ticketClaim: 'claim',
      ticketClose: 'close',
      ticketReopen: 'reopen',
      ticketDelete: 'delete',
      ticketOpen: 'open',
    })[interaction.customId];
    if (!action) return;
    return handleTicketButton(interaction, client, action);
  },
};
