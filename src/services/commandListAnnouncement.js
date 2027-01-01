import { EmbedBuilder, PermissionFlagsBits } from "discord.js";
import { logger } from "../utils/logger.js";

const CHANNEL_ID = "1578136343018606682";
const STATE_KEY = "pluto:command-list:announcement:v13";
const COLOR = 0xA78BFA;

function getSubcommands(command) {
  const output = [];
  for (const option of command.data.toJSON().options || []) {
    if (option.type === 1) output.push(option.name);
    if (option.type === 2) {
      for (const child of option.options || []) {
        if (child.type === 1) output.push(`${option.name} ${child.name}`);
      }
    }
  }
  return output;
}

function buildCommandLines(commands) {
  return commands
    .sort((a, b) => a.data.name.localeCompare(b.data.name))
    .map((command) => {
      const name = command.data.name;
      const description = command.data.description || "No description provided.";
      const subcommands = getSubcommands(command);
      const suffix = subcommands.length ? `\n↳ ${subcommands.map((item) => `\`/${name} ${item}\``).join(", ")}` : "";
      return `**/${name}** | ${description}${suffix}`;
    });
}

function splitLines(lines, limit = 1000) {
  const chunks = [];
  let current = "";
  for (const line of lines) {
    if (current && current.length + line.length + 1 > limit) {
      chunks.push(current);
      current = "";
    }
    current += (current ? "\n" : "") + line;
  }
  if (current) chunks.push(current);
  return chunks;
}

export async function publishCommandList(client) {
  try {
    if (!client.isReady() || !client.db || typeof client.db.get !== "function" || typeof client.db.set !== "function") {
      return false;
    }

    if (await client.db.get(STATE_KEY, false)) return false;

    const channel = await client.channels.fetch(CHANNEL_ID);
    if (!channel?.isTextBased() || typeof channel.send !== "function") {
      throw new Error(`Command-list channel ${CHANNEL_ID} is missing or cannot receive messages.`);
    }

    const botMember = channel.guild?.members?.me;
    if (botMember && !channel.permissionsFor(botMember)?.has([
      PermissionFlagsBits.ViewChannel,
      PermissionFlagsBits.SendMessages,
      PermissionFlagsBits.EmbedLinks,
    ])) {
      throw new Error("Pluto lacks View Channel, Send Messages, or Embed Links permission in the command-list channel.");
    }

    // Remove the previous command-list announcement before publishing the refreshed version.
    // Only delete messages authored by Pluto that carry an unmistakable command-directory marker.
    const recentMessages = await channel.messages.fetch({ limit: 100 });
    const previousListMessages = recentMessages.filter((message) => {
      if (message.author?.id !== client.user.id || !message.embeds?.length) return false;
      return message.embeds.some((embed) => {
        const title = embed.title || "";
        const footer = embed.footer?.text || "";
        const fieldNames = (embed.fields || []).map((field) => field.name || "");
        const normalizedTitle = title.toLowerCase();
        return (normalizedTitle.includes("command") && (normalizedTitle.includes("list") || normalizedTitle.endsWith("commands"))) ||
          footer.toLowerCase().includes("official commands") ||
          fieldNames.some((name) => /commands$|support server only/i.test(name)) ||
          (embed.description || "").toLowerCase().includes("updated command directory");
      });
    });

    logger.info(`Removing ${previousListMessages.size} older Pluto command-list message(s) before refresh.`);
    for (const message of previousListMessages.values()) {
      await message.delete().catch((error) => {
        logger.warn("Could not remove an older Pluto command-list message:", error);
      });
    }

    const allCommands = Array.from(client.commands.values()).filter((command) => !command.hiddenFromCommandLists);
    const publicCommands = allCommands.filter((command) => !command.supportServerOnly);
    const supportCommands = allCommands.filter((command) => command.supportServerOnly);
    const groups = new Map();

    for (const command of publicCommands) {
      const category = command.category || "Other";
      if (!groups.has(category)) groups.set(category, []);
      groups.get(category).push(command);
    }

    const embeds = [
      new EmbedBuilder()
        .setColor(COLOR)
        .setTitle("💜 Pluto | Command List")
        .setDescription(
          "Updated command directory: this list reflects the commands currently loaded by Pluto.\n" +
          "Use the slash command menu in Discord to view each command's options and required permissions."
        )
        .addFields({
          name: "📌 Command Availability",
          value: `${publicCommands.length} public commands are available wherever Pluto is installed.`,
          inline: false,
        })
        .setFooter({ text: "Pluto ✦ Official Commands" })
        .setTimestamp(),
    ];

    for (const [category, commands] of groups) {
      const chunks = splitLines(buildCommandLines(commands));
      chunks.forEach((chunk, index) => {
        const title = chunks.length > 1 ? `${category} Commands (continued ${index + 1})` : `${category} Commands`;
        const embed = new EmbedBuilder().setColor(COLOR).addFields({ name: title, value: chunk, inline: false });
        if (embeds.length === 1) embed.setFooter({ text: "Pluto ✦ Official Commands" });
        embeds.push(embed);
      });
    }

    if (supportCommands.length) {
      const lines = buildCommandLines(supportCommands);
      for (const chunk of splitLines(lines)) {
        embeds.push(new EmbedBuilder().setColor(COLOR).addFields({
          name: "🔒 Support Server Only",
          value: chunk,
          inline: false,
        }));
      }
    }

    if (supportCommands.some((command) => command.data.name === "ticket")) {
      embeds.push(
        new EmbedBuilder()
          .setColor(COLOR)
          .setTitle("🎟️ Pluto | Ticket Commands & Controls")
          .setDescription(
            "**Setup**\n" +
            "`/ticket setup` lets support-server administrators publish and configure the private ticket panel. " +
            "Choose the panel channel, staff role, transcript/log channel, and optionally a ticket category.\n\n" +
            "**Ticket panel controls**\n" +
            "• **Open Ticket:** Members start a private support ticket and choose a category.\n" +
            "• **Claim:** Staff members claim a ticket they are handling.\n" +
            "• **Close:** The ticket owner or staff can close an open ticket.\n" +
            "• **Reopen:** Staff can reopen a closed ticket.\n" +
            "• **Delete:** Staff can delete a closed ticket.\n\n" +
            "**Categories**\n" +
            "General Support, Bug Report, Feature Request, and Other.\n\n" +
            "**Transcripts**\n" +
            "When a ticket is closed, Pluto creates a transcript and sends it with the closure log to the configured staff log channel."
          )
          .setFooter({ text: "Pluto ✦ Official Commands" })
      );
    }

    for (let index = 0; index < embeds.length; index += 10) {
      await channel.send({ embeds: embeds.slice(index, index + 10) });
    }

    await client.db.set(STATE_KEY, true);
    logger.info(`Published Pluto's command list (${publicCommands.length} public, ${supportCommands.length} support-only).`);
    return true;
  } catch (error) {
    logger.error("Pluto command-list announcement failed:", error);
    return false;
  }
}
