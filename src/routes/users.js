import express from 'express';
import { z } from 'zod';
import User from '../models/User.js';
import Task from '../models/Task.js';
import Activity from '../models/Activity.js';
import { protect, authorize } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { logger } from '../utils/logger.js';
import { presentTask } from '../utils/taskPresenter.js';

const router = express.Router();
router.use(protect);

router.patch('/me/preferences', validate(z.object({
  emailNotifications: z.boolean(),
  desktopNotifications: z.boolean()
})), async (req, res, next) => {
  try {
    const user = await User.findByIdAndUpdate(
      req.user._id,
      { preferences: req.body },
      { new: true, runValidators: true }
    ).select('-password');
    res.json({ user });
  } catch (error) { next(error); }
});

router.get('/', authorize('admin'), async (req, res, next) => {
  try {
    const users = await User.find().sort({ createdAt: -1 }).select('-password');
    res.json({ users });
  } catch (error) { next(error); }
});

router.get('/contacts', async (req, res, next) => {
  try {
    const users = await User.find({ _id: { $ne: req.user._id }, active: true })
      .select('name role avatarUrl')
      .sort({ name: 1 });
    res.json({ users });
  } catch (error) { next(error); }
});

router.get('/:id', async (req, res, next) => {
  try {
    if (req.user.role !== 'admin' && req.user.id !== req.params.id) return res.status(403).json({ message: 'Forbidden' });
    const user = await User.findById(req.params.id).select('-password');
    if (!user) return res.status(404).json({ message: 'User not found' });
    const tasks = await Task.find({ assignedTo: user._id }).populate('createdBy assignedTo', 'name email role');
    res.json({ user, tasks: tasks.map(presentTask) });
  } catch (error) { next(error); }
});

router.patch('/:id', authorize('admin'), validate(z.object({
  role: z.enum(['admin', 'member']).optional(),
  active: z.boolean().optional(),
  name: z.string().trim().min(2).max(80).optional()
}).refine(v => Object.keys(v).length > 0, 'At least one field is required')), async (req, res, next) => {
  try {
    if (req.params.id === req.user.id && req.body.active === false) {
      return res.status(400).json({ message: 'You cannot deactivate your own account' });
    }
    if (req.params.id === req.user.id && req.body.role && req.body.role !== 'admin') {
      return res.status(400).json({ message: 'You cannot remove your own admin role' });
    }
    const target = await User.findById(req.params.id).select('role active');
    if (!target) return res.status(404).json({ message: 'User not found' });
    const targetWillLoseAdmin = target.role === 'admin' && target.active
      && (req.body.role === 'member' || req.body.active === false);
    if (targetWillLoseAdmin && await User.countDocuments({ role: 'admin', active: true }) <= 1) {
      return res.status(400).json({ message: 'At least one active admin must remain in the workspace' });
    }
    const user = await User.findByIdAndUpdate(req.params.id, req.body, { new: true, runValidators: true }).select('-password');
    await Activity.create({ action: 'ADMIN_USER_UPDATE', user: req.user._id, endpoint: req.originalUrl, details: { target: user.id, changes: req.body } });
    logger.info('Admin updated user', { user: req.user.id, target: user.id, endpoint: req.originalUrl });
    if (req.body.role || req.body.active !== undefined) {
      const io = req.app.get('io');
      if (io) io.in(user.id).disconnectSockets(true);
    }
    res.json({ user });
  } catch (error) { next(error); }
});

export default router;
