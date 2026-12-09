import express from 'express';
import { z } from 'zod';
import Message from '../models/Message.js';
import User from '../models/User.js';
import { protect } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';

const router = express.Router();
router.use(protect);

router.get('/:recipientId', async (req, res, next) => {
  try {
    const messages = await Message.find({
      $or: [
        { sender: req.user._id, recipient: req.params.recipientId },
        { sender: req.params.recipientId, recipient: req.user._id }
      ]
    }).populate('sender recipient', 'name email role').sort({ createdAt: 1 }).limit(200);
    res.json({ messages });
  } catch (error) { next(error); }
});

router.post('/:recipientId', validate(z.object({ body: z.string().trim().min(1).max(2000) })), async (req, res, next) => {
  try {
    if (req.params.recipientId === req.user.id) return res.status(400).json({ message: 'You cannot message yourself' });
    const recipient = await User.findOne({ _id: req.params.recipientId, active: true }).select('_id');
    if (!recipient) return res.status(404).json({ message: 'Recipient not found' });
    const message = await Message.create({ sender: req.user._id, recipient: req.params.recipientId, body: req.body.body });
    await message.populate('sender recipient', 'name email role');
    const io = req.app.get('io');
    if (io) io.to(req.params.recipientId).emit('chat-message', message);
    res.status(201).json({ message });
  } catch (error) { next(error); }
});

export default router;
