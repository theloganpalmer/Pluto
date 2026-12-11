import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import { Collection } from 'discord.js';
import { logger } from '../../utils/logger.js';
import { isCommandCategoryEnabled } from '../../config/bot.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const MAX_COMMANDS = 100;
const COMMAND_COUNT_WARN_THRESHOLD = 90;

// Pluto's active surface is intentionally limited to these moderation, Audit, and staff-DM commands.
const ALLOWED_COMMAND_NAMES = new Set([
    'addrole', 'afk', 'avatar', 'ban', 'boticon', 'botname', 'botrestart', 'cases', 'christmas', 'clean',
    'dadjoke', 'deleterole', 'dm', 'dog', 'flip', 'ignorerole', 'joinrole', 'kick',
    'lock', 'logging', 'membercount', 'massban', 'masskick', 'modconfig', 'modlogs', 'nickname',
    'ping', 'poll', 'prefix', 'purge', 'removerole', 'review', 'role', 'roll', 'say', 'support', 'tickets',
    'serverinfo', 'slowmode', 'softban', 'timeout', 'unban', 'unlock', 'untimeout',
    'uptime', 'usernotes', 'warn', 'warnings', 'whois',
]);

// These exact legacy utility commands are approved for Pluto. Their source folders
// remain disabled globally, and no other Utility/Fun/Tools/Core commands are loaded.
const PLUTO_EXTRA_COMMAND_NAMES = new Set([
    'avatar', 'flip', 'membercount', 'ping', 'roll', 'serverinfo', 'support', 'tickets', 'uptime',
]);

function getSubcommandInfo(commandData) {
    const subcommands = [];
    
    if (commandData.options) {
        for (const option of commandData.options) {
            if (option.type === 1) {
                subcommands.push(option.name);
            } else if (option.type === 2) {
                if (option.options) {
                    for (const subOption of option.options) {
                        if (subOption.type === 1) {
                            subcommands.push(`${option.name}/${subOption.name}`);
                        }
                    }
                }
            }
        }
    }
    
    return subcommands;
}

async function getAllFiles(directory, fileList = []) {
    const files = await fs.readdir(directory, { withFileTypes: true });
    
    for (const file of files) {
        const filePath = path.join(directory, file.name);
        
        if (file.isDirectory()) {
            if (file.name === 'modules') {
                continue;
            }
            await getAllFiles(filePath, fileList);
        } else if (file.name.endsWith('.js')) {
            fileList.push(filePath);
        }
    }
    
    return fileList;
}

export async function loadCommands(client) {
    client.commands = new Collection();
    const commandsPath = path.join(__dirname, '../../commands');
    const commandFiles = await getAllFiles(commandsPath);
    
    logger.info(`Found ${commandFiles.length} command files to load`);
    
    const uniqueCommandNames = new Set();
    
    for (const filePath of commandFiles) {
        try {
            const normalizedPath = filePath.replace(/\\\\/g, '/');
            
            const commandName = path.basename(filePath, '.js');
            if (!ALLOWED_COMMAND_NAMES.has(commandName.toLowerCase())) {
                logger.debug(`Skipping command outside Pluto's approved command list: ${commandName}`);
                continue;
            }
            const commandDir = path.dirname(filePath);
            const category = path.basename(commandDir);
            const isApprovedPlutoExtra = PLUTO_EXTRA_COMMAND_NAMES.has(commandName.toLowerCase());

            if (!isCommandCategoryEnabled(category) && !isApprovedPlutoExtra) {
                logger.debug(`Skipping disabled command category: ${category} (${commandName})`);
                continue;
            }

            const commandModule = await import(`file://${filePath}`);
            const command = commandModule.default || commandModule;
            
            if (!command.data || !command.execute) {
                logger.warn(`Command at ${filePath} is missing required "data" or "execute" property.`);
                continue;
            }
            
            command.category = isApprovedPlutoExtra ? 'Moderation' : category;
            command.filePath = normalizedPath;
            
            const primaryCommandName = command.data.name;
            
            if (!uniqueCommandNames.has(primaryCommandName)) {
                uniqueCommandNames.add(primaryCommandName);
                client.commands.set(primaryCommandName, command);
            }
            
            const subcommands = getSubcommandInfo(command.data.toJSON());
            
            logger.info(`Loaded command: ${primaryCommandName} from ${normalizedPath} (category: ${command.category})`);
            
            if (subcommands.length > 0) {
                logger.info(`  - Subcommands: ${subcommands.join(', ')}`);
            }
            
        } catch (error) {
            logger.error(`Error loading command from ${filePath}:`, error);
        }
    }
    
    const commandsWithSubcommands = Array.from(client.commands.values()).filter(cmd => {
        const subcommands = getSubcommandInfo(cmd.data.toJSON());
        return subcommands.length > 0;
    });
    
    const totalSubcommands = commandsWithSubcommands.reduce((total, cmd) => {
        return total + getSubcommandInfo(cmd.data.toJSON()).length;
    }, 0);
    
    const uniqueCommands = new Set();
    for (const [name, command] of client.commands.entries()) {
        if (command.data && command.data.name) {
            uniqueCommands.add(command.data.name);
        }
    }
    
    logger.info(`Loaded ${uniqueCommands.size} commands`);
    return client.commands;
}

function collectCommandPayloads(client) {
    const commands = [];
    let totalSubcommands = 0;
    const registeredNames = new Set();

    for (const command of client.commands.values()) {
        if (command.supportServerOnly) {
            logger.info(`Keeping support-server-only command out of global registration: ${command.data?.name || 'unknown'}`);
            continue;
        }
        if (!command.data || typeof command.data.toJSON !== 'function') {
            logger.warn(`Command missing data or toJSON method: ${command}`);
            continue;
        }

        const commandName = command.data.name;
        logger.debug(`Processing command for registration: ${commandName}`);

        if (registeredNames.has(commandName)) {
            logger.debug(`Skipping duplicate command: ${commandName}`);
            continue;
        }

        registeredNames.add(commandName);
        const commandJson = command.data.toJSON();
        commands.push(commandJson);
        totalSubcommands += getSubcommandInfo(commandJson).length;

        if (process.env.NODE_ENV !== 'production') {
            logger.debug(`Registering command: ${commandName}`);
        }
    }

    return { commands, totalSubcommands };
}

function validateCommands(commands) {
    const validationErrors = [];

    for (const cmd of commands) {
        if (cmd.name && cmd.name.length > 32) {
            validationErrors.push(`Command ${cmd.name} has name longer than 32 chars: "${cmd.name}" (${cmd.name.length} chars)`);
        }
        if (cmd.description && cmd.description.length > 100) {
            validationErrors.push(`Command ${cmd.name} has description longer than Discord's 100-character limit: "${cmd.description}" (${cmd.description.length} chars)`);
        }

        if (!cmd.options) continue;

        for (const option of cmd.options) {
            if (option.name && option.name.length > 32) {
                validationErrors.push(`Command ${cmd.name} option ${option.name} has name longer than 32 chars: "${option.name}" (${option.name.length} chars)`);
            }
            if (option.description && option.description.length > 100) {
                validationErrors.push(`Command ${cmd.name} option ${option.name} has description longer than Discord's 100-character limit: "${option.description}" (${option.description.length} chars)`);
            }

            if (option.choices) {
                for (const choice of option.choices) {
                    if (choice.name && choice.name.length > 100) {
                        validationErrors.push(`Command ${cmd.name} option ${option.name} choice ${choice.name} has name longer than Discord's 100-character limit: "${choice.name}" (${choice.name.length} chars)`);
                    }
                    if (choice.value && choice.value.length > 100) {
                        validationErrors.push(`Command ${cmd.name} option ${option.name} choice ${choice.name} has value longer than 100 chars: "${choice.value}" (${choice.value.length} chars)`);
                    }
                }
            }

            if (!option.options) continue;

            for (const subOption of option.options) {
                if (subOption.name && subOption.name.length > 32) {
                    validationErrors.push(`Command ${cmd.name} subcommand ${option.name} option ${subOption.name} has name longer than 32 chars: "${subOption.name}" (${subOption.name.length} chars)`);
                }
                if (subOption.description && subOption.description.length > 100) {
                    validationErrors.push(`Command ${cmd.name} subcommand ${option.name} option ${subOption.name} has description longer than Discord's 100-character limit: "${subOption.description}" (${subOption.description.length} chars)`);
                }

                if (!subOption.choices) continue;

                for (const choice of subOption.choices) {
                    if (choice.name && choice.name.length > 100) {
                        validationErrors.push(`Command ${cmd.name} subcommand ${option.name} option ${subOption.name} choice ${choice.name} has name longer than Discord's 100-character limit: "${choice.name}" (${choice.name.length} chars)`);
                    }
                    if (choice.value && choice.value.length > 100) {
                        validationErrors.push(`Command ${cmd.name} subcommand ${option.name} option ${subOption.name} choice ${choice.name} has value longer than 100 chars: "${choice.name}" (${choice.name.length} chars)`);
                    }
                }
            }
        }
    }

    if (validationErrors.length > 0) {
        logger.error('Command validation failed. Errors:');
        validationErrors.forEach((error) => logger.error(`  - ${error}`));
        throw new Error(`Command validation failed with ${validationErrors.length} errors`);
    }
}

function prepareCommandsForRegistration(commands) {
    if (commands.length >= COMMAND_COUNT_WARN_THRESHOLD) {
        logger.warn(`Command count (${commands.length}) is near Discord's ${MAX_COMMANDS} global command limit`);
    }

    if (commands.length <= MAX_COMMANDS) return commands;

    throw new Error(`Cannot register ${commands.length} global commands: Discord allows at most ${MAX_COMMANDS}. Disable or consolidate commands before registration.`);
}

async function registerGlobalCommands(client, clientId, commands, totalSubcommands) {
    if (!clientId) throw new Error('CLIENT_ID is required for global slash command registration');

    if (!client.application?.commands || typeof client.application.commands.set !== 'function') {
        throw new Error('Discord application command manager is unavailable. The client must be ready before global registration.');
    }

    const connectedApplicationId = client.application.id;
    if (!connectedApplicationId || connectedApplicationId !== clientId) {
        throw new Error(`CLIENT_ID mismatch: configured ${clientId}, connected Discord application ${connectedApplicationId || 'unknown'}`);
    }

    logger.info(`Preparing to register ${totalSubcommands + commands.length} global commands`);
    logger.info('Validating commands before registration...');
    validateCommands(commands);
    logger.info('Command validation passed');

    const commandsToRegister = prepareCommandsForRegistration(commands);
    const registrationStartedAt = Date.now();

    logger.info(`Sending ${commandsToRegister.length} global commands through Discord.js application.commands.set() (20-second watchdog)...`);

    try {
        let timeoutHandle;
        const timeout = new Promise((_, reject) => {
            timeoutHandle = setTimeout(() => {
                const error = new Error('Discord global command registration did not finish within 20 seconds. Continuing startup so per-guild command synchronization can still run.');
                error.code = 'COMMAND_REGISTRATION_TIMEOUT';
                reject(error);
            }, 20000);
        });

        let registeredCommands;
        try {
            registeredCommands = await Promise.race([
                client.application.commands.set(commandsToRegister),
                timeout,
            ]);
        } finally {
            clearTimeout(timeoutHandle);
        }

        if (!registeredCommands || typeof registeredCommands.size !== 'number') {
            throw new Error('Discord.js returned an invalid command collection after global registration');
        }

        const returnedNames = Array.from(registeredCommands.values()).map(command => command.name).filter(Boolean);
        logger.info(`Discord accepted global command registration in ${Date.now() - registrationStartedAt}ms; returned ${registeredCommands.size} command objects`);
        logger.info(`Discord confirms ${returnedNames.length} global commands: ${returnedNames.join(', ')}`);

        if (registeredCommands.size !== commandsToRegister.length) {
            throw new Error(`Discord command count mismatch: sent ${commandsToRegister.length}, received ${registeredCommands.size}`);
        }

        logger.info('Global slash command registration completed successfully.');
        return registeredCommands;
    } catch (error) {
        const status = error.status ?? error.statusCode ?? 'unknown';
        const code = error.code ?? 'none';
        const apiMessage = error.rawError?.message ?? error.message ?? String(error);
        logger.error(`Global slash command registration failed after ${Date.now() - registrationStartedAt}ms (HTTP ${status}, Discord code ${code}): ${apiMessage}`);
        throw error;
    }
}

export async function registerSupportServerCommands(client) {
    const supportCommands = Array.from(client.commands.values())
        .filter((command) => command.supportServerOnly && command.data?.toJSON)
        .map((command) => command.data.toJSON());

    if (supportCommands.length === 0) return true;

    let supportGuildId = String(process.env.SUPPORT_GUILD_ID || '').trim();
    if (!supportGuildId) {
        try {
            const invite = await client.fetchInvite('QnWNz2dKCE');
            supportGuildId = invite?.guild?.id || '';
        } catch (error) {
            logger.warn(`Could not resolve Pluto support server from its configured invite: ${error.message}`);
        }
    }

    if (!supportGuildId) {
        logger.error('SUPPORT_GUILD_ID is not configured and the support invite could not be resolved. /botrestart was not registered.');
        return false;
    }

    client.supportGuildId = supportGuildId;
    const guild = client.guilds.cache.get(supportGuildId)
        || await client.guilds.fetch(supportGuildId).catch(() => null);

    if (!guild) {
        logger.error(`Pluto is not a member of support server ${supportGuildId}. Support-only commands were not registered.`);
        return false;
    }

    const existing = await guild.commands.fetch();
    const supportNames = new Set(supportCommands.map((command) => command.name));
    const preserved = Array.from(existing.values())
        .filter((command) => !supportNames.has(command.name))
        .map((command) => command.toJSON());
    const registered = await guild.commands.set([...preserved, ...supportCommands]);

    logger.info(`Registered ${supportCommands.length} support-server-only command(s) in ${guild.name}: ${supportCommands.map((command) => command.name).join(', ')}`);
    return registered.size >= supportCommands.length;
}

export async function registerGuildCommandsForGuild(client, guild) {
    if (!guild?.commands?.set) {
        throw new Error('Guild command manager is unavailable for immediate command synchronization');
    }

    const { commands } = collectCommandPayloads(client);
    const supportCommands = Array.from(client.commands.values())
        .filter((command) => command.supportServerOnly && command.data?.toJSON)
        .map((command) => command.data.toJSON());
    const isSupportGuild = Boolean(client.supportGuildId && guild.id === client.supportGuildId);
    const payload = isSupportGuild ? [...commands, ...supportCommands] : commands;

    validateCommands(payload);
    const registered = await guild.commands.set(payload);
    const expectedNames = payload.map((command) => command.name);
    const actualNames = Array.from(registered.values()).map((command) => command.name);
    const missingNames = expectedNames.filter((name) => !actualNames.includes(name));

    if (missingNames.length) {
        throw new Error(`Guild command sync incomplete for ${guild.id}; missing: ${missingNames.join(', ')}`);
    }

    logger.info(`Verified ${actualNames.length} guild command(s) in ${guild.name} (${guild.id})${isSupportGuild ? ' including support-only commands' : ''}: ${actualNames.join(', ')}`);
    return registered;
}

export async function registerCommandsInAllGuilds(client) {
    const results = [];
    for (const guild of client.guilds.cache.values()) {
        try {
            results.push(await registerGuildCommandsForGuild(client, guild));
        } catch (error) {
            logger.error(`Immediate guild command sync failed for ${guild.name} (${guild.id}): ${error.message}`);
        }
    }
    return results;
}

export async function registerCommands(client, options = {}) {
    const { clientId = null } = options;

    try {
        const { commands, totalSubcommands } = collectCommandPayloads(client);
        await registerGlobalCommands(client, clientId, commands, totalSubcommands);
    } catch (error) {
        logger.error('Error registering commands:', error);
        throw error;
    }
}

export async function reloadCommand(client, commandName) {
    const command = client.commands.get(commandName);
    
    if (!command) {
        return { success: false, message: `Command "${commandName}" not found` };
    }
    
    try {
        const commandPath = path.resolve(command.filePath);
        const moduleUrl = pathToFileURL(commandPath);
        moduleUrl.searchParams.set('t', Date.now().toString());

        const newCommand = (await import(moduleUrl.href)).default;
        
        client.commands.set(commandName, newCommand);
        
        logger.info(`Reloaded command: ${commandName}`);
        return { success: true, message: `Successfully reloaded command "${commandName}"` };
    } catch (error) {
        logger.error(`Error reloading command "${commandName}":`, error);
        return { success: false, message: `Error reloading command: ${error.message}` };
    }
}