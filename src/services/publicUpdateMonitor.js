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

  if (!response.ok) throw new Error(`GitHub API returned HTTP ${response.status}`);

  const commits = await response.json();
  if (!Array.isArray(commits) || !commits[0]?.sha) {
    throw new Error("GitHub did not return a valid commit list.");
  }

  return commits.map((commit) => ({
    sha: commit.sha,
    url: commit.html_url,
    message: String(commit.commit?.message || "Pluto has received an update.").split("\n")[0].slice(0, 900),
    author: String(commit.commit?.author?.name || commit.author?.login || "Pluto Development").slice(0, 100),
    publishedAt: commit.commit?.author?.date || new Date().toISOString(),
  }));
}

export async function checkForPublicUpdate(client) {
  if (client._plutoUpdateCheckRunning) return;
  client._plutoUpdateCheckRunning = true;

  try {
    if (!client.isReady() || !client.db || typeof client.db.get !== "function" || typeof client.db.set !== "function") return;

    const commits = await getRecentCommits();
    const latest = commits[0];
    const lastAnnounced = await client.db.get(STATE_KEY, null);

    // Establish a baseline on first startup instead of announcing old commits.
    if (!lastAnnounced) {
      await client.db.set(STATE_KEY, latest.sha);
      logger.info(`Public update monitor initialized at commit ${latest.sha.slice(0, 7)}.`);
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
      logger.warn("Public update monitor could not find the last announced commit in the latest 100 GitHub commits; leaving its cursor unchanged.");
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

    for (const commit of unseenCommits) {
      const embed = new EmbedBuilder()
        .setColor(0xA78BFA)
        .setTitle("💜 Pluto Update Released")
        .setDescription(`A new update has been published for **Pluto**.\n\n**Update:** ${commit.message}`)
        .addFields(
          { name: "Repository", value: REPOSITORY, inline: true },
          { name: "Commit", value: `[${commit.sha.slice(0, 7)}](${commit.url})`, inline: true },
          { name: "Published by", value: commit.author, inline: true },
        )
        .setURL(commit.url)
        .setFooter({ text: "Pluto ✦ Official Update Log" })
        .setTimestamp(new Date(commit.publishedAt));

      await channel.send({ embeds: [embed] });
      await client.db.set(STATE_KEY, commit.sha);
      logger.info(`Published GitHub update ${commit.sha.slice(0, 7)} to channel ${CHANNEL_ID}.`);
    }
  } catch (error) {
    logger.error("Public GitHub update announcement failed:", error);
  } finally {
    client._plutoUpdateCheckRunning = false;
  }
}

export function startPublicUpdateMonitor(client, cron) {
  // Check once at startup, then poll GitHub every five minutes.
  checkForPublicUpdate(client);
  cron.schedule(POLL_INTERVAL, () => checkForPublicUpdate(client));
}
