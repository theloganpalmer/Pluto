import {
  SlashCommandBuilder,
  PermissionFlagsBits,
  MessageFlags,
} from 'discord.js';
import { createEmbed, successEmbed, infoEmbed } from '../../utils/embeds.js';
import { getGuildConfig, updateGuildConfig } from '../../services/config/guildConfig.js';
import { logEvent } from '../../utils/moderation.js';

async function auditConfigChange(client, guild, interaction, reason) {
  await logEvent({
    client,
    guild,
    event: {
      action: 'Moderation Config Updated',
      target: `Moderation settings (${guild.name})`,
      executor: `${interaction.user.tag} (${interaction.user.id})`,
      reason,
      metadata: { moderatorId: interaction.user.id, configChange: reason },
    },
  });
}

function canManageSettings(member, guild) {
  return guild.ownerId === member.id || member.permissions.has(PermissionFlagsBits.Administrator)
    || member.permissions.has(PermissionFlagsBits.ManageGuild);
}

export default {
  data: new SlashCommandBuilder()
    .setName('modconfig')
    .setDescription('Configure Pluto moderation and staff roles. Use /logging channel for the Audit channel.')
    .setDMPermission(false)
    .addSubcommand((sub) => sub.setName('manager-add').setDescription('Add a manager role.')
      .addRoleOption((o) => o.setName('role').setDescription('Role allowed to manage moderation settings.').setRequired(true)))
    .addSubcommand((sub) => sub.setName('manager-remove').setDescription('Remove a manager role.')
      .addRoleOption((o) => o.setName('role').setDescription('Manager role to remove.').setRequired(true)))
    .addSubcommand((sub) => sub.setName('manager-list').setDescription('Show configured manager roles.'))
    .addSubcommand((sub) => sub.setName('moderator-role').setDescription('Set or clear the primary moderator role.')
      .addRoleOption((o) => o.setName('role').setDescription('Moderator role. Leave empty to clear.').setRequired(false)))
    .addSubcommand((sub) => sub.setName('dm-notices').setDescription('Enable or disable automatic moderation DMs.')
      .addBooleanOption((o) => o.setName('enabled').setDescription('Whether Pluto should DM users about moderation actions.').setRequired(true)))
    .addSubcommand((sub) => sub.setName('settings').setDescription('View the current moderation configuration.')),

  category: 'Moderation',

  async execute(interaction, _config, client) {
    if (!interaction.guild) return;
    const current = await getGuildConfig(client, interaction.guild.id);
    if (!canManageSettings(interaction.member, interaction.guild)) {
      return interaction.reply({ embeds: [infoEmbed('Permission Required', 'Only the server owner or administrators with Manage Server can change moderation settings.')], flags: MessageFlags.Ephemeral });
    }

    const sub = interaction.options.getSubcommand();

    if (sub === 'manager-add' || sub === 'manager-remove') {
      const role = interaction.options.getRole('role', true);
      if (role.id === interaction.guild.id) {
        return interaction.reply({ embeds: [infoEmbed('Invalid Role', 'The @everyone role cannot be assigned as a moderation manager role.')], flags: MessageFlags.Ephemeral });
      }
      const roles = new Set(Array.isArray(current.managerRoles) ? current.managerRoles : []);
      if (sub === 'manager-add') roles.add(role.id);
      else roles.delete(role.id);
      const managerRoles = [...roles];
      await updateGuildConfig(client, interaction.guild.id, { managerRoles });
      await auditConfigChange(client, interaction.guild, interaction, `${sub === 'manager-add' ? 'Added' : 'Removed'} manager role ${role.name} (${role.id})`);
      return interaction.reply({
        embeds: [successEmbed(sub === 'manager-add' ? 'Manager Role Added' : 'Manager Role Removed',
          sub === 'manager-add' ? `${role} can now manage moderation settings and use moderation commands.` : `${role} was removed from the manager role list.`)],
        flags: MessageFlags.Ephemeral,
      });
    }

    if (sub === 'manager-list') {
      const roles = (current.managerRoles || []).map((id) => interaction.guild.roles.cache.get(id)).filter(Boolean);
      return interaction.reply({
        embeds: [createEmbed({ title: 'Moderation Manager Roles', description: roles.length ? roles.map((role) => `• ${role} (${role.id})`).join('\n') : 'No manager roles configured. Add one with `/modconfig manager-add`.', color: 'primary' })],
        flags: MessageFlags.Ephemeral,
      });
    }

    if (sub === 'dm-notices') {
      const enabled = interaction.options.getBoolean('enabled', true);
      await updateGuildConfig(client, interaction.guild.id, { moderationDms: enabled });
      await auditConfigChange(client, interaction.guild, interaction, `Automatic moderation DMs ${enabled ? 'enabled' : 'disabled'}`);
      return interaction.reply({
        embeds: [successEmbed('Moderation DMs Updated', enabled ? 'Automatic moderation notices are enabled.' : 'Automatic moderation notices are disabled.')],
        flags: MessageFlags.Ephemeral,
      });
    }

    if (sub === 'moderator-role') {
      const role = interaction.options.getRole('role');
      if (role?.id === interaction.guild.id) {
        return interaction.reply({ embeds: [infoEmbed('Invalid Role', 'The @everyone role cannot be assigned as the moderator role.')], flags: MessageFlags.Ephemeral });
      }
      await updateGuildConfig(client, interaction.guild.id, { modRole: role?.id ?? null });
      await auditConfigChange(client, interaction.guild, interaction, `Primary moderator role ${role ? `set to ${role.name} (${role.id})` : 'cleared'}`);
      return interaction.reply({
        embeds: [successEmbed('Moderator Role Updated', role ? `${role} is now the primary moderator role.` : 'The primary moderator role has been cleared.')],
        flags: MessageFlags.Ephemeral,
      });
    }


    const modRole = current.modRole ? interaction.guild.roles.cache.get(current.modRole) : null;
    const managerRoles = (current.managerRoles || []).map((id) => interaction.guild.roles.cache.get(id)).filter(Boolean);
    const auditId = current.logging?.channels?.audit || current.logChannelId;
    const auditChannel = auditId ? interaction.guild.channels.cache.get(auditId) : null;
    return interaction.reply({
      embeds: [createEmbed({
        title: 'Pluto Moderation Settings',
        description: [
          `**Moderator role:** ${modRole || 'Not set'}`,
          `**Manager roles:** ${managerRoles.length ? managerRoles.join(', ') : 'None configured'}`,
          `**Automatic moderation DMs:** ${current.moderationDms === false ? 'Disabled' : 'Enabled'}`,
          `**Audit log channel:** ${auditChannel || 'Not set'}`,
          `**Logging:** ${current.logging?.enabled ? 'Enabled' : 'Disabled'}`,
        ].join('\n'),
        color: 'primary',
        footer: 'Use /modconfig for staff roles and /logging channel for Audit logs.',
      })],
      flags: MessageFlags.Ephemeral,
    });
  },
};
