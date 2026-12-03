import { EmbedBuilder, PermissionFlagsBits } from "discord.js";
import { logger } from "../utils/logger.js";

const REPOSITORY = "theloganpalmer/Pluto";
const BRANCH = "main";
const CHANNEL_ID = "1578136070191710350";
const STATE_KEY = "pluto:public-update-log:last-announced-commit";
const POLL_INTERVAL = "*/5 * * * *";

async function getRecentCommits() {
  const response = await fetch(
    `https://api.github.com/repos/${REPOSITORY}/commits?sha=${BRANCH}&per_page=100`,
    {
      headers: {
        Accept: "application/vnd.github+json",
        "User-Agent": "Pluto-Discord-Bot",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      signal: AbortSignal.timeout(15000),
    },
  );

  if (!response.ok) throw new Error(`Update source returned HTTP ${response.status}`);

  const commits = await response.json();
  if (!Array.isArray(commits) || !commits[0]?.sha) {
    throw new Error("The update source did not return a valid update list.");
  }

  return commits.map((commit) => ({
    sha: commit.sha,
    message: String(commit.commit?.message || "").split("\n")[0].toLowerCase(),
    publishedAt: commit.commit?.author?.date || new Date().toISOString(),
  }));
}

function describeUpdates(commits) {
  const categories = new Set();

  for (const commit of commits) {
    const message = commit.message;

    if (/\b(fix|bug|repair|resolve|patch|hotfix)\b/.test(message)) categories.add("Bug fixes and stability improvements");
    if (/\b(command|slash|prefix|afk|moderation|role|review|poll)\b/.test(message)) categories.add("New commands and command improvements");
    if (/\b(add|feat|feature|introduc|implement|create)\b/.test(message)) categories.add("New features and functionality");
    if (/\b(perf|performance|optim|speed)\b/.test(message)) categories.add("Performance improvements");
    if (/\b(security|permission|privacy)\b/.test(message)) categories.add("Security and permission improvements");
    if (/\b(style|design|embed|appearance|visual|branding)\b/.test(message)) categories.add("Visual and presentation updates");
    if (/\b(refactor|cleanup|clean up|maintenance|update|upgrade|dependenc)\b/.test(message)) categories.add("General improvements and maintenance");
  }

  if (categories.size === 0) categories.add("General improvements and maintenance");

  return [...categories].map((category) => `• ${category}`).join("\n");
}

export async function checkForPublicUpdate(client) {
  if (client._plutoUpdateCheckRunning) return;
  client._plutoUpdateCheckRunning = true;

  try {
    if (!client.isReady() || !client.db || typeof client.db.get !== "function" || typeof client.db.set !== "function") return;

    const commits = await getRecentCommits();
    const latest = commits[0];
    const lastAnnounced = await client.db.get(STATE_KEY, null);

    // Establish a baseline on first startup instead of announcing old updates.
    if (!lastAnnounced) {
      await client.db.set(STATE_KEY, latest.sha);
      logger.info("Public update log initialized.");
      return;
    }

    if (lastAnnounced === latest.sha) return;

    const unseenCommits = [];
    for (const commit of commits) {
      if (commit.sha === lastAnnounced) break;
      unseenCommits.push(commit);
    }
    unseenCommits.reverse();

    if (unseenCommits.length === 0) {
      logger.warn("Public update log could not locate its previous update marker; leaving it unchanged.");
      return;
    }

    const channel = await client.channels.fetch(CHANNEL_ID);
    if (!channel?.isTextBased() || typeof channel.send !== "function") {
      throw new Error(`Update-log channel ${CHANNEL_ID} is missing or cannot receive messages.`);
    }

    const botMember = channel.guild?.members?.me;
    if (botMember && !channel.permissionsFor(botMember)?.has([
      PermissionFlagsBits.ViewChannel,
      PermissionFlagsBits.SendMessages,
      PermissionFlagsBits.EmbedLinks,
    ])) {
      throw new Error("Pluto lacks View Channel, Send Messages, or Embed Links permission in the update-log channel.");
    }

    const updateDescription = describeUpdates(unseenCommits);
    const publishedAt = latest.publishedAt;

    const embed = new EmbedBuilder()
      .setColor(0xA78BFA)
      .setTitle("💜 Pluto Update")
      .setDescription("Pluto has been updated with the following changes:")
      .addFields(
        { name: "What's New", value: updateDescription, inline: false },
        { name: "Updated", value: `<t:${Math.floor(new Date(publishedAt).getTime() / 1000)}:F>`, inline: false },
      )
      .setFooter({ text: "Pluto ✦ Official Updates" })
      .setTimestamp(new Date(publishedAt));

    await channel.send({ embeds: [embed] });
    await client.db.set(STATE_KEY, latest.sha);
    logger.info(`Published a Pluto update announcement covering ${unseenCommits.length} update(s).`);
  } catch (error) {
    logger.error("Public update announcement failed:", error);
  } finally {
    client._plutoUpdateCheckRunning = false;
  }
}

export function startPublicUpdateMonitor(client, cron) {
  // Check once at startup, then poll for new updates every five minutes.
  checkForPublicUpdate(client);
  cron.schedule(POLL_INTERVAL, () => checkForPublicUpdate(client));
}
