import { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } from 'discord.js';
import { getGuildConfig, updateGuildConfig } from '../../services/config/guildConfig.js';
import { logEvent } from '../../utils/moderation.js';
import { successEmbed, infoEmbed } from '../../utils/embeds.js';
import { getCommandPrefix } from '../../config/bot.js';

const DEFAULT_PREFIX = getCommandPrefix();

function canManagePrefix(interaction) {
  return Boolean(
    interaction.guild?.ownerId === interaction.user.id
    || interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)
    || interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)
    || interaction.member?.permissions?.has(PermissionFlagsBits.Administrator)
    || interaction.member?.permissions?.has(PermissionFlagsBits.ManageGuild)
  );
}

export default {
  data: new SlashCommandBuilder()
    .setName('prefix')
    .setDescription('View or change this server text command prefix')
    .setDMPermission(false)
    .addSubcommand((sub) => sub.setName('view').setDescription('Show this server current prefix'))
    .addSubcommand((sub) => sub.setName('set').setDescription('Set a new prefix for this server')
      .addStringOption((option) => option.setName('value').setDescription('New prefix, 1 to 5 characters').setMinLength(1).setMaxLength(5).setRequired(true)))
    .addSubcommand((sub) => sub.setName('reset').setDescription('Reset this server to the default prefix')),
  category: 'Moderation',

  async execute(interaction, _config, client) {
    if (!interaction.guild) {
      return interaction.reply({ embeds: [infoEmbed('Server Only', 'Use this command inside a server.')], flags: MessageFlags.Ephemeral });
    }
    const current = await getGuildConfig(client, interaction.guild.id);
    const subcommand = interaction.options.getSubcommand();
    if (subcommand === 'view') {
      const prefix = current.prefix || DEFAULT_PREFIX;
      return interaction.reply({ embeds: [infoEmbed('Server Prefix', 'This server prefix is ' + prefix + '. Use ' + prefix + 'help to run text commands.')], flags: MessageFlags.Ephemeral });
    }
    if (!canManagePrefix(interaction)) {
      return interaction.reply({ embeds: [infoEmbed('Permission Required', 'You need Manage Server or Administrator to change this server prefix.')], flags: MessageFlags.Ephemeral });
    }
    const prefix = subcommand === 'set' ? interaction.options.getString('value', true).trim() : DEFAULT_PREFIX;
    if (subcommand === 'set' && (!prefix || prefix.length > 5 || /\\s/.test(prefix) || prefix.startsWith('/'))) {
      return interaction.reply({ embeds: [infoEmbed('Invalid Prefix', 'Choose 1 to 5 non-space characters. A prefix cannot start with /.')], flags: MessageFlags.Ephemeral });
    }
    await updateGuildConfig(client, interaction.guild.id, { prefix });
    await logEvent({
      client,
      guild: interaction.guild,
      event: {
        action: 'Moderation Config Updated',
        target: 'Server prefix (' + interaction.guild.name + ')',
        executor: interaction.user.tag + ' (' + interaction.user.id + ')',
        reason: 'Server prefix changed to ' + prefix,
        metadata: { moderatorId: interaction.user.id, setting: 'prefix', prefix },
      },
    });
    return interaction.reply({
      embeds: [successEmbed(subcommand === 'set' ? 'Prefix Updated' : 'Prefix Reset', 'This server prefix is now ' + prefix + '. All prefix-enabled commands use it immediately.')],
      flags: MessageFlags.Ephemeral,
    });
  },
};