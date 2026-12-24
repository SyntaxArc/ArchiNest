import {
  BaseConfig,
  FailedPreconditionError,
  InternalError,
  InvalidArgumentError,
  SamanPaymentRequestDto,
  SamanPaymentResponseDto,
  SamanReverseRequestDto,
  SamanReverseResponseDto,
  SamanVerifyRequestDto,
  SamanVerifyResponseDto,
} from '@archinest/core';
import type { SamanShaparakConfigSection } from '@archinest/core';
import { Logger } from '@nestjs/common';
import type { OnApplicationShutdown } from '@nestjs/common';
import { booleanField, integerField, objectOf, textField } from '../internal/fields.js';
import type { JsonObject } from '../internal/fields.js';
import { postJson } from '../internal/gateway.js';
import type { GatewayReply } from '../internal/gateway.js';
import { GatewayTransport } from '../internal/transport.js';
import { SamanShaparakPaymentPort } from '../ports/saman-ipg.port.js';

function outcomeOf(data: JsonObject): { success: boolean; resultCode: number; resultDescription: string } {
  return {
    success: booleanField(data, 'Success') ?? false,
    resultCode: integerField(data, 'ResultCode') ?? -1,
    resultDescription: textField(data, 'ResultDescription') ?? 'Unknown',
  };
}

export class SamanShaparakPaymentAdapter extends SamanShaparakPaymentPort implements OnApplicationShutdown {
  protected readonly tokenService: string = 'Saman Token Service';
  private readonly logger = new Logger('SamanShaparakPaymentAdapter');
  private readonly transport: GatewayTransport;

  constructor(protected readonly config: SamanShaparakConfigSection = BaseConfig.globalConfig().SAMAN_SHAPARAK) {
    super();
    if (config.TERMINAL_ID === '') throw new InvalidArgumentError({ argumentName: 'TERMINAL_ID' });
    this.transport = new GatewayTransport(config.PROXIES, config.TIMEOUT);
    this.logger.log(`Saman gateway adapter initialized with terminal ${config.TERMINAL_ID}`);
  }

  get closed(): boolean {
    return this.transport.closed;
  }

  get timeoutSeconds(): number {
    return this.config.TIMEOUT;
  }

  close(): void {
    this.transport.close();
  }

  onApplicationShutdown(): void {
    this.close();
  }

  async initiatePayment(request: SamanPaymentRequestDto): Promise<SamanPaymentResponseDto> {
    const valid = SamanPaymentRequestDto.validate(request);
    const payload = {
      action: 'token',
      TerminalId: this.config.TERMINAL_ID,
      Amount: valid.amount,
      ResNum: valid.resNum,
      RedirectUrl: valid.redirectUrl,
      CellNumber: valid.cellNumber,
      Wage: valid.wage,
      TokenExpiryInMin: valid.tokenExpiryInMin,
      HashedCardNumber: valid.hashedCardNumber,
    };
    this.logger.debug(`Saman initiate payment: res_num=${valid.resNum} amount=${valid.amount}`);
    const reply = await postJson(this.transport, this.config.PAYMENT_URL, payload, this.tokenService);
    return this.paymentResponse(reply);
  }

  async verifyPayment(request: SamanVerifyRequestDto): Promise<SamanVerifyResponseDto> {
    const body = this.referenceBody(SamanVerifyRequestDto.validate(request).referenceNumber);
    const { data } = await postJson(this.transport, this.config.VERIFY_URL, body, 'Saman Verify Service');
    const detail = data['TransactionDetail'] ? objectOf(data['TransactionDetail']) : {};
    return Object.assign(new SamanVerifyResponseDto(), outcomeOf(data), {
      rrn: textField(detail, 'RRN'),
      referenceNumber: textField(detail, 'RefNum'),
      maskedPan: textField(detail, 'MaskedPan'),
      hashedPan: textField(detail, 'HashedPan'),
      originalAmount: integerField(detail, 'OrginalAmount'),
      affectiveAmount: integerField(detail, 'AffectiveAmount'),
      traceNo: textField(detail, 'StraceNo'),
    });
  }

  async reversePayment(request: SamanReverseRequestDto): Promise<SamanReverseResponseDto> {
    const body = this.referenceBody(SamanReverseRequestDto.validate(request).referenceNumber);
    const { data } = await postJson(this.transport, this.config.REVERSE_URL, body, 'Saman Reverse Service');
    return Object.assign(new SamanReverseResponseDto(), outcomeOf(data));
  }

  protected paymentResponse({ data }: GatewayReply): SamanPaymentResponseDto {
    const status = integerField(data, 'status');
    if (status === undefined) throw new InternalError();
    const token = textField(data, 'token');
    const errorCode = textField(data, 'errorCode');
    if ((status === 1 && token === undefined) || (status === -1 && errorCode === undefined)) {
      throw new FailedPreconditionError();
    }
    return Object.assign(new SamanPaymentResponseDto(), {
      status,
      token,
      errorCode,
      errorDesc: textField(data, 'errorDesc'),
    });
  }

  private referenceBody(referenceNumber: string): JsonObject {
    const terminal = this.config.TERMINAL_ID.trim();
    if (!/^\d+$/.test(terminal) || !Number.isSafeInteger(Number(terminal))) {
      throw new InvalidArgumentError({ argumentName: 'TERMINAL_ID' });
    }
    return { RefNum: referenceNumber, TerminalNumber: Number(terminal) };
  }
}
