import { Events } from 'discord.js';
import { handleReactionRole } from './reactionRoleHandler.js';
export default {
  name: Events.MessageReactionAdd,
  async execute(reaction, user, client) {
    try { await handleReactionRole(reaction, user, client, 'add'); }
    catch (error) { console.warn('[Reaction Roles] Could not assign role:', error.message); }
  }
};
