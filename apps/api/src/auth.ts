import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  Controller, ForbiddenException, Get, Inject, Injectable, Module, NotFoundException, Post, Query, Req, Res, UnauthorizedException,
  type CanActivate, type ExecutionContext,
} from '@nestjs/common';
import { APP_GUARD, Reflector } from '@nestjs/core';
import { ApiExcludeEndpoint } from '@nestjs/swagger';
import { DAY } from '@nw/core';
import { schema } from '@nw/db';
import { log } from '@nw/runtime';
import { and, eq, gt } from 'drizzle-orm';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { DONE, done, InjectDeps, Public, PUBLIC, Returns, type Deps } from './core.ts';

const SESSION = 'nw_session';
const STATE = 'nw_state';
const SESSION_DAYS = 30;

const hash = (token: string) => createHash('sha256').update(token).digest('hex');

export function readCookie(request: Request, name: string): string | undefined {
  for (const part of (request.headers.cookie ?? '').split(';')) {
    const [key, value] = part.trim().split('=', 2);
    if (key === name && value) return value;
  }
  return undefined;
}

/** Closed by default: every route needs the owner's session unless it is marked public. */
@Injectable()
export class OwnerGuard implements CanActivate {
  constructor(
    @InjectDeps() private readonly deps: Deps,
    @Inject(Reflector) private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (this.reflector.getAllAndOverride<boolean>(PUBLIC, [context.getHandler(), context.getClass()])) return true;
    const request = context.switchToHttp().getRequest<Request & { login?: string }>();
    // Another site could make the owner's browser send a request, but not with our own address as its origin.
    if (request.method !== 'GET' && request.headers.origin !== this.deps.config.webUrl) throw new ForbiddenException('This request did not come from the dashboard');
    const token = readCookie(request, SESSION);
    if (!token) throw new UnauthorizedException('Sign in first');
    const { ownerSession } = schema;
    const [session] = await this.deps.db.select().from(ownerSession).where(and(eq(ownerSession.tokenHash, hash(token)), gt(ownerSession.expiresAt, this.deps.now())));
    if (!session) throw new UnauthorizedException('Sign in first');
    request.login = session.login;
    return true;
  }
}

@Controller('auth')
export class AuthController {
  constructor(@InjectDeps() private readonly deps: Deps) {}

  private cookie(maxAge: number) {
    return { httpOnly: true, sameSite: 'lax', secure: this.deps.config.webUrl.startsWith('https:'), path: '/', maxAge } as const;
  }

  private async signIn(response: Response, login: string): Promise<void> {
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(this.deps.now().getTime() + SESSION_DAYS * DAY);
    await this.deps.db.insert(schema.ownerSession).values({ tokenHash: hash(token), login: login.slice(0, 80), expiresAt });
    response.cookie(SESSION, token, this.cookie(SESSION_DAYS * DAY)).redirect(this.deps.config.webUrl);
  }

  @Get('options')
  @Public()
  @Returns(z.object({ devLogin: z.boolean(), github: z.boolean() }))
  async options() {
    const { devLogin, githubClientId, ownerGithubId } = this.deps.config;
    return { devLogin, github: Boolean(githubClientId && ownerGithubId) };
  }

  @Get('me')
  @Returns(z.object({ login: z.string() }))
  async me(@Req() request: Request & { login?: string }) {
    return { login: request.login ?? '' };
  }

  @Post('logout')
  @Returns(done)
  async logout(@Req() request: Request, @Res({ passthrough: true }) response: Response) {
    await this.deps.db.delete(schema.ownerSession).where(eq(schema.ownerSession.tokenHash, hash(readCookie(request, SESSION) ?? '')));
    response.clearCookie(SESSION, { path: '/' });
    return DONE;
  }

  /** Local only. The production build refuses to start with this switched on. */
  @Get('dev')
  @Public()
  @ApiExcludeEndpoint()
  async dev(@Res() response: Response) {
    if (!this.deps.config.devLogin || this.deps.config.production) throw new NotFoundException();
    await this.signIn(response, 'local owner');
  }

  @Get('github')
  @Public()
  @ApiExcludeEndpoint()
  github(@Res() response: Response) {
    const { githubClientId, ownerGithubId, webUrl } = this.deps.config;
    if (!githubClientId || !ownerGithubId) throw new NotFoundException('GitHub sign-in is not set up');
    const state = randomBytes(24).toString('base64url');
    const query = new URLSearchParams({ client_id: githubClientId, redirect_uri: `${webUrl}/api/auth/github/callback`, state, allow_signup: 'false' });
    response.cookie(STATE, state, this.cookie(600_000)).redirect(`https://github.com/login/oauth/authorize?${query}`);
  }

  @Get('github/callback')
  @Public()
  @ApiExcludeEndpoint()
  async callback(
    @Query('code', { schema: z.string().max(200).optional() }) code: string | undefined,
    @Query('state', { schema: z.string().max(200).optional() }) state: string | undefined,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    const { githubClientId, githubClientSecret, ownerGithubId, webUrl } = this.deps.config;
    const expected = readCookie(request, STATE);
    response.clearCookie(STATE, { path: '/' });
    const refuse = () => response.redirect(`${webUrl}/sign-in?refused=1`);
    if (!code || !state || !expected || !same(state, expected) || !ownerGithubId) return refuse();

    const json = async (url: string, init: RequestInit) => {
      const answer = await fetch(url, { ...init, signal: AbortSignal.timeout(10_000) });
      return (answer.ok ? await answer.json() : {}) as Record<string, unknown>;
    };
    const { access_token: token } = await json('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: JSON.stringify({ client_id: githubClientId, client_secret: githubClientSecret, code, redirect_uri: `${webUrl}/api/auth/github/callback` }),
    });
    if (typeof token !== 'string') return refuse();
    const user = await json('https://api.github.com/user', { headers: { authorization: `Bearer ${token}`, 'user-agent': 'NightWatch' } });
    // The number never changes. The login name can, and someone else could then take it.
    if (String(user.id) !== ownerGithubId) {
      log('sign_in_refused');
      return refuse();
    }
    await this.signIn(response, String(user.login));
  }
}

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

@Module({ controllers: [AuthController], providers: [{ provide: APP_GUARD, useClass: OwnerGuard }] })
export class AuthModule {}
