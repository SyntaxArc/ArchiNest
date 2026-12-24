import { InternalError, UnavailableError } from '@archinest/core';
import type { GatewayTransport } from './transport.js';
import { childOf, descendantsOf, escapeXml, parseXml } from './xml.js';
import type { XmlElement } from './xml.js';

export type SoapValues = Readonly<Record<string, string | number | undefined>>;

export class SoapFaultError extends Error {
  constructor(readonly faultCode: string) {
    super(`The gateway answered with a SOAP fault ${faultCode}`.trim());
    this.name = 'SoapFaultError';
  }
}

export class GatewayStatusError extends Error {
  constructor(readonly status: number) {
    super(`The gateway answered with HTTP status ${status}`);
    this.name = 'GatewayStatusError';
  }
}

export function envelope(namespace: string, operation: string, values: SoapValues): string {
  const fields = Object.entries(values)
    .filter((entry): entry is [string, string | number] => entry[1] !== undefined)
    .map(([name, value]) => `<${name}>${escapeXml(String(value))}</${name}>`)
    .join('');
  return (
    '<?xml version="1.0" encoding="utf-8"?>' +
    '<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">' +
    `<soap:Body><${operation} xmlns="${escapeXml(namespace)}"><requestData>${fields}</requestData></${operation}></soap:Body>` +
    '</soap:Envelope>'
  );
}

function faultIn(text: string): SoapFaultError | undefined {
  try {
    const fault = descendantsOf(parseXml(text), 'Fault')[0];
    if (fault === undefined) return undefined;
    const code = childOf(fault, 'faultcode')?.text.trim() ?? '';
    return new SoapFaultError(/^[\w.:-]{1,64}$/.test(code) ? code : '');
  } catch {
    return undefined;
  }
}

function endpointOf(definitions: XmlElement, wsdlUrl: string): string {
  const source = new URL(wsdlUrl);
  source.search = '';
  const location = descendantsOf(definitions, 'port')
    .map((port) => childOf(port, 'address')?.attributes['location'])
    .find((value) => value !== undefined);
  if (location === undefined) return source.href;
  const endpoint = new URL(location, source);
  if (source.protocol === 'https:') endpoint.protocol = 'https:';
  return endpoint.href;
}

export class SoapService {
  private constructor(
    private readonly transport: GatewayTransport,
    private readonly name: string,
    private readonly endpoint: string,
    private readonly namespace: string,
    private readonly actions: ReadonlyMap<string, string>,
  ) {}

  static async load(transport: GatewayTransport, name: string, wsdlUrl: string): Promise<SoapService> {
    try {
      const response = await transport.send(wsdlUrl, { method: 'GET' });
      if (response.status !== 200) throw new GatewayStatusError(response.status);
      const definitions = parseXml(response.text);
      const namespace = definitions.attributes['targetNamespace'];
      if (definitions.name !== 'definitions' || namespace === undefined) throw new Error('The document is not a WSDL');
      const actions = new Map<string, string>();
      for (const binding of descendantsOf(definitions, 'binding')) {
        for (const operation of binding.children.filter((child) => child.name === 'operation')) {
          const action = childOf(operation, 'operation')?.attributes['soapAction'];
          const operationName = operation.attributes['name'];
          if (action !== undefined && operationName !== undefined) actions.set(operationName, action);
        }
      }
      return new SoapService(transport, name, endpointOf(definitions, wsdlUrl), namespace, actions);
    } catch (error) {
      throw new UnavailableError({ resourceType: 'Parsian Shaparak WSDL' }, { cause: error });
    }
  }

  async call(operation: string, values: SoapValues): Promise<XmlElement> {
    const body = envelope(this.namespace, operation, values);
    const action = this.actions.get(operation) ?? `${this.namespace}/${operation}`;
    let status: number;
    let text: string;
    try {
      ({ status, text } = await this.transport.send(this.endpoint, {
        method: 'POST',
        headers: { 'content-type': 'text/xml; charset=utf-8', soapaction: `"${action}"` },
        body,
      }));
    } catch (error) {
      throw this.unavailable(error);
    }
    const fault = faultIn(text);
    if (fault !== undefined) throw this.unavailable(fault);
    if (status !== 200) throw this.unavailable(new GatewayStatusError(status));
    try {
      const reply = childOf(parseXml(text), 'Body');
      const response = reply === undefined ? undefined : childOf(reply, `${operation}Response`);
      const result = response === undefined ? undefined : childOf(response, `${operation}Result`);
      if (result === undefined) throw new Error('The reply has no result element');
      return result;
    } catch (error) {
      throw new InternalError({}, { cause: error });
    }
  }

  private unavailable(cause: unknown): UnavailableError {
    return new UnavailableError({ resourceType: this.name }, { cause });
  }
}
