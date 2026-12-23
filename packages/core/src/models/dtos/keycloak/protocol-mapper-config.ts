import { KeycloakBadRequestError } from '../../errors/keycloak.errors.js';

export interface MapperField<TValue extends string | boolean | undefined> {
  readonly wireName: string;
  readonly kind: 'flag' | 'text';
  readonly fallback: TValue;
}

export type MapperFields = Readonly<Record<string, MapperField<string | boolean | undefined>>>;

export type MapperValues<TFields extends MapperFields> = {
  -readonly [K in keyof TFields]: TFields[K]['fallback'];
};

export interface ProtocolMapperRequest {
  name: string;
  protocol: string;
  protocolMapper: string;
  config: Record<string, string>;
  consentRequired?: boolean;
}

export function flag(wireName: string, fallback: boolean): MapperField<boolean>;
export function flag(wireName: string): MapperField<boolean | undefined>;
export function flag(wireName: string, fallback?: boolean): MapperField<boolean | undefined> {
  return { wireName, kind: 'flag', fallback };
}

export function text(wireName: string, fallback: string): MapperField<string>;
export function text(wireName: string): MapperField<string | undefined>;
export function text(wireName: string, fallback?: string): MapperField<string | undefined> {
  return { wireName, kind: 'text', fallback };
}

export interface ProtocolMapperDefinition<TFields extends MapperFields> {
  readonly protocol: string;
  readonly protocolMapper: string;
  readonly fields: TFields;
  values(input?: Partial<MapperValues<TFields>>): MapperValues<TFields>;
  toConfig(input?: Partial<MapperValues<TFields>>): Record<string, string>;
  toMapper(name: string, input?: Partial<MapperValues<TFields>>): ProtocolMapperRequest;
  fromConfig(config: Readonly<Record<string, string>>): MapperValues<TFields>;
}

export function defineMapper<TFields extends MapperFields>(
  protocol: string,
  protocolMapper: string,
  fields: TFields,
): ProtocolMapperDefinition<TFields> {
  const values = (input: Partial<MapperValues<TFields>> = {}): MapperValues<TFields> => {
    const unknown = Object.keys(input).filter((name) => !Object.hasOwn(fields, name));
    if (unknown.length > 0) throw new KeycloakBadRequestError({ protocolMapper, unknownFields: unknown });
    const given = input as Record<string, string | boolean | undefined>;
    return Object.fromEntries(
      Object.entries(fields).map(([name, field]) => [name, given[name] ?? field.fallback]),
    ) as MapperValues<TFields>;
  };
  const toConfig = (input?: Partial<MapperValues<TFields>>): Record<string, string> => {
    const complete = values(input) as Record<string, string | boolean | undefined>;
    const config: Record<string, string> = {};
    for (const [name, field] of Object.entries(fields)) {
      const value = complete[name];
      if (value !== undefined) config[field.wireName] = String(value);
    }
    return config;
  };
  return {
    protocol,
    protocolMapper,
    fields,
    values,
    toConfig,
    toMapper: (name, input) => ({ name, protocol, protocolMapper, config: toConfig(input) }),
    fromConfig: (config) => {
      const known: Record<string, string | boolean> = {};
      for (const [name, field] of Object.entries(fields)) {
        const raw = config[field.wireName];
        if (raw !== undefined) known[name] = field.kind === 'flag' ? raw.toLowerCase() === 'true' : raw;
      }
      return values(known as Partial<MapperValues<TFields>>);
    },
  };
}
