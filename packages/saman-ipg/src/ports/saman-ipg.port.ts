import type {
  SamanPaymentRequestDto,
  SamanPaymentResponseDto,
  SamanReverseRequestDto,
  SamanReverseResponseDto,
  SamanVerifyRequestDto,
  SamanVerifyResponseDto,
} from '@archinest/core';

export abstract class SamanShaparakPaymentPort {
  abstract initiatePayment(request: SamanPaymentRequestDto): Promise<SamanPaymentResponseDto>;
  abstract verifyPayment(request: SamanVerifyRequestDto): Promise<SamanVerifyResponseDto>;
  abstract reversePayment(request: SamanReverseRequestDto): Promise<SamanReverseResponseDto>;
}
