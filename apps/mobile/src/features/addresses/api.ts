/**
 * Saved addresses (`/store/me/addresses`): at most 10 (409 ADDRESS_LIMIT), one default, the
 * default first and then the newest. Every change refetches the list: the server decides the
 * order and which one is the default.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, unwrap, type SavedAddress, type components } from '@/api';
import { queryKeys, useSession } from '@/state';

export type AddressCreate = components['schemas']['SavedAddressCreate'];
export type AddressUpdate = components['schemas']['SavedAddressUpdate'];
export type Province = AddressCreate['province'];
export type { SavedAddress };

export function useAddresses() {
  const { isSignedIn } = useSession();
  return useQuery<SavedAddress[]>({
    queryKey: queryKeys.addresses,
    queryFn: async () => (await unwrap(api.GET('/api/v1/store/me/addresses'))).data,
    enabled: isSignedIn,
  });
}

export function useAddressMutations() {
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: queryKeys.addresses });
  const create = useMutation({
    mutationFn: (body: AddressCreate) => unwrap(api.POST('/api/v1/store/me/addresses', { body })),
    onSuccess: refresh,
  });
  const update = useMutation({
    mutationFn: ({ id, body }: { id: string; body: AddressUpdate }) =>
      unwrap(api.PATCH('/api/v1/store/me/addresses/{id}', { params: { path: { id } }, body })),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: (id: string) =>
      unwrap(api.DELETE('/api/v1/store/me/addresses/{id}', { params: { path: { id } } })),
    onSuccess: (_data, id) => {
      queryClient.setQueryData<SavedAddress[]>(queryKeys.addresses, (list) =>
        list?.filter((a) => a.id !== id),
      );
    },
    onSettled: refresh,
  });
  return { create, update, remove };
}

/** One address as lines for a card, as stored. */
export function addressLines(a: SavedAddress): string[] {
  return [
    a.street,
    a.landmark ? `Near ${a.landmark}` : null,
    `${a.municipality}, ${a.district}`,
    `${a.province} Province`,
  ].filter((l): l is string => Boolean(l));
}
