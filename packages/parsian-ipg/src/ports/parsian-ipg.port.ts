import type {
  ParsianConfirmRequestDto,
  ParsianConfirmResponseDto,
  ParsianConfirmWithAmountRequestDto,
  ParsianConfirmWithAmountResponseDto,
  ParsianPaymentRequestDto,
  ParsianPaymentResponseDto,
  ParsianReverseRequestDto,
  ParsianReverseResponseDto,
} from '@archinest/core';

export abstract class ParsianShaparakPaymentPort {
  abstract initiatePayment(request: ParsianPaymentRequestDto): Promise<ParsianPaymentResponseDto>;
  abstract confirmPayment(request: ParsianConfirmRequestDto): Promise<ParsianConfirmResponseDto>;
  abstract confirmPaymentWithAmount(request: ParsianConfirmWithAmountRequestDto): Promise<ParsianConfirmWithAmountResponseDto>;
  abstract reversePayment(request: ParsianReverseRequestDto): Promise<ParsianReverseResponseDto>;
}
