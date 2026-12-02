import { Events } from "discord.js";
import { logger, startupLog } from "../utils/logger.js";
import config from "../config/application.js";
import { reconcileReactionRoleMessages } from "../services/reactionRoleService.js";
import { reconcileTicketPanels, reconcileVerificationPanels, reconcileReactionRolePanelHealth } from "../services/panelHealthService.js";
import { reconcileLevelRoles } from "../services/leveling/levelRoleSyncService.js";
import { initRiffyAfterReady } from "../services/music/riffySetup.js";

export default {
  name: Events.ClientReady,
  once: true,

  async execute(client) {
    try {
      client.user.setPresence(config.bot.presence);

      startupLog(`Ready! Logged in as ${client.user.tag}`);
      startupLog(`Serving ${client.guilds.cache.size} guild(s)`);
      startupLog(`Loaded ${client.commands.size} commands`);

      const features = client.config?.features || {};

      if (features.music) {
        initRiffyAfterReady(client);
      }

      // Legacy systems are reconciled only when explicitly enabled.
      if (features.reactionRoles) {
        const summary = await reconcileReactionRoleMessages(client);
        startupLog(`Reaction role reconciliation: scanned ${summary.scannedMessages}, removed ${summary.removedMessages}, errors ${summary.errors}`);
        const panelSummary = await reconcileReactionRolePanelHealth(client);
        startupLog(`Reaction role panel health: scanned ${panelSummary.scannedPanels}, healthy ${panelSummary.healthyPanels}, deleted ${panelSummary.deletedPanels}, missing channel ${panelSummary.missingChannels}, recovered ${panelSummary.recoveredIds}, errors ${panelSummary.errors}`);
      }

      if (features.tickets) {
        const summary = await reconcileTicketPanels(client);
        startupLog(`Ticket panel health: scanned ${summary.scannedGuilds} guilds, healthy ${summary.healthyPanels}, deleted ${summary.deletedPanels}, missing channel ${summary.missingChannels}, recovered ${summary.recoveredIds}, errors ${summary.errors}`);
      }

      if (features.verification) {
        const summary = await reconcileVerificationPanels(client);
        startupLog(`Verification panel health: scanned ${summary.scannedGuilds} guilds, healthy ${summary.healthyPanels}, deleted ${summary.deletedPanels}, missing channel ${summary.missingChannels}, recovered ${summary.recoveredIds}, errors ${summary.errors}`);
      }

      if (features.leveling) {
        const summary = await reconcileLevelRoles(client);
        startupLog(`Level role sync: scanned ${summary.scannedGuilds} guilds, pruned ${summary.prunedRewardEntries} stale rewards, re-awarded ${summary.rolesReAwarded} roles, errors ${summary.errors}`);
      }
    } catch (error) {
      logger.error("Error in ready event:", error);
    }
  },
};
