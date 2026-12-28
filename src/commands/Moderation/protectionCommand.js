import { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } from 'discord.js';
import { createEmbed, successEmbed, infoEmbed } from '../../utils/embeds.js';
import { getProtectionSettings, updateProtectionSettings } from '../../services/protectionSettings.js';

const LABELS = {
  antinuke: 'Anti-Nuke',
  antiraid: 'Anti-Raid',
  antiinvite: 'Anti-Invite',
  antispam: 'Anti-Spam',
};
const DESCRIPTIONS = {
  antinuke: 'Detects suspicious destructive administrator actions and alerts staff.',
  antiraid: 'Detects sudden joining bursts and alerts staff.',
  antiinvite: 'Removes unauthorized Discord invite links.',
  antispam: 'Detects repeated messages and message flooding.',
};

export function createProtectionCommand(name) {
  return {
    data: new SlashCommandBuilder()
      .setName(name)
      .setDescription(DESCRIPTIONS[name])
      .setDMPermission(false)
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
      .addSubcommand((sub) => sub.setName('enable').setDescription(`Enable ${LABELS[name]} protection.`))
      .addSubcommand((sub) => sub.setName('disable').setDescription(`Disable ${LABELS[name]} protection.`))
      .addSubcommand((sub) => sub.setName('status').setDescription('View the current protection settings.')),
    category: 'Moderation',
    requiredPermissions: PermissionFlagsBits.ManageGuild,
    async execute(interaction, _config, client) {
      if (!interaction.guild) {
        return interaction.reply({ content: 'This command can only be used in a server.', flags: MessageFlags.Ephemeral });
      }
      const action = interaction.options.getSubcommand();
      const current = (await getProtectionSettings(client, interaction.guild.id))[name];
      if (action === 'status') {
        const detail = name === 'antispam'
          ? `\n**Detection:** ${current.threshold} messages in ${current.windowMs / 1000}s\n**Timeout:** ${current.timeoutMs / 60000} minutes`
          : name === 'antiraid' || name === 'antinuke'
            ? `\n**Alert threshold:** ${current.threshold} actions in ${current.windowMs / 1000}s`
            : '';
        return interaction.reply({
          embeds: [createEmbed({
            title: `${LABELS[name]} Status`,
            description: `**Status:** ${current.enabled ? 'Enabled' : 'Disabled'}${detail}\n\n${name === 'antinuke' ? 'Detection and staff alerts only. Pluto will not automatically ban administrators.' : name === 'antiraid' ? 'Detection and staff alerts only. Pluto will not automatically kick new members.' : name === 'antiinvite' ? 'Invite links are removed unless posted by a server manager.' : 'Repeated messages are removed and the sender may receive a temporary timeout.'}`,
            color: 'primary',
          })],
          flags: MessageFlags.Ephemeral,
        });
      }
      const enabled = action === 'enable';
      await updateProtectionSettings(client, interaction.guild.id, name, { enabled });
      return interaction.reply({
        embeds: [successEmbed(`${LABELS[name]} ${enabled ? 'Enabled' : 'Disabled'}`, enabled
          ? `${LABELS[name]} protection is now active. Use /${name} status to review its behavior.`
          : `${LABELS[name]} protection has been turned off.`)],
        flags: MessageFlags.Ephemeral,
      });
    },
  };
}
