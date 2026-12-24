import { describe, expect, it } from 'vitest';
import { SoapService } from './soap.js';
import type { GatewayTransport } from './transport.js';

function wsdl(port: string): string {
  return (
    '<wsdl:definitions xmlns:wsdl="http://schemas.xmlsoap.org/wsdl/" xmlns:soap="http://schemas.xmlsoap.org/wsdl/soap/" ' +
    `targetNamespace="https://pec.test/">${port}</wsdl:definitions>`
  );
}

async function postedTo(wsdlUrl: string, port: string): Promise<string> {
  const posted: string[] = [];
  const transport = {
    send: async (url: string, request: { method: string }) => {
      if (request.method === 'GET') return { status: 200, headers: {}, text: wsdl(port) };
      posted.push(url);
      return { status: 200, headers: {}, text: '<Envelope><Body><PingResponse><PingResult/></PingResponse></Body></Envelope>' };
    },
  } as unknown as GatewayTransport;
  const service = await SoapService.load(transport, 'Parsian', wsdlUrl);
  await service.call('Ping', {});
  return posted[0] as string;
}

const address = (location: string): string => `<wsdl:service><wsdl:port name="p"><soap:address location="${location}"/></wsdl:port></wsdl:service>`;

describe('SOAP service address', () => {
  it('posts to the address the WSDL names', async () => {
    await expect(postedTo('http://pec.test/Sale.asmx?WSDL', address('http://api.pec.test/Sale.asmx'))).resolves.toBe(
      'http://api.pec.test/Sale.asmx',
    );
  });

  it('does not leave https for an http address', async () => {
    await expect(postedTo('https://pec.test/Sale.asmx?WSDL', address('http://pec.test/Sale.asmx'))).resolves.toBe(
      'https://pec.test/Sale.asmx',
    );
  });

  it('posts to the WSDL URL when the WSDL names no address', async () => {
    await expect(postedTo('https://pec.test/Sale.asmx?WSDL', '')).resolves.toBe('https://pec.test/Sale.asmx');
  });
});
