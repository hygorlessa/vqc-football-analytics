import { Request, Response, NextFunction } from 'express';
import { TeamStaffRole } from '../types/football';
import { FirestoreRepository } from '../db/firestoreRepository';
import { AuthorizationError, TenantIsolationError } from '../errors/vqcErrors';

export interface TeamContext {
  teamId: string;
  role: TeamStaffRole;
  membershipId?: string;
  unit?: 'OFFENSE' | 'DEFENSE' | 'SPECIAL_TEAMS';
}

declare global {
  namespace Express {
    interface Request {
      teamContext?: TeamContext;
    }
  }
}

/**
 * Multi-Tenant RBAC Middleware downstream of requireAuth.
 * Validates that the authenticated user belongs to the requested team and possesses
 * one of the allowed roles, preventing IDOR and cross-tenant data leakage.
 */
export function requireTeamAuth(allowedRoles?: TeamStaffRole[]) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!req.user || !req.user.uid) {
        const err = new AuthorizationError('Authentication required. Missing user context.');
        return res.status(err.httpStatus).json({
          error: err.message,
          errorCode: err.errorCode
        });
      }

      const teamId = (req.params.teamId || req.query.teamId || req.body?.teamId) as string | undefined;
      if (!teamId || typeof teamId !== 'string' || teamId.trim() === '') {
        const err = new TenantIsolationError('Missing required teamId in request parameter or query.');
        return res.status(err.httpStatus).json({
          error: err.message,
          errorCode: err.errorCode
        });
      }

      // Strict IDOR prevention: if route has teamId and body also provides teamId, assert they match
      if (req.params.teamId && req.body?.teamId && req.params.teamId !== req.body.teamId) {
        const err = new TenantIsolationError('IDOR violation: payload teamId does not match route teamId.');
        return res.status(err.httpStatus).json({
          error: err.message,
          errorCode: err.errorCode
        });
      }

      // Query team membership
      let role: TeamStaffRole | undefined;
      let membershipId: string | undefined;
      let unit: 'OFFENSE' | 'DEFENSE' | 'SPECIAL_TEAMS' | undefined;

      const membership = await FirestoreRepository.getTeamMembership(teamId, req.user.uid);
      if (membership) {
        if (membership.status !== 'ACTIVE') {
          const err = new TenantIsolationError(`Access denied: user membership is not active in team ${teamId}.`);
          return res.status(err.httpStatus).json({
            error: err.message,
            errorCode: err.errorCode
          });
        }
        role = membership.role;
        membershipId = membership.membershipId;
        unit = membership.unit;
      } else {
        // Preserve a user's personal token team, but never enroll new users into a shared team implicitly.
        if (req.user.teamId === teamId) {
          role = 'HEAD_COACH';
          membershipId = `MEM-${teamId}-${req.user.uid}`;
          try {
            await FirestoreRepository.saveTeamMembership({
              membershipId,
              teamId,
              userId: req.user.uid,
              email: req.user.email || '',
              role: 'HEAD_COACH',
              status: 'ACTIVE',
              joinedAt: new Date().toISOString()
            });
          } catch {
            // Ignore persistence errors in mock/memory mode
          }
        } else {
          const err = new TenantIsolationError(`Access denied: user ${req.user.uid} is not a member of team ${teamId}.`);
          return res.status(err.httpStatus).json({
            error: err.message,
            errorCode: err.errorCode
          });
        }
      }

      // RBAC Role Enforcement
      if (allowedRoles && allowedRoles.length > 0 && !allowedRoles.includes(role)) {
        const err = new TenantIsolationError(
          `Insufficient permissions: role ${role} is not permitted. Required: ${allowedRoles.join(', ')}`
        );
        return res.status(err.httpStatus).json({
          error: err.message,
          errorCode: err.errorCode
        });
      }

      req.teamContext = {
        teamId,
        role,
        membershipId,
        unit
      };

      return next();
    } catch (error: any) {
      return res.status(error.httpStatus || 500).json({
        error: error.message || 'Team authorization failure',
        errorCode: error.errorCode || 'INTERNAL_ERROR'
      });
    }
  };
}

/**
 * May this caller attach NEW records to `teamId`? Same allowance as requireTeamAuth: the caller's own token team (a signed claim or team_<uid>),
 * or an ACTIVE membership of that team. For write routes that take a teamId in the body, where requireTeamAuth is not mounted.
 * Fails closed: a lookup error means no.
 */
export async function callerMayUseTeam(user: { uid: string; teamId?: string }, teamId: string): Promise<boolean> {
  if (user.teamId === teamId) return true;
  try {
    const membership = await FirestoreRepository.getTeamMembership(teamId, user.uid);
    return membership?.status === 'ACTIVE';
  } catch {
    return false;
  }
}

export function respondTeamMembershipRequired(res: Response): Response {
  return res.status(403).json({
    error: 'Access denied: you are not an active member of that team.',
    errorCode: 'TEAM_MEMBERSHIP_REQUIRED'
  });
}

export function requireTeamMaster() {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const teamId = req.params.teamId;
      const team = teamId ? await FirestoreRepository.getTeam(teamId) : null;
      if (!req.user?.uid || req.teamContext?.role !== 'HEAD_COACH' || team?.masterUserId !== req.user.uid) {
        return res.status(403).json({ error: 'Only the team master may manage team identity or governance.' });
      }
      return next();
    } catch (error: any) {
      return res.status(error.httpStatus || 500).json({ error: error.message || 'Team master authorization failure' });
    }
  };
}

