import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ComponentType,
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  StringSelectMenuBuilder,
  UserSelectMenuBuilder,
} from "discord.js";
import { isBotOwner } from "../../config/bot.js";
import { logger } from "../../utils/logger.js";

const COLOR = 0xA78BFA;
const COMPONENT_TIMEOUT_MS = 120_000;
const SEND_INTERVAL_MS = 1_100;

// Private, built-in message presets. Add future presets here without exposing
// this command or its contents in Pluto's public command directories.
const PRESETS = {
  verification: {
    label: "Verification",
    description: "Ask support-server members to complete Pluto Verification.",
    title: "💜 Pluto Verification Is Now Required",
    message:
      "Hello!\n\n" +
      "Our support server has introduced **Pluto Verification**, a security measure designed to help protect our community. " +
      "To continue accessing the server, please complete verification with Pluto.\n\n" +
      "**How to verify**\n" +
      "1. Return to the Pluto Support Server.\n" +
      "2. Open the designated verification channel.\n" +
      "3. Select **Verify with Pluto**.\n" +
      "4. Follow the official Discord authorization process.\n\n" +
      "Once verification is successful, Pluto will automatically assign your Verified role and restore your access to the server. " +
      "If you experience any difficulties, please contact our support team.\n\n" +
      "Thank you for your cooperation and for being part of our community. 💜",
  },
};

function panelEmbed(title, description) {
  return new EmbedBuilder()
    .setColor(COLOR)
    .setTitle(title)
    .setDescription(description)
    .setFooter({ text: "Pluto ✦ Private Owner Utility" });
}

function componentFilter(ownerId, customIds) {
  return (component) =>
    component.user.id === ownerId && customIds.includes(component.customId);
}

async function waitForComponent(message, ownerId, customIds, componentType = null) {
  return message.awaitMessageComponent({
    filter: componentFilter(ownerId, customIds),
    time: COMPONENT_TIMEOUT_MS,
    ...(componentType ? { componentType } : {}),
  });
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function buildDmEmbed(preset) {
  return new EmbedBuilder()
    .setColor(COLOR)
    .setTitle(preset.title)
    .setDescription(preset.message)
    .setFooter({ text: "Pluto ✦ Ground Introduction Studios" })
    .setTimestamp();
}

export default {
  data: new SlashCommandBuilder()
    .setName("presetmessage")
    .setDescription("Send a saved private message preset to support-server members.")
    .setDMPermission(false)
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),
  category: "Moderation",
  supportServerOnly: true,
  hiddenFromCommandLists: true,
  prefixOnly: true,

  async execute(interaction, _config, client) {
    const supportGuildId = String(client.supportGuildId || process.env.SUPPORT_GUILD_ID || "").trim();

    if (!interaction.guild || !supportGuildId || interaction.guild.id !== supportGuildId) {
      return interaction.reply({
        embeds: [panelEmbed("Unavailable", "This private utility is only available in Pluto's official support server.")],
        flags: MessageFlags.Ephemeral,
      });
    }

    if (!isBotOwner(interaction.user.id)) {
      return interaction.reply({
        embeds: [panelEmbed("Access Restricted", "This private utility is reserved for Pluto's bot owner.")],
        flags: MessageFlags.Ephemeral,
      });
    }

    const presetOptions = Object.entries(PRESETS).map(([value, preset]) => ({
      label: preset.label,
      description: preset.description.slice(0, 100),
      value,
    }));

    const presetRow = new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder()
        .setCustomId("presetmessage:preset")
        .setPlaceholder("Choose a saved message preset")
        .addOptions(presetOptions),
    );

    await interaction.reply({
      embeds: [panelEmbed("💜 Private Message Presets", "Choose the saved message you would like Pluto to send. This utility is private to the bot owner.")],
      components: [presetRow],
      flags: MessageFlags.Ephemeral,
    });

    const response = await interaction.fetchReply();
    let presetInteraction;

    try {
      presetInteraction = await waitForComponent(
        response,
        interaction.user.id,
        ["presetmessage:preset"],
        ComponentType.StringSelect,
      );
    } catch {
      await interaction.editReply({
        embeds: [panelEmbed("Session Expired", "Run `/presetmessage` again when you're ready.")],
        components: [],
      }).catch(() => {});
      return;
    }

    const preset = PRESETS[presetInteraction.values[0]];
    await presetInteraction.deferUpdate();

    if (!preset) {
      await interaction.editReply({
        embeds: [panelEmbed("Preset Unavailable", "That saved preset could not be found. Please run the command again.")],
        components: [],
      });
      return;
    }

    const userSelect = new UserSelectMenuBuilder()
      .setCustomId("presetmessage:users")
      .setPlaceholder("Select one or more members")
      .setMinValues(1)
      .setMaxValues(25);

    const targetRows = [
      new ActionRowBuilder().addComponents(userSelect),
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId("presetmessage:everyone")
          .setLabel("Everyone in the support server")
          .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
          .setCustomId("presetmessage:cancel")
          .setLabel("Cancel")
          .setStyle(ButtonStyle.Secondary),
      ),
    ];

    await interaction.editReply({
      embeds: [panelEmbed(
        `Preset Selected: ${preset.label}`,
        "Choose specific members using the selector below, or select **Everyone in the support server**. Pluto will show you a confirmation before sending anything.",
      )],
      components: targetRows,
    });

    let targetInteraction;
    try {
      targetInteraction = await waitForComponent(
        response,
        interaction.user.id,
        ["presetmessage:users", "presetmessage:everyone", "presetmessage:cancel"],
      );
    } catch {
      await interaction.editReply({
        embeds: [panelEmbed("Session Expired", "No messages were sent. Run `/presetmessage` again to start a new session.")],
        components: [],
      }).catch(() => {});
      return;
    }

    if (targetInteraction.customId === "presetmessage:cancel") {
      await targetInteraction.update({
        embeds: [panelEmbed("Cancelled", "No messages were sent.")],
        components: [],
      });
      return;
    }

    let recipients;
    let audienceLabel;

    if (targetInteraction.customId === "presetmessage:everyone") {
      await targetInteraction.deferUpdate();
      await interaction.editReply({
        embeds: [panelEmbed("Preparing Recipient List", "Pluto is retrieving the human members of the support server. No messages have been sent.")],
        components: [],
      });

      const members = await interaction.guild.members.fetch();
      recipients = Array.from(members.values()).filter((member) => !member.user.bot);
      audienceLabel = "Everyone in the support server";
    } else {
      const selectedIds = targetInteraction.values.slice(0, 25);
      await targetInteraction.deferUpdate();
      recipients = (await Promise.all(
        selectedIds.map((id) => interaction.guild.members.fetch(id).catch(() => null)),
      )).filter((member) => member && !member.user.bot);
      audienceLabel = recipients.length === 1
        ? recipients[0].user.tag
        : `${recipients.length} selected members`;
    }

    if (!recipients.length) {
      await interaction.editReply({
        embeds: [panelEmbed("No Eligible Recipients", "No human members were found in the selected audience. No messages were sent.")],
        components: [],
      });
      return;
    }

    const confirmRow = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId("presetmessage:confirm")
        .setLabel(`Send to ${recipients.length} member${recipients.length === 1 ? "" : "s"}`)
        .setStyle(ButtonStyle.Success),
      new ButtonBuilder()
        .setCustomId("presetmessage:cancel")
        .setLabel("Cancel")
        .setStyle(ButtonStyle.Secondary),
    );

    await interaction.editReply({
      embeds: [panelEmbed(
        "⚠️ Confirm Message Delivery",
        `**Preset:** ${preset.label}\n**Audience:** ${audienceLabel}\n**Recipients:** ${recipients.length} human member(s)\n\nPlease review the preset before confirming. Pluto will send one direct message to each selected member. This action cannot be recalled.`,
      )],
      components: [confirmRow],
    });

    let confirmation;
    try {
      confirmation = await waitForComponent(
        response,
        interaction.user.id,
        ["presetmessage:confirm", "presetmessage:cancel"],
        ComponentType.Button,
      );
    } catch {
      await interaction.editReply({
        embeds: [panelEmbed("Session Expired", "No messages were sent because the confirmation was not received in time.")],
        components: [],
      }).catch(() => {});
      return;
    }

    if (confirmation.customId === "presetmessage:cancel") {
      await confirmation.update({
        embeds: [panelEmbed("Cancelled", "No messages were sent.")],
        components: [],
      });
      return;
    }

    await confirmation.deferUpdate();
    await interaction.editReply({
      embeds: [panelEmbed("💜 Pluto Is Sending", `Sending the **${preset.label}** preset to **${recipients.length}** member(s). This may take a little while.\n\n**Delivered:** 0\n**Failed:** 0\n**Remaining:** ${recipients.length}`)],
      components: [],
    });

    const dmEmbed = buildDmEmbed(preset);
    let delivered = 0;
    let failed = 0;
    let blocked = 0;

    for (let index = 0; index < recipients.length; index += 1) {
      const member = recipients[index];

      try {
        await member.send({ embeds: [dmEmbed] });
        delivered += 1;
      } catch (error) {
        failed += 1;
        if (Number(error?.code) === 50007) blocked += 1;
        logger.debug(`Preset DM delivery failed for member ${member.id}: ${error?.code || error?.message || "unknown error"}`);
      }

      const processed = index + 1;
      if (processed % 10 === 0 || processed === recipients.length) {
        await interaction.editReply({
          embeds: [panelEmbed(
            "💜 Pluto Is Sending",
            `Preset: **${preset.label}**\nAudience: **${audienceLabel}**\n\n**Delivered:** ${delivered}\n**Failed:** ${failed}\n**Remaining:** ${recipients.length - processed}`,
          )],
          components: [],
        }).catch(() => {});
      }

      if (processed < recipients.length) await delay(SEND_INTERVAL_MS);
    }

    logger.info("Private preset message delivery completed.", {
      preset: preset.label,
      guildId: interaction.guild.id,
      requestedBy: interaction.user.id,
      recipientCount: recipients.length,
      delivered,
      failed,
      blocked,
    });

    await interaction.editReply({
      embeds: [panelEmbed(
        "✅ Message Delivery Complete",
        `**Preset:** ${preset.label}\n**Audience:** ${audienceLabel}\n\n**Successfully delivered:** ${delivered}\n**Could not deliver:** ${failed}\n**DMs closed or unavailable:** ${blocked}\n\nNo further messages will be sent by this session.`,
      )],
      components: [],
    }).catch(() => {});
  },
};
