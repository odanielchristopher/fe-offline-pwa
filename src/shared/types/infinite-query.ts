import type {
  FetchNextPageOptions,
  InfiniteData,
  InfiniteQueryObserverResult,
} from '@tanstack/react-query';

import type { IPaginatedResponse } from './paginated-response';

export type FetchNextPageFn<TData> = (
  options?: FetchNextPageOptions,
) => Promise<InfiniteQueryObserverResult<InfiniteData<TData, unknown>, Error>>;

export type InfiniteQueryResponse<TResponse> = {
  nextPage: FetchNextPageFn<IPaginatedResponse<TResponse>>;
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
};
