import { EmbedBuilder, PermissionFlagsBits } from "discord.js";
import { logger } from "../utils/logger.js";

const CHANNEL_ID = "1578133979813515416";
const STATE_KEY = "pluto:server-rules:announcement:v1";

export async function publishServerRules(client) {
  try {
    if (!client.isReady() || !client.db || typeof client.db.get !== "function" || typeof client.db.set !== "function") {
      return false;
    }

    if (await client.db.get(STATE_KEY, false)) return false;

    const channel = await client.channels.fetch(CHANNEL_ID);
    if (!channel?.isTextBased() || typeof channel.send !== "function") {
      throw new Error(`Server-rules channel ${CHANNEL_ID} is missing or cannot receive messages.`);
    }

    const botMember = channel.guild?.members?.me;
    if (botMember && !channel.permissionsFor(botMember)?.has([
      PermissionFlagsBits.ViewChannel,
      PermissionFlagsBits.SendMessages,
      PermissionFlagsBits.EmbedLinks,
    ])) {
      throw new Error("Pluto lacks View Channel, Send Messages, or Embed Links permission in the server-rules channel.");
    }

    const description = [
      "Welcome to the official Pluto Support Server! Please read and follow these rules to help keep our community safe, respectful, and welcoming.",
      "",
      "**01. Respect Everyone**",
      "Treat all members and staff respectfully. Harassment, bullying, discrimination, and personal attacks are prohibited.",
      "",
      "**02. No Spam**",
      "Do not flood channels, repeatedly send messages, or excessively mention members or staff.",
      "",
      "**03. Keep It Appropriate**",
      "NSFW, explicit, disturbing, or inappropriate content is not allowed.",
      "",
      "**04. Use Channels Correctly**",
      "Keep conversations, suggestions, bug reports, and support requests in their designated channels.",
      "",
      "**05. No Unauthorized Advertising**",
      "Self-promotion, unsolicited invitations, and advertisements require staff approval.",
      "",
      "**06. Respect Staff**",
      "Follow staff instructions and remain respectful when moderation decisions are made.",
      "",
      "**07. Don’t Abuse Pluto**",
      "Exploiting, disrupting, or intentionally misusing Pluto’s commands or services is prohibited.",
      "",
      "**08. Be Honest**",
      "False reports, fabricated bug reports, and misleading reviews are not permitted.",
      "",
      "**09. Protect Your Privacy**",
      "Never share passwords, account credentials, or bot tokens. Staff will never request them.",
      "",
      "**10. No Impersonation**",
      "Do not impersonate staff, developers, or other community members.",
      "",
      "**11. Keep Tickets Professional**",
      "Explain your issue clearly, remain patient, and avoid opening unnecessary or duplicate tickets.",
      "",
      "**12. Use Common Sense**",
      "Staff may address behavior that disrupts the community, even if it is not explicitly listed above.",
      "",
      "━━━━━━━━━━━━━━━━━━━━",
      "",
      "⚖️ **MODERATION**",
      "Violations may result in warnings, timeouts, kicks, or bans depending on severity. Staff reserve the right to determine appropriate action.",
      "",
      "By participating in this server, you agree to follow these rules.",
      "",
      "**Pluto 💜 Official Support**",
    ].join("\n");

    const embed = new EmbedBuilder()
      .setColor(0xA78BFA)
      .setTitle("💜 PLUTO | SERVER RULES")
      .setDescription(description)
      .setFooter({ text: "Pluto 💜 Official Support" })
      .setTimestamp();

    await channel.send({ embeds: [embed] });
    await client.db.set(STATE_KEY, true);
    logger.info("Published Pluto's official server rules embed.");
    return true;
  } catch (error) {
    logger.error("Pluto server-rules announcement failed:", error);
    return false;
  }
}
