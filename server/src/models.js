import mongoose from "mongoose";

const { Schema } = mongoose;
const id = (ref, extra = {}) => ({
  type: Schema.Types.ObjectId,
  ref,
  ...extra,
});
const model = (name, fields, indexes = []) => {
  const schema = new Schema(fields, { timestamps: true, versionKey: false });
  for (const [keys, options] of indexes) schema.index(keys, options);
  return mongoose.model(name, schema);
};
const privacy = {
  type: String,
  enum: ["everyone", "connections", "nobody"],
  default: "connections",
};
export const User = model(
  "User",
  {
    name: { type: String, required: true },
    username: { type: String, required: true, unique: true },
    email: { type: String, required: true, unique: true },
    phone: { type: String, required: true, unique: true },
    password: { type: String, required: true, select: false },
    emailVerified: { type: Boolean, default: false },
    phoneVerified: { type: Boolean, default: false },
    role: { type: String, enum: ["user", "admin"], default: "user" },
    status: {
      type: String,
      enum: ["active", "suspended", "banned", "deleted"],
      default: "active",
    },
    about: { type: String, default: "" },
    avatar: id("Media"),
    availability: { type: String, default: "available" },
    lastSeen: Date,
    termsAcceptedAt: Date,
    theme: {
      type: String,
      enum: ["light", "dark", "system"],
      default: "system",
    },
    privacy: {
      avatar: privacy,
      about: privacy,
      online: privacy,
      lastSeen: privacy,
      requests: { ...privacy, default: "everyone" },
      calls: privacy,
      groups: privacy,
      groupMessages: {
        type: String,
        enum: ["everyone", "connections"],
        default: "everyone",
      },
      receipts: { type: Boolean, default: true },
    },
    notifications: {
      personal: { type: Boolean, default: true },
      group: { type: Boolean, default: true },
      calls: { type: Boolean, default: true },
      requests: { type: Boolean, default: true },
      sounds: { type: Boolean, default: true },
      previews: { type: Boolean, default: true },
      ringtone: { type: String, enum: ["classic", "chime", "pulse", "silent"], default: "classic" },
      ringtoneVolume: { type: Number, min: 0, max: 100, default: 65 },
      callTones: { type: Boolean, default: true },
    },
  },
  [[{ role: 1 }, { unique: true, partialFilterExpression: { role: "admin" } }]],
);
export const Challenge = model(
  "Challenge",
  {
    user: id("User", { required: true }),
    purpose: { type: String, required: true },
    address: String,
    digest: String,
    attempts: { type: Number, default: 0 },
    expiresAt: { type: Date, expires: 0 },
    sentAt: Date,
  },
  [[{ user: 1, purpose: 1 }, { unique: true }]],
);
export const Session = model("Session", {
  user: id("User", { required: true, index: true }),
  digest: String,
  prevDigest: String,
  rotatedAt: Date,
  device: String,
  authenticatedAt: Date,
  expiresAt: { type: Date, expires: 0 },
  revokedAt: Date,
  remember: Boolean,
  pwa: { type: Boolean, default: false },
  apk: { type: Boolean, default: false },
  primary: { type: Boolean, default: false },
  socketOnline: { type: Boolean, default: false },
  socketInstance: String,
  socketSeenAt: Date,
});
export const Connection = model(
  "Connection",
  {
    pair: { type: String, unique: true },
    users: [id("User")],
    requester: id("User"),
    state: { type: String, enum: ["pending", "accepted"], default: "pending" },
  },
  [[{ users: 1, state: 1 }, {}]],
);
export const Block = model(
  "Block",
  { owner: id("User"), target: id("User"), hadConnection: Boolean },
  [[{ owner: 1, target: 1 }, { unique: true }]],
);
export const Invitation = model("Invitation", {
  owner: id("User"),
  conversation: id("Conversation"),
  digest: { type: String, unique: true },
  expiresAt: { type: Date, expires: 0 },
});
export const Conversation = model("Conversation", {
  type: { type: String, enum: ["direct", "group"], required: true },
  pair: { type: String, unique: true, sparse: true },
  name: String,
  description: String,
  avatar: id("Media"),
  creator: id("User"),
  restricted: { type: Boolean, default: false },
  permissions: {
    send: { type: String, default: "members" },
    edit: { type: String, default: "admins" },
    add: { type: String, default: "admins" },
    invite: { type: String, default: "admins" },
  },
  lastMessage: id("Message"),
});
export const Member = model(
  "Member",
  {
    conversation: id("Conversation"),
    user: id("User"),
    role: { type: String, enum: ["member", "admin"], default: "member" },
    joinedAt: { type: Date, default: Date.now },
    pinned: Boolean,
    archived: Boolean,
    muted: Boolean,
    unread: Boolean,
    deleted: { type: Boolean, default: false },
    clearedAt: Date,
    historyFrom: Date,
    readAt: Date,
  },
  [
    [{ conversation: 1, user: 1 }, { unique: true }],
    [{ user: 1, archived: 1 }, {}],
    [{ user: 1, deleted: 1, pinned: -1, updatedAt: -1 }, {}],
  ],
);
export const Message = model(
  "Message",
  {
    conversation: id("Conversation"),
    sender: id("User"),
    clientId: String,
    text: String,
    media: id("Media"),
    replyTo: id("Message"),
    forwarded: Boolean,
    system: { type: Boolean, default: false },
    visibleTo: [id("User")],
    editedAt: Date,
    deletedAt: Date,
    hiddenBy: [id("User")],
    reactions: [{ user: id("User"), emoji: String, _id: false }],
  },
  [
    [{ sender: 1, clientId: 1 }, { unique: true }],
    [{ conversation: 1, _id: -1 }, {}],
    [{ conversation: 1, createdAt: -1 }, {}],
  ],
);
export const GroupEvent = model(
  "GroupEvent",
  {
    conversation: id("Conversation"),
    type: {
      type: String,
      enum: ["created", "added", "left", "removed", "promoted", "demoted"],
      required: true,
    },
    actor: id("User"),
    target: id("User"),
    text: String,
  },
  [[{ conversation: 1, _id: -1 }, {}]],
);
export const Receipt = model(
  "Receipt",
  { message: id("Message"), user: id("User"), deliveredAt: Date, readAt: Date },
  [[{ message: 1, user: 1 }, { unique: true }]],
);
export const Media = model(
  "Media",
  {
    publicId: String,
    resourceType: String,
    deliveryType: String,
    format: String,
    filename: String,
    mime: String,
    bytes: Number,
    uploader: id("User"),
    conversation: id("Conversation"),
    category: String,
    lastUsedAt: Date,
    deletingAt: Date,
  },
  [[{ publicId: 1 }, { unique: true }]],
);
export const UploadLog = model(
  "UploadLog",
  { uploader: id("User"), outcome: String, bytes: Number },
  [[{ createdAt: 1 }, { expireAfterSeconds: 90 * 86400 }]],
);
export const Call = model(
  "Call",
  {
    caller: id("User"),
    recipient: id("User"),
    participants: [id("User")],
    joined: [id("User")],
    ringing: [id("User")],
    manualRings: [id("User")],
    callerSession: String,
    recipientSession: String,
    memberSessions: [{ user: String, session: String, _id: false }],
    group: { type: Boolean, default: false },
    conversation: id("Conversation"),
    type: { type: String, enum: ["voice", "video"] },
    status: { type: String, default: "ringing" },
    answeredAt: Date,
    endedAt: Date,
  },
  [
    [{ caller: 1, createdAt: -1 }, {}],
    [{ recipient: 1, createdAt: -1 }, {}],
    [{ participants: 1, createdAt: -1 }, {}],
    [{ conversation: 1, _id: -1 }, {}],
  ],
);
export const RealtimeEvent = model(
  "RealtimeEvent",
  {
    instanceId: { type: String, required: true, index: true },
    kind: {
      type: String,
      enum: ["user", "session", "otherSessions"],
      required: true,
    },
    target: { type: String, required: true },
    exceptSession: String,
    event: { type: String, required: true },
    data: Schema.Types.Mixed,
    expiresAt: { type: Date, expires: 0 },
  },
);
export const Notification = model("Notification", {
  user: id("User", { index: true }),
  kind: String,
  title: String,
  body: String,
  link: String,
  readAt: Date,
});
export const PushSubscription = model("PushSubscription", {
  user: id("User"),
  session: id("Session"),
  endpoint: { type: String, unique: true },
  keys: { p256dh: String, auth: String },
});
export const Report = model("Report", {
  reporter: id("User"),
  target: id("User"),
  conversation: id("Conversation"),
  message: id("Message"),
  reason: String,
  detail: String,
  evidence: String,
  status: { type: String, default: "pending" },
  note: String,
});
export const EmailLog = model("EmailLog", {
  type: String,
  recipient: String,
  status: String,
  providerId: String,
});
export const Audit = model("Audit", {
  actor: id("User"),
  category: { type: String, default: "admin" },
  action: String,
  target: String,
  reason: String,
  ip: { type: String, default: "" },
});
export const Setting = model("Setting", {
  key: { type: String, unique: true },
  value: Schema.Types.Mixed,
});
export const Inquiry = model("Inquiry", {
  reference: { type: String, unique: true, sparse: true },
  name: String,
  email: String,
  subject: String,
  category: String,
  message: String,
  status: { type: String, default: "pending" },
  replies: [{ text: String, sentAt: Date, actor: id("User") }],
});
export const Article = model("Article", {
  title: String,
  category: String,
  body: String,
  published: Boolean,
  order: Number,
});
export const Policy = model(
  "Policy",
  {
    slug: String,
    title: String,
    body: String,
    effectiveAt: Date,
    version: Number,
    published: { type: Boolean, default: true },
  },
  [[{ slug: 1, version: 1 }, { unique: true }]],
);
export const Incident = model("Incident", {
  service: String,
  title: String,
  detail: String,
  status: String,
  updates: [{ detail: String, at: Date }],
});
