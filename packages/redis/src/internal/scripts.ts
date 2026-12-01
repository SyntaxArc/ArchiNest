import type { Cluster, Redis } from 'ioredis';

export const INCREX_SCRIPT = `
local key = KEYS[1]
local by = tonumber(ARGV[1])
local lower = nil
local upper = nil
if ARGV[2] ~= '' then lower = tonumber(ARGV[2]) end
if ARGV[3] ~= '' then upper = tonumber(ARGV[3]) end
local saturate = ARGV[4] == '1'
local expiryKind = ARGV[5]
local expiryValue = ARGV[6]
local onlyIfNoExpiry = ARGV[7] == '1'

local function format(number)
  if number == math.floor(number) and math.abs(number) < 1e15 then
    return string.format('%.0f', number)
  end
  return string.format('%.17g', number)
end

local exists = redis.call('EXISTS', key) == 1
local current = 0
if exists then
  local stored = redis.call('GET', key)
  current = tonumber(stored)
  if current == nil then
    return redis.error_reply('ERR value is not an integer or out of range')
  end
end

local value = current + by
if upper ~= nil and value > upper then
  if saturate then value = upper else value = current end
end
if lower ~= nil and value < lower then
  if saturate then value = lower else value = current end
end
local applied = value - current

if not exists and applied == 0 then
  return {format(current), '0'}
end

redis.call('SET', key, format(value), 'KEEPTTL')

if expiryKind == 'PERSIST' then
  redis.call('PERSIST', key)
elseif expiryKind ~= '' then
  if (not onlyIfNoExpiry) or redis.call('PTTL', key) == -1 then
    if expiryKind == 'EX' then redis.call('EXPIRE', key, expiryValue)
    elseif expiryKind == 'PX' then redis.call('PEXPIRE', key, expiryValue)
    elseif expiryKind == 'EXAT' then redis.call('EXPIREAT', key, expiryValue)
    else redis.call('PEXPIREAT', key, expiryValue) end
  end
end

return {format(value), format(applied)}
`;

export const DELETE_IF_EQUALS_SCRIPT = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0
`;

export const PEXPIRE_IF_EQUALS_SCRIPT = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('PEXPIRE', KEYS[1], ARGV[2])
end
return 0
`;

export interface ScriptedClient {
  archinestIncrex(key: string, ...args: string[]): Promise<unknown>;
  archinestDeleteIfEquals(key: string, value: string): Promise<number>;
  archinestPexpireIfEquals(key: string, value: string, milliseconds: string): Promise<number>;
}

export function scriptsOf(client: Redis): ScriptedClient {
  return client as unknown as ScriptedClient;
}

export function defineScripts(client: Redis | Cluster): void {
  if (typeof client.defineCommand !== 'function') return;
  client.defineCommand('archinestIncrex', { numberOfKeys: 1, lua: INCREX_SCRIPT });
  client.defineCommand('archinestDeleteIfEquals', { numberOfKeys: 1, lua: DELETE_IF_EQUALS_SCRIPT });
  client.defineCommand('archinestPexpireIfEquals', { numberOfKeys: 1, lua: PEXPIRE_IF_EQUALS_SCRIPT });
}
