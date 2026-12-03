import { Events } from "discord.js";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { logger, startupLog } from "../utils/logger.js";
import config from "../config/application.js";
import { reconcileReactionRoleMessages } from "../services/reactionRoleService.js";
import { reconcileTicketPanels, reconcileVerificationPanels, reconcileReactionRolePanelHealth } from "../services/panelHealthService.js";
import { reconcileLevelRoles } from "../services/leveling/levelRoleSyncService.js";
import { initRiffyAfterReady } from "../services/music/riffySetup.js";

async function countSourceLines(directory) {
  let total = 0;
  let entries;

  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch {
    return 0;
  }

  for (const entry of entries) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      total += await countSourceLines(fullPath);
    } else if (entry.isFile() && /\\.(?:js|mjs|cjs|jsx|ts|tsx)$/.test(entry.name)) {
      try {
        const source = await readFile(fullPath, "utf8");
        total += source.split(/\\r?\\n/).filter(line => line.trim().length > 0).length;
      } catch {
        // Ignore files that cannot be read; the rest of the count is still useful.
      }
    }
  }

  return total;
}

async function updateCodeLinePresence(client) {
  const root = process.cwd();
  const [srcLines, scriptLines, entryLines] = await Promise.all([
    countSourceLines(path.join(root, "src")),
    countSourceLines(path.join(root, "scripts")),
    countSourceLines(root).then(async total => {
      // Count only the root entry point here. src/ and scripts/ are counted separately.
      try {
        const source = await readFile(path.join(root, "index.js"), "utf8");
        return source.split(/\\r?\\n/).filter(line => line.trim().length > 0).length;
      } catch {
        return 0;
      }
    }),
  ]);
  const lineCount = srcLines + scriptLines + entryLines;
  client.user.setPresence({
    ...config.bot.presence,
    activities: [{ name: `${lineCount.toLocaleString("en-US")} lines of code!`, type: 2 }],
  });
  startupLog(`Presence updated: Listening to ${lineCount.toLocaleString("en-US")} lines of code!`);
}

export default {
  name: Events.ClientReady,
  once: true,

  async execute(client) {
    try {
      await updateCodeLinePresence(client);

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
