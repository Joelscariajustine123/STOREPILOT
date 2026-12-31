import type { Request, Response } from 'express';
import { AppError } from '../../common/errors/app-error.js';
import type { UsersService } from './users.service.js';
import { createUserSchema, listUsersQuery, updateUserSchema } from './users.schemas.js';

function actorOf(req: Request) {
  if (!req.auth) throw AppError.unauthorized();
  return req.auth;
}

export class UsersController {
  constructor(private readonly service: UsersService) {}

  list = async (req: Request, res: Response) => {
    res.json(await this.service.list(actorOf(req), listUsersQuery.parse(req.query)));
  };

  roles = async (req: Request, res: Response) => {
    res.json({ items: await this.service.listRoles(actorOf(req)) });
  };

  create = async (req: Request, res: Response) => {
    const user = await this.service.create(actorOf(req), createUserSchema.parse(req.body), req.ip);
    res.status(201).json({ user });
  };

  update = async (req: Request, res: Response) => {
    const id = String(req.params['id'] ?? '');
    const user = await this.service.update(actorOf(req), id, updateUserSchema.parse(req.body), req.ip);
    res.json({ user });
  };
}
