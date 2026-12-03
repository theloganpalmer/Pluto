import { EmbedBuilder, PermissionFlagsBits } from "discord.js";
import { logger } from "../utils/logger.js";

const CHANNEL_ID = "1578136160079716402";
const STATE_KEY = "pluto:bot-info:announcement:v1";

export async function publishBotInfoAnnouncement(client) {
  try {
    if (!client.isReady() || !client.db || typeof client.db.get !== "function" || typeof client.db.set !== "function") {
      return false;
    }

    const alreadyPublished = await client.db.get(STATE_KEY, false);
    if (alreadyPublished) return false;

    const channel = await client.channels.fetch(CHANNEL_ID);
    if (!channel?.isTextBased() || typeof channel.send !== "function") {
      throw new Error(`Bot information channel ${CHANNEL_ID} is missing or cannot receive messages.`);
    }

    const botMember = channel.guild?.members?.me;
    if (botMember && !channel.permissionsFor(botMember)?.has([
      PermissionFlagsBits.ViewChannel,
      PermissionFlagsBits.SendMessages,
      PermissionFlagsBits.EmbedLinks,
    ])) {
      throw new Error("Pluto lacks View Channel, Send Messages, or Embed Links permission in the bot information channel.");
    }

    const embed = new EmbedBuilder()
      .setColor(0xA78BFA)
      .setTitle("💜 Pluto | Bot Information")
      .setDescription(
        "Welcome to Pluto's official information channel!\n\n" +
        "Pluto is a multipurpose Discord bot built to help servers with moderation, management, utility, and community features."
      )
      .addFields(
        {
          name: "✨ What Pluto Offers",
          value: [
            "🛡️ Moderation and server management",
            "⚙️ Utility and administration commands",
            "👋 AFK and role management",
            "🎉 Fun and community commands",
            "⭐ Community reviews and feedback",
            "🔄 Regular updates and improvements",
          ].join("\n"),
          inline: false,
        },
        {
          name: "📢 Updates",
          value: "Pluto receives ongoing updates, improvements, and bug fixes. Public updates are announced in <#1578136070191710350>.",
          inline: false,
        },
        {
          name: "🎫 Need Help?",
          value: "If you have questions, encounter an issue, or need assistance with Pluto, please open a support ticket.",
          inline: false,
        },
      )
      .setFooter({ text: "Pluto ✦ Official Information" })
      .setTimestamp();

    await channel.send({ embeds: [embed] });
    await client.db.set(STATE_KEY, true);
    logger.info("Published Pluto's official bot information embed.");
    return true;
  } catch (error) {
    logger.error("Pluto bot information announcement failed:", error);
    return false;
  }
}
