import jwt from 'jsonwebtoken';
import type { Socket } from 'socket.io';

import { config } from '../config';
import { User } from '../models/User';

/** Verifies the access token sent in the handshake and stores the user id. */
export async function socketAuth(socket: Socket, next: (err?: Error) => void): Promise<void> {
  try {
    const auth = socket.handshake.auth as { token?: unknown } | undefined;
    const token = auth?.token;

    if (typeof token !== 'string' || token.length === 0) {
      next(new Error('unauthorized'));
      return;
    }

    const payload = jwt.verify(token, config.JWT_SECRET);
    if (typeof payload === 'string' || !payload.sub) {
      next(new Error('unauthorized'));
      return;
    }

    const exists = await User.exists({ _id: payload.sub });
    if (!exists) {
      next(new Error('unauthorized'));
      return;
    }

    socket.data.userId = payload.sub;
    next();
  } catch {
    next(new Error('unauthorized'));
  }
}
