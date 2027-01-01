import { Client } from 'discord.js';
import { loadCommands } from '../src/handlers/loaders/commandLoader.js';

process.env.NODE_ENV = 'test';
const client = new Client({ intents: [] });
await loadCommands(client);

const expected = [
  'addrole','afk','avatar','ban','boticon','botname','botrestart','cases','christmas','clean','dadjoke',
  'deleterole','dm','dog','flip','ignorerole','joinrole','kick','lock','logging',
  'massban','masskick','modconfig','modlogs','nickname','ping','poll','prefix','presetmessage','purge',
  'removerole','review','role','roll','say','ticket','serverinfo','slowmode','softban','timeout','unban',
  'unlock','untimeout','uptime','usernotes','verify','warn','warnings','whois',
].sort();
const loaded = [...client.commands.keys()].sort();
const missing = expected.filter(name => !loaded.includes(name));
const unexpected = loaded.filter(name => !expected.includes(name));
if (missing.length || unexpected.length) {
  console.error({ missing, unexpected, loaded });
  process.exitCode = 1;
} else {
  for (const [name, command] of client.commands) {
    if (!command.data?.toJSON || typeof command.execute !== 'function') {
      throw new Error(`Invalid command module: ${name}`);
    }
    command.data.toJSON();
  }
  console.log(`Validated ${loaded.length} Pluto commands and their Discord slash-command payloads.`);
}
client.destroy();
