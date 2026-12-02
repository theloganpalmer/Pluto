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
            const commandDir = path.dirname(filePath);
            const category = path.basename(commandDir);

            if (!isCommandCategoryEnabled(category)) {
                logger.debug(`Skipping disabled command category: ${category} (${commandName})`);
                continue;
            }
            
            const commandModule = await import(`file://${filePath}`);
            const command = commandModule.default || commandModule;
            
            if (!command.data || !command.execute) {
                logger.warn(`Command at ${filePath} is missing required "data" or "execute" property.`);
                continue;
            }
            
            command.category = category;
            command.filePath = normalizedPath;
            
            const primaryCommandName = command.data.name;
            
            if (!uniqueCommandNames.has(primaryCommandName)) {
                uniqueCommandNames.add(primaryCommandName);
                client.commands.set(primaryCommandName, command);
            }
            
            const subcommands = getSubcommandInfo(command.data.toJSON());
            
            logger.info(`Loaded command: ${primaryCommandName} from ${normalizedPath} (category: ${category})`);
            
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

    const token = client.config?.bot?.token || client.token;
    if (!token) throw new Error('Discord bot token is unavailable for global slash command registration');

    logger.info(`Preparing to register ${totalSubcommands + commands.length} global commands`);
    logger.info('Validating commands before registration...');
    validateCommands(commands);
    logger.info('Command validation passed');

    const commandsToRegister = prepareCommandsForRegistration(commands);
    const registrationUrl = `https://discord.com/api/v10/applications/${clientId}/commands`;
    const registrationStartedAt = Date.now();
    logger.info(`Sending global command registration request for ${commandsToRegister.length} commands to Discord...`);

    let registeredCommands;
    let lastError;

    // Use a bounded native fetch request here so startup cannot silently wait forever
    // inside the REST queue. Retry transient network/API failures and honor Discord 429s.
    for (let attempt = 1; attempt <= 3; attempt += 1) {
        try {
            const response = await fetch(registrationUrl, {
                method: 'PUT',
                headers: {
                    Authorization: `Bot ${token}`,
                    'Content-Type': 'application/json',
                    'User-Agent': 'DiscordBot (https://github.com/theloganpalmer/Pluto, 2.1.0)'
                },
                body: JSON.stringify(commandsToRegister),
                signal: AbortSignal.timeout(30000)
            });

            const responseText = await response.text();
            let responseBody = null;
            try {
                responseBody = responseText ? JSON.parse(responseText) : null;
            } catch {
                responseBody = responseText;
            }

            if (response.status === 429) {
                const retryAfterSeconds = Number(responseBody?.retry_after ?? response.headers.get('Retry-After') ?? 1);
                if (attempt < 3) {
                    const waitMs = Math.min(Math.max(retryAfterSeconds * 1000, 1000), 30000);
                    logger.warn(`Discord rate-limited global command registration. Retrying in ${waitMs}ms (attempt ${attempt}/3).`);
                    await new Promise(resolve => setTimeout(resolve, waitMs));
                    continue;
                }
            } else if (response.ok) {
                registeredCommands = responseBody;
                break;
            } else if (response.status >= 500 && attempt < 3) {
                logger.warn(`Discord returned HTTP ${response.status} during global command registration. Retrying (attempt ${attempt}/3).`);
                await new Promise(resolve => setTimeout(resolve, attempt * 1500));
                continue;
            } else {
                const error = new Error(`Discord global command registration failed with HTTP ${response.status}: ${JSON.stringify(responseBody)}`);
                error.status = response.status;
                error.data = responseBody;
                throw error;
            }
        } catch (error) {
            lastError = error;
            if (attempt < 3 && (!error.status || error.status >= 500 || error.name === 'TimeoutError' || error.name === 'TypeError')) {
                logger.warn(`Global command registration attempt ${attempt}/3 failed: ${error.message}. Retrying shortly.`);
                await new Promise(resolve => setTimeout(resolve, attempt * 1500));
                continue;
            }
            throw error;
        }
    }

    if (!Array.isArray(registeredCommands)) {
        throw lastError || new Error('Discord did not return a valid global command registration response');
    }

    const registeredCount = registeredCommands.length;
    logger.info(`Discord completed the global command registration request in ${Date.now() - registrationStartedAt}ms; returned ${registeredCount} command objects`);

    const returnedNames = registeredCommands.map(command => command.name).filter(Boolean);
    logger.info(`Discord reports ${returnedNames.length} registered global commands: ${returnedNames.join(', ')}`);
    if (returnedNames.length !== commandsToRegister.length) {
        logger.warn(`Global registration response count mismatch: sent ${commandsToRegister.length}, received ${returnedNames.length}`);
    }

    logger.info('Global command registration request completed. Commands will propagate to servers where Pluto is installed.');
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