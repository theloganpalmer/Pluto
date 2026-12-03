import { SlashCommandBuilder, PermissionFlagsBits, MessageFlags, EmbedBuilder } from 'discord.js';
const keyFor = id => `guild:${id}:join_roles`;
export default {
  data: new SlashCommandBuilder().setName('joinrole').setDescription('Manage roles automatically given to new members')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
    .addSubcommand(s => s.setName('add').setDescription('Add a role to the join-role list').addRoleOption(o => o.setName('role').setDescription('Role to assign').setRequired(true)))
    .addSubcommand(s => s.setName('delete').setDescription('Remove a role from the join-role list').addRoleOption(o => o.setName('role').setDescription('Role to remove').setRequired(true)))
    .addSubcommand(s => s.setName('edit').setDescription('View and edit all join roles')
      .addStringOption(o => o.setName('action').setDescription('How to edit the list').setRequired(true).addChoices({name:'View current roles',value:'view'},{name:'Add a role',value:'add'},{name:'Delete a role',value:'delete'},{name:'Swap a role',value:'swap'}))
      .addRoleOption(o => o.setName('role').setDescription('Role to add, delete, or replace'))
      .addRoleOption(o => o.setName('replacement').setDescription('New role when swapping'))),
  category: 'Moderation',
  async execute(interaction, _config, client) {
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageRoles)) return interaction.editReply({ content: 'You need Manage Roles.', flags: MessageFlags.Ephemeral });
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const guild = interaction.guild, sub = interaction.options.getSubcommand();
    let roles = (await client.db.get(keyFor(guild.id), [])) || [];
    const role = interaction.options.getRole('role');
    if (sub === 'add' || (sub === 'edit' && interaction.options.getString('action') === 'add')) {
      if (!role) return interaction.editReply({ content: 'Choose a role to add.', flags: MessageFlags.Ephemeral });
      if (!guild.members.me?.permissions.has(PermissionFlagsBits.ManageRoles) || role.managed || role.position >= guild.members.me.roles.highest.position) return interaction.editReply({ content: 'Pluto cannot assign that role. Check role hierarchy.', flags: MessageFlags.Ephemeral });
      if (!roles.includes(role.id)) roles.push(role.id);
    } else if (sub === 'delete' || (sub === 'edit' && interaction.options.getString('action') === 'delete')) {
      if (!role) return interaction.editReply({ content: 'Choose a role to remove.', flags: MessageFlags.Ephemeral });
      roles = roles.filter(id => id !== role.id);
    } else if (sub === 'edit' && interaction.options.getString('action') === 'swap') {
      const replacement = interaction.options.getRole('replacement');
      if (!role || !replacement || !roles.includes(role.id)) return interaction.editReply({ content: 'Choose an existing join role and a replacement role.', flags: MessageFlags.Ephemeral });
      if (!guild.members.me?.permissions.has(PermissionFlagsBits.ManageRoles) || replacement.managed || replacement.position >= guild.members.me.roles.highest.position) return interaction.editReply({ content: 'Pluto cannot assign the replacement role. Check role hierarchy.', flags: MessageFlags.Ephemeral });
      roles = roles.map(id => id === role.id ? replacement.id : id);
      roles = [...new Set(roles)];
    }
    await client.db.set(keyFor(guild.id), roles);
    const display = roles.length ? roles.map(id => `• <@&${id}>`).join('\n') : 'No join roles configured.';
    return interaction.editReply({ embeds: [new EmbedBuilder().setColor(0xA78BFA).setTitle('Join Roles').setDescription(`${display}\n\nNew members will receive these roles automatically.`).setFooter({ text: 'Pluto ✦' })], flags: MessageFlags.Ephemeral });
  },
};