import { Events } from 'discord.js';
import { handleReactionRole } from './reactionRoleHandler.js';
export default {
  name: Events.MessageReactionRemove,
  async execute(reaction, user, client) {
    try { await handleReactionRole(reaction, user, client, 'remove'); }
    catch (error) { console.warn('[Reaction Roles] Could not remove role:', error.message); }
  }
};
