import type { ModuleManifest } from "../types";

const messengerManifest: ModuleManifest = {
  code: "CHANDAK_MESSENGER",
  name: "Chandak Messenger",
  description: "Enterprise real-time direct messaging, group channels, and file sharing",
  icon: "MessageSquare",
  routePath: "/messenger",
  displayOrder: 9,
  status: "ACTIVE",
  rbacAdminRoute: "/rbac?module=CHANDAK_MESSENGER",
  scopeConfig: {
    supportedTypes: ["all", "departments"],
    defaultType: "all",
    entityLabel: "Department",
  },
  roles: [
    {
      code: "STANDARD",
      name: "Messenger User",
      description: "Standard workspace user who can view channels, send DMs, and create group chats.",
      isSystem: true,
    },
    {
      code: "ADMIN",
      name: "Messenger Administrator",
      description: "Full administrative control over channels, group moderation, and messaging policies.",
      isSystem: false,
    },
  ],
  permissions: [
    {
      code: "MESSENGER_ACCESS",
      name: "Access Messenger",
      category: "VIEW",
      description: "Open Chandak Messenger and read conversations",
    },
    {
      code: "MESSENGER_SEND",
      name: "Send Messages",
      category: "CREATE",
      description: "Send direct and group messages and attachments",
    },
    {
      code: "MESSENGER_GROUP_CREATE",
      name: "Create Group Channels",
      category: "CREATE",
      description: "Create new team and project messaging groups",
    },
    {
      code: "MESSENGER_GROUP_MANAGE",
      name: "Manage Group Channels",
      category: "EDIT",
      description: "Add/remove channel members and moderate group settings",
      isSensitive: true,
    },
  ],
  submodules: [
    {
      code: "DIRECT_MESSAGING",
      name: "Direct Messages",
      routePrefix: "/messenger",
      transactions: [
        {
          code: "MSG_DM",
          name: "Direct Chat & Attachments",
          actions: {
            view: ["MESSENGER_ACCESS"],
            create: ["MESSENGER_SEND"],
          },
        },
      ],
    },
    {
      code: "GROUP_CHANNELS",
      name: "Group Channels",
      routePrefix: "/messenger",
      transactions: [
        {
          code: "MSG_GROUPS",
          name: "Group Rooms & Moderation",
          isSensitive: true,
          actions: {
            view: ["MESSENGER_ACCESS"],
            create: ["MESSENGER_GROUP_CREATE"],
            edit: ["MESSENGER_GROUP_MANAGE"],
          },
        },
      ],
    },
  ],
  defaultPolicies: {
    STANDARD: ["MESSENGER_ACCESS", "MESSENGER_SEND", "MESSENGER_GROUP_CREATE"],
    ADMIN: [
      "MESSENGER_ACCESS",
      "MESSENGER_SEND",
      "MESSENGER_GROUP_CREATE",
      "MESSENGER_GROUP_MANAGE",
    ],
  },
};

export default messengerManifest;
