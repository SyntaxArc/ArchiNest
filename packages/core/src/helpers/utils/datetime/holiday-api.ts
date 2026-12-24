import type { DatetimeConfigSection } from '../../../configs/sections/datetime.section.js';
import { ConfigurationError } from '../../../models/errors/system.errors.js';
import type { JalaliDate } from './jalali.js';

const KEY_REJECTED: ReadonlySet<number> = new Set([401, 403]);

interface HolidayEvent {
  jalali_year?: number;
  jalali_month?: number;
  jalali_day?: number;
  is_holiday?: boolean;
}

interface HolidayResponse {
  data?: { event_list?: HolidayEvent[] };
}

async function fetchWithRetries(url: string, config: DatetimeConfigSection): Promise<Response> {
  const headers: Record<string, string> = config.TIME_IR_API_KEY === '' ? {} : { 'x-api-key': config.TIME_IR_API_KEY };
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await fetch(url, { headers, signal: AbortSignal.timeout(config.REQUEST_TIMEOUT * 1000) });
    } catch (error) {
      if (attempt >= config.MAX_RETRIES) throw error;
    }
  }
}

export async function fetchHolidayStatus(date: JalaliDate, config: DatetimeConfigSection): Promise<boolean> {
  const url = `${config.TIME_IR_API_ENDPOINT}?year=${date.year}&month=${date.month}&day=${date.day}`;
  const response = await fetchWithRetries(url, config);
  if (config.TIME_IR_API_KEY === '' && KEY_REJECTED.has(response.status)) {
    throw new ConfigurationError(
      { configKey: 'DATETIME__TIME_IR_API_KEY' },
      { message: 'The holiday API needs a key: set DATETIME__TIME_IR_API_KEY' },
    );
  }
  if (!response.ok) throw new Error(`holiday API answered with status ${response.status}`);
  const body = (await response.json()) as HolidayResponse | null;
  const event = body?.data?.event_list?.find(
    (item) => item.jalali_year === date.year && item.jalali_month === date.month && item.jalali_day === date.day,
  );
  return event?.is_holiday === true;
}
