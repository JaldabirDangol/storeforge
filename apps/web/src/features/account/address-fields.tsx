import type { SavedAddressCreate } from '@storeforge/contracts';
import { Input, Select } from '@storeforge/ui';
import { NEPAL_PROVINCES } from '../store/checkout-constants';

export const EMPTY_ADDRESS = {
  name: '',
  phone: '',
  province: '',
  district: '',
  municipality: '',
  street: '',
  landmark: '',
};
export type AddressForm = typeof EMPTY_ADDRESS;

/** The form's values as the api takes them. */
export const addressInput = ({
  landmark,
  province,
  ...form
}: AddressForm): Omit<SavedAddressCreate, 'isDefault'> => ({
  ...form,
  province: province as SavedAddressCreate['province'],
  landmark: landmark.trim() ? landmark : null,
});

export function AddressFields({
  value,
  onChange,
}: {
  value: AddressForm;
  onChange: (next: AddressForm) => void;
}) {
  const field = (name: keyof AddressForm) => ({
    value: value[name],
    onChange: (e: { target: { value: string } }) => onChange({ ...value, [name]: e.target.value }),
  });
  return (
    <>
      <Input label="Full name" autoComplete="name" required maxLength={120} {...field('name')} />
      <Input label="Phone" type="tel" autoComplete="tel" required {...field('phone')} />
      <Select
        label="Province"
        required
        placeholder="Choose a province"
        options={NEPAL_PROVINCES.map((p) => ({ value: p, label: p }))}
        {...field('province')}
      />
      <Input label="District" required maxLength={80} {...field('district')} />
      <Input label="Municipality" required maxLength={120} {...field('municipality')} />
      <Input
        label="Street, ward or area"
        autoComplete="street-address"
        required
        maxLength={200}
        {...field('street')}
      />
      <Input label="Landmark (optional)" maxLength={200} {...field('landmark')} />
    </>
  );
}
