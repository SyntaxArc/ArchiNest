import { from, mergeMap, of } from 'rxjs';
import type { Observable } from 'rxjs';

function isStream<T>(value: unknown): value is Iterable<T> | AsyncIterable<T> {
  if (typeof value !== 'object' || value === null) return false;
  return Symbol.asyncIterator in value || Symbol.iterator in value || 'subscribe' in value;
}

export function iterateStreamResult<T>(result: unknown): Observable<T> {
  return from(Promise.resolve(result)).pipe(
    mergeMap((value: unknown) => (isStream<T>(value) ? from(value) : of(value as T)), 1),
  );
}
