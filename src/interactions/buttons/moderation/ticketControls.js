import { handleTicketButton } from '../../../services/ticketService.js';

const actions = [
  ['ticketOpen', 'open'],
  ['ticketClaim', 'claim'],
  ['ticketClose', 'close'],
  ['ticketReopen', 'reopen'],
  ['ticketDelete', 'delete'],
];

export default actions.map(([name, action]) => ({
  name,
  async execute(interaction, client) {
    return handleTicketButton(interaction, client, action);
  },
}));
