import jwt from 'jsonwebtoken';
import User from '../models/User.js';

function readToken(header) {
  const cookie = (header || '').split(';').map(v => v.trim()).find(v => v.startsWith('token='));
  if (!cookie) return null;
  try { return decodeURIComponent(cookie.slice('token='.length)); }
  catch { return null; }
}

export function configureSockets(io) {
  const onlineCounts = new Map();

  io.use(async (socket, next) => {
    const token = readToken(socket.handshake.headers.cookie);
    if (!token) return next(new Error('Unauthorized socket connection'));

    let decoded;
    try {
      decoded = jwt.verify(token, process.env.JWT_SECRET);
    } catch (error) {
      return next(new Error(error.name === 'TokenExpiredError' ? 'Socket session expired' : 'Unauthorized socket connection'));
    }

    let user;
    try { user = await User.findById(decoded.id); }
    catch (error) { return next(error); }
    if (!user || !user.active) return next(new Error('Unauthorized socket connection'));
    socket.user = user;
    next();
  });

  io.on('connection', socket => {
    socket.join(socket.user.id);
    if (socket.user.role === 'admin') socket.join('workspace-admins');
    const userId = socket.user.id;
    const connectionCount = onlineCounts.get(userId) || 0;
    onlineCounts.set(userId, connectionCount + 1);
    socket.emit('presence-list', [...onlineCounts.keys()]);
    if (connectionCount === 0) io.emit('presence', { userId, online: true });
    socket.on('disconnect', () => {
      const remaining = (onlineCounts.get(userId) || 1) - 1;
      if (remaining > 0) onlineCounts.set(userId, remaining);
      else {
        onlineCounts.delete(userId);
        io.emit('presence', { userId, online: false });
      }
    });
  });
}
