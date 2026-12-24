import { hideFields } from './section-fields.js';

export interface PaymentProxies {
  http: string;
  https: string;
  socks5?: string;
  socks5h?: string;
}

export class ParsianShaparakConfigSection {
  LOGIN_ACCOUNT = '';
  PAYMENT_WSDL_URL = 'https://pec.shaparak.ir/NewIPGServices/Sale/SaleService.asmx?WSDL';
  CONFIRM_WSDL_URL = 'https://pec.shaparak.ir/NewIPGServices/Confirm/ConfirmService.asmx?WSDL';
  REVERSAL_WSDL_URL = 'https://pec.shaparak.ir/NewIPGServices/Reverse/ReversalService.asmx?WSDL';
  PROXIES: PaymentProxies = { http: '', https: '', socks5: '', socks5h: '' };
  TIMEOUT = 30;

  constructor() {
    hideFields<ParsianShaparakConfigSection>(this, ['LOGIN_ACCOUNT', 'PROXIES']);
  }

  validate(): string[] {
    return this.TIMEOUT > 0 ? [] : ['PARSIAN_SHAPARAK__TIMEOUT must be greater than 0'];
  }
}

export class SamanShaparakConfigSection {
  TERMINAL_ID = '';
  PAYMENT_URL = 'https://sep.shaparak.ir/onlinepg/onlinepg';
  VERIFY_URL = 'https://sep.shaparak.ir/verifyTxnRandomSessionkey/ipg/VerifyTransaction';
  REVERSE_URL = 'https://sep.shaparak.ir/verifyTxnRandomSessionkey/ipg/ReverseTransaction';
  PROXIES: PaymentProxies = { http: '', https: '', socks5: '', socks5h: '' };
  TIMEOUT = 30;
  ALLOWED_IPG_HOSTS: string[] = ['shaparak.ir'];

  constructor() {
    hideFields<SamanShaparakConfigSection>(this, ['PROXIES']);
  }

  validate(): string[] {
    return this.TIMEOUT > 0 ? [] : ['SAMAN_SHAPARAK__TIMEOUT must be greater than 0'];
  }
}
