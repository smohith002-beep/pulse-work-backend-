import test from 'node:test';
import assert from 'node:assert/strict';
import { validateFileContent } from '../src/middleware/upload.js';

test('accepts a text file with an allowed MIME type and extension', () => {
  assert.doesNotThrow(() => validateFileContent({
    originalname: 'notes.txt',
    mimetype: 'text/plain',
    buffer: Buffer.from('A task note')
  }));
});

test('rejects a file with a mismatched extension and MIME type', () => {
  assert.throws(() => validateFileContent({
    originalname: 'image.png',
    mimetype: 'text/plain',
    buffer: Buffer.from('not an image')
  }), { statusCode: 415 });
});

test('rejects a spoofed PNG without its file signature', () => {
  assert.throws(() => validateFileContent({
    originalname: 'image.png',
    mimetype: 'image/png',
    buffer: Buffer.from('not an image')
  }), { statusCode: 415 });
});
