import { logger } from '../utils/logger.js';

/*
 * ============================================================
 *  PLUTO BOT CONFIGURATION
 * ============================================================
 *  This is the main settings file. Most things you'll want to
 *  change are right here, in plain English.
 *
 *  QUICK START
 *  1. Change the bot's name in one place: BOT_NAME below.
 *  2. Turn features on/off in the "FEATURE TOGGLES" section.
 *  3. Put secrets (token, IDs, database) in your .env file,
 *     never in this file.
 *
 *  .env SETTINGS THIS FILE READS
 *  - DISCORD_TOKEN (or TOKEN)  Your bot token (required)
 *  - CLIENT_ID                 Your bot's application ID (required)
 *  - OWNER_IDS                 Owner user IDs, comma separated
 *  - PREFIX                    Text command prefix (default "!")
 *  - MAINTENANCE_MODE          "true" = only owners can use commands
 *  - TEST_GUILD_ID             Optional test server ID
 *  - DATABASE_URL              Postgres connection (required in production)
 *                              or POSTGRES_HOST / POSTGRES_USER /
 *                              POSTGRES_PASSWORD instead
 * ============================================================
 */

// Change this one line to rename the bot everywhere in this file.
const BOT_NAME = "Pluto";

export const botConfig = {
  // =========================
  // BRANDING
  // =========================
  branding: {
    // The bot's display name.
    name: BOT_NAME,
  },

  // =========================
  // COMMAND BEHAVIOR
  // =========================
  commands: {
    // Bot owners. Set OWNER_IDS in your .env file (comma separated).
    // Owners can use owner/admin-level commands.
    owners: process.env.OWNER_IDS?.split(",").map((id) => id.trim()).filter(Boolean) || [],

    // Seconds a user must wait between uses of the same command.
    defaultCooldown: 3,

    // If true, old commands are removed before new ones are registered.
    deleteCommands: false,

    // Optional test server ID (not used for command registration).
    testGuildId: process.env.TEST_GUILD_ID,

    // When true (or MAINTENANCE_MODE=true in .env), only owners can run commands.
    maintenanceMode: process.env.MAINTENANCE_MODE === "true",

    // Prefix for text commands (for example "!" means "!ping").
    // Both slash commands and prefix commands work.
    prefix: process.env.PREFIX || "!",
  },

  // =========================
  // APPLICATIONS SYSTEM
  // =========================
  applications: {
    // Questions shown when someone fills out an application.
    defaultQuestions: [
      { question: "What is your name?", required: true },
      { question: "How old are you?", required: true },
      { question: "Why do you want to join?", required: true },
    ],

    // Embed colors for each application status.
    statusColors: {
      pending: "#FFA500",
      approved: "#00FF00",
      denied: "#FF0000",
    },

    // Hours a user must wait before submitting another application.
    applicationCooldown: 24,

    // Days before denied applications are deleted automatically.
    deleteDeniedAfter: 7,

    // Days before approved applications are deleted automatically.
    deleteApprovedAfter: 30,

    // Role IDs allowed to manage applications.
    managerRoles: [],
  },

  // =========================
  // EMBED COLORS & BRANDING
  // =========================
  // This is the single place to change the bot's colors.
  embeds: {
    colors: {
      // Main brand colors.
      primary: "#336699",
      secondary: "#2F3136",

      // Colors for success / error / warning / info messages.
      success: "#57F287",
      error: "#ED4245",
      warning: "#FEE75C",
      info: "#3498DB",

      // Neutral colors.
      light: "#FFFFFF",
      dark: "#202225",
      gray: "#99AAB5",

      // Handy color shortcuts.
      blurple: "#5865F2",
      green: "#57F287",
      yellow: "#FEE75C",
      fuchsia: "#EB459E",
      red: "#ED4245",
      black: "#000000",

      // Feature-specific colors.
      giveaway: {
        active: "#57F287",
        ended: "#ED4245",
      },
      ticket: {
        open: "#57F287",
        claimed: "#FAA61A",
        closed: "#ED4245",
        pending: "#99AAB5",
      },
      economy: "#F1C40F",
      birthday: "#E91E63",
      moderation: "#9B59B6",

      // Ticket priority colors.
      priority: {
        none: "#95A5A6",
        low: "#3498db",
        medium: "#2ecc71",
        high: "#f1c40f",
        urgent: "#e74c3c",
      },
    },
    footer: {
      // Text shown at the bottom of bot embeds.
      text: BOT_NAME,
      // Footer icon image (null = no icon).
      icon: null,
    },
    // Default embed thumbnail image (null = none).
    thumbnail: null,
    author: {
      // Optional author line at the top of embeds (null = none).
      name: null,
      icon: null,
      url: null,
    },
  },

  // =========================
  // ECONOMY SETTINGS
  // =========================
  economy: {
    currency: {
      // What the currency is called.
      name: "coins",
      namePlural: "coins",
      // Symbol shown next to balances.
      symbol: "$",
    },

    // Balance new users start with.
    startingBalance: 0,

    // Max bank balance before upgrades.
    baseBankCapacity: 100000,

    // Coins given by the daily command.
    dailyAmount: 100,

    // Work command payout range.
    workMin: 10,
    workMax: 100,

    // Beg command payout range.
    begMin: 5,
    begMax: 50,

    // Cooldowns in milliseconds (shown as hours x minutes x seconds x 1000).
    cooldowns: {
      daily: 24 * 60 * 60 * 1000, // 24 hours
      work: 60 * 60 * 1000,       // 1 hour
      crime: 2 * 60 * 60 * 1000,  // 2 hours
      rob: 4 * 60 * 60 * 1000,    // 4 hours
    },

    // Chance a rob succeeds (0.4 = 40%).
    robSuccessRate: 0.4,

    // Jail time after a failed rob, in milliseconds (3600000 = 1 hour).
    robFailJailTime: 3600000,
  },

  // =========================
  // SHOP SETTINGS
  // =========================
  // Add shop defaults here when needed.
  shop: {},

  // =========================
  // TICKET SYSTEM
  // =========================
  tickets: {
    // Category where new tickets are created (null = no forced category).
    defaultCategory: null,

    // Role IDs allowed to manage and support tickets.
    supportRoles: [],

    // Priority levels staff can assign.
    priorities: {
      none: { emoji: "⚪", color: "#95A5A6", label: "None" },
      low: { emoji: "🟢", color: "#2ECC71", label: "Low" },
      medium: { emoji: "🟡", color: "#F1C40F", label: "Medium" },
      high: { emoji: "🔴", color: "#E74C3C", label: "High" },
      urgent: { emoji: "🚨", color: "#E91E63", label: "Urgent" },
    },

    // Priority given to new tickets.
    defaultPriority: "none",

    // Category where closed tickets are moved.
    archiveCategory: null,

    // Channel ID where ticket logs are posted.
    logChannel: null,
  },

  // =========================
  // GIVEAWAY SETTINGS
  // =========================
  giveaways: {
    // Default length: 86400000 ms = 24 hours.
    defaultDuration: 86400000,

    // How many winners a giveaway can have.
    minimumWinners: 1,
    maximumWinners: 10,

    // Shortest and longest allowed giveaway (milliseconds).
    minimumDuration: 300000,     // 5 minutes
    maximumDuration: 2592000000, // 30 days

    // Role IDs allowed to host giveaways.
    allowedRoles: [],

    // Role IDs that skip giveaway restrictions.
    bypassRoles: [],
  },

  // =========================
  // BIRTHDAY SETTINGS
  // =========================
  birthday: {
    // Role given to members on their birthday.
    defaultRole: null,

    // Channel ID for birthday announcements.
    announcementChannel: null,

    // Timezone used to work out birthdays.
    timezone: "UTC",
  },

  // =========================
  // VERIFICATION SETTINGS
  // =========================
  verification: {
    // Message on the verification panel.
    defaultMessage: "Click the button below to verify yourself and gain access to the server!",

    // Text on the verify button.
    defaultButtonText: "Verify",

    // Automatic verification.
    autoVerify: {
      // Who gets verified automatically:
      // - "none"        = everyone, immediately
      // - "account_age" = only accounts older than the set number of days
      // - "server_size" = everyone, but only in smaller servers
      defaultCriteria: "none",

      // Days required when the criteria is "account_age".
      defaultAccountAgeDays: 7,

      // Used when the criteria is "server_size":
      // auto-verify if the server has fewer members than this.
      serverSizeThreshold: 1000,

      // Allowed range for the account age requirement (days).
      minAccountAge: 1,
      maxAccountAge: 365,

      // Send the user a DM after they verify.
      sendDMNotification: true,

      // Plain-English description of each mode.
      criteria: {
        account_age: "Account must be older than specified days",
        server_size: "All users if server has less than 1000 members",
        none: "All users immediately",
      },
    },

    // Minimum time between verification attempts (5000 ms = 5 seconds).
    verificationCooldown: 5000,

    // Max failed attempts allowed within the window below.
    maxVerificationAttempts: 3,

    // Window for counting attempts (60000 ms = 1 minute).
    attemptWindow: 60000,

    // Memory safety limits (prevents unbounded growth).
    maxCooldownEntries: 10000,
    maxAttemptEntries: 10000,
    // How often old entries are cleaned up (300000 ms = 5 minutes).
    cooldownCleanupInterval: 300000,
    // Max size of audit metadata (bytes).
    maxAuditMetadataBytes: 4096,
    // Max audit entries kept in memory.
    maxInMemoryAuditEntries: 1000,
    // Log every verification action.
    logAllVerifications: true,
    // Keep verification audit history.
    keepAuditTrail: true,
  },

  // =========================
  // WELCOME / GOODBYE MESSAGES
  // =========================
  welcome: {
    // Placeholders: {user}, {server}, {memberCount}
    defaultWelcomeMessage:
      "Welcome {user} to {server}! We now have {memberCount} members!",
    // Placeholders: {user}, {memberCount}
    defaultGoodbyeMessage:
      "{user} has left the server. We now have {memberCount} members.",
    // Channel IDs (null = not set).
    defaultWelcomeChannel: null,
    defaultGoodbyeChannel: null,
  },

  // =========================
  // COUNTER CHANNELS
  // =========================
  counters: {
    defaults: {
      name: "{name} Counter",
      description: "Server {name} counter",
      // Channel type used for counters (usually "voice").
      type: "voice",
      // {count} is replaced automatically.
      channelName: "{name}-{count}",
    },
    permissions: {
      deny: ["VIEW_CHANNEL"],
      allow: ["VIEW_CHANNEL", "CONNECT", "SPEAK"],
    },
    messages: {
      created: "✅ Created counter **{name}**",
      deleted: "🗑️ Deleted counter **{name}**",
      updated: "🔄 Updated counter **{name}**",
    },
    types: {
      members: {
        name: "👥 Members",
        description: "Total members in the server",
        getCount: (guild) => guild.memberCount.toString(),
      },
      bots: {
        name: "🤖 Bots",
        description: "Total bot accounts in the server",
        getCount: (guild) =>
          guild.members.cache.filter((m) => m.user.bot).size.toString(),
      },
      members_only: {
        name: "👤 Humans",
        description: "Total human members (non-bots)",
        getCount: (guild) =>
          guild.members.cache.filter((m) => !m.user.bot).size.toString(),
      },
    },
  },

  // =========================
  // GENERIC BOT MESSAGES
  // =========================
  messages: {
    noPermission: "You do not have permission to use this command.",
    cooldownActive: "Please wait {time} before using this command again.",
    errorOccurred: "An error occurred while executing this command.",
    missingPermissions:
      "I am missing required permissions to perform this action.",
    commandDisabled: "This command has been disabled.",
    maintenanceMode: "The bot is currently in maintenance mode.",
  },

  // =========================
  // FEATURE TOGGLES
  // =========================
  // Set any feature to false to turn it off everywhere.
  features: {
    // Core systems.
    economy: true,
    leveling: true,
    moderation: true,
    logging: true,
    welcome: true,

    // Community systems.
    tickets: true,
    giveaways: true,
    birthday: true,
    counter: true,

    // Security and self-service.
    verification: true,
    reactionRoles: true,
    joinToCreate: true,

    // Utility modules.
    voice: true,
    search: true,
    tools: true,
    utility: true,
    community: true,
    fun: true,
    music: true,
  },
};

// Checks that required environment variables are set and returns a list of problems.
export function validateConfig(config) {
  const errors = [];

  if (process.env.NODE_ENV !== 'production') {
    logger.debug('Environment variables check:');
    logger.debug('DISCORD_TOKEN exists:', !!process.env.DISCORD_TOKEN);
    logger.debug('TOKEN exists:', !!process.env.TOKEN);
    logger.debug('CLIENT_ID exists:', !!process.env.CLIENT_ID);
    logger.debug('GUILD_ID exists:', !!process.env.GUILD_ID);
    logger.debug('POSTGRES_HOST exists:', !!process.env.POSTGRES_HOST);
    logger.debug('NODE_ENV:', process.env.NODE_ENV);
  }

  if (!process.env.DISCORD_TOKEN && !process.env.TOKEN) {
    errors.push("Bot token is required (DISCORD_TOKEN or TOKEN environment variable)");
  }

  if (!process.env.CLIENT_ID) {
    errors.push("Client ID is required (CLIENT_ID environment variable)");
  }

  if (process.env.NODE_ENV === 'production') {
    // A full connection URL (DATABASE_URL / POSTGRES_URL) satisfies all Postgres
    // requirements, matching how src/config/database/postgres.js resolves the pool config.
    const hasConnectionUrl = Boolean(process.env.POSTGRES_URL || process.env.DATABASE_URL);

    if (!hasConnectionUrl) {
      if (!process.env.POSTGRES_HOST) {
        errors.push("PostgreSQL connection is required in production (set DATABASE_URL/POSTGRES_URL, or POSTGRES_HOST)");
      }
      if (!process.env.POSTGRES_USER) {
        errors.push("PostgreSQL user is required in production (set DATABASE_URL/POSTGRES_URL, or POSTGRES_USER)");
      }
      if (!process.env.POSTGRES_PASSWORD) {
        errors.push("PostgreSQL password is required in production (set DATABASE_URL/POSTGRES_URL, or POSTGRES_PASSWORD)");
      }
    }
  }

  return errors;
}

const configErrors = validateConfig(botConfig);
if (configErrors.length > 0) {
  logger.error("Bot configuration errors:", configErrors.join("\n"));
  if (process.env.NODE_ENV === "production") {
    process.exit(1);
  }
}

export const BotConfig = botConfig;

// Maps a command folder/category to the feature toggle that controls it.
const COMMAND_CATEGORY_FEATURE_MAP = {
  birthday: "birthday",
  community: "community",
  economy: "economy",
  fun: "fun",
  giveaway: "giveaways",
  jointocreate: "joinToCreate",
  leveling: "leveling",
  logging: "logging",
  moderation: "moderation",
  music: "music",
  reaction_roles: "reactionRoles",
  search: "search",
  serverstats: "counter",
  ticket: "tickets",
  tools: "tools",
  utility: "utility",
  verification: "verification",
  welcome: "welcome",
};

function normalizeCategoryKey(category) {
  return String(category || "").trim().toLowerCase().replace(/\s+/g, "_");
}

export function getBotName() {
  return botConfig.branding?.name ?? BOT_NAME;
}

export function getCommandPrefix() {
  return botConfig.commands?.prefix ?? "!";
}

export function getBotOwners() {
  return (botConfig.commands?.owners ?? [])
    .map((id) => String(id).trim())
    .filter(Boolean);
}

export function isBotOwner(userId) {
  if (!userId) {
    return false;
  }

  return getBotOwners().includes(String(userId));
}

export function isMaintenanceMode() {
  return botConfig.commands?.maintenanceMode === true;
}

export function getBotMessage(key, replacements = {}) {
  let message = botConfig.messages?.[key] || key;

  for (const [placeholder, value] of Object.entries(replacements)) {
    message = message.replace(new RegExp(`\\{${placeholder}\\}`, "g"), String(value));
  }

  return message;
}

export function isFeatureEnabled(featureKey) {
  if (!featureKey) {
    return true;
  }

  return botConfig.features?.[featureKey] !== false;
}

export function isCommandCategoryEnabled(category) {
  const normalized = normalizeCategoryKey(category);

  if (!normalized || normalized === "core") {
    return true;
  }

  const featureKey = COMMAND_CATEGORY_FEATURE_MAP[normalized];
  if (!featureKey) {
    return true;
  }

  return isFeatureEnabled(featureKey);
}

export function getApplicationStatusColor(status) {
  const colors = botConfig.applications?.statusColors || {};
  const hex = colors[status];
  return hex ? getColor(hex) : getColor(status === "approved" ? "success" : status === "denied" ? "error" : "warning");
}

export function getDefaultApplicationQuestions() {
  return (botConfig.applications?.defaultQuestions || []).map((entry) =>
    typeof entry === "string" ? entry : entry.question,
  ).filter(Boolean);
}

// Turns a color name ("success", "ticket.open") or hex ("#57F287") into a number Discord accepts.
export function getColor(path, fallback = "#99AAB5") {

  if (typeof path === "number") return path;
  if (typeof path === "string" && path.startsWith("#")) {

    return parseInt(path.replace("#", ""), 16);
  }
  const result = path
    .split(".")
    .reduce(
      (obj, key) => (obj && obj[key] !== undefined ? obj[key] : fallback),
      botConfig.embeds.colors,
    );

  if (typeof result === "string" && result.startsWith("#")) {
    return parseInt(result.replace("#", ""), 16);
  }
  return result;
}

export function getRandomColor() {
  const colors = Object.values(botConfig.embeds.colors).flatMap((color) =>
    typeof color === "string" ? color : Object.values(color),
  );
  return colors[Math.floor(Math.random() * colors.length)];
}

export default botConfig;
