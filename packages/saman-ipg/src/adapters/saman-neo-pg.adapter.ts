import { FailedPreconditionError, InvalidArgumentError } from '@archinest/core';
import type { SamanPaymentResponseDto } from '@archinest/core';
import type { GatewayReply } from '../internal/gateway.js';
import { SamanShaparakPaymentAdapter } from './saman-ipg.adapter.js';

function validatedIpgUrl(url: string, allowedHosts: readonly string[]): string {
  const parsed = URL.canParse(url) ? new URL(url) : undefined;
  const host = parsed?.hostname.toLowerCase() ?? '';
  const allowed = allowedHosts.some((domain) => host === domain.toLowerCase() || host.endsWith(`.${domain.toLowerCase()}`));
  if (parsed?.protocol !== 'https:' || !allowed) throw new InvalidArgumentError({ argumentName: 'X-IPG-Url' });
  return url;
}

export class SamanNeoPgShaparakPaymentAdapter extends SamanShaparakPaymentAdapter {
  protected override readonly tokenService: string = 'Saman Neo-PG Token Service';

  protected override paymentResponse(reply: GatewayReply): SamanPaymentResponseDto {
    const header = reply.headers['x-ipg-url'];
    const url = typeof header === 'string' && header !== '' ? header : undefined;
    if (url === undefined && reply.data['status'] === 1) throw new FailedPreconditionError();
    const ipgUrl = url === undefined ? undefined : validatedIpgUrl(url, this.config.ALLOWED_IPG_HOSTS);
    return Object.assign(super.paymentResponse(reply), { ipgUrl });
  }
}
