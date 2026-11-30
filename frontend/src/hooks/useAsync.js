import { useCallback, useEffect, useRef, useState } from 'react';
import { getErrorMessage } from '@/utils/apiError.js';

/**
 * Run an async function (usually an API call) and track its state.
 * Re-runs whenever `deps` change; ignores results of outdated runs.
 *
 *   const { data, error, loading, reload, setData } = useAsync(() => getNgoDonation(id), [id]);
 *
 * @param {() => Promise<any>} fn
 * @param {any[]} deps   when these change, fn runs again
 * @param {{ immediate?: boolean }} [opts] immediate=false: don't run on mount, call reload() yourself
 */
export default function useAsync(fn, deps = [], { immediate = true } = {}) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(immediate);
  const runId = useRef(0);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(fn, deps);

  const reload = useCallback(async () => {
    const id = ++runId.current;
    setLoading(true);
    setError('');
    try {
      const result = await run();
      if (id === runId.current) setData(result);
      return result;
    } catch (err) {
      if (id === runId.current) setError(getErrorMessage(err));
      return undefined;
    } finally {
      if (id === runId.current) setLoading(false);
    }
  }, [run]);

  useEffect(() => {
    if (immediate) reload();
  }, [reload, immediate]);

  return { data, error, loading, reload, setData };
}
