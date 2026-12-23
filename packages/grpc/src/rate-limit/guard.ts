import { CacheError, RateLimitExceededError, UnavailableError } from '@archinest/core';
import type { AuthConfigSection, GrpcRateLimitConfigSection, RateLimitWindow } from '@archinest/core';
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { CanActivate, ExecutionContext } from '@nestjs/common';
import { grpcCallOf } from '../common/call.js';
import type { GrpcCall } from '../common/call.js';
import { rateLimitWindowsOf } from './decorator.js';
import { peerIdentity, resolveJwtAccessTokenSubFromMetadata } from './identity.js';
import type { RateLimitStore } from './store.js';

export interface GrpcRateLimitOptions {
  config: GrpcRateLimitConfigSection;
  store: RateLimitStore;
  serveHost?: string;
  auth?: AuthConfigSection;
  identifierFn?: (call: GrpcCall) => string | Promise<string>;
  trustedProxyHosts?: Iterable<string>;
  storeErrors?: readonly (abstract new (...args: never[]) => Error)[];
}

export const GRPC_RATE_LIMIT_OPTIONS = Symbol('GRPC_RATE_LIMIT_OPTIONS');

const CONNECTION_CODES: ReadonlySet<string> = new Set(['ECONNREFUSED', 'ECONNRESET', 'EPIPE', 'ETIMEDOUT', 'ENOTFOUND']);

@Injectable()
export class GrpcRateLimitGuard implements CanActivate {
  private readonly logger = new Logger(GrpcRateLimitGuard.name);
  private readonly prefix: string;
  private readonly skipMethods: ReadonlySet<string>;
  private readonly trustedProxyHosts: ReadonlySet<string>;

  constructor(@Inject(GRPC_RATE_LIMIT_OPTIONS) private readonly options: GrpcRateLimitOptions) {
    const host = (options.serveHost ?? '[::]').replaceAll(/[[\]]/g, '');
    this.prefix = options.config.KEY_PREFIX === '' ? `${host}:RateLimit` : options.config.KEY_PREFIX;
    this.skipMethods = new Set(options.config.SKIP_METHODS);
    this.trustedProxyHosts = new Set(options.trustedProxyHosts);
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'rpc') return true;
    const windows = rateLimitWindowsOf(context.getHandler());
    if (windows.length === 0) return true;
    const call = grpcCallOf(context);
    if (this.skipMethods.has(call.path)) return true;
    const identity = await this.identify(call);
    if (identity !== undefined) await this.consume(`${this.prefix}:${identity}:${call.path}`, windows);
    return true;
  }

  private async identify(call: GrpcCall): Promise<string | undefined> {
    const { identifierFn, auth, config } = this.options;
    if (identifierFn !== undefined) {
      try {
        return String(await identifierFn(call));
      } catch (error) {
        if (config.FAIL_CLOSED) {
          throw new UnavailableError({ detail: 'Rate limiter identity resolution failed' }, { cause: error });
        }
        this.logger.warn('Rate limiter identity resolution failed; the call is not rate limited');
        return undefined;
      }
    }
    if (config.IDENTITY_FROM_ACCESS_TOKEN && auth !== undefined && auth.JWT_SECRET_KEY !== '') {
      const subject = await resolveJwtAccessTokenSubFromMetadata(call.metadata, auth);
      if (subject !== undefined) return subject;
    }
    return peerIdentity(call.peer, call.metadata, this.trustedProxyHosts);
  }

  private async consume(prefix: string, windows: readonly RateLimitWindow[]): Promise<void> {
    const consumed: string[] = [];
    for (const window of windows) {
      const key = `${prefix}:${window.callsCount}x${window.windowMs}ms`;
      let retryAfterMs: number | undefined;
      try {
        retryAfterMs = await this.take(key, window);
      } catch (error) {
        if (!this.isUnavailable(error)) throw error;
        if (!this.options.config.FAIL_CLOSED) return;
        throw new UnavailableError({ detail: 'Rate limiter unavailable' }, { cause: error });
      }
      if (retryAfterMs !== undefined) {
        await this.refund(consumed);
        throw new RateLimitExceededError({
          limit: window.callsCount,
          windowMs: window.windowMs,
          remaining: 0,
          retryAfterSeconds: Math.max(1, Math.ceil((retryAfterMs > 0 ? retryAfterMs : window.windowMs) / 1000)),
        });
      }
      consumed.push(key);
    }
  }

  private async take(key: string, window: RateLimitWindow): Promise<number | undefined> {
    const { store } = this.options;
    const [, applied] = await store.increx(key, {
      byInt: 1,
      uBound: window.callsCount,
      saturate: true,
      px: window.windowMs,
      enx: true,
    });
    return applied === 0 ? store.pttl(key) : undefined;
  }

  private async refund(keys: readonly string[]): Promise<void> {
    for (const key of keys) {
      try {
        await this.options.store.increx(key, { byInt: -1, lBound: 0, saturate: true });
      } catch (error) {
        if (!this.isUnavailable(error)) throw error;
        this.logger.debug(`Could not refund rate-limit quota for ${key}`);
      }
    }
  }

  private isUnavailable(error: unknown): boolean {
    if (error instanceof CacheError) return true;
    if ((this.options.storeErrors ?? []).some((ErrorClass) => error instanceof ErrorClass)) return true;
    return error instanceof Error && 'code' in error && CONNECTION_CODES.has(String(error.code));
  }
}
