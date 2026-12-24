import {
  BaseConfig,
  ConfigurationError,
  InvalidArgumentError,
  ParsianConfirmRequestDto,
  ParsianConfirmResponseDto,
  ParsianConfirmWithAmountRequestDto,
  ParsianConfirmWithAmountResponseDto,
  ParsianPaymentRequestDto,
  ParsianPaymentResponseDto,
  ParsianReverseRequestDto,
  ParsianReverseResponseDto,
} from '@archinest/core';
import type { ParsianShaparakConfigSection } from '@archinest/core';
import { Logger } from '@nestjs/common';
import type { OnApplicationShutdown } from '@nestjs/common';
import { numberField, statusOf, textField } from '../internal/reply.js';
import { SoapService } from '../internal/soap.js';
import { GatewayTransport } from '../internal/transport.js';
import { ParsianShaparakPaymentPort } from '../ports/parsian-ipg.port.js';

interface Services {
  sale: SoapService;
  confirm: SoapService;
  reversal: SoapService;
}

function maskToken(token: number | undefined): string {
  return token === undefined ? 'none' : `***${String(token).slice(-4)}`;
}

export class ParsianShaparakPaymentAdapter extends ParsianShaparakPaymentPort implements OnApplicationShutdown {
  private readonly logger = new Logger('ParsianShaparakPaymentAdapter');
  private readonly transport: GatewayTransport;
  private services: Services | undefined;

  constructor(private readonly config: ParsianShaparakConfigSection = BaseConfig.globalConfig().PARSIAN_SHAPARAK) {
    super();
    if (config.LOGIN_ACCOUNT === '') throw new InvalidArgumentError({ argumentName: 'LOGIN_ACCOUNT' });
    this.transport = new GatewayTransport(config.PROXIES, config.TIMEOUT);
  }

  get closed(): boolean {
    return this.transport.closed;
  }

  async connect(): Promise<void> {
    const [sale, confirm, reversal] = await Promise.all([
      SoapService.load(this.transport, 'Parsian Shaparak Sale Service', this.config.PAYMENT_WSDL_URL),
      SoapService.load(this.transport, 'Parsian Shaparak Confirm Service', this.config.CONFIRM_WSDL_URL),
      SoapService.load(this.transport, 'Parsian Shaparak Reversal Service', this.config.REVERSAL_WSDL_URL),
    ]);
    this.services = { sale, confirm, reversal };
  }

  close(): void {
    this.transport.close();
  }

  onApplicationShutdown(): void {
    this.close();
  }

  async initiatePayment(request: ParsianPaymentRequestDto): Promise<ParsianPaymentResponseDto> {
    const valid = ParsianPaymentRequestDto.validate(request);
    this.logger.debug(`Initiating payment: order_id=${valid.orderId} amount=${valid.amount}`);
    const result = await this.connected.sale.call('SalePaymentRequest', {
      LoginAccount: this.config.LOGIN_ACCOUNT,
      Amount: valid.amount,
      OrderId: valid.orderId,
      CallBackUrl: valid.callbackUrl,
      AdditionalData: valid.additionalData,
      Originator: valid.originator,
    });
    const response = Object.assign(new ParsianPaymentResponseDto(), {
      token: numberField(result, 'Token'),
      status: statusOf(result),
      message: textField(result, 'Message'),
    });
    this.logger.debug(`Payment response: status=${response.status} token=${maskToken(response.token)}`);
    return response;
  }

  async confirmPayment(request: ParsianConfirmRequestDto): Promise<ParsianConfirmResponseDto> {
    const valid = ParsianConfirmRequestDto.validate(request);
    this.logger.debug(`Confirming payment: token=${maskToken(valid.token)}`);
    const result = await this.connected.confirm.call('ConfirmPayment', {
      LoginAccount: this.config.LOGIN_ACCOUNT,
      Token: valid.token,
    });
    const response = Object.assign(new ParsianConfirmResponseDto(), this.confirmation(result));
    this.logger.debug(`Confirm response: status=${response.status} token=${maskToken(response.token)}`);
    return response;
  }

  async confirmPaymentWithAmount(request: ParsianConfirmWithAmountRequestDto): Promise<ParsianConfirmWithAmountResponseDto> {
    const valid = ParsianConfirmWithAmountRequestDto.validate(request);
    this.logger.debug(
      `Confirming payment with amount: order_id=${valid.orderId} amount=${valid.amount} token=${maskToken(valid.token)}`,
    );
    const result = await this.connected.confirm.call('ConfirmPaymentWithAmount', {
      LoginAccount: this.config.LOGIN_ACCOUNT,
      Token: valid.token,
      OrderId: valid.orderId,
      Amount: valid.amount,
    });
    const response = Object.assign(new ParsianConfirmWithAmountResponseDto(), this.confirmation(result));
    this.logger.debug(`Confirm with amount response: status=${response.status} token=${maskToken(response.token)}`);
    return response;
  }

  async reversePayment(request: ParsianReverseRequestDto): Promise<ParsianReverseResponseDto> {
    const valid = ParsianReverseRequestDto.validate(request);
    this.logger.debug(`Reversing payment: token=${maskToken(valid.token)}`);
    const result = await this.connected.reversal.call('ReversalRequest', {
      LoginAccount: this.config.LOGIN_ACCOUNT,
      Token: valid.token,
    });
    const response = Object.assign(new ParsianReverseResponseDto(), {
      status: statusOf(result),
      message: textField(result, 'Message'),
      token: numberField(result, 'Token'),
    });
    this.logger.debug(`Reversal response: status=${response.status} token=${maskToken(response.token)}`);
    return response;
  }

  private confirmation(result: Parameters<typeof statusOf>[0]): ParsianConfirmResponseDto {
    return Object.assign(new ParsianConfirmResponseDto(), {
      status: statusOf(result),
      rrn: numberField(result, 'RRN'),
      cardNumberMasked: textField(result, 'CardNumberMasked'),
      token: numberField(result, 'Token'),
    });
  }

  private get connected(): Services {
    if (this.services === undefined) {
      throw new ConfigurationError({ operation: 'parsian_connect', reason: 'The Parsian adapter is not connected' });
    }
    return this.services;
  }
}
