import { mutationOptions } from '@tanstack/react-query';

import { QueryKeys } from '@shared/config/query-keys';

export const createUserMutationOptions = mutationOptions({
  mutationKey: QueryKeys.USERS('update'),
  mutationFn: async () => {},
});
