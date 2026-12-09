import test from 'node:test';
import assert from 'node:assert/strict';
import { presentTask } from '../src/utils/taskPresenter.js';

test('task API presentation hides storage URLs and internal Cloudinary identifiers', () => {
  const task = presentTask({
    _id: 'task-1',
    attachments: [{
      _id: 'attachment-1',
      name: 'report.pdf',
      url: 'https://res.cloudinary.com/example/private/report.pdf',
      publicId: 'private/report',
      resourceType: 'raw',
      deliveryType: 'authenticated',
      format: 'pdf',
      size: 1024
    }]
  });

  assert.equal(task.attachments[0].url, undefined);
  assert.equal(task.attachments[0].publicId, undefined);
  assert.equal(task.attachments[0].resourceType, undefined);
  assert.equal(task.attachments[0].deliveryType, undefined);
  assert.equal(task.attachments[0].downloadPath, '/tasks/task-1/attachments/attachment-1/content');
});
