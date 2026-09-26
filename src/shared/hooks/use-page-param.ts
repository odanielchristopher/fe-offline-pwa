import { useEffect } from 'react';
import { useSearchParams } from 'react-router';

export function usePageParam(totalPages?: number) {
  const [searchParams, setSearchParams] = useSearchParams();
  const rawPage = Number(searchParams.get('page'));
  const hasValidPage = Number.isInteger(rawPage) && rawPage > 0;
  const page = hasValidPage ? rawPage : 1;

  useEffect(() => {
    if (searchParams.has('page') && !hasValidPage) {
      setSearchParams({}, { replace: true });
      return;
    }

    if (totalPages && page > totalPages) {
      setSearchParams({ page: String(totalPages) }, { replace: true });
    }
  }, [hasValidPage, page, searchParams, setSearchParams, totalPages]);

  function setPage(nextPage: number) {
    if (nextPage <= 1) {
      setSearchParams({}, { replace: true });
      return;
    }

    setSearchParams({ page: String(nextPage) }, { replace: true });
  }

  return { page, setPage };
}
