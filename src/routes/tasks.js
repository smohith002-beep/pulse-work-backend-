import express from 'express';
import { z } from 'zod';
import Task from '../models/Task.js';
import Notification from '../models/Notification.js';
import Activity from '../models/Activity.js';
import User from '../models/User.js';
import { protect, authorize } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { upload, validateFileContent } from '../middleware/upload.js';
import { cloudinary, configureCloudinary, getAttachmentDeliveryUrl } from '../config/cloudinary.js';
import { logger } from '../utils/logger.js';
import { presentTask } from '../utils/taskPresenter.js';
import { sortTasksByPriority } from '../utils/taskSort.js';

const router = express.Router();
router.use(protect);

const taskFields = {
  title: z.string().trim().min(3).max(120),
  description: z.string().trim().min(1).max(5000),
  status: z.enum(['Pending', 'In Progress', 'Completed']),
  priority: z.enum(['Low', 'Medium', 'High']),
  dueDate: z.preprocess(value => value === '' || value === null ? undefined : value, z.coerce.date()),
  assignedTo: z.string().regex(/^[a-f\d]{24}$/i).nullable().optional()
};
const taskSchema = z.object({
  ...taskFields,
  status: taskFields.status.default('Pending'),
  priority: taskFields.priority.default('Medium')
});
const taskUpdateSchema = z.object(taskFields).partial();
const taskListQuerySchema = z.object({
  search: z.string().max(120).optional(),
  status: z.enum(['All', 'Pending', 'In Progress', 'Completed']).optional(),
  priority: z.enum(['Low', 'Medium', 'High']).optional(),
  sort: z.enum(['-createdAt', 'createdAt', '-dueDate', 'dueDate', '-priority', 'priority']).optional()
}).strict();

function taskScope(req) {
  if (req.user.role === 'admin') return {};
  return { $or: [{ createdBy: req.user._id }, { assignedTo: req.user._id }] };
}

function taskCanBeViewedBy(user, task) {
  let createdById = task.createdBy;
  if (task.createdBy && task.createdBy._id) createdById = task.createdBy._id;
  let assignedToId = task.assignedTo;
  if (task.assignedTo && task.assignedTo._id) assignedToId = task.assignedTo._id;
  return user.role === 'admin'
    || String(createdById) === user.id
    || String(assignedToId) === user.id;
}

function emitTaskEvent(req, event, task, excludedUserIds = []) {
  const io = req.app.get('io');
  if (!io) return;
  const taskData = presentTask(task);
  let destination = io.to('workspace-admins');
  const rooms = new Set();
  for (const id of [task.createdBy, task.assignedTo]) {
    let value = id;
    if (id && id._id) value = id._id;
    const userId = String(value || '');
    if (userId && !excludedUserIds.includes(userId)) rooms.add(userId);
  }
  for (const room of rooms) destination = destination.to(room);
  destination.emit(event, taskData);
}

async function validateAssignee(assignedTo) {
  if (!assignedTo) return null;
  const user = await User.findOne({ _id: assignedTo, role: 'member', active: true });
  if (!user) {
    const error = new Error('Assigned user must be an active member');
    error.statusCode = 400;
    throw error;
  }
  return user;
}

router.get('/', async (req, res, next) => {
  try {
    const queryResult = taskListQuerySchema.safeParse(req.query);
    if (!queryResult.success) {
      return res.status(400).json({ message: 'Invalid task-list filters', errors: queryResult.error.flatten().fieldErrors });
    }
    const { search, status, priority, sort = '-createdAt' } = queryResult.data;
    const filter = taskScope(req);
    if (search) filter.title = { $regex: search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
    if (status && status !== 'All') filter.status = status;
    if (priority) filter.priority = priority;
    const selectedSort = sort;
    const tasks = await Task.find(filter)
      .populate('createdBy assignedTo', 'name email role')
      .sort(selectedSort.includes('priority') ? { createdAt: -1 } : selectedSort);
    if (selectedSort.includes('priority')) sortTasksByPriority(tasks, selectedSort);
    res.json({ tasks: tasks.map(presentTask) });
  } catch (error) { next(error); }
});

router.get('/stats', async (req, res, next) => {
  try {
    const scope = taskScope(req);
    const countStatus = status => Task.countDocuments({ $and: [scope, { status }] });
    const [total, pending, inProgress, completed, recentCreated, recentUpdated] = await Promise.all([
      Task.countDocuments(scope),
      countStatus('Pending'),
      countStatus('In Progress'),
      countStatus('Completed'),
      Task.find(scope).sort({ createdAt: -1 }).limit(5).populate('createdBy assignedTo', 'name email role'),
      Task.find(scope).sort({ updatedAt: -1 }).limit(5).populate('createdBy assignedTo', 'name email role')
    ]);
    res.json({
      stats: { total, pending, inProgress, completed },
      recentCreated: recentCreated.map(presentTask),
      recentUpdated: recentUpdated.map(presentTask)
    });
  } catch (error) { next(error); }
});

router.get('/assigned', async (req, res, next) => {
  try {
    const filter = req.user.role === 'admin' ? { assignedTo: { $ne: null } } : { assignedTo: req.user._id };
    const tasks = await Task.find(filter).populate('createdBy assignedTo', 'name email role').sort({ dueDate: 1 });
    res.json({ tasks: tasks.map(presentTask) });
  } catch (error) { next(error); }
});

router.get('/activity/feed', async (req, res, next) => {
  try {
    const filter = req.user.role === 'admin'
      ? {}
      : { task: { $in: await Task.find(taskScope(req)).distinct('_id') } };
    const activity = await Activity.find(filter).populate('user task', 'name title').sort({ createdAt: -1 }).limit(30);
    res.json({ activity });
  } catch (error) { next(error); }
});

router.post('/', validate(taskSchema), async (req, res, next) => {
  try {
    if (req.body.assignedTo && req.user.role !== 'admin') return res.status(403).json({ message: 'Only admins can assign tasks' });
    if (req.body.assignedTo) await validateAssignee(req.body.assignedTo);
    const task = await Task.create({ ...req.body, createdBy: req.user._id });
    await task.populate('createdBy assignedTo', 'name email role');
    await Activity.create({ action: 'TASK_CREATE', user: req.user._id, task: task._id, endpoint: req.originalUrl });
    if (task.assignedTo) {
      await Notification.create({ user: task.assignedTo._id, type: 'TASK_ASSIGNED', message: `You were assigned "${task.title}"`, task: task._id });
      const io = req.app.get('io');
      if (io) io.to(task.assignedTo._id.toString()).emit('task-assigned', presentTask(task));
    }
    emitTaskEvent(req, 'task-updated', task, task.assignedTo ? [task.assignedTo.id] : []);
    logger.info('Task created', { task: task.id, user: req.user.id });
    res.status(201).json({ task: presentTask(task) });
  } catch (error) { next(error); }
});

router.patch('/:id/assign', authorize('admin'), async (req, res, next) => {
  try {
    const input = z.object({ assignedTo: z.string().regex(/^[a-f\d]{24}$/i).nullable() }).safeParse(req.body);
    if (!input.success) return res.status(400).json({ message: 'A valid member id or null is required' });
    if (input.data.assignedTo) await validateAssignee(input.data.assignedTo);
    const task = await Task.findById(req.params.id);
    if (!task) return res.status(404).json({ message: 'Task not found' });
    const previousAssignee = task.assignedTo ? task.assignedTo.toString() : '';
    task.assignedTo = input.data.assignedTo;
    await task.save();
    await task.populate('createdBy assignedTo', 'name email role');
    await Activity.create({ action: 'TASK_ASSIGN', user: req.user._id, task: task._id, endpoint: req.originalUrl });
    if (task.assignedTo && task.assignedTo.id !== previousAssignee) {
      await Notification.create({ user: task.assignedTo._id, type: 'TASK_ASSIGNED', message: `You were assigned "${task.title}"`, task: task._id });
      const io = req.app.get('io');
      if (io) io.to(task.assignedTo._id.toString()).emit('task-assigned', presentTask(task));
    }
    emitTaskEvent(req, 'task-updated', task, task.assignedTo ? [task.assignedTo.id] : []);
    logger.info('Task assigned', { task: task.id, user: req.user.id, assignedTo: task.assignedTo ? task.assignedTo.id : undefined });
    res.json({ task: presentTask(task) });
  } catch (error) { next(error); }
});

router.get('/:id', async (req, res, next) => {
  try {
    const task = await Task.findById(req.params.id).populate('createdBy assignedTo', 'name email role');
    if (!task) return res.status(404).json({ message: 'Task not found' });
    if (!taskCanBeViewedBy(req.user, task)) return res.status(403).json({ message: 'Forbidden' });
    res.json({ task: presentTask(task) });
  } catch (error) { next(error); }
});

router.patch('/:id', async (req, res, next) => {
  try {
    const task = await Task.findById(req.params.id);
    if (!task) return res.status(404).json({ message: 'Task not found' });
    let assignedToId = '';
    if (task.assignedTo) assignedToId = task.assignedTo.toString();
    const canUpdate = req.user.role === 'admin' || task.createdBy.toString() === req.user.id || assignedToId === req.user.id;
    if (!canUpdate) return res.status(403).json({ message: 'Forbidden' });
    const result = taskUpdateSchema.safeParse(req.body);
    if (!result.success) return res.status(400).json({ message: 'Validation failed', errors: result.error.flatten().fieldErrors });
    if (Object.hasOwn(result.data, 'assignedTo') && req.user.role !== 'admin') return res.status(403).json({ message: 'Only admins can assign tasks' });
    if (result.data.assignedTo) await validateAssignee(result.data.assignedTo);
    const previousAssignee = task.assignedTo ? task.assignedTo.toString() : '';
    Object.assign(task, result.data);
    await task.save();
    await task.populate('createdBy assignedTo', 'name email role');
    let newAssigneeId = task.assignedTo;
    if (task.assignedTo && task.assignedTo._id) newAssigneeId = task.assignedTo._id;
    const assignmentChanged = Object.hasOwn(result.data, 'assignedTo') && String(newAssigneeId || '') !== String(previousAssignee || '');
    await Activity.create({ action: assignmentChanged ? 'TASK_ASSIGN' : 'TASK_UPDATE', user: req.user._id, task: task._id, endpoint: req.originalUrl });
    if (assignmentChanged && task.assignedTo && task.assignedTo.id !== req.user.id) {
      await Notification.create({ user: task.assignedTo._id, type: 'TASK_ASSIGNED', message: `You were assigned "${task.title}"`, task: task._id });
      const io = req.app.get('io');
      if (io) io.to(task.assignedTo._id.toString()).emit('task-assigned', presentTask(task));
    } else {
      const notifyIds = new Set();
      if (task.assignedTo && task.assignedTo.id !== req.user.id) notifyIds.add(task.assignedTo.id);
      if (task.createdBy && task.createdBy.id !== req.user.id) notifyIds.add(task.createdBy.id);
      for (const userId of notifyIds) {
        await Notification.create({ user: userId, type: 'TASK_UPDATED', message: `Task "${task.title}" was updated`, task: task._id });
      }
    }
    emitTaskEvent(req, 'task-updated', task, assignmentChanged && task.assignedTo ? [task.assignedTo.id] : []);
    logger.info('Task updated', { task: task.id, user: req.user.id });
    res.json({ task: presentTask(task) });
  } catch (error) { next(error); }
});

router.delete('/:id', authorize('admin'), async (req, res, next) => {
  try {
    const task = await Task.findByIdAndDelete(req.params.id);
    if (!task) return res.status(404).json({ message: 'Task not found' });
    if (process.env.CLOUDINARY_CLOUD_NAME && task.attachments.length) {
      configureCloudinary();
      for (const attachment of task.attachments) {
        if (!attachment.publicId) continue;
        try {
          await cloudinary.uploader.destroy(attachment.publicId, {
            resource_type: attachment.resourceType || 'raw',
            type: attachment.deliveryType || 'upload'
          });
        } catch (err) {
          logger.warn('Failed to delete task attachment from Cloudinary', { task: task.id, error: err.message });
        }
      }
    }
    await Activity.create({ action: 'TASK_DELETE', user: req.user._id, endpoint: req.originalUrl, details: { title: task.title } });
    emitTaskEvent(req, 'task-deleted', task);
    logger.info('Task deleted', { task: task.id, user: req.user.id });
    res.json({ message: 'Task deleted' });
  } catch (error) { next(error); }
});

router.post('/:id/attachments', upload.single('file'), async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ message: 'A file is required' });
    const task = await Task.findById(req.params.id);
    if (!task) return res.status(404).json({ message: 'Task not found' });
    if (!taskCanBeViewedBy(req.user, task)) return res.status(403).json({ message: 'Forbidden' });
    validateFileContent(req.file);
    configureCloudinary();
    if (!process.env.CLOUDINARY_CLOUD_NAME) return res.status(503).json({ message: 'Cloudinary is not configured on the server' });
    const uploaded = await new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream({ resource_type: 'auto', type: 'authenticated', folder: 'pulseworks/tasks' }, (error, result) => error ? reject(error) : resolve(result));
      stream.end(req.file.buffer);
    });
    task.attachments.push({
      name: req.file.originalname,
      url: uploaded.secure_url,
      mimeType: req.file.mimetype,
      size: req.file.size,
      publicId: uploaded.public_id,
      resourceType: uploaded.resource_type,
      deliveryType: uploaded.type,
      format: uploaded.format
    });
    await task.save();
    await Activity.create({ action: 'ATTACHMENT_UPLOAD', user: req.user._id, task: task._id, endpoint: req.originalUrl });
    emitTaskEvent(req, 'task-updated', task);
    res.status(201).json({
      attachment: presentTask(task).attachments.at(-1)
    });
  } catch (error) { next(error); }
});

router.get('/:id/attachments/:attachmentId/content', async (req, res, next) => {
  try {
    const task = await Task.findById(req.params.id).populate('createdBy assignedTo', 'name email role');
    if (!task) return res.status(404).json({ message: 'Task not found' });
    if (!taskCanBeViewedBy(req.user, task)) return res.status(403).json({ message: 'Forbidden' });
    const attachment = task.attachments.id(req.params.attachmentId);
    if (!attachment) return res.status(404).json({ message: 'Attachment not found' });

    configureCloudinary();
    const remoteUrl = getAttachmentDeliveryUrl(attachment);
    const response = await fetch(remoteUrl);
    if (!response.ok) return res.status(502).json({ message: 'Attachment storage could not provide the file' });
    const content = Buffer.from(await response.arrayBuffer());
    res.setHeader('Content-Type', attachment.mimeType || 'application/octet-stream');
    res.setHeader('Content-Length', content.length);
    res.setHeader('Content-Disposition', `attachment; filename="${attachment.name.replace(/["\\\r\n]/g, '_')}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(content);
  } catch (error) { next(error); }
});

router.delete('/:id/attachments/:attachmentId', async (req, res, next) => {
  try {
    const task = await Task.findById(req.params.id);
    if (!task) return res.status(404).json({ message: 'Task not found' });
    if (!taskCanBeViewedBy(req.user, task)) return res.status(403).json({ message: 'Forbidden' });
    const attachment = task.attachments.id(req.params.attachmentId);
    if (!attachment) return res.status(404).json({ message: 'Attachment not found' });
    if (process.env.CLOUDINARY_CLOUD_NAME && attachment.publicId) {
      await cloudinary.uploader.destroy(attachment.publicId, {
        resource_type: attachment.resourceType || 'raw',
        type: attachment.deliveryType || 'upload'
      });
    }
    attachment.deleteOne();
    await task.save();
    await Activity.create({ action: 'ATTACHMENT_DELETE', user: req.user._id, task: task._id, endpoint: req.originalUrl });
    emitTaskEvent(req, 'task-updated', task);
    res.json({ message: 'Attachment deleted' });
  } catch (error) { next(error); }
});

export default router;
