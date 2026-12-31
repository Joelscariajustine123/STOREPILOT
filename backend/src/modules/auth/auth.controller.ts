import type { Request, Response } from 'express';
import { AppError } from '../../common/errors/app-error.js';
import type { AuthService } from './auth.service.js';
import { changePasswordSchema, loginSchema, refreshSchema } from './auth.schemas.js';
import { toProfile } from './principal.js';
import type { RequestContext } from './auth.types.js';

const ctxOf = (req: Request): RequestContext => ({ ip: req.ip, userAgent: req.get('user-agent') });

export class AuthController {
  constructor(private readonly service: AuthService) {}

  login = async (req: Request, res: Response): Promise<void> => {
    const input = loginSchema.parse(req.body);
    res.json(await this.service.login(input, ctxOf(req)));
  };

  refresh = async (req: Request, res: Response): Promise<void> => {
    const { refreshToken } = refreshSchema.parse(req.body);
    res.json(await this.service.refresh(refreshToken, ctxOf(req)));
  };

  logout = async (req: Request, res: Response): Promise<void> => {
    const { refreshToken } = refreshSchema.parse(req.body);
    await this.service.logout(refreshToken);
    res.status(204).end();
  };

  me = async (req: Request, res: Response): Promise<void> => {
    if (!req.auth) throw AppError.unauthorized();
    const principal = await this.service.me(req.auth.userId);
    res.json({ user: toProfile(principal) });
  };

  changePassword = async (req: Request, res: Response): Promise<void> => {
    if (!req.auth) throw AppError.unauthorized();
    const input = changePasswordSchema.parse(req.body);
    res.json(await this.service.changePassword(req.auth.userId, input, ctxOf(req)));
  };
}
