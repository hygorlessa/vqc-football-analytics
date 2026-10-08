import { Request, Response, NextFunction } from 'express';
import { GCPConfig } from '../config/gcpConfig';
import { AuthorizationError } from '../errors/vqcErrors';

export interface AuthenticatedCoach {
  uid: string;
  email?: string;
  displayName?: string;
  teamId: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedCoach;
    }
  }
}

/**
 * Production Firebase Authentication Middleware.
 * Strictly verifies Firebase ID tokens via firebase-admin from the Authorization Bearer header.
 * Never accepts tokens in URL query strings (?token=) and never falls back to unverified defaults.
 */
export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  try {
    if (typeof req.query.token === 'string' && req.query.token.trim().length > 0) {
      const err = new AuthorizationError(
        'Passing Firebase ID tokens in URL query parameters (?token=) is forbidden. Use Authorization: Bearer header or V4 Signed GCS URLs.'
      );
      return res.status(err.httpStatus).json({
        error: err.message,
        errorCode: err.errorCode
      });
    }

    let idToken: string | undefined;
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      idToken = authHeader.substring('Bearer '.length).trim();
    }

    if (!idToken) {
      const err = new AuthorizationError('Authentication required. Missing Bearer ID token.');
      return res.status(err.httpStatus).json({
        error: err.message,
        errorCode: err.errorCode
      });
    }

    const app = GCPConfig.getFirebaseAdmin();
    const decoded = await app.auth().verifyIdToken(idToken);

    if (!decoded || !decoded.uid) {
      const err = new AuthorizationError('Invalid Firebase ID token.');
      return res.status(err.httpStatus).json({
        error: err.message,
        errorCode: err.errorCode
      });
    }

    const customTeamId = (decoded as any).teamId as string | undefined;
    req.user = {
      uid: decoded.uid,
      email: decoded.email,
      displayName: decoded.name || decoded.email || decoded.uid,
      teamId: customTeamId || `team_${decoded.uid}`
    };

    next();
  } catch (err: any) {
    console.error(
      JSON.stringify({
        event: 'AUTH_VERIFICATION_FAILED',
        path: req.path,
        error: err.message || String(err)
      })
    );
    return res.status(401).json({
      error: `Authentication failed: ${err.message || 'Invalid or expired Firebase ID token'}`,
      errorCode: 'UNAUTHORIZED'
    });
  }
}
