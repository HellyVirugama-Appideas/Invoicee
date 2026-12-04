const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { randomBytes } = require('crypto');
const ApiError = require('../utils/ApiError');

const ROOT = path.join(__dirname, '..', '..', 'uploads');

function uploader(folder) {
  const dir = path.join(ROOT, folder);
  fs.mkdirSync(dir, { recursive: true });
  return multer({
    storage: multer.diskStorage({
      destination: dir,
      filename: (req, file, cb) => cb(null, `${randomBytes(20).toString('hex')}${path.extname(file.originalname).toLowerCase()}`),
    }),
    limits: { fileSize: 2 * 1024 * 1024 },
    fileFilter: (req, file, cb) => {
      if (/^image\/(png|jpe?g|gif|webp)$/.test(file.mimetype)) return cb(null, true);
      cb(new ApiError(422, 'Only png, jpg, gif or webp images are allowed'));
    },
  });
}

const removeFile = (folder, name) => {
  if (!name) return;
  fs.unlink(path.join(ROOT, folder, path.basename(name)), () => {});
};

module.exports = { uploader, removeFile, ROOT };