import multer from 'multer';

const allowed = new Set(['image/png', 'image/jpeg', 'application/pdf', 'text/plain']);

export const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter(req, file, cb) {
    if (allowed.has(file.mimetype)) return cb(null, true);
    const error = new Error('Only PNG, JPG, PDF, and TXT files are allowed');
    error.statusCode = 415;
    cb(error);
  }
});

export function validateFileContent(file) {
  const extension = file.originalname.toLowerCase().split('.').pop();
  const expectedMime = {
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    pdf: 'application/pdf',
    txt: 'text/plain'
  }[extension];
  if (!expectedMime || expectedMime !== file.mimetype) {
    const error = new Error('File extension and content type do not match an allowed file type');
    error.statusCode = 415;
    throw error;
  }

  const signature = file.buffer.subarray(0, 8);
  const validSignature = {
    png: signature.equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
    jpg: signature[0] === 0xff && signature[1] === 0xd8 && signature[2] === 0xff,
    jpeg: signature[0] === 0xff && signature[1] === 0xd8 && signature[2] === 0xff,
    pdf: file.buffer.subarray(0, 5).toString('ascii') === '%PDF-',
    txt: !file.buffer.includes(0)
  }[extension];

  if (!validSignature) {
    const error = new Error('File content does not match its declared file type');
    error.statusCode = 415;
    throw error;
  }
}
