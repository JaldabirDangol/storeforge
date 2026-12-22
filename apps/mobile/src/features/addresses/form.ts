/** The address form's values and its feedback-only checks; the API decides what it accepts. */
import { NEPAL_PROVINCES } from '@storeforge/contracts';
import type { FieldErrors } from '../account/field-errors';
import type { AddressCreate, Province, SavedAddress } from './api';

export const PROVINCES = NEPAL_PROVINCES as readonly Province[];

export const FIELD_LABELS = {
  name: 'name',
  phone: 'phone number',
  province: 'province',
  district: 'district',
  municipality: 'municipality',
  street: 'street address',
  landmark: 'landmark',
} as const;
export type AddressField = keyof typeof FIELD_LABELS;

export interface AddressValues {
  name: string;
  phone: string;
  province: Province | null;
  district: string;
  municipality: string;
  street: string;
  landmark: string;
  isDefault: boolean;
}

export function initialValues(address?: SavedAddress | null): AddressValues {
  const province = PROVINCES.find((p) => p === address?.province) ?? null;
  return {
    name: address?.name ?? '',
    phone: address?.phone ?? '',
    province,
    district: address?.district ?? '',
    municipality: address?.municipality ?? '',
    street: address?.street ?? '',
    landmark: address?.landmark ?? '',
    isDefault: address?.isDefault ?? false,
  };
}

/** Empty required fields, before a request is spent on them. */
export function missingFields(values: AddressValues): FieldErrors<AddressField> {
  const out: FieldErrors<AddressField> = {};
  if (!values.name.trim()) out.name = 'Enter the name of the person receiving it.';
  if (!values.phone.trim()) out.phone = 'Enter a phone number for the delivery.';
  if (!values.province) out.province = 'Choose a province.';
  if (!values.district.trim()) out.district = 'Enter the district.';
  if (!values.municipality.trim()) out.municipality = 'Enter the municipality.';
  if (!values.street.trim()) out.street = 'Enter the street address.';
  return out;
}

export function toBody(values: AddressValues): Omit<AddressCreate, 'isDefault'> {
  return {
    name: values.name.trim(),
    phone: values.phone.trim(),
    province: values.province!,
    district: values.district.trim(),
    municipality: values.municipality.trim(),
    street: values.street.trim(),
    landmark: values.landmark.trim() ? values.landmark.trim() : null,
  };
}
