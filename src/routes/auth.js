import express from 'express';
import jwt from 'jsonwebtoken';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import User from '../models/User.js';
import Activity from '../models/Activity.js';
import { protect } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { logger } from '../utils/logger.js';

const router = express.Router();
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false });

const registerSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.string().email().transform(v => v.toLowerCase()),
  password: z.string().min(8).max(72)
});
const loginSchema = z.object({
  email: z.string().email().transform(v => v.toLowerCase()),
  password: z.string().min(1)
});

function cookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax'
  };
}

function setToken(res, user) {
  const token = jwt.sign({ id: user.id }, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES_IN || '7d' });
  res.cookie('token', token, {
    ...cookieOptions(),
    maxAge: 7 * 24 * 60 * 60 * 1000
  });
}

router.post('/register', authLimiter, validate(registerSchema), async (req, res, next) => {
  try {
    const exists = await User.findOne({ email: req.body.email });
    if (exists) return res.status(409).json({ message: 'An account with this email already exists' });
    const count = await User.countDocuments();
    const user = await User.create({ ...req.body, role: count === 0 ? 'admin' : 'member' });
    setToken(res, user);
    await Activity.create({ action: 'USER_REGISTER', user: user._id, endpoint: '/api/auth/register' });
    logger.info('User registered', { user: user.id, endpoint: '/api/auth/register' });
    res.status(201).json({ user: { id: user.id, name: user.name, email: user.email, role: user.role } });
  } catch (error) { next(error); }
});

router.post('/login', authLimiter, validate(loginSchema), async (req, res, next) => {
  try {
    const user = await User.findOne({ email: req.body.email }).select('+password');
    if (!user || !user.active || !(await user.comparePassword(req.body.password))) {
      return res.status(401).json({ message: 'Invalid email or password' });
    }
    setToken(res, user);
    await Activity.create({ action: 'LOGIN', user: user._id, endpoint: '/api/auth/login' });
    logger.info('User login', { user: user.id, endpoint: '/api/auth/login' });
    res.json({ user: { id: user.id, name: user.name, email: user.email, role: user.role } });
  } catch (error) { next(error); }
});

router.post('/logout', async (req, res, next) => {
  let userId;
  try {
    const token = req.cookies ? req.cookies.token : undefined;
    if (token) userId = jwt.verify(token, process.env.JWT_SECRET).id;
  } catch (error) {
    if (error.name !== 'TokenExpiredError' && error.name !== 'JsonWebTokenError') return next(error);
  }
  if (userId) {
    try {
      const user = await User.findById(userId);
      if (user) {
        await Activity.create({ action: 'LOGOUT', user: user._id, endpoint: '/api/auth/logout' });
        logger.info('User logout', { user: user.id, endpoint: '/api/auth/logout' });
      }
      const io = req.app.get('io');
      if (io) io.in(String(userId)).disconnectSockets(true);
    } catch (error) { return next(error); }
  }
  res.clearCookie('token', cookieOptions());
  res.json({ message: 'Logged out successfully' });
});

router.get('/me', protect, (req, res) => {
  res.json({
    user: {
      id: req.user.id,
      name: req.user.name,
      email: req.user.email,
      role: req.user.role,
      active: req.user.active,
      preferences: req.user.preferences
    }
  });
});

export default router;
