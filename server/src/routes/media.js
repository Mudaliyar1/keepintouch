import express from "express";
import multer from "multer";
import { v2 as cloudinary } from "cloudinary";
import { fileTypeFromBuffer } from "file-type";
import { z } from "zod";
import path from "node:path";
import { env } from "../config.js";
import {
  Media,
  Message,
  User,
  Conversation,
  Setting,
  Member,
  UploadLog,
} from "../models.js";
import { fail, objectId, token } from "../security.js";
import { requireMember, visibleUser } from "../services/social.js";

cloudinary.config({
  cloud_name: env.CLOUDINARY_CLOUD_NAME,
  api_key: env.CLOUDINARY_API_KEY,
  api_secret: env.CLOUDINARY_API_SECRET,
  secure: true,
});
export const mediaRouter = express.Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.MAX_UPLOAD_MB * 1024 * 1024, files: 1, fields: 6 },
});
const types = {
  jpg: ["image", "image/jpeg", 10],
  jpeg: ["image", "image/jpeg", 10],
  png: ["image", "image/png", 10],
  webp: ["image", "image/webp", 10],
  gif: ["image", "image/gif", 10],
  mp4: ["video", "video/mp4", 50],
  webm: ["video", "video/webm", 50],
  mp3: ["video", "audio/mpeg", 20],
  wav: ["video", "audio/wav", 20],
  ogg: ["video", "audio/ogg", 20],
  opus: ["video", "audio/ogg", 20],
  m4a: ["video", "audio/mp4", 20],
  pdf: ["raw", "application/pdf", 25],
  docx: [
    "raw",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    25,
  ],
  xlsx: [
    "raw",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    25,
  ],
  pptx: [
    "raw",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    25,
  ],
  txt: ["raw", "text/plain", 25],
};
mediaRouter.post(
  "/",
  (req, res, next) => {
    res.once("finish", () =>
      UploadLog.create({
        uploader: req.user.id,
        outcome: res.statusCode < 400 ? "success" : "failed",
        bytes: req.file?.size || 0,
      }).catch(() => {}),
    );
    next();
  },
  upload.single("file"),
  async (req, res) => {
    if (!req.file) fail(400, "Select a file");
    const { conversation, category } = z
      .object({
        conversation: objectId.optional(),
        category: z
          .enum(["attachment", "avatar", "group-avatar", "voice"])
          .default("attachment"),
      })
      .parse(req.body);
    if (category !== "avatar") {
      if (!conversation) fail(400, "Conversation required");
      const membership = await requireMember(
        req.user.id,
        conversation,
        category === "group-avatar" ? "edit" : "send",
      );
      if (
        category === "group-avatar" &&
        membership.conversation.type !== "group"
      )
        fail(400, "Group required");
    }
    const filename = path
      .basename(req.file.originalname.replaceAll("\\", "/"))
      .replace(/[\x00-\x1f<>"']/g, "_")
      .slice(-160);
    const detected = await fileTypeFromBuffer(req.file.buffer).catch(
      () => null,
    );
    let extension = path.extname(filename).slice(1).toLowerCase();
    if (!extension && category === "voice") {
      if (detected?.ext === "mp4" || req.file.mimetype?.includes("mp4")) {
        extension = "m4a";
      } else if (detected?.ext === "ogg" || detected?.ext === "opus") {
        extension = detected.ext;
      } else {
        extension = "webm";
      }
    }
    const type = types[extension];
    const config = (await Setting.findOne({ key: "uploads" }))?.value || {};
    const voiceExtensions = new Set(["webm", "ogg", "opus", "m4a", "mp3", "wav"]);
    if (
      !type ||
      (category !== "voice" &&
        Array.isArray(config.types) &&
        !config.types.includes(extension)) ||
      (category === "voice" && !voiceExtensions.has(extension))
    )
      fail(415, "Unsupported file type");
    if (extension === "txt") {
      if (detected || req.file.buffer.includes(0))
        fail(415, "Invalid text document");
    } else if (
      !detected ||
      !(
        detected.mime === type[1] ||
        (extension === "jpeg" && detected.ext === "jpg") ||
        (extension === "opus" && ["opus", "ogg"].includes(detected.ext)) ||
        (extension === "m4a" &&
          ["m4a", "mp4", "aac"].includes(detected.ext)) ||
        (extension === "webm" && ["webm", "mkv"].includes(detected.ext)) ||
        (extension === "ogg" && ["ogg", "opus"].includes(detected.ext))
      )
    )
      fail(415, "File content does not match its extension");
    const avatar = ["avatar", "group-avatar"].includes(category);
    if (avatar && !["jpg", "jpeg", "png", "webp"].includes(extension))
      fail(415, "Select a profile image");
    if (
      req.file.size >
      Math.min(
        env.MAX_UPLOAD_MB,
        avatar ? 5 : type[2],
        Number(config.maxMB) || env.MAX_UPLOAD_MB,
      ) *
        1024 *
        1024
    )
      fail(413, "File too large");
    const publicId = `keep-in-touch/${token()}${type[0] === "raw" ? "." + extension : ""}`;
    const result = await new Promise((resolve, reject) => {
      cloudinary.uploader
        .upload_stream(
          {
            public_id: publicId,
            type: "private",
            resource_type: type[0],
            overwrite: false,
          },
          (error, value) => (error ? reject(error) : resolve(value)),
        )
        .end(req.file.buffer);
    });
    const media = await Media.create({
      publicId: result.public_id,
      resourceType: result.resource_type,
      deliveryType: "private",
      format: result.format,
      filename,
      mime: type[1],
      bytes: req.file.size,
      uploader: req.user.id,
      conversation,
      category,
      lastUsedAt: new Date(),
    });
    if (category === "avatar")
      await User.updateOne({ _id: req.user.id }, { avatar: media.id });
    if (category === "group-avatar")
      await Conversation.updateOne(
        { _id: conversation, type: "group" },
        { avatar: media.id },
      );
    res
      .status(201)
      .json({ _id: media.id, filename, mime: media.mime, bytes: media.bytes });
  },
);
const AVATAR_WINDOW_SEC = 86400;

async function isMediaPermitted(userId, media) {
  let permitted = String(media.uploader) === userId;
  if (media.conversation) {
    const memberships = await Member.find({ user: userId }).select(
      "conversation clearedAt historyFrom",
    );
    const activeConvs = await Conversation.distinct("_id", {
      _id: { $in: memberships.map((row) => row.conversation) },
      restricted: { $ne: true },
    });
    const activeSet = new Set(activeConvs.map(String));
    const visibleConvoFilters = memberships
      .filter((m) => activeSet.has(String(m.conversation)))
      .map((m) => {
        const ms = Math.max(
          m.clearedAt?.getTime() || 0,
          m.historyFrom?.getTime() || 0,
        );
        return {
          conversation: m.conversation,
          ...(ms > 0 && { createdAt: { $gt: new Date(ms) } }),
        };
      });
    const originalMembership = activeSet.has(String(media.conversation));
    const referenced = visibleConvoFilters.length
      ? await Message.exists({
          $or: visibleConvoFilters,
          media: media.id,
          deletedAt: null,
          hiddenBy: { $ne: userId },
        })
      : false;
    permitted =
      Boolean(referenced) ||
      (originalMembership && (permitted || media.category === "group-avatar"));
  } else if (media.category === "avatar") {
    const owner = await User.findOne({ avatar: media.id });
    if (owner) {
      if (String(owner.id) === userId) {
        permitted = true;
      } else {
        const visible = await visibleUser(userId, owner);
        if (visible?.avatar) {
          permitted = true;
        } else {
          // Check if viewer shares a group with owner where owner's avatar isn't set to "nobody"
          const sharedGroups = await Member.find({ user: userId }).distinct(
            "conversation",
          );
          if (sharedGroups.length && owner.privacy?.avatar !== "nobody") {
            const ownerInGroup = await Member.exists({
              conversation: { $in: sharedGroups },
              user: owner.id,
            });
            if (ownerInGroup) {
              const visibleInGroup = await visibleUser(userId, owner, {
                inSharedGroup: true,
              });
              permitted = Boolean(visibleInGroup?.avatar);
            }
          }
        }
      }
    }
  }
  return permitted;
}

function buildSignedMediaUrl(media, { download = false } = {}) {
  const isAvatar = ["avatar", "group-avatar"].includes(media.category);
  const expiresAtSec =
    isAvatar && !download
      ? (Math.floor(Date.now() / (AVATAR_WINDOW_SEC * 1000)) + 2) *
        AVATAR_WINDOW_SEC
      : Math.floor(Date.now() / 1000) + 120;
  const url = cloudinary.utils.private_download_url(
    media.publicId,
    media.format || "",
    {
      resource_type: media.resourceType,
      type: media.deliveryType,
      expires_at: expiresAtSec,
      attachment: download || media.resourceType === "raw",
    },
  );
  return { url, expiresAt: expiresAtSec * 1000 };
}

mediaRouter.post("/avatars", async (req, res) => {
  const { ids } = z
    .object({ ids: z.array(objectId).max(60) })
    .parse(req.body);
  const uniqueIds = [...new Set(ids)];
  if (!uniqueIds.length) return res.json({ items: {} });
  const docs = await Media.find({
    _id: { $in: uniqueIds },
    category: { $in: ["avatar", "group-avatar"] },
  });
  const items = {};
  await Promise.all(
    docs.map(async (media) => {
      try {
        if (await isMediaPermitted(req.user.id, media)) {
          items[media.id] = buildSignedMediaUrl(media);
        }
      } catch {}
    }),
  );
  res.set("Cache-Control", "private, max-age=3600");
  res.json({ items });
});

mediaRouter.get("/:id", async (req, res) => {
  const media = await Media.findById(objectId.parse(req.params.id));
  if (!media) fail(404, "Attachment unavailable");
  const permitted = await isMediaPermitted(req.user.id, media);
  if (!permitted) fail(403, "Attachment unavailable");
  const download = req.query.download === "true";
  const { url, expiresAt } = buildSignedMediaUrl(media, { download });
  if (["avatar", "group-avatar"].includes(media.category) && !download) {
    res.set("Cache-Control", "private, max-age=3600");
  }
  res.json({ url, expiresAt, filename: media.filename, mime: media.mime });
});
export async function cleanupMedia() {
  const threshold = new Date(Date.now() - 86400000);
  const rows = await Media.find({
    createdAt: { $lt: threshold },
    $or: [{ lastUsedAt: { $lt: threshold } }, { lastUsedAt: null }],
  }).limit(100);
  for (const media of rows) {
    if (
      (await Message.exists({ media: media.id, deletedAt: null })) ||
      (await User.exists({ avatar: media.id })) ||
      (await Conversation.exists({ avatar: media.id }))
    )
      continue;
    const claimed = await Media.findOneAndUpdate(
      {
        _id: media.id,
        deletingAt: null,
        $or: [{ lastUsedAt: { $lt: threshold } }, { lastUsedAt: null }],
      },
      { deletingAt: new Date() },
    );
    if (!claimed) continue;
    try {
      if (
        (await Message.exists({ media: media.id, deletedAt: null })) ||
        (await User.exists({ avatar: media.id })) ||
        (await Conversation.exists({ avatar: media.id }))
      ) {
        await Media.updateOne({ _id: media.id }, { $unset: { deletingAt: 1 } });
        continue;
      }
      await cloudinary.uploader.destroy(media.publicId, {
        resource_type: media.resourceType,
        type: media.deliveryType,
      });
      await media.deleteOne();
    } catch (error) {
      await Media.updateOne({ _id: media.id }, { $unset: { deletingAt: 1 } });
      throw error;
    }
  }
}
