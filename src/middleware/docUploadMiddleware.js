import multer from 'multer';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { WO_UPLOAD_CONFIG } from '../config/workOrderConfig.js';
import { GRN_UPLOAD_CONFIG } from '../config/grnConfig.js';

export const WO_UPLOAD_DIR = WO_UPLOAD_CONFIG.dir;
export const GRN_UPLOAD_DIR = GRN_UPLOAD_CONFIG.dir;

for (const dir of [WO_UPLOAD_DIR, GRN_UPLOAD_DIR]) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

const ALLOWED_EXTENSIONS = WO_UPLOAD_CONFIG.allowedExtensions;
const ALLOWED_MIME_TYPES = WO_UPLOAD_CONFIG.allowedMimeTypes;
const MAX_FILE_SIZE_BYTES = WO_UPLOAD_CONFIG.maxFileSizeBytes;
const MAX_FILES_COUNT = WO_UPLOAD_CONFIG.maxFiles;

const sanitizeFilename = (originalName) => {
  const base = path.basename(originalName || 'document');
  const ext = path.extname(base).toLowerCase();
  const stem = path.basename(base, ext)
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60) || 'file';
  const unique = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
  return `${unique}_${stem}${ext}`;
};

const fileFilter = (req, file, cb) => {
  const ext = path.extname(file.originalname || '').toLowerCase();
  const mime = (file.mimetype || '').toLowerCase();

  if (!ALLOWED_EXTENSIONS.has(ext)) {
    return cb(
      new Error(`Invalid file extension "${ext}" for "${file.originalname}". Allowed: pdf, doc, docx, xls, xlsx, csv, png, jpg, jpeg.`),
      false
    );
  }
  if (mime && !ALLOWED_MIME_TYPES.has(mime)) {
    return cb(
      new Error(`Invalid MIME type "${mime}" for "${file.originalname}".`),
      false
    );
  }
  return cb(null, true);
};

const createDocUploadMiddleware = (targetDir) => {
  const storage = multer.diskStorage({
    destination: (req, file, cb) => {
      if (!fs.existsSync(targetDir)) {
        fs.mkdirSync(targetDir, { recursive: true });
      }
      cb(null, targetDir);
    },
    filename: (req, file, cb) => {
      cb(null, sanitizeFilename(file.originalname));
    }
  });

  const uploader = multer({
    storage,
    fileFilter,
    limits: {
      fileSize: MAX_FILE_SIZE_BYTES,
      files: MAX_FILES_COUNT
    }
  }).fields([
    { name: 'files', maxCount: MAX_FILES_COUNT },
    { name: 'upload', maxCount: MAX_FILES_COUNT },
    { name: 'upload[]', maxCount: MAX_FILES_COUNT }
  ]);

  return (req, res, next) => {
    const contentType = req.headers['content-type'] || '';
    if (!contentType.toLowerCase().includes('multipart/form-data')) {
      req.uploadedFiles = [];
      return next();
    }

    uploader(req, res, (err) => {
      if (err) {
        if (err instanceof multer.MulterError) {
          if (err.code === 'LIMIT_FILE_SIZE') {
            return res.status(400).json({
              success: false,
              message: 'File size exceeds 8 MB limit.'
            });
          }
          return res.status(400).json({ success: false, message: err.message });
        }
        return res.status(400).json({ success: false, message: err.message || 'File upload failed.' });
      }

      const filesObj = req.files || {};
      req.uploadedFiles = [
        ...(filesObj.files || []),
        ...(filesObj.upload || []),
        ...(filesObj['upload[]'] || [])
      ];
      next();
    });
  };
};

export const uploadWorkOrderDocs = createDocUploadMiddleware(WO_UPLOAD_DIR);
export const uploadGrnDocs = createDocUploadMiddleware(GRN_UPLOAD_DIR);

export const deleteStoredFile = (dir, filename) => {
  if (!filename) return;
  const safeName = path.basename(String(filename));
  const fullPath = path.resolve(dir, safeName);
  const resolvedDir = path.resolve(dir);
  if (!fullPath.startsWith(resolvedDir + path.sep)) return;
  try {
    if (fs.existsSync(fullPath)) {
      fs.unlinkSync(fullPath);
    }
  } catch (err) {
    console.warn(`[deleteStoredFile] Failed to remove ${fullPath}:`, err.message);
  }
};
